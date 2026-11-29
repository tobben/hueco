using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Mastery (% mastered), poäng och rundinställningar.</summary>
public class LearningFeatureTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    private static async Task<JsonElement> Review(HttpClient http, long id, string answer, string mode = "type", long ms = 5000, bool hint = false) =>
        J(await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode, answer, elapsedMs = ms, hintUsed = hint }));

    private static async Task PutSettings(HttpClient http, int roundSize = 10, int maxPerRound = 50, int newPerDay = 20, int maxPerDay = 200) =>
        (await http.PutAsJsonAsync("/api/v1/settings", new { newPerDay, maxReviewsPerDay = maxPerDay, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm", roundSize, maxReviewsPerRound = maxPerRound })).EnsureSuccessStatusCode();

    // ---------- rundinställningar ----------

    [Fact]
    public async Task Round_size_comes_from_settings_when_the_request_does_not_say_and_the_request_wins_when_it_does()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 40));
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(10, J(await http.GetAsync("/api/v1/session?mode=type")).GetProperty("cards").GetArrayLength());   // standard

        await PutSettings(http, roundSize: 25, newPerDay: 50);
        Assert.Equal(25, J(await http.GetAsync("/api/v1/session?mode=type")).GetProperty("cards").GetArrayLength());
        Assert.Equal(7, J(await http.GetAsync("/api/v1/session?mode=type&size=7")).GetProperty("cards").GetArrayLength());
        Assert.Equal(25, J(await http.GetAsync("/api/v1/settings")).GetProperty("roundSize").GetInt32());
    }

    [Theory]
    [InlineData(4)]
    [InlineData(51)]
    public async Task Round_size_outside_5_to_50_is_rejected(int size)
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        var r = await http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "x", timeZone = "Europe/Stockholm", roundSize = size, maxReviewsPerRound = 50 });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task Max_reviews_per_round_limits_due_cards_and_zero_means_only_new_sentences()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 40));
        var http = (await f.RegisterAsync()).Http;
        foreach (var c in J(await http.GetAsync("/api/v1/session?mode=type&size=8")).GetProperty("cards").EnumerateArray())
            await Review(http, c.GetProperty("clozeId").GetInt64(), "fel");
        f.Clock.Advance(TimeSpan.FromDays(3));                    // alla 8 är nu förfallna

        await PutSettings(http, roundSize: 10, maxPerRound: 3);
        var limited = J(await http.GetAsync("/api/v1/session?mode=type")).GetProperty("cards").EnumerateArray().ToList();
        Assert.Equal(3, limited.Count(c => !c.GetProperty("isNew").GetBoolean()));
        Assert.Equal(7, limited.Count(c => c.GetProperty("isNew").GetBoolean()));      // resten fylls med nya

        await PutSettings(http, roundSize: 10, maxPerRound: 0);
        var onlyNew = J(await http.GetAsync("/api/v1/session?mode=type")).GetProperty("cards").EnumerateArray().ToList();
        Assert.Equal(10, onlyNew.Count);
        Assert.All(onlyNew, c => Assert.True(c.GetProperty("isNew").GetBoolean()));
        // "att repetera" i dagens räkning påverkas inte av rundgränsen.
        Assert.Equal(8, J(await http.GetAsync("/api/v1/session?mode=type")).GetProperty("today").GetProperty("dueRemaining").GetInt32());
    }

    // ---------- mastery ----------

    [Fact]
    public async Task Mastery_is_zero_for_new_cards_and_rises_with_correct_answers()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;

        var card = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        Assert.Equal(0, card.GetProperty("masteryPct").GetInt32());
        var id = card.GetProperty("clozeId").GetInt64();

        var seen = new List<int>();
        for (var i = 0; i < 9; i++)
        {
            var r = await Review(http, id, card.GetProperty("answer").GetString()!);
            seen.Add(r.GetProperty("masteryPct").GetInt32());
            f.Clock.Advance(TimeSpan.FromDays(r.GetProperty("intervalDays").GetInt32()));   // vänta tills kortet förfaller
        }
        Assert.Equal(25, seen[0]);
        Assert.Equal(100, seen[^1]);
        Assert.Equal(seen.OrderBy(x => x), seen);

        // Och kortet visas i en senare runda med sin nivå.
        var later = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards").EnumerateArray()
            .FirstOrDefault(c => c.GetProperty("clozeId").GetInt64() == id);
        if (later.ValueKind != JsonValueKind.Undefined) Assert.Equal(100, later.GetProperty("masteryPct").GetInt32());
    }

    [Fact]
    public async Task A_wrong_first_answer_leaves_mastery_at_zero_and_known_gives_one_hundred()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=type&size=2")).GetProperty("cards");

        Assert.Equal(0, (await Review(http, cards[0].GetProperty("clozeId").GetInt64(), "fel")).GetProperty("masteryPct").GetInt32());
        var known = J(await http.PostAsync($"/api/v1/cards/{cards[1].GetProperty("clozeId").GetInt64()}/known", null));
        Assert.Equal(100, known.GetProperty("masteryPct").GetInt32());
    }

    // ---------- poäng ----------

    [Fact]
    public async Task Points_follow_the_published_formula_and_are_stored_and_summed()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 10));
        var u = await f.RegisterAsync();
        var http = u.Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=type&size=6")).GetProperty("cards").EnumerateArray().ToList();
        string Ans(int i) => cards[i].GetProperty("answer").GetString()!;
        long Id(int i) => cards[i].GetProperty("clozeId").GetInt64();

        var typed = await Review(http, Id(0), Ans(0), "type");                         // nytt kort, rätt, skriv: 8 × (25/25)
        var choice = await Review(http, Id(1), Ans(1), "choice");                       // flerval: 4
        var hint = await Review(http, Id(2), Ans(2), "type", hint: true);               // ledtråd halverar: 4
        var wrong = await Review(http, Id(3), "fel", "type");                           // fel: 0
        var shown = J(await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = Id(4), mode = "type", answer = (string?)null, elapsedMs = 1000 }));   // visa svaret: 0

        Assert.Equal(8, typed.GetProperty("points").GetInt32());
        Assert.Equal(4, choice.GetProperty("points").GetInt32());
        Assert.Equal(4, hint.GetProperty("points").GetInt32());
        Assert.Equal(0, wrong.GetProperty("points").GetInt32());
        Assert.Equal(0, shown.GetProperty("points").GetInt32());

        Assert.Equal(16, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Where(l => l.UserId == u.Id).Sum(l => l.Points)));
        var points = J(await http.GetAsync("/api/v1/stats")).GetProperty("points");
        Assert.Equal(16, points.GetProperty("today").GetInt32());
        Assert.Equal(16, points.GetProperty("week").GetInt32());
        Assert.Equal(16, points.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Points_grow_with_mastery_and_an_early_review_gets_half()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 2));
        var http = (await f.RegisterAsync()).Http;
        var card = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = card.GetProperty("clozeId").GetInt64();
        var ans = card.GetProperty("answer").GetString()!;

        var first = await Review(http, id, ans);                                        // 25 %: 8
        Assert.Equal(8, first.GetProperty("points").GetInt32());

        // Vänta tills kortet förfaller: full poäng på nästa nivå.
        f.Clock.Advance(TimeSpan.FromDays(first.GetProperty("intervalDays").GetInt32()));
        var second = await Review(http, id, ans);
        var level = second.GetProperty("masteryPct").GetInt32();
        Assert.Equal(8 * Math.Max(1, level / 25), second.GetProperty("points").GetInt32());

        // Repetera direkt igen, långt före förfallodagen: halva poängen.
        var early = await Review(http, id, ans);
        var earlyLevel = early.GetProperty("masteryPct").GetInt32();
        Assert.Equal(Math.Max(1, 8 * Math.Max(1, earlyLevel / 25) / 2), early.GetProperty("points").GetInt32());
    }

    [Fact]
    public async Task Points_are_per_user_and_replaying_a_request_does_not_score_twice()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 5));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        var card = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var body = new { clozeId = card.GetProperty("clozeId").GetInt64(), mode = "type", answer = card.GetProperty("answer").GetString(), elapsedMs = 5000, clientId = "p-1" };

        var first = J(await a.Http.PostAsJsonAsync("/api/v1/reviews", body));
        var replay = J(await a.Http.PostAsJsonAsync("/api/v1/reviews", body));
        Assert.Equal(first.GetProperty("points").GetInt32(), replay.GetProperty("points").GetInt32());   // samma svar

        Assert.Equal(8, J(await a.Http.GetAsync("/api/v1/stats")).GetProperty("points").GetProperty("total").GetInt32());
        Assert.Equal(0, J(await b.Http.GetAsync("/api/v1/stats")).GetProperty("points").GetProperty("total").GetInt32());
    }

    // ---------- samlingar ----------

    [Fact]
    public async Task Collections_report_how_many_sentences_are_learned()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        f.Init(db =>
        {
            Seed.Clozes(db, 6);
            var now = f.Clock.Now.UtcDateTime;
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 1, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(60), LastReview = now, Reps = 6 });    // inlärd
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 2, State = CardState.Review, Stability = 60, Difficulty = 4, Due = now.AddDays(60), LastReview = now, Reps = 6 });    // gränsen: inlärd
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 3, State = CardState.Review, Stability = 59, Difficulty = 4, Due = now.AddDays(30), LastReview = now, Reps = 5 });    // inte än
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 4, State = CardState.Learning, Stability = 0.4, Difficulty = 6, Due = now.AddDays(1), LastReview = now, Reps = 1 }); // sedd
        });

        var col = J(await user.Http.GetAsync("/api/v1/collections"))[0];
        Assert.Equal(6, col.GetProperty("total").GetInt32());
        Assert.Equal(4, col.GetProperty("seen").GetInt32());
        Assert.Equal(2, col.GetProperty("learned").GetInt32());
        Assert.Equal(2, J(await user.Http.GetAsync("/api/v1/stats")).GetProperty("learnedLemmas").GetInt32());
    }
}
