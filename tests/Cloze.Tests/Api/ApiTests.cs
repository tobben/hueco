using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Cloze.Api.Auth;
using Xunit;

namespace Cloze.Tests.Api;

public sealed class ApiTests : IDisposable
{
    // xUnit skapar en ny instans per test, så varje test får en egen, isolerad databas.
    private readonly ApiFactory _f = new();
    private readonly HttpClient _http;

    public ApiTests()
    {
        _f.Init(db => Seed.Clozes(db, 60));
        _http = _f.RegisterAsync().GetAwaiter().GetResult().Http;
    }

    public void Dispose() => _f.Dispose();

    private static JsonElement Json(HttpResponseMessage r) => r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult();

    [Fact]
    public async Task Session_gives_new_cards_by_rank_with_the_gap_split_out()
    {
        var r = await _http.GetAsync("/api/v1/session?mode=choice&size=5");
        r.EnsureSuccessStatusCode();
        var cards = Json(r).GetProperty("cards");

        Assert.True(cards.GetArrayLength() > 0);
        var c = cards[0];
        var answer = c.GetProperty("answer").GetString()!;
        Assert.Equal("Yo quiero ", c.GetProperty("before").GetString());
        Assert.Equal(", por favor.", c.GetProperty("after").GetString());
        var options = c.GetProperty("options").EnumerateArray().Select(o => o.GetString()).ToList();
        Assert.Equal(4, options.Count);
        Assert.Contains(answer, options);
        Assert.Equal(4, options.Distinct().Count());
        Assert.StartsWith("ord", answer);
    }

    [Fact]
    public async Task Options_are_only_sent_for_choice_mode()
    {
        var cards = Json(await _http.GetAsync("/api/v1/session?mode=type&size=2")).GetProperty("cards");
        Assert.Equal(JsonValueKind.Null, cards[0].GetProperty("options").ValueKind);
        Assert.Equal("type", cards[0].GetProperty("mode").GetString());
    }

    [Fact]
    public async Task Unknown_mode_is_a_400()
    {
        var r = await _http.GetAsync("/api/v1/session?mode=nope");
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task Correct_answer_creates_card_and_log_and_schedules_it()
    {
        var first = Json(await _http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = first.GetProperty("clozeId").GetInt64();
        var answer = first.GetProperty("answer").GetString();

        var r = await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer, elapsedMs = 2500, hintUsed = false });
        r.EnsureSuccessStatusCode();
        var body = Json(r);

        Assert.Equal("correct", body.GetProperty("verdict").GetString());
        Assert.Equal("easy", body.GetProperty("rating").GetString());
        Assert.Equal(answer, body.GetProperty("correctAnswer").GetString());
        Assert.True(body.GetProperty("intervalDays").GetInt32() >= 1);

        var (card, log) = _f.Query(db => (db.Cards.IgnoreQueryFilters().Single(c => c.ClozeId == id), db.ReviewLogs.IgnoreQueryFilters().Single(l => l.ClozeId == id)));
        Assert.Equal(CardState.Review, card.State);
        Assert.True(log.WasNew);
        Assert.Equal(4, log.Rating);
        Assert.Equal("type", log.Mode);
    }

    [Fact]
    public async Task Missing_accent_is_hard_and_shown_is_again()
    {
        // Egen cloze med accent.
        _f.Init(db =>
        {
            db.Sentences.Add(new Sentence { Id = 9001, Text = "¿Sabes dónde está la estación?", Translation = "Do you know where the station is?", AuthorEs = "a", AuthorEn = "b" });
            db.Words.Add(new Word { Id = 9001, Lemma = "estar", Form = "está", FrequencyRank = 9, PartOfSpeech = "VERB" });
            db.Clozes.Add(new Cloze.Data.Cloze { Id = 9001, SentenceId = 9001, WordId = 9001, CharStart = 14, CharLength = 4, Answer = "está", Collection = "special", Rank = 1 });
        });

        var accent = Json(await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 9001, mode = "type", answer = "esta", elapsedMs = 1000, hintUsed = false }));
        Assert.Equal("accent", accent.GetProperty("verdict").GetString());
        Assert.Equal("hard", accent.GetProperty("rating").GetString());

        var shown = Json(await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 9001, mode = "type", answer = (string?)null, elapsedMs = 1000, hintUsed = false }));
        Assert.Equal("shown", shown.GetProperty("verdict").GetString());
        Assert.Equal("again", shown.GetProperty("rating").GetString());
    }

    [Fact]
    public async Task Resending_the_same_client_id_does_not_double_count()
    {
        var id = Json(await _http.GetAsync("/api/v1/session?mode=choice&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64();
        var payload = new { clozeId = id, mode = "choice", answer = "fel", elapsedMs = 1000, hintUsed = false, clientId = "abc-123" };

        var a = await _http.PostAsJsonAsync("/api/v1/reviews", payload);
        var b = await _http.PostAsJsonAsync("/api/v1/reviews", payload);

        Assert.Equal(HttpStatusCode.OK, a.StatusCode);
        Assert.Equal(HttpStatusCode.OK, b.StatusCode);
        Assert.Equal(1, _f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.ClientId == "abc-123")));
        Assert.Equal(1, _f.Query(db => db.Cards.IgnoreQueryFilters().Single(c => c.ClozeId == id).Reps));
    }

    [Fact]
    public async Task Offline_answers_keep_their_original_timestamp_but_future_timestamps_are_ignored()
    {
        var cards = Json(await _http.GetAsync("/api/v1/session?mode=choice&size=2")).GetProperty("cards");
        var past = _f.Clock.Now.UtcDateTime.AddHours(-3);
        var future = _f.Clock.Now.UtcDateTime.AddDays(3);

        var id1 = cards[0].GetProperty("clozeId").GetInt64();
        var id2 = cards[1].GetProperty("clozeId").GetInt64();
        await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id1, mode = "choice", answer = cards[0].GetProperty("answer").GetString(), elapsedMs = 800, hintUsed = false, answeredAt = past });
        await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id2, mode = "choice", answer = cards[1].GetProperty("answer").GetString(), elapsedMs = 800, hintUsed = false, answeredAt = future });

        var l1 = _f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Single(l => l.ClozeId == id1));
        var l2 = _f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Single(l => l.ClozeId == id2));
        Assert.Equal(past, l1.ReviewedAt, TimeSpan.FromSeconds(1));
        Assert.Equal(_f.Clock.Now.UtcDateTime, l2.ReviewedAt, TimeSpan.FromSeconds(1));
    }

    [Fact]
    public async Task Review_of_unknown_cloze_is_404_and_bad_mode_is_400()
    {
        Assert.Equal(HttpStatusCode.NotFound, (await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 424242, mode = "type", elapsedMs = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "x", elapsedMs = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.PostAsync("/api/v1/cards/424242/known", null)).StatusCode);
    }

    [Fact]
    public async Task Known_card_is_scheduled_about_two_months_out_and_not_counted_as_a_new_card_today()
    {
        var before = Json(await _http.GetAsync("/api/v1/stats")).GetProperty("today").GetProperty("newRemaining").GetInt32();
        var id = Json(await _http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64();

        var r = await _http.PostAsync($"/api/v1/cards/{id}/known", null);
        r.EnsureSuccessStatusCode();
        Assert.InRange(Json(r).GetProperty("intervalDays").GetInt32(), 55, 65);

        var card = _f.Query(db => db.Cards.IgnoreQueryFilters().Single(c => c.ClozeId == id));
        Assert.Equal(CardState.Review, card.State);
        Assert.Equal(0, _f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.ClozeId == id)));

        var sessionIds = Json(await _http.GetAsync("/api/v1/session?mode=type&size=50")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64());
        Assert.DoesNotContain(id, sessionIds);
        Assert.True(before >= 0);
    }

    [Fact]
    public async Task Listen_mode_skips_sentences_without_audio()
    {
        _f.Init(db => Seed.Clozes(db, 5, collection: "silent", withAudio: false, firstId: 500));
        var silent = Json(await _http.GetAsync("/api/v1/session?mode=listen&size=50&collection=silent")).GetProperty("cards");
        Assert.Equal(0, silent.GetArrayLength());
        var typed = Json(await _http.GetAsync("/api/v1/session?mode=type&size=50&collection=silent")).GetProperty("cards");
        Assert.Equal(5, typed.GetArrayLength());
    }

    [Fact]
    public async Task Listen_mode_serves_sentences_without_audio_when_the_client_can_speak_them_itself()
    {
        _f.Init(db => Seed.Clozes(db, 5, collection: "silent", withAudio: false, firstId: 700));
        var spoken = Json(await _http.GetAsync("/api/v1/session?mode=listen&size=50&collection=silent&tts=true")).GetProperty("cards");
        Assert.Equal(5, spoken.GetArrayLength());
        Assert.All(spoken.EnumerateArray(), c => Assert.Equal(JsonValueKind.Null, c.GetProperty("audioUrl").ValueKind));
        // utan flaggan är beteendet oförändrat
        Assert.Equal(0, Json(await _http.GetAsync("/api/v1/session?mode=listen&size=50&collection=silent")).GetProperty("cards").GetArrayLength());
        Assert.Equal(0, Json(await _http.GetAsync("/api/v1/session?mode=listen&size=50&collection=silent&tts=false")).GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task Hard_practice_in_listen_mode_also_honors_client_speech()
    {
        _f.Init(db => Seed.Clozes(db, 3, collection: "silent2", withAudio: false, firstId: 800));
        // gör korten "svåra": minst två repetitioner
        foreach (var c in Json(await _http.GetAsync("/api/v1/session?mode=type&size=3&collection=silent2")).GetProperty("cards").EnumerateArray().ToList())
            for (var i = 0; i < 2; i++)
                await _http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = c.GetProperty("clozeId").GetInt64(), mode = "type", answer = "fel", elapsedMs = 1000, clientId = Guid.NewGuid().ToString() });
        Assert.Equal(0, Json(await _http.GetAsync("/api/v1/session?mode=listen&focus=hard&collection=silent2")).GetProperty("cards").GetArrayLength());
        Assert.Equal(3, Json(await _http.GetAsync("/api/v1/session?mode=listen&focus=hard&collection=silent2&tts=true")).GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task Collections_report_totals_and_seen()
    {
        var list = Json(await _http.GetAsync("/api/v1/collections"));
        var top = list.EnumerateArray().Single(c => c.GetProperty("slug").GetString() == "top-1000");
        Assert.Equal("Topp 1 000 ord", top.GetProperty("name").GetString());
        Assert.True(top.GetProperty("total").GetInt32() >= 60);
    }

    [Fact]
    public async Task Settings_roundtrip_and_validation()
    {
        var get = Json(await _http.GetAsync("/api/v1/settings"));
        Assert.Equal(20, get.GetProperty("newPerDay").GetInt32());
        Assert.Equal(0.9, get.GetProperty("targetRetention").GetDouble());

        var bad = await _http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 5, maxReviewsPerDay = 100, targetRetention = 0.5, preferredVoice = "x", timeZone = "Europe/Stockholm" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        var badTz = await _http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 5, maxReviewsPerDay = 100, targetRetention = 0.9, preferredVoice = "x", timeZone = "Mars/Olympus" });
        Assert.Equal(HttpStatusCode.BadRequest, badTz.StatusCode);

        var ok = await _http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-MX-DaliaNeural", timeZone = "Europe/Stockholm" });
        ok.EnsureSuccessStatusCode();
        Assert.Equal("es-MX-DaliaNeural", Json(await _http.GetAsync("/api/v1/settings")).GetProperty("preferredVoice").GetString());
    }

    [Fact]
    public async Task About_lists_tatoeba_attribution()
    {
        var about = Json(await _http.GetAsync("/api/v1/about"));
        var s = about.GetProperty("sources")[0];
        Assert.Equal("Tatoeba", s.GetProperty("name").GetString());
        Assert.Contains("CC BY", s.GetProperty("license").GetString());
    }

    [Fact]
    public async Task About_shows_version_anonymously_without_secrets_or_paths()
    {
        using var anon = _f.CreateClient();   // ingen token
        var res = await anon.GetAsync("/api/v1/about");
        Assert.Equal(System.Net.HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadAsStringAsync();
        var v = System.Text.Json.JsonDocument.Parse(body).RootElement.GetProperty("version");
        var built = v.GetProperty("buildTimeUtc").GetString();
        Assert.Matches(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$", built);
        Assert.True(System.DateTimeOffset.Parse(built!) <= System.DateTimeOffset.UtcNow.AddMinutes(5), "byggtiden ligger inte i framtiden");
        Assert.False(string.IsNullOrWhiteSpace(v.GetProperty("environment").GetString()));
        Assert.Equal(2, v.EnumerateObject().Count());   // bara dessa två fält
        // Inget som liknar en sökväg (/home, C:\, ../), en nyckel eller en anslutningssträng.
        Assert.DoesNotMatch(@"(?i)(/home/|/src/|/tmp/|/root/|[a-z]:\\|\.\./|password|secret|signingkey|bearer|Host=)", v.GetRawText());
    }
}

/// <summary>Egna databaser per test: dygnsgränser, streak, dagliga gränser.</summary>
public class ScheduleAndStatsTests
{
    private static async Task Review(HttpClient http, long id, string answer, string mode = "type", long ms = 5000) =>
        (await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode, answer, elapsedMs = ms, hintUsed = false })).EnsureSuccessStatusCode();

    private static JsonElement Json(HttpResponseMessage r) => r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult();

    private static async Task SetLimits(HttpClient http, int newPerDay = 20, int maxReviews = 200) =>
        (await http.PutAsJsonAsync("/api/v1/settings", new { newPerDay, maxReviewsPerDay = maxReviews, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm" })).EnsureSuccessStatusCode();

    [Fact]
    public async Task Daily_new_limit_is_enforced_and_resets_at_local_midnight()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 30));
        var http = (await f.RegisterAsync()).Http;
        await SetLimits(http, newPerDay: 3);

        var cards = Json(await http.GetAsync("/api/v1/session?mode=type&size=10")).GetProperty("cards");
        Assert.Equal(3, cards.GetArrayLength());
        foreach (var c in cards.EnumerateArray()) await Review(http, c.GetProperty("clozeId").GetInt64(), c.GetProperty("answer").GetString()!);

        var after = Json(await http.GetAsync("/api/v1/session?mode=type&size=10"));
        Assert.Equal(0, after.GetProperty("cards").GetArrayLength());
        Assert.Equal(0, after.GetProperty("today").GetProperty("newRemaining").GetInt32());

        // 21:00 lokal tid söndag -> 00:30 måndag lokal tid (23:30 UTC) = ny dag.
        f.Clock.Now = new DateTimeOffset(2026, 11, 29, 23, 30, 0, TimeSpan.Zero);
        var next = Json(await http.GetAsync("/api/v1/session?mode=type&size=10"));
        Assert.Equal(3, next.GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task Due_cards_come_before_new_ones_most_overdue_first()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 10));
        var http = (await f.RegisterAsync()).Http;

        var first = Json(await http.GetAsync("/api/v1/session?mode=type&size=2")).GetProperty("cards");
        var idA = first[0].GetProperty("clozeId").GetInt64();
        var idB = first[1].GetProperty("clozeId").GetInt64();
        await Review(http, idA, "fel");               // Again -> imorgon
        f.Clock.Advance(TimeSpan.FromHours(2));
        await Review(http, idB, "fel");               // Again -> imorgon + 2 h

        f.Clock.Advance(TimeSpan.FromDays(3));
        var cards = Json(await http.GetAsync("/api/v1/session?mode=type&size=5")).GetProperty("cards");
        Assert.Equal(idA, cards[0].GetProperty("clozeId").GetInt64());
        Assert.Equal(idB, cards[1].GetProperty("clozeId").GetInt64());
        Assert.False(cards[0].GetProperty("isNew").GetBoolean());
        Assert.True(cards[2].GetProperty("isNew").GetBoolean());
        Assert.Equal(1, cards[0].GetProperty("seenCount").GetInt32());
    }

    [Fact]
    public async Task Max_reviews_per_day_limits_due_cards()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 10));
        var http = (await f.RegisterAsync()).Http;
        await SetLimits(http, maxReviews: 2);

        var cards = Json(await http.GetAsync("/api/v1/session?mode=type&size=6")).GetProperty("cards");
        foreach (var c in cards.EnumerateArray()) await Review(http, c.GetProperty("clozeId").GetInt64(), "fel");
        f.Clock.Advance(TimeSpan.FromDays(2));

        var next = Json(await http.GetAsync("/api/v1/session?mode=type&size=10"));
        Assert.Equal(2, next.GetProperty("today").GetProperty("dueRemaining").GetInt32());
        Assert.Equal(2, next.GetProperty("cards").EnumerateArray().Count(c => !c.GetProperty("isNew").GetBoolean()));
    }

    [Fact]
    public async Task Stats_streak_per_day_and_retention()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 40));
        var http = (await f.RegisterAsync()).Http;

        // Dag 1..3 i rad (varje dag några repetitioner), hoppa över en dag, sedan idag.
        async Task Play(int n, bool correct)
        {
            var cards = Json(await http.GetAsync($"/api/v1/session?mode=type&size={n}")).GetProperty("cards");
            foreach (var c in cards.EnumerateArray())
                await Review(http, c.GetProperty("clozeId").GetInt64(), correct ? c.GetProperty("answer").GetString()! : "fel");
        }

        f.Clock.Now = new DateTimeOffset(2026, 11, 25, 12, 0, 0, TimeSpan.Zero);
        await Play(3, true);
        f.Clock.Now = f.Clock.Now.AddDays(1);
        await Play(3, true);
        f.Clock.Now = f.Clock.Now.AddDays(1);
        await Play(3, true);
        // 28 nov hoppas över
        f.Clock.Now = new DateTimeOffset(2026, 11, 29, 12, 0, 0, TimeSpan.Zero);

        var noStreakToday = Json(await http.GetAsync("/api/v1/stats"));
        Assert.Equal(0, noStreakToday.GetProperty("streak").GetInt32());   // 28:e saknas, och idag har inte spelats

        await Play(2, true);
        var s = Json(await http.GetAsync("/api/v1/stats"));
        Assert.Equal(1, s.GetProperty("streak").GetInt32());
        var perDay = s.GetProperty("perDay");
        Assert.Equal(30, perDay.GetArrayLength());
        Assert.Equal("2026-11-29", perDay[29].GetProperty("date").GetString());
        Assert.Equal("2026-10-31", perDay[0].GetProperty("date").GetString());
        Assert.Equal(2, perDay[29].GetProperty("count").GetInt32());
        Assert.Equal(0, perDay[28].GetProperty("count").GetInt32());
        Assert.Equal(3, perDay[25].GetProperty("count").GetInt32());
        Assert.Equal(2, s.GetProperty("today").GetProperty("reviewed").GetInt32());
        Assert.Equal(90, s.GetProperty("targetRetentionPct").GetInt32());
    }

    [Fact]
    public async Task Streak_counts_through_yesterday_when_today_is_not_played_yet()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 10));
        var http = (await f.RegisterAsync()).Http;

        f.Clock.Now = new DateTimeOffset(2026, 11, 27, 12, 0, 0, TimeSpan.Zero);
        var c1 = Json(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        await Review(http, c1.GetProperty("clozeId").GetInt64(), "x");
        f.Clock.Now = new DateTimeOffset(2026, 11, 28, 12, 0, 0, TimeSpan.Zero);
        var c2 = Json(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        await Review(http, c2.GetProperty("clozeId").GetInt64(), "x");

        f.Clock.Now = new DateTimeOffset(2026, 11, 29, 8, 0, 0, TimeSpan.Zero);
        Assert.Equal(2, Json(await http.GetAsync("/api/v1/stats")).GetProperty("streak").GetInt32());
    }

    [Fact]
    public async Task Retention_is_null_without_reviews_then_share_of_non_again_on_seen_cards()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 6));
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(JsonValueKind.Null, Json(await http.GetAsync("/api/v1/stats")).GetProperty("retentionPct").ValueKind);

        var cards = Json(await http.GetAsync("/api/v1/session?mode=type&size=4")).GetProperty("cards");
        var ids = cards.EnumerateArray().Select(c => (id: c.GetProperty("clozeId").GetInt64(), ans: c.GetProperty("answer").GetString()!)).ToList();
        foreach (var (id, _) in ids) await Review(http, id, "fel");   // alla Again, men nya kort räknas inte
        Assert.Equal(JsonValueKind.Null, Json(await http.GetAsync("/api/v1/stats")).GetProperty("retentionPct").ValueKind);

        f.Clock.Advance(TimeSpan.FromDays(2));
        await Review(http, ids[0].id, ids[0].ans);
        await Review(http, ids[1].id, ids[1].ans);
        await Review(http, ids[2].id, ids[2].ans);
        await Review(http, ids[3].id, "fel");
        Assert.Equal(75, Json(await http.GetAsync("/api/v1/stats")).GetProperty("retentionPct").GetInt32());
    }

    [Fact]
    public async Task Stats_report_learned_lemmas_and_hardest()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        f.Init(db =>
        {
            Seed.Clozes(db, 6);
            var now = f.Clock.Now.UtcDateTime;
            // Två inlärda kort (stabilitet ≥ 60 dagar = 100 % mastered), ett omoget; olika svårighet för "svårast".
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 1, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-5), Reps = 5 });
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 2, State = CardState.Review, Stability = 70, Difficulty = 9, Due = now.AddDays(20), LastReview = now.AddDays(-5), Reps = 4 });
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 3, State = CardState.Review, Stability = 3, Difficulty = 8, Due = now.AddDays(1), LastReview = now.AddDays(-2), Reps = 3 });
        });
        var s = Json(await user.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(2, s.GetProperty("learnedLemmas").GetInt32());
        var hardest = s.GetProperty("hardest").EnumerateArray().Select(h => h.GetString()).ToList();
        Assert.Equal("lemma2", hardest[0]);
        Assert.Equal("lemma3", hardest[1]);
        Assert.Equal(3, hardest.Count);
    }

    [Fact]
    public async Task Tomorrow_counts_cards_that_come_due_by_the_end_of_tomorrow()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        f.Init(db =>
        {
            Seed.Clozes(db, 10);
            var now = f.Clock.Now.UtcDateTime;
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 1, State = CardState.Review, Stability = 5, Difficulty = 5, Due = now.AddHours(-2), LastReview = now.AddDays(-5), Reps = 2 });   // försenad
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 2, State = CardState.Review, Stability = 5, Difficulty = 5, Due = now.AddHours(12), LastReview = now.AddDays(-5), Reps = 2 });   // imorgon
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 3, State = CardState.Review, Stability = 5, Difficulty = 5, Due = now.AddDays(3), LastReview = now.AddDays(-5), Reps = 2 });    // senare
        });
        var s = Json(await user.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(2, s.GetProperty("tomorrow").GetProperty("due").GetInt32());
        Assert.Equal(7, s.GetProperty("tomorrow").GetProperty("new").GetInt32());
    }
}
