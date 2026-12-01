using Cloze.Core.Fsrs;
using Cloze.Data;
using Cloze.Importer;
using Cloze.Importer.Steps;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Importer;

/// <summary>Att dra tillbaka luckor (ADR 0021): <c>load</c> sätter och återställer <c>RetiredAt</c>, <c>retire --blocklist</c> använder bara reglerna, och inget raderas.</summary>
public sealed class RetireStepTests : IDisposable
{
    private readonly SqliteConnection _conn = new("DataSource=:memory:");
    private readonly ClozeDb _db;
    private static readonly DateTime T0 = new(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);

    public RetireStepTests()
    {
        _conn.Open();
        _db = new ClozeDb(new DbContextOptionsBuilder<ClozeDb>().UseSqlite(_conn).Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose() { _db.Dispose(); _conn.Dispose(); }

    private const string Clean = "Dos vasos de zumo de naranja";
    private const string Rude = "Qué mierda de zumo de naranja";   // blockerat ord (mierda)

    private static PairRecord P(long id, string text = Clean, string en = "Two glasses of orange juice") => new(id, text, id + 5000, en, "ana", "bob");
    private static ClozeRecord C(long sid, string collection = "top-1000", string answer = "zumo") =>
        new(sid, answer, answer, "NOUN", 3, 13, answer.Length, answer, ["vino", "agua", "licor"], 300, collection);

    private readonly Dictionary<long, PairRecord> _pairs = [];

    private Task<LoadSummary> Load(ClozeRecord[] clozes, RetireOptions? retire = null, int courseId = Course.SpanishFromEnglishId)
    {
        foreach (var c in clozes) _pairs.TryAdd(c.SentenceId, P(c.SentenceId));
        return LoadStep.LoadAsync(_db, _pairs, clozes, clozes.ToDictionary(c => c.SentenceId, c => new QualityRecord(c.SentenceId, 2, null)), new Dictionary<long, AudioRecord>(),
            courseId, retire: retire ?? new RetireOptions());
    }

    private DateTime? Retired(long sid, string collection = "top-1000") => _db.Clozes.AsNoTracking().Single(z => z.SentenceId == sid && z.Collection == collection).RetiredAt;

    private ClozeRecord[] Many(int from, int to) => Enumerable.Range(from, to - from + 1).Select(i => C(i)).ToArray();

    [Fact]
    public async Task A_cloze_that_leaves_the_selection_is_retired_and_comes_back_when_it_returns()
    {
        await Load(Many(1, 10));
        Assert.All(_db.Clozes.AsNoTracking(), z => Assert.Null(z.RetiredAt));

        var second = await Load(Many(1, 9));                       // 10 ingår inte längre: 1 av 10 = 10 %
        Assert.Equal(1, second.Retire!.Retired);
        Assert.Equal(1, second.Retire.ToRetire[RetireReason.NotInSelection]);
        Assert.NotNull(Retired(10));
        Assert.Null(Retired(9));
        Assert.Equal(10, _db.Clozes.Count());                      // inget raderas

        var third = await Load(Many(1, 10));                       // 10 kom med igen
        Assert.Equal(1, third.Retire!.Restored);
        Assert.Null(Retired(10));
    }

    [Fact]
    public async Task Loading_is_idempotent_and_does_not_restamp_a_retired_cloze()
    {
        await Load(Many(1, 10));
        await Load(Many(1, 9));
        var stamp = Retired(10);
        Assert.NotNull(stamp);
        await Task.Delay(20);
        var again = await Load(Many(1, 9));
        Assert.Equal(0, again.Retire!.Retired);
        Assert.Equal(0, again.Retire.Restored);
        Assert.Equal(stamp, Retired(10));
        Assert.Equal(9, again.Retire.Active);
    }

    [Fact]
    public async Task Cards_and_review_logs_of_a_retired_cloze_are_left_alone()
    {
        await Load(Many(1, 10));
        var user = Guid.NewGuid();
        _db.Users.Add(new User { Id = user, Email = "a@b.se", DisplayName = "a", CreatedAt = T0 });
        var cloze10 = _db.Clozes.Single(z => z.SentenceId == 10).Id;
        _db.Cards.Add(new Card { UserId = user, ClozeId = cloze10, State = CardState.Review, Stability = 9, Difficulty = 5, Due = T0, LastReview = T0.AddDays(-9), Reps = 4 });
        _db.ReviewLogs.Add(new ReviewLog { UserId = user, ClozeId = cloze10, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = T0, Points = 1 });
        await _db.SaveChangesAsync();
        _db.ChangeTracker.Clear();

        await Load(Many(1, 9));
        Assert.NotNull(Retired(10));
        var card = await _db.Cards.IgnoreQueryFilters().SingleAsync();
        Assert.Equal(4, card.Reps);
        Assert.Equal(1, await _db.ReviewLogs.IgnoreQueryFilters().CountAsync());
    }

    [Fact]
    public async Task The_guard_stops_a_run_that_would_retire_more_than_30_percent_unless_forced()
    {
        await Load(Many(1, 10));
        var emptyish = await Load(Many(1, 5));                      // 5 av 10 = 50 %
        Assert.True(emptyish.Retire!.Guarded);
        Assert.Equal(5, emptyish.Retire.RetireTotal);
        Assert.Equal(0, emptyish.Retire.Retired);
        Assert.All(_db.Clozes.AsNoTracking(), z => Assert.Null(z.RetiredAt));

        var forced = await Load(Many(1, 5), new RetireOptions(Force: true));
        Assert.False(forced.Retire!.Guarded);
        Assert.Equal(5, forced.Retire.Retired);
        Assert.Equal(5, _db.Clozes.Count(z => z.RetiredAt != null));
        Assert.Equal(10, _db.Clozes.Count());

        // Exakt 30 % går igenom utan force.
        await Load(Many(1, 10), new RetireOptions(Force: true));    // alla tillbaka
        Assert.Equal(0, _db.Clozes.Count(z => z.RetiredAt != null));
        var edge = await Load(Many(1, 7));
        Assert.False(edge.Retire!.Guarded);
        Assert.Equal(3, edge.Retire.Retired);
    }

    [Fact]
    public async Task No_retire_and_legacy_retire_nothing_but_still_restore()
    {
        await Load(Many(1, 10));
        var off = await Load(Many(1, 9), new RetireOptions(Retire: false));
        Assert.Equal(0, off.Retire!.Retired);
        Assert.Equal(1, off.StaleClozes);                           // syns fortfarande som "ligger kvar"
        Assert.All(_db.Clozes.AsNoTracking(), z => Assert.Null(z.RetiredAt));

        await Load(Many(1, 9));                                     // på riktigt
        Assert.NotNull(Retired(10));
        var legacy = await Load(Many(1, 10), new RetireOptions(Retire: false, Blocklist: false));
        Assert.Equal(1, legacy.Retire!.Restored);                   // kom med igen: serveras igen
        Assert.Null(Retired(10));
    }

    [Fact]
    public async Task Blocked_sentences_are_retired_even_when_they_are_still_in_the_selection()
    {
        _pairs[2] = P(2, Rude, "What shit orange juice");
        _pairs[3] = P(3, Clean, "A bitch of a juice");               // blockerat i översättningen
        var first = await Load([C(1), C(2), C(3), C(4), C(5), C(6), C(7), C(8), C(9), C(10)]);
        Assert.Equal(2, first.Retire!.ToRetire[RetireReason.BlockedSentence]);
        Assert.Equal(2, first.Retire.Retired);
        Assert.NotNull(Retired(2));
        Assert.NotNull(Retired(3));
        Assert.Null(Retired(1));

        // En blockerad lucka återställs inte bara för att den fortfarande ligger i urvalet.
        var again = await Load([C(1), C(2), C(3), C(4), C(5), C(6), C(7), C(8), C(9), C(10)]);
        Assert.Equal(0, again.Retire!.Restored);
        Assert.NotNull(Retired(2));
    }

    [Fact]
    public async Task A_sensitive_sentence_is_retired_unless_allow_sensitive_and_a_blocked_word_as_answer_or_distractor_always()
    {
        _pairs[2] = P(2, "Hablamos de sexo ayer", "We talked about sex yesterday");
        _pairs[3] = P(3);
        var sensitive = C(2, answer: "hablamos") with { Distractors = ["vino", "agua", "licor"] };
        var rudeDistractor = C(3) with { Distractors = ["vino", "mierda", "licor"] };
        var clozes = new[] { C(1), sensitive, rudeDistractor, C(4), C(5), C(6), C(7), C(8), C(9), C(10) };

        var r = await Load(clozes);
        Assert.Equal(1, r.Retire!.ToRetire[RetireReason.BlockedSentence]);   // sexo
        Assert.Equal(1, r.Retire.ToRetire[RetireReason.BlockedWord]);         // distraktorn
        Assert.NotNull(Retired(2)); Assert.NotNull(Retired(3));

        var allowed = await Load(clozes, new RetireOptions(AllowSensitive: true));
        Assert.Equal(1, allowed.Retire!.Restored);                            // "sexo"-meningen är tillåten nu, distraktorn inte
        Assert.Null(Retired(2)); Assert.NotNull(Retired(3));
    }

    [Fact]
    public async Task Only_collections_in_the_file_and_only_the_course_are_judged()
    {
        await Load([.. Many(1, 10), C(20, "gram-futurum"), C(21, "gram-futurum")]);
        var r = await Load(Many(1, 10));                            // grammatiksamlingen ingår inte i filen: orörd
        Assert.Equal(0, r.Retire!.RetireTotal);
        Assert.Null(Retired(20, "gram-futurum"));

        // En annan kurs rörs aldrig av en körning för kurs 1.
        _db.Courses.Add(new Course { Id = 2, Name = "Annan" });
        await _db.SaveChangesAsync();
        _db.Sentences.Add(new Sentence { Id = 900, CourseId = 2, Text = Rude, Translation = "x", TranslationId = 1, AuthorEs = "a", AuthorEn = "b" });
        _db.Words.Add(new Word { Id = 900, CourseId = 2, Lemma = "mierda", Form = "mierda", FrequencyRank = 1, PartOfSpeech = "NOUN" });
        _db.Clozes.Add(new Cloze.Data.Cloze { Id = 900, SentenceId = 900, WordId = 900, Answer = "mierda", Distractors = ["a", "b", "c"], Collection = "top-1000", Rank = 1 });
        await _db.SaveChangesAsync();
        _db.ChangeTracker.Clear();
        await Load(Many(1, 10));
        Assert.Null(_db.Clozes.AsNoTracking().Single(z => z.Id == 900).RetiredAt);
    }

    [Fact]
    public async Task Blocklist_only_retires_by_the_rules_without_a_selection_and_never_restores()
    {
        await Load(Many(1, 10), new RetireOptions(Retire: false, Blocklist: false));      // som en gammal import: inget filter
        _db.Sentences.Single(s => s.Id == 4).Text = Rude;
        _db.Sentences.Single(s => s.Id == 5).Translation = "This is porn";
        _db.Clozes.Single(z => z.SentenceId == 6).Retire(T0);                              // redan indragen av annan orsak
        await _db.SaveChangesAsync();
        _db.ChangeTracker.Clear();

        var dry = await RetireStep.RunAsync(_db, 1, null, null, new RetireOptions(DryRun: true), T0);
        Assert.Equal(2, dry.ToRetire[RetireReason.BlockedSentence]);
        Assert.Equal(0, dry.Retired);
        Assert.Equal(9, dry.Active);
        Assert.All(_db.Clozes.AsNoTracking().Where(z => z.SentenceId != 6), z => Assert.Null(z.RetiredAt));   // torrkörning skriver inget

        var real = await RetireStep.RunAsync(_db, 1, null, null, new RetireOptions(), T0);
        Assert.Equal(2, real.Retired);
        Assert.Equal(T0, Retired(4));
        Assert.Equal(T0, Retired(5));
        Assert.Equal(T0, Retired(6));                                                      // orörd, inte omstämplad
        Assert.Equal(0, real.Restored);

        var twice = await RetireStep.RunAsync(_db, 1, null, null, new RetireOptions(), T0.AddDays(1));
        Assert.Equal(0, twice.RetireTotal);
        Assert.Equal(T0, Retired(4));
    }

    [Fact]
    public async Task Blocklist_run_is_guarded_too()
    {
        await Load(Many(1, 10), new RetireOptions(Retire: false, Blocklist: false));
        foreach (var s in _db.Sentences.Where(s => s.Id <= 5)) s.Text = Rude;
        await _db.SaveChangesAsync();
        _db.ChangeTracker.Clear();

        var guarded = await RetireStep.RunAsync(_db, 1, null, null, new RetireOptions(), T0);
        Assert.True(guarded.Guarded);
        Assert.Equal(0, _db.Clozes.Count(z => z.RetiredAt != null));
        var forced = await RetireStep.RunAsync(_db, 1, null, null, new RetireOptions(Force: true), T0);
        Assert.Equal(5, forced.Retired);
    }
}

internal static class ClozeTestExtensions
{
    public static void Retire(this Cloze.Data.Cloze z, DateTime at) => z.RetiredAt = at;
}
