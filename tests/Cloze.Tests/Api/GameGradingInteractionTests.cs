using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Samspelet mellan förlåtande rättning (ADR 0009) och spelkänslan (ADR 0010): ett stavfel ger 0 poäng men är en spelad dag (streak, dagsdiagram),
/// medan prestationer och nivå bygger på poäng: ett svar med poäng är "rätt". Saknad accent ger poäng i båda lägena (strikt ger bara betyget Hard), så den räknas som rätt för prestationer och nivå.
/// </summary>
public class GameGradingInteractionTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    private static async Task<(ApiFactory F, TestUser U)> Setup()
    {
        var f = new ApiFactory();
        f.Init(db =>
        {
            Seed.Clozes(db, 3);
            var c = db.Clozes.Find(1L)!;
            var s = db.Sentences.Find(c.SentenceId)!;
            s.Text = "Yo quiero canción, por favor.";
            c.Answer = "canción";
            c.CharStart = s.Text.IndexOf("canción", StringComparison.Ordinal);
            c.CharLength = "canción".Length;
        });
        return (f, await f.RegisterAsync());
    }

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string answer, string clientId) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer, elapsedMs = 6000, clientId });

    private static bool Earned(HttpClient h, string id) =>
        J(h.GetAsync("/api/v1/me/achievements").GetAwaiter().GetResult()).GetProperty("items").EnumerateArray()
            .Single(i => i.GetProperty("id").GetString() == id).GetProperty("earned").GetBoolean();

    [Fact]
    public async Task A_typo_gives_zero_points_but_counts_as_a_played_day_and_does_not_earn_a_correct_answer_achievement()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var r = J(await Answer(u.Http, 2, "ord2x", "t1"));                       // ett tecken fel
        Assert.Equal("almost", r.GetProperty("verdict").GetString());
        Assert.Equal(0, r.GetProperty("points").GetInt32());
        var s = J(await u.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(1, s.GetProperty("streak").GetInt32());                      // dagen räknas som spelad
        Assert.Equal(0, s.GetProperty("points").GetProperty("total").GetInt32());
        Assert.Equal(1, s.GetProperty("level").GetProperty("level").GetInt32());
        Assert.False(Earned(u.Http, "first-correct"));                            // kräver ett svar med poäng

        var ok = J(await Answer(u.Http, 3, "ord3", "t2"));
        Assert.True(ok.GetProperty("points").GetInt32() > 0);
        Assert.True(Earned(u.Http, "first-correct"));
    }

    [Fact]
    public async Task A_missing_accent_scores_and_earns_in_both_accent_modes_only_the_rating_differs()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var forgiving = J(await Answer(u.Http, 1, "cancion", "a1"));
        Assert.Equal("accent", forgiving.GetProperty("verdict").GetString());
        Assert.True(forgiving.GetProperty("points").GetInt32() > 0);
        Assert.True(Earned(u.Http, "first-correct"));

        var (f2, u2) = await Setup();
        using var _2 = f2;
        (await u2.Http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm", accents = "strict" })).EnsureSuccessStatusCode();
        var strict = J(await Answer(u2.Http, 1, "cancion", "a2"));
        // Strikt läge ändrar betyget (Hard) men inte poängen: en saknad accent ger poäng, så den är ett "rätt" för prestationer och nivå.
        Assert.Equal("accent", strict.GetProperty("verdict").GetString());
        Assert.Equal("hard", strict.GetProperty("rating").GetString());
        Assert.True(strict.GetProperty("points").GetInt32() > 0);
        Assert.Equal(1, J(await u2.Http.GetAsync("/api/v1/stats")).GetProperty("streak").GetInt32());
        Assert.True(Earned(u2.Http, "first-correct"));
    }
}
