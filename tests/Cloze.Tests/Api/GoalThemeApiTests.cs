using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Mål och plan (ADR 0024): <c>goalTheme</c> och <c>dailyMinutes</c> i settings-API:t, och att Dagens runda följer temat milt.</summary>
public class GoalThemeApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    private static Dictionary<string, object?> Body(string? theme = null, int? minutes = null)
    {
        var b = new Dictionary<string, object?> { ["newPerDay"] = 20, ["maxReviewsPerDay"] = 200, ["targetRetention"] = 0.9, ["preferredVoice"] = "es-ES-ElviraNeural", ["timeZone"] = "Europe/Stockholm" };
        if (theme is not null) b["goalTheme"] = theme;
        if (minutes is not null) b["dailyMinutes"] = minutes;
        return b;
    }

    private static void Add(ClozeDb db, long id, string collection, int rank)
    {
        var lemma = "lemma" + id;
        db.Sentences.Add(new Sentence { Id = 7000 + id, Text = "Ella " + lemma + " rápido.", Translation = "She did it.", TranslationId = 9000 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
        db.Words.Add(new Word { Id = (int)id, Lemma = lemma, Form = lemma, FrequencyRank = rank, PartOfSpeech = "VERB" });
        db.Clozes.Add(new Cloze.Data.Cloze { Id = id, SentenceId = 7000 + id, WordId = (int)id, TokenIndex = 1, CharStart = 5, CharLength = lemma.Length, Answer = lemma, Distractors = ["uno", "dos", "tres"], Collection = collection, Rank = rank });
    }

    [Fact]
    public async Task Theme_and_minutes_default_to_null_are_saved_cleared_and_validated()
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        var s = J(await http.GetAsync("/api/v1/settings"));
        Assert.Equal(JsonValueKind.Null, s.GetProperty("goalTheme").ValueKind);
        Assert.Equal(JsonValueKind.Null, s.GetProperty("dailyMinutes").ValueKind);

        var b = Body("resa", 10);
        b["roundSize"] = 12;
        var saved = J(await http.PutAsJsonAsync("/api/v1/settings", b));
        Assert.Equal("resa", saved.GetProperty("goalTheme").GetString());
        Assert.Equal(10, saved.GetProperty("dailyMinutes").GetInt32());
        Assert.Equal(12, J(await http.GetAsync("/api/v1/settings")).GetProperty("roundSize").GetInt32());

        // En äldre klient (utan fälten) lämnar dem oförändrade.
        var old = J(await http.PutAsJsonAsync("/api/v1/settings", Body()));
        Assert.Equal("resa", old.GetProperty("goalTheme").GetString());
        Assert.Equal(10, old.GetProperty("dailyMinutes").GetInt32());

        Assert.Equal(HttpStatusCode.BadRequest, (await http.PutAsJsonAsync("/api/v1/settings", Body("annat"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PutAsJsonAsync("/api/v1/settings", Body(minutes: 7))).StatusCode);
        Assert.Equal("resa", J(await http.GetAsync("/api/v1/settings")).GetProperty("goalTheme").GetString());

        var cleared = J(await http.PutAsJsonAsync("/api/v1/settings", Body("", 0)));
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("goalTheme").ValueKind);
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("dailyMinutes").ValueKind);
    }

    [Fact]
    public async Task Theme_is_per_user()
    {
        using var f = new ApiFactory();
        var a = (await f.RegisterAsync("a@example.com")).Http;
        var b = (await f.RegisterAsync("b@example.com")).Http;
        J(await a.PutAsJsonAsync("/api/v1/settings", Body("jobb", 20)));
        var other = J(await b.GetAsync("/api/v1/settings"));
        Assert.Equal(JsonValueKind.Null, other.GetProperty("goalTheme").ValueKind);
        Assert.Equal(JsonValueKind.Null, other.GetProperty("dailyMinutes").ValueKind);
    }

    [Fact]
    public async Task Todays_round_lifts_the_theme_band_but_keeps_the_size_and_without_a_theme_nothing_changes()
    {
        using var f = new ApiFactory();
        f.Init(db => { Add(db, 1, "top-1000", 5); Add(db, 2, "top-1000", 6); Add(db, 3, "top-1000", 7); Add(db, 10, "top-2000", 1500); });
        var http = (await f.RegisterAsync()).Http;

        long[] Ids(JsonElement s) => s.GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64()).ToArray();
        var plain = Ids(J(await http.GetAsync("/api/v1/session?mode=choice&smart=true&size=2")));
        Assert.Equal([1L, 2L], plain);

        J(await http.PutAsJsonAsync("/api/v1/settings", Body("jobb")));
        var work = Ids(J(await http.GetAsync("/api/v1/session?mode=choice&smart=true&size=2")));
        Assert.Equal([1L, 10L], work);

        J(await http.PutAsJsonAsync("/api/v1/settings", Body("skoj")));
        Assert.Equal(plain, Ids(J(await http.GetAsync("/api/v1/session?mode=choice&smart=true&size=2"))));
    }
}
