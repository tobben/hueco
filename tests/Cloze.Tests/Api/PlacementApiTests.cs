using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

public class PlacementApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    /// <summary>Sex meningar per frekvensband (och några utanför testet), med kända svar "ord{rank}".</summary>
    private static void SeedBands(ClozeDb db, int perBand = 6, int firstId = 1)
    {
        var id = firstId;
        foreach (var (from, to) in Placement.Bands)
        {
            for (var i = 0; i < perBand; i++)
            {
                var rank = from + (to - from) * i / perBand;
                AddCloze(db, id++, rank);
            }
        }
        AddCloze(db, id++, 20_000);          // sällsyntare än testets sista band: ska aldrig dyka upp
    }

    private static void AddCloze(ClozeDb db, int id, int rank, int courseId = 1)
    {
        var answer = $"ord{rank}x{id}";
        var text = $"Yo quiero {answer} hoy.";
        db.Sentences.Add(new Sentence { Id = 7000 + id, CourseId = courseId, Text = text, Translation = $"I want {id} today.", AuthorEs = "a", AuthorEn = "b" });
        db.Words.Add(new Word { Id = 7000 + id, CourseId = courseId, Lemma = $"lemma{id}", Form = answer, FrequencyRank = rank, PartOfSpeech = "NOUN" });
        db.Clozes.Add(new Cloze.Data.Cloze { Id = id, SentenceId = 7000 + id, WordId = 7000 + id, CharStart = 10, CharLength = answer.Length, Answer = answer, Distractors = [$"x{id}a", $"x{id}b", $"x{id}c"], Collection = "t", Rank = rank });
    }

    private static string AnswerOf(ApiFactory f, long id) => f.Query(db => db.Clozes.Single(c => c.Id == id).Answer);

    private static async Task<(JsonElement Start, object[] Correct, object[] Wrong)> StartAsync(ApiFactory f, HttpClient http)
    {
        var start = J(await http.GetAsync("/api/v1/placement"));
        var items = start.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("clozeId").GetInt64()).ToList();
        var correct = items.Select(id => (object)new { clozeId = id, answer = AnswerOf(f, id) }).ToArray();
        var wrong = items.Select(id => (object)new { clozeId = id, answer = "något-fel" }).ToArray();
        return (start, correct, wrong);
    }

    [Fact]
    public async Task Start_gives_four_unseen_items_per_band_and_never_leaks_the_answers()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var http = (await f.RegisterAsync()).Http;

        var start = J(await http.GetAsync("/api/v1/placement"));
        var items = start.GetProperty("items").EnumerateArray().ToList();

        Assert.Equal(5 * Placement.ItemsPerBand, items.Count);
        for (var band = 0; band < 5; band++)
            Assert.Equal(Placement.ItemsPerBand, items.Count(i => i.GetProperty("band").GetInt32() == band));
        Assert.Equal(5, start.GetProperty("bands").GetArrayLength());
        Assert.Equal(items.Select(i => i.GetProperty("band").GetInt32()).OrderBy(x => x), items.Select(i => i.GetProperty("band").GetInt32()));   // lätt först

        // Svaret får inte finnas i svaret till klienten: bara som ett av alternativen.
        var raw = start.GetRawText();
        Assert.DoesNotContain("\"answer\"", raw);
        foreach (var item in items)
        {
            var options = item.GetProperty("options").EnumerateArray().Select(o => o.GetString()).ToList();
            Assert.Equal(4, options.Count);
            Assert.Contains(AnswerOf(f, item.GetProperty("clozeId").GetInt64()), options);
            Assert.Equal("Yo quiero ", item.GetProperty("before").GetString());
        }
        // Inget utanför testets band (rang 20 000).
        Assert.DoesNotContain(items, i => AnswerOf(f, i.GetProperty("clozeId").GetInt64()).StartsWith("ord20000"));
    }

    [Fact]
    public async Task Sentences_the_user_has_already_practised_are_not_used_in_the_test()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db, perBand: 4));
        var user = await f.RegisterAsync();
        // Öva på alla meningar i band 1 (rang 1–500).
        var band0 = f.Query(db => db.Clozes.Where(c => c.Rank <= 500).Select(c => c.Id).ToList());
        foreach (var id in band0) (await user.Http.PostAsync($"/api/v1/cards/{id}/known", null)).EnsureSuccessStatusCode();

        var items = J(await user.Http.GetAsync("/api/v1/placement")).GetProperty("items").EnumerateArray().ToList();
        Assert.DoesNotContain(items, i => band0.Contains(i.GetProperty("clozeId").GetInt64()));
        Assert.Equal(4 * 4, items.Count);       // band 1 saknar osedda meningar
    }

    [Fact]
    public async Task Perfect_answers_give_the_maximum_estimate_and_start_after_the_last_band()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var http = (await f.RegisterAsync()).Http;
        var (_, correct, _) = await StartAsync(f, http);

        var r = J(await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = correct }));
        Assert.Equal(12000, r.GetProperty("estimatedVocabulary").GetInt32());
        Assert.Equal("C2", r.GetProperty("cefr").GetString());
        Assert.False(r.GetProperty("partial").GetBoolean());
        Assert.Equal(12001, r.GetProperty("suggestedStartRank").GetInt32());
        Assert.Equal(20, r.GetProperty("correct").GetInt32());
        Assert.All(r.GetProperty("bands").EnumerateArray(), b => Assert.Equal(1.0, b.GetProperty("knownShare").GetDouble()));
    }

    [Fact]
    public async Task All_wrong_answers_and_dont_know_give_zero_and_start_from_the_beginning()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var http = (await f.RegisterAsync()).Http;
        var (start, _, wrong) = await StartAsync(f, http);

        var r = J(await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = wrong }));
        Assert.Equal(0, r.GetProperty("estimatedVocabulary").GetInt32());
        Assert.Equal("A1", r.GetProperty("cefr").GetString());
        Assert.Equal(0, r.GetProperty("suggestedStartRank").GetInt32());

        // "Vet inte" (tomt svar) räknas som fel, inte som ett fel i anropet.
        var ids = start.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("clozeId").GetInt64()).ToList();
        var dontKnow = J(await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = ids.Select(id => new { clozeId = id, answer = (string?)null }) }));
        Assert.Equal(0, dontKnow.GetProperty("correct").GetInt32());
    }

    [Fact]
    public async Task A_learner_who_knows_the_common_words_but_not_the_rare_ones_gets_a_start_rank_in_the_middle()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var http = (await f.RegisterAsync()).Http;
        var start = J(await http.GetAsync("/api/v1/placement"));
        // Rätt på band 0–1, fel på 2–4.
        var answers = start.GetProperty("items").EnumerateArray().Select(i =>
        {
            var id = i.GetProperty("clozeId").GetInt64();
            var band = i.GetProperty("band").GetInt32();
            return new { clozeId = id, answer = band <= 1 ? AnswerOf(f, id) : "fel" };
        }).ToList();

        var r = J(await http.PostAsJsonAsync("/api/v1/placement/results", new { answers }));
        Assert.Equal(1500, r.GetProperty("estimatedVocabulary").GetInt32());     // 500 + 1000
        Assert.Equal("A2", r.GetProperty("cefr").GetString());
        Assert.Equal(Placement.Bands[2].From, r.GetProperty("suggestedStartRank").GetInt32());
    }

    [Fact]
    public async Task Grading_happens_on_the_server_so_a_client_cannot_claim_correctness()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var http = (await f.RegisterAsync()).Http;
        var items = J(await http.GetAsync("/api/v1/placement")).GetProperty("items").EnumerateArray().ToList();
        var body = new { answers = items.Select(i => new { clozeId = i.GetProperty("clozeId").GetInt64(), answer = "x", correct = true }) };   // "correct" ignoreras
        var r = J(await http.PostAsJsonAsync("/api/v1/placement/results", body));
        Assert.Equal(0, r.GetProperty("correct").GetInt32());
    }

    [Fact]
    public async Task Bad_submissions_are_rejected()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var http = (await f.RegisterAsync()).Http;
        var id = f.Query(db => db.Clozes.First(c => c.Rank <= 500).Id);
        var rare = f.Query(db => db.Clozes.First(c => c.Rank == 20000).Id);

        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = Array.Empty<object>() })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/placement/results", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = new[] { new { clozeId = id, answer = "a" }, new { clozeId = id, answer = "b" } } })).StatusCode);   // dubblett
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = new[] { new { clozeId = 999999L, answer = "a" } } })).StatusCode);                   // okänd
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = new[] { new { clozeId = (long)rare, answer = "a" } } })).StatusCode);             // utanför testets band
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/placement/results", new { answers = Enumerable.Range(0, 61).Select(i => new { clozeId = (long)(i + 1), answer = "a" }) })).StatusCode);   // för många
        Assert.Empty(J(await http.GetAsync("/api/v1/placement/results")).EnumerateArray());   // inget sparades
    }

    [Fact]
    public async Task Results_are_stored_newest_first_per_user_and_visible_in_me()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        var (_, wrongA, _) = (await StartAsync(f, a.Http)) is var s ? (s.Start, s.Wrong, s.Correct) : default;
        await a.Http.PostAsJsonAsync("/api/v1/placement/results", new { answers = wrongA });
        f.Clock.Advance(TimeSpan.FromDays(30));
        var (_, _, correctA) = (await StartAsync(f, a.Http)) is var s2 ? (s2.Start, s2.Wrong, s2.Correct) : default;
        await a.Http.PostAsJsonAsync("/api/v1/placement/results", new { answers = correctA });

        var list = J(await a.Http.GetAsync("/api/v1/placement/results")).EnumerateArray().ToList();
        Assert.Equal(2, list.Count);
        Assert.Equal(12000, list[0].GetProperty("estimatedVocabulary").GetInt32());   // nyast först
        Assert.Equal(0, list[1].GetProperty("estimatedVocabulary").GetInt32());

        Assert.Empty(J(await b.Http.GetAsync("/api/v1/placement/results")).EnumerateArray());   // B ser inget av A:s

        var course = J(await a.Http.GetAsync("/api/v1/me")).GetProperty("courses")[0];
        Assert.Equal(12000, course.GetProperty("estimatedVocabulary").GetInt32());
        Assert.Equal("C2", course.GetProperty("cefr").GetString());
        Assert.Equal(JsonValueKind.Null, J(await b.Http.GetAsync("/api/v1/me")).GetProperty("courses")[0].GetProperty("estimatedVocabulary").ValueKind);
    }

    // ---------- start-rank ----------

    [Fact]
    public async Task Start_rank_moves_where_new_cards_begin_in_the_session_and_in_the_counts()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 60));                 // rang 1–60
        var u = await f.RegisterAsync();

        var before = J(await u.Http.GetAsync("/api/v1/session?mode=type&size=5")).GetProperty("cards");
        Assert.Equal(1, before[0].GetProperty("frequencyRank").GetInt32() / 10);      // första kortet: rang 10 (ord1)

        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PutAsJsonAsync("/api/v1/courses/1/start-rank", new { startRank = 31 })).StatusCode);

        var after = J(await u.Http.GetAsync("/api/v1/session?mode=type&size=50"));
        var ranks = after.GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("frequencyRank").GetInt32()).ToList();
        Assert.All(ranks, r => Assert.True(r >= 310, $"rang {r} ligger före startrangen"));   // Word.FrequencyRank = Cloze.Rank × 10
        Assert.Equal(20, ranks.Count);                                                          // dagens gräns, men bara från rang 31 och uppåt

        // "Idag" och "imorgon" räknar bara kort från startrangen.
        var stats = J(await u.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(20, stats.GetProperty("today").GetProperty("newRemaining").GetInt32());
        Assert.Equal(20, stats.GetProperty("tomorrow").GetProperty("new").GetInt32());

        Assert.Equal(31, J(await u.Http.GetAsync("/api/v1/me")).GetProperty("courses")[0].GetProperty("startRank").GetInt32());
    }

    [Fact]
    public async Task Start_rank_beyond_the_library_leaves_no_new_cards_but_still_serves_due_ones()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 10));
        var http = (await f.RegisterAsync()).Http;
        var first = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = first.GetProperty("clozeId").GetInt64(), mode = "type", answer = "fel", elapsedMs = 1000 });
        await http.PutAsJsonAsync("/api/v1/courses/1/start-rank", new { startRank = 999 });
        f.Clock.Advance(TimeSpan.FromDays(3));

        var s = J(await http.GetAsync("/api/v1/session?mode=type&size=10")).GetProperty("cards").EnumerateArray().ToList();
        Assert.Single(s);                                       // bara det förfallna kortet
        Assert.False(s[0].GetProperty("isNew").GetBoolean());
    }

    [Fact]
    public async Task Start_rank_is_validated_per_user_and_course()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 5));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        Assert.Equal(HttpStatusCode.BadRequest, (await a.Http.PutAsJsonAsync("/api/v1/courses/1/start-rank", new { startRank = -1 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.Http.PutAsJsonAsync("/api/v1/courses/1/start-rank", new { startRank = 50_001 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.PutAsJsonAsync("/api/v1/courses/99/start-rank", new { startRank = 5 })).StatusCode);

        await a.Http.PutAsJsonAsync("/api/v1/courses/1/start-rank", new { startRank = 4 });
        Assert.Equal(0, J(await b.Http.GetAsync("/api/v1/me")).GetProperty("courses")[0].GetProperty("startRank").GetInt32());   // B oberörd
    }

    [Fact]
    public async Task Deleting_the_account_removes_placement_results_too()
    {
        using var f = new ApiFactory();
        f.Init(db => SeedBands(db));
        var u = await f.RegisterAsync();
        var (_, correct, _) = await StartAsync(f, u.Http);
        await u.Http.PostAsJsonAsync("/api/v1/placement/results", new { answers = correct });
        Assert.Equal(1, f.Query(db => db.PlacementResults.IgnoreQueryFilters().Count(p => p.UserId == u.Id)));

        var r = await u.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);
        Assert.Equal(0, f.Query(db => db.PlacementResults.IgnoreQueryFilters().Count(p => p.UserId == u.Id)));
    }
}
