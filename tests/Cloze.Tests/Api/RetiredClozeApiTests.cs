using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Cloze.Api.Push;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Indragna luckor (ADR 0021, <c>Cloze.RetiredAt</c>): serveras aldrig som nya i någon sessionstyp, men befintliga kort, ReviewLog och statistik rörs inte
/// och kan fortfarande besvaras (en runda som redan hämtats).
/// </summary>
public class RetiredClozeApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static List<long> Ids(JsonElement session) => session.GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64()).ToList();
    private static List<long> Session(HttpClient h, string query) => Ids(J(Blocking.Run(() => h.GetAsync("/api/v1/session?" + query))));

    private const string Past3 = "Mood=Ind|Tense=Past|Person=3|Number=Sing";

    /// <summary>Lucka <paramref name="id"/> i en egen mening, med ett eget lemma (<c>lemma{id}</c>) om inget anges.</summary>
    private static void Add(ClozeDb db, long id, string collection = "top-1000", int? rank = null, string? tag = null, string? lemma = null, string pos = "NOUN", DateTime? retired = null, string? form = null)
    {
        lemma ??= "lemma" + id;
        form ??= lemma;
        db.Sentences.Add(new Sentence { Id = 9000 + id, Text = "Ella " + form + " rápido.", Translation = "She did it.", TranslationId = 19000 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
        db.Words.Add(new Word { Id = (int)id, Lemma = lemma, Form = form, FrequencyRank = rank ?? (int)id, PartOfSpeech = pos });
        db.Clozes.Add(new Cloze.Data.Cloze
        {
            Id = id, SentenceId = 9000 + id, WordId = (int)id, TokenIndex = 1, CharStart = 5, CharLength = form.Length, Answer = form, Distractors = ["uno", "dos", "tres"],
            Collection = collection, Rank = rank ?? (int)id, GrammarTag = tag, Morph = tag is null ? null : Past3, RetiredAt = retired,
        });
    }

    private static Card Seen(Guid user, long id, DateTime due, int reps = 3, double difficulty = 5) =>
        new() { UserId = user, ClozeId = id, State = CardState.Review, Stability = 30, Difficulty = difficulty, Due = due, LastReview = due.AddDays(-30), Reps = reps };

    private static ReviewLog Log(Guid user, long cloze, DateTime at, string verdict, string? errorKind = null) =>
        new() { UserId = user, ClozeId = cloze, Mode = "type", Rating = verdict == "correct" ? 3 : 1, Verdict = verdict, ReviewedAt = at, Points = 1, ErrorKind = errorKind, Answer = verdict == "correct" ? null : "mal" };

    private static void Retire(ApiFactory f, params long[] ids) =>
        f.Init(db => { foreach (var id in ids) db.Clozes.Single(z => z.Id == id).RetiredAt = f.Clock.Now.UtcDateTime; });

    [Fact]
    public async Task A_retired_cloze_is_never_served_as_new_in_any_session_mode_but_a_card_for_it_is_not_due_either()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 4; i++) Add(db, i);                                        // 1–4: kort
            for (var i = 5; i <= 8; i++) Add(db, i);                                        // 5–8: nya
            Add(db, 9, "gram-preteritum", 2000, "preteritum", pos: "VERB");                 // grammatikspår, nytt
            Add(db, 10, "gram-preteritum", 2001, "preteritum", pos: "VERB");               // grammatikspår, nytt (kvar)
            Add(db, 11, lemma: "guardar");                                                  // mina ord, ny
            Add(db, 12, lemma: "guardar", form: "guardara");                                                // mina ord, ny (kvar)
            db.UserWords.Add(new UserWord { UserId = u.Id, CourseId = 1, Lemma = "guardar", Form = "guardar", SavedAt = now });
            foreach (var i in new long[] { 1, 2 }) db.Cards.Add(Seen(u.Id, i, now.AddHours(-i)));              // förfallna
            foreach (var i in new long[] { 3, 4 }) db.Cards.Add(Seen(u.Id, i, now.AddDays(3), difficulty: 9)); // svåra men inte förfallna
        });
        Retire(f, 1, 3, 5, 7, 9, 11);

        foreach (var mode in new[] { "choice", "type", "listen", "translate", "dictate" })
        {
            var ids = Session(u.Http, $"mode={mode}&size=50&tts=true");
            Assert.Equal(new long[] { 2, 6, 8, 12 }.Order(), ids.Order());   // 2 är förfallet; 6, 8 och 12 är nya; 1 förfallet men indraget; 5 och 7 nya men indragna
        }
        Assert.Equal([10L], Session(u.Http, "mode=type&collection=gram-preteritum&size=10"));
        Assert.Equal([12L], Session(u.Http, "mode=type&collection=mina-ord&size=10"));
        Assert.Equal([4L, 2L], Session(u.Http, "mode=type&focus=hard&size=10"));                // 3 och 1 har fler repetitioner/är indragna; svårast först
        var smart = Session(u.Http, "mode=type&smart=true&size=20");
        Assert.DoesNotContain(smart, id => id is 1 or 3 or 5 or 7 or 9 or 11);
        Assert.Contains(2L, smart);
    }

    [Fact]
    public async Task Error_practice_leaves_out_retired_clozes_but_keeps_their_log()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 3; i++) { Add(db, i); db.Cards.Add(Seen(u.Id, i, now.AddDays(5))); for (var j = 0; j < 4; j++) db.ReviewLogs.Add(Log(u.Id, i, now.AddDays(-1).AddMinutes(j), "wrong", "accent")); }
        });
        Retire(f, 2);

        Assert.Equal([1L, 3L], Session(u.Http, "mode=type&errorKind=accent&size=10").Order().ToList());
        Assert.Equal(12, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        // Fel i historiken räknas kvar i statistiken, men en indragen meningen visas inte som exempel.
        var errors = J(await u.Http.GetAsync("/api/v1/stats/errors?days=30"));
        Assert.Equal(12, errors.GetProperty("kinds")[0].GetProperty("count").GetInt32());
        Assert.Equal(2, errors.GetProperty("kinds")[0].GetProperty("examples").GetArrayLength());
    }

    [Fact]
    public async Task Existing_cards_logs_and_statistics_are_untouched_and_a_retired_card_can_still_be_answered()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 6; i++) Add(db, i);
            for (var i = 1; i <= 3; i++)
            {
                db.Cards.Add(Seen(u.Id, i, now.AddDays(i)));                                  // inte förfallna: räknas som lästa/inlärda
                db.ReviewLogs.Add(Log(u.Id, i, now.AddHours(-i), i == 2 ? "wrong" : "correct", i == 2 ? "typo" : null));
            }
        });
        var before = J(await u.Http.GetAsync("/api/v1/stats"));
        var exportBefore = J(await u.Http.GetAsync("/api/v1/me/export"));
        var collectionsBefore = J(await u.Http.GetAsync("/api/v1/collections"));
        Retire(f, 1, 2, 5);

        var after = J(await u.Http.GetAsync("/api/v1/stats"));
        // Allt som är historia är oförändrat; bara "idag/imorgon" (vad som väntar) får ändras.
        Assert.Equal(StripForward(before), StripForward(after));
        Assert.Equal(3, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));
        Assert.Equal(3, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        var exportAfter = J(await u.Http.GetAsync("/api/v1/me/export"));
        Assert.Equal(exportBefore.GetProperty("cards").GetRawText(), exportAfter.GetProperty("cards").GetRawText());
        Assert.Equal(exportBefore.GetProperty("reviews").GetRawText(), exportAfter.GetProperty("reviews").GetRawText());
        Assert.Equal(3, exportAfter.GetProperty("cards").GetArrayLength());

        // Samlingens räknare: indragen lucka utan kort (5) räknas inte med i summan, men de med kort (1, 2) finns kvar så att sedda aldrig överstiger summan.
        var top = J(await u.Http.GetAsync("/api/v1/collections")).EnumerateArray().Single(c => c.GetProperty("slug").GetString() == "top-1000");
        var topBefore = collectionsBefore.EnumerateArray().Single(c => c.GetProperty("slug").GetString() == "top-1000");
        Assert.Equal(topBefore.GetProperty("total").GetInt32() - 1, top.GetProperty("total").GetInt32());
        Assert.Equal(topBefore.GetProperty("seen").GetInt32(), top.GetProperty("seen").GetInt32());
        Assert.Equal(topBefore.GetProperty("learned").GetInt32(), top.GetProperty("learned").GetInt32());

        // En runda som redan hämtats kan besvaras: kort och logg uppdateras som vanligt.
        var r = await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "lemma1", elapsedMs = 2000 });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal(4, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        Assert.Equal(4, f.Query(db => db.Cards.IgnoreQueryFilters().Single(c => c.ClozeId == 1).Reps));
    }

    private static string StripForward(JsonElement stats)
    {
        var d = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(stats.GetRawText())!;
        d.Remove("today"); d.Remove("tomorrow");
        return JsonSerializer.Serialize(d);
    }

    [Fact]
    public async Task The_counts_of_what_is_waiting_leave_out_retired_clozes()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 6; i++) Add(db, i);
            db.Cards.Add(Seen(u.Id, 1, now.AddHours(-2)));
            db.Cards.Add(Seen(u.Id, 2, now.AddHours(-2)));
            db.Cards.Add(Seen(u.Id, 3, now.AddHours(10)));   // imorgon
        });
        var s0 = J(await u.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(2, s0.GetProperty("today").GetProperty("dueRemaining").GetInt32());
        Assert.Equal(3, s0.GetProperty("today").GetProperty("newRemaining").GetInt32());
        Retire(f, 1, 3, 4);

        var s1 = J(await u.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(1, s1.GetProperty("today").GetProperty("dueRemaining").GetInt32());
        Assert.Equal(2, s1.GetProperty("today").GetProperty("newRemaining").GetInt32());   // 5 och 6
        Assert.Equal(1, s1.GetProperty("tomorrow").GetProperty("due").GetInt32());          // bara 2
    }

    [Fact]
    public async Task Placement_my_words_and_conjugation_leave_out_retired_clozes()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 6; i++) Add(db, i);                                                       // rang 1–6: första bandet
            Add(db, 20, "gram-preteritum", 2000, "preteritum", lemma: "hablar", form: "hablé", pos: "VERB");
            Add(db, 21, "gram-preteritum", 2001, "preteritum", lemma: "comer", form: "comí", pos: "VERB");
            Add(db, 30, lemma: "guardar"); Add(db, 31, lemma: "guardar", form: "guardara");
            db.UserWords.Add(new UserWord { UserId = u.Id, CourseId = 1, Lemma = "guardar", Form = "guardar", SavedAt = now });
        });
        Retire(f, 1, 2, 3, 20, 31);

        var items = J(await u.Http.GetAsync("/api/v1/placement")).GetProperty("items").EnumerateArray().Select(i => i.GetProperty("clozeId").GetInt64()).ToList();
        Assert.DoesNotContain(items, id => id is 1 or 2 or 3);
        Assert.Contains(4L, items); Assert.Contains(5L, items); Assert.Contains(6L, items);

        var conj = J(await u.Http.GetAsync("/api/v1/conjugation?tense=preteritum&size=10")).GetProperty("items").EnumerateArray().Select(i => i.GetProperty("answer").GetString()).ToList();
        Assert.Equal(["comí"], conj);

        var words = J(await u.Http.GetAsync("/api/v1/me/words")).GetProperty("words").EnumerateArray().Single();
        Assert.Equal(1, words.GetProperty("sentences").GetInt32());                                   // 30; 31 är indragen
        var mine = J(await u.Http.GetAsync("/api/v1/collections")).EnumerateArray().Single(c => c.GetProperty("slug").GetString() == "mina-ord");
        Assert.Equal(1, mine.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Anki_export_keeps_retired_clozes_the_user_already_has_but_not_new_content_from_a_collection()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 4; i++) Add(db, i);
            db.Cards.Add(Seen(u.Id, 1, now.AddDays(3)));
            db.Cards.Add(Seen(u.Id, 2, now.AddDays(3)));
        });
        Retire(f, 1, 3);

        static string[] Rows(string tsv) => tsv.Split('\n', StringSplitOptions.RemoveEmptyEntries).Where(l => !l.StartsWith('#')).Select(l => l.Split('\t')[0]).ToArray();
        var seen = Rows(await (await u.Http.GetAsync("/api/v1/me/export/anki?scope=seen")).Content.ReadAsStringAsync());
        Assert.Equal(["hueco:1", "hueco:2"], seen.Order().ToArray());                                     // 1 är indragen men användarens eget kort
        var coll = Rows(await (await u.Http.GetAsync("/api/v1/me/export/anki?scope=collection&collection=top-1000")).Content.ReadAsStringAsync());
        Assert.Equal(["hueco:2", "hueco:4"], coll.Order().ToArray());                                     // 1 och 3 är nytt innehåll som är indraget
    }

    [Fact]
    public void Reminder_due_cards_leave_out_retired_clozes()
    {
        using var f = new ApiFactory();
        var user = Guid.NewGuid();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            db.Users.Add(new User { Id = user, Email = "p@example.se", DisplayName = "P", CreatedAt = now });
            for (var i = 1; i <= 3; i++) { Add(db, i); db.Cards.Add(Seen(user, i, now.AddHours(-1))); }
        });
        Retire(f, 2);
        var due = f.Query(db => ReminderDispatcher.DueCards(db, user, now, 1).Select(c => c.ClozeId).OrderBy(x => x).ToList());
        Assert.Equal([1L, 3L], due);
    }

    [Fact]
    public void Every_query_that_leaves_out_disabled_clozes_also_considers_retirement()
    {
        // Vakt: en ny frågeväg som bara kollar Disabled skulle servera indragna luckor. Varje rad i API-koden med ".Disabled" ska också nämna RetiredAt,
        // utom adminlistan (ska visa alla) och själva fältets definition/uppdatering.
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !Directory.Exists(Path.Combine(dir.FullName, "src", "Cloze.Api"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var allowed = new[] { "CardMetaService.cs", "Dtos.cs", "Explainer.cs", "ExplainService.cs", "Program.cs", "Endpoints.cs", "AnkiExportService.cs" };
        var offenders = new List<string>();
        foreach (var file in Directory.EnumerateFiles(Path.Combine(dir!.FullName, "src", "Cloze.Api"), "*.cs", SearchOption.AllDirectories))
        {
            if (allowed.Contains(Path.GetFileName(file)) || file.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}")) continue;
            var n = 0;
            foreach (var line in File.ReadLines(file))
            {
                n++;
                if (Regex.IsMatch(line, @"\.Disabled\b") && !line.Contains("RetiredAt")) offenders.Add($"{Path.GetFileName(file)}:{n}");
            }
        }
        Assert.True(offenders.Count == 0, "Lägg till RetiredAt == null bredvid Disabled (ADR 0021): " + string.Join(", ", offenders));
    }
}
