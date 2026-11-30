using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>"Dagens runda" (E15-05, ADR 0016): <c>GET /session?smart=true</c>.</summary>
public class SmartRoundApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static JsonElement[] Cards(HttpResponseMessage r) => J(r).GetProperty("cards").EnumerateArray().ToArray();
    private static long Id(JsonElement c) => c.GetProperty("clozeId").GetInt64();
    private static string? Reason(JsonElement c) => c.GetProperty("reason").GetString();
    private static string? Label(JsonElement c) => c.GetProperty("reasonLabel").GetString();

    private const string Past3 = "Mood=Ind|Tense=Past|Person=3|Number=Sing";

    /// <summary>En lucka i en egen mening med ett eget ord. <paramref name="lemma"/> default är unikt per id.</summary>
    private static void Add(ClozeDb db, long id, string collection, int rank, string? tag = null, string? lemma = null)
    {
        lemma ??= "lemma" + id;
        db.Sentences.Add(new Sentence { Id = 7000 + id, Text = "Ella " + lemma + " rápido.", Translation = "She did it.", TranslationId = 9000 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
        db.Words.Add(new Word { Id = (int)id, Lemma = lemma, Form = lemma, FrequencyRank = rank, PartOfSpeech = "VERB" });
        db.Clozes.Add(new Cloze.Data.Cloze
        {
            Id = id, SentenceId = 7000 + id, WordId = (int)id, TokenIndex = 1, CharStart = 5, CharLength = lemma.Length, Answer = lemma,
            Distractors = ["uno", "dos", "tres"], Collection = collection, Rank = rank, GrammarTag = tag, Morph = tag is null ? null : Past3,
        });
    }

    private static Card Seen(Guid user, long id, DateTime due, DateTime lastReview, double difficulty = 5, int reps = 3) =>
        new() { UserId = user, ClozeId = id, State = CardState.Review, Stability = 5, Difficulty = difficulty, Due = due, LastReview = lastReview, Reps = reps };

    private static ReviewLog Miss(Guid user, long cloze, DateTime at, string verdict = "wrong") =>
        new() { UserId = user, ClozeId = cloze, Mode = "choice", Rating = 1, Verdict = verdict, ReviewedAt = at, Points = 0 };

    [Fact]
    public async Task A_normal_session_is_unchanged_and_carries_no_reason()
    {
        using var f = new ApiFactory();
        f.Init(db => { Add(db, 1, "top-1000", 5); Add(db, 2, "top-1000", 6); });
        var http = (await f.RegisterAsync()).Http;

        var cards = Cards(await http.GetAsync("/api/v1/session?mode=choice"));
        Assert.Equal(2, cards.Length);
        Assert.All(cards, c => { Assert.Equal(JsonValueKind.Null, c.GetProperty("reason").ValueKind); Assert.Equal(JsonValueKind.Null, c.GetProperty("reasonLabel").ValueKind); });
        Assert.Equal(2, Cards(await http.GetAsync("/api/v1/session?mode=choice&smart=false")).Length);   // smart=false är samma som utelämnad
    }

    [Fact]
    public async Task Smart_cannot_be_combined_with_a_collection_or_a_focus()
    {
        using var f = new ApiFactory();
        f.Init(db => Add(db, 1, "top-1000", 5));
        var http = (await f.RegisterAsync()).Http;
        var r = await http.GetAsync("/api/v1/session?mode=choice&smart=true&collection=top-1000");
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Equal("invalid_smart", J2(r).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/v1/session?mode=choice&smart=true&focus=hard")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/v1/session?mode=nope&smart=true")).StatusCode);
    }

    private static JsonElement J2(HttpResponseMessage r) => Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>());

    [Fact]
    public async Task A_new_user_gets_new_words_in_frequency_order_labelled_nytt_ord()
    {
        using var f = new ApiFactory();
        f.Init(db => { for (var i = 1; i <= 12; i++) Add(db, i, "top-1000", i); });
        var http = (await f.RegisterAsync()).Http;

        var cards = Cards(await http.GetAsync("/api/v1/session?mode=choice&smart=true"));
        Assert.Equal(10, cards.Length);                                           // rundstorleken är användarens (10 som standard)
        Assert.Equal(Enumerable.Range(1, 10).Select(i => (long)i).ToArray(), cards.Select(Id).ToArray());
        Assert.All(cards, c => { Assert.Equal("new", Reason(c)); Assert.Equal("nytt ord", Label(c)); Assert.True(c.GetProperty("isNew").GetBoolean()); });
        Assert.Equal(5, Cards(await http.GetAsync("/api/v1/session?mode=type&smart=true&size=5")).Length);
    }

    [Fact]
    public async Task The_mix_follows_the_quota_with_due_weak_new_and_saved_words_each_labelled_and_no_card_twice()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 8; i++) Add(db, i, "top-1000", i);                                       // 1–8: förfallna
            for (var i = 20; i <= 29; i++) Add(db, i, "gram-preteritum", 100 + i, "preteritum");          // 20–29: grammatikspåret (20 svar nedan, 21–23 redan sedda)
            for (var i = 100; i <= 110; i++) Add(db, i, "top-1000", 1000 + i);                            // 100–110: nya frekvensord
            Add(db, 200, "top-1000", 50_000, lemma: "guardar");                                           // sparat ord, ny mening
            db.UserWords.Add(new UserWord { UserId = u.Id, CourseId = 1, Lemma = "guardar", Form = "guardar", SavedAt = now });
            for (var i = 1; i <= 8; i++) db.Cards.Add(Seen(u.Id, i, now.AddHours(-i), now.AddDays(-9)));   // mest försenat först: 8 före 1
            db.Cards.Add(Seen(u.Id, 21, now.AddDays(3), now.AddDays(-9), difficulty: 6));
            db.Cards.Add(Seen(u.Id, 22, now.AddDays(3), now.AddDays(-9), difficulty: 9));                  // svårast: först av de svaga
            db.Cards.Add(Seen(u.Id, 23, now.AddDays(3), now.AddHours(-2), difficulty: 10));                // svarades i dag (efter midnatt lokal tid): hoppas över
            for (var i = 0; i < 20; i++) db.ReviewLogs.Add(Miss(u.Id, 20 + i % 3, now.AddDays(-2), i < 6 ? "correct" : "wrong"));   // 6 av 20 rätt: 30 %
        });

        var cards = Cards(await u.Http.GetAsync("/api/v1/session?mode=choice&smart=true&size=10"));
        Assert.Equal(10, cards.Length);
        Assert.Equal(cards.Length, cards.Select(Id).Distinct().Count());
        Assert.Equal(cards.Length, cards.Select(c => c.GetProperty("sentenceId").GetInt64()).Distinct().Count());

        Assert.Equal(["due", "due", "due", "due", "due", "due", "weak", "weak", "mine", "new"], cards.Select(Reason).ToArray());
        Assert.Equal([8L, 7, 6, 5, 4, 3], cards.Take(6).Select(Id).ToArray());                               // förfallna, mest försenade först
        Assert.All(cards.Take(6), c => Assert.Equal("repetition", Label(c)));
        Assert.Equal([22L, 21], cards.Skip(6).Take(2).Select(Id).ToArray());                                 // svårast först, inte kortet som svarats idag
        Assert.All(cards.Skip(6).Take(2), c => Assert.Equal("svag punkt: Pretérito indefinido", Label(c)));
        Assert.Equal(200, Id(cards[8])); Assert.Equal("mina ord", Label(cards[8]));                          // sparade ord först bland de nya
        Assert.Equal(100, Id(cards[9])); Assert.Equal("nytt ord", Label(cards[9]));
    }

    [Fact]
    public async Task A_track_that_has_too_few_answers_or_is_not_weak_is_not_used()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 20; i <= 25; i++) Add(db, i, "gram-preteritum", 100 + i, "preteritum");
            for (var i = 30; i <= 35; i++) Add(db, i, "gram-imperfekt", 100 + i, "imperfekt");
            for (var i = 1; i <= 6; i++) Add(db, i, "top-1000", i);
            // Pretéritum: bara 9 svar (alla fel): för få svar, "tillräckligt med svar" (ADR 0011) saknas.
            for (var i = 0; i < 9; i++) db.ReviewLogs.Add(Miss(u.Id, 20, now.AddDays(-1)));
            // Imperfekt: 12 svar, 11 rätt (92 %): inte en svag punkt.
            for (var i = 0; i < 12; i++) db.ReviewLogs.Add(Miss(u.Id, 30, now.AddDays(-1), i == 0 ? "wrong" : "correct"));
        });

        var cards = Cards(await u.Http.GetAsync("/api/v1/session?mode=choice&smart=true&size=10"));
        Assert.DoesNotContain(cards, c => Reason(c) == "weak");
        Assert.DoesNotContain(cards, c => c.GetProperty("collection").GetString()!.StartsWith("gram-"));    // nya grammatikkort kommer bara när ett spår är en svag punkt
        Assert.Equal(6, cards.Length);
    }

    [Fact]
    public async Task A_weak_track_offers_new_cards_when_it_has_no_seen_ones_and_they_count_against_the_new_limit()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 20; i <= 29; i++) Add(db, i, "gram-preteritum", 100 + i, "preteritum");
            for (var i = 1; i <= 10; i++) Add(db, i, "top-1000", i);
            for (var i = 0; i < 10; i++) db.ReviewLogs.Add(Miss(u.Id, 20, now.AddDays(-1)));
            db.Settings.IgnoreQueryFilters().Single(x => x.UserId == u.Id).NewPerDay = 3;
        });

        var cards = Cards(await u.Http.GetAsync("/api/v1/session?mode=choice&smart=true&size=10"));
        Assert.Equal(3, cards.Length);                                                                         // dagens gräns för nya kort gäller alla nya, även svaga punkter
        Assert.Equal(["weak", "weak", "new"], cards.Select(Reason).ToArray());
        Assert.All(cards.Take(2), c => Assert.Equal("gram-preteritum", c.GetProperty("collection").GetString()));
    }

    [Fact]
    public async Task The_settings_limits_hold_no_repetitions_at_zero_per_round_and_no_new_at_zero_per_day()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 6; i++) { Add(db, i, "top-1000", i); db.Cards.Add(Seen(u.Id, i, now.AddHours(-i), now.AddDays(-9))); }
            for (var i = 10; i <= 16; i++) Add(db, i, "top-1000", 100 + i);
            db.Settings.IgnoreQueryFilters().Single(x => x.UserId == u.Id).MaxReviewsPerRound = 0;
        });
        var onlyNew = Cards(await u.Http.GetAsync("/api/v1/session?mode=choice&smart=true"));
        Assert.Equal(7, onlyNew.Length);
        Assert.All(onlyNew, c => Assert.Equal("new", Reason(c)));

        f.Init(db => { var s = db.Settings.IgnoreQueryFilters().Single(); s.MaxReviewsPerRound = 50; s.NewPerDay = 0; });
        var onlyDue = Cards(await u.Http.GetAsync("/api/v1/session?mode=choice&smart=true"));
        Assert.Equal(6, onlyDue.Length);
        Assert.All(onlyDue, c => Assert.Equal("due", Reason(c)));

        f.Init(db => { var s = db.Settings.IgnoreQueryFilters().Single(); s.MaxReviewsPerDay = 4; s.NewPerDay = 20; });             // 4 repetitioner kvar idag
        var capped = Cards(await u.Http.GetAsync("/api/v1/session?mode=choice&smart=true"));
        Assert.Equal(4, capped.Count(c => Reason(c) == "due"));
    }

    [Fact]
    public async Task A_due_card_on_a_saved_word_is_labelled_mina_ord_and_the_saved_word_is_not_offered_again_as_new()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            Add(db, 1, "top-1000", 5, lemma: "guardar");
            Add(db, 2, "top-1000", 6);
            Add(db, 3, "top-1000", 7);
            db.Cards.Add(Seen(u.Id, 1, now.AddHours(-1), now.AddDays(-9)));
            db.UserWords.Add(new UserWord { UserId = u.Id, CourseId = 1, Lemma = "guardar", Form = "guardar", SavedAt = now });
        });
        var cards = Cards(await u.Http.GetAsync("/api/v1/session?mode=choice&smart=true"));
        Assert.Equal([1L, 2, 3], cards.Select(Id).ToArray());
        Assert.Equal(["mine", "new", "new"], cards.Select(Reason).ToArray());
        Assert.Equal("mina ord", Label(cards[0]));
    }

    [Fact]
    public async Task Nothing_to_do_gives_an_empty_round_and_the_usual_today_counts()
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        f.Init(_ => { });
        var s = J(await http.GetAsync("/api/v1/session?mode=choice&smart=true"));
        Assert.Equal(0, s.GetProperty("cards").GetArrayLength());
        Assert.Equal(0, s.GetProperty("today").GetProperty("newRemaining").GetInt32());
    }

    [Fact]
    public async Task Listen_mode_only_offers_cards_with_audio_unless_the_client_speaks()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, 1, "top-1000", 5); Add(db, 2, "top-1000", 6);
            db.Sentences.Find(7001L)!.AudioUrl = "/audio/1.mp3";
        });
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal([1L], Cards(await http.GetAsync("/api/v1/session?mode=listen&smart=true")).Select(Id).ToArray());
        Assert.Equal(2, Cards(await http.GetAsync("/api/v1/session?mode=dictate&smart=true&tts=true")).Length);
    }

    [Fact]
    public async Task Another_users_cards_logs_and_saved_words_never_leak_into_the_round()
    {
        using var f = new ApiFactory();
        var other = await f.RegisterAsync("other@example.se");
        var me = await f.RegisterAsync("me@example.se");
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 1; i <= 5; i++) { Add(db, i, "top-1000", i); db.Cards.Add(Seen(other.Id, i, now.AddHours(-i), now.AddDays(-9))); }
            for (var i = 20; i <= 25; i++) Add(db, i, "gram-preteritum", 100 + i, "preteritum");
            db.Cards.Add(Seen(other.Id, 21, now.AddDays(3), now.AddDays(-9)));
            for (var i = 0; i < 15; i++) db.ReviewLogs.Add(Miss(other.Id, 20, now.AddDays(-1)));              // den andras svaga punkt
            Add(db, 50, "top-1000", 900, lemma: "secreto");
            db.UserWords.Add(new UserWord { UserId = other.Id, CourseId = 1, Lemma = "secreto", Form = "secreto", SavedAt = now });
            for (var i = 90; i <= 92; i++) Add(db, i, "top-1000", 2000 + i);
        });

        var mine = Cards(await me.Http.GetAsync("/api/v1/session?mode=choice&smart=true&size=20"));
        // Jag har inga repetitioner, ingen svag punkt och inga sparade ord: bara nya kort, och det är samma ord som alla andra nya användare får.
        Assert.DoesNotContain(mine, c => Reason(c) is "due" or "weak" or "mine");
        Assert.DoesNotContain(mine, c => Id(c) is >= 20 and <= 25);

        // Den andra användaren får sina egna kort, och bara sina.
        var theirs = Cards(await other.Http.GetAsync("/api/v1/session?mode=choice&smart=true&size=20"));
        Assert.Equal(5, theirs.Count(c => Reason(c) == "due"));
        Assert.Contains(theirs, c => Reason(c) == "weak");
        Assert.Contains(theirs, c => Reason(c) == "mine" && Id(c) == 50);
    }

    [Fact]
    public async Task Answering_a_smart_card_works_like_any_other_review()
    {
        using var f = new ApiFactory();
        f.Init(db => Add(db, 1, "top-1000", 5));
        var http = (await f.RegisterAsync()).Http;
        var card = Cards(await http.GetAsync("/api/v1/session?mode=type&smart=true"))[0];
        var r = await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = Id(card), mode = "type", answer = card.GetProperty("answer").GetString(), elapsedMs = 4000, hintUsed = false, clientId = (string?)null });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Empty(Cards(await http.GetAsync("/api/v1/session?mode=type&smart=true")));                    // kortet är inte längre nytt och inte förfallet
    }
}
