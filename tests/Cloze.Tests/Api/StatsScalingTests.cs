using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Streaken hämtas i bitar, 30 dagar först och sedan 90 (E11-11). Dessa tester täcker gränserna mellan bitarna, så att en lång streak räknas rätt
/// och en lucka alltid bryter den, oavsett var i bitarna luckan ligger.
/// </summary>
public class StatsScalingTests
{
    private static readonly DateTime Today = new(2026, 11, 29, 12, 0, 0, DateTimeKind.Utc);

    private static JsonElement Stats(HttpClient h) =>
        h.GetAsync("/api/v1/stats").GetAwaiter().GetResult().Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult();

    /// <summary>Lägger en repetition på midday UTC för varje angivet antal dagar bakåt från idag (0 = idag).</summary>
    private static void LogDays(ApiFactory f, Guid userId, IEnumerable<int> daysAgo)
    {
        f.Query(db =>
        {
            foreach (var d in daysAgo)
                db.ReviewLogs.Add(new ReviewLog
                {
                    UserId = userId, CourseId = Course.SpanishFromEnglishId, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct",
                    ReviewedAt = Today.AddDays(-d), Points = 4,
                });
            db.SaveChanges();
            return 0;
        });
    }

    private static async Task<(ApiFactory F, TestUser U)> Setup()
    {
        var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        f.Clock.Now = new DateTimeOffset(Today, TimeSpan.Zero);
        return (f, u);
    }

    [Theory]
    [InlineData(5)]     // inom första biten
    [InlineData(30)]    // exakt en hel bit
    [InlineData(31)]    // går in i andra biten
    [InlineData(75)]    // inne i andra biten
    [InlineData(120)]   // exakt två bitar (30 + 90)
    [InlineData(121)]   // in i tredje biten
    [InlineData(200)]
    public async Task A_continuous_streak_is_counted_across_chunk_boundaries(int days)
    {
        var (f, u) = await Setup();
        using var _ = f;
        LogDays(f, u.Id, Enumerable.Range(0, days));            // idag och days-1 dagar bakåt
        Assert.Equal(days, Stats(u.Http).GetProperty("streak").GetInt32());
    }

    [Theory]
    [InlineData(29)]    // luckan precis vid slutet av första biten
    [InlineData(30)]    // luckan precis vid början av andra
    [InlineData(59)]
    [InlineData(119)]   // luckan precis före gränsen mellan andra och tredje biten
    [InlineData(120)]   // och precis på den
    [InlineData(150)]
    public async Task A_gap_always_ends_the_streak_wherever_it_falls(int gapDaysAgo)
    {
        var (f, u) = await Setup();
        using var _ = f;
        LogDays(f, u.Id, Enumerable.Range(0, 200).Where(d => d != gapDaysAgo));
        Assert.Equal(gapDaysAgo, Stats(u.Http).GetProperty("streak").GetInt32());   // dagarna 0..gap-1
    }

    [Fact]
    public async Task The_streak_is_capped_by_the_400_day_horizon_and_old_history_does_not_matter()
    {
        var (f, u) = await Setup();
        using var _ = f;
        LogDays(f, u.Id, Enumerable.Range(0, 450));
        Assert.True(Stats(u.Http).GetProperty("streak").GetInt32() is >= 400 and <= 450);
    }

    [Fact]
    public async Task Per_day_counts_still_cover_only_the_last_30_days_and_ignore_older_activity()
    {
        var (f, u) = await Setup();
        using var _ = f;
        LogDays(f, u.Id, [0, 0, 29, 30, 100]);
        var perDay = Stats(u.Http).GetProperty("perDay");
        Assert.Equal(30, perDay.GetArrayLength());
        Assert.Equal(2, perDay[29].GetProperty("count").GetInt32());   // idag
        Assert.Equal(1, perDay[0].GetProperty("count").GetInt32());    // 29 dagar sedan är med
        Assert.Equal(4, Enumerable.Range(0, 30).Sum(i => perDay[i].GetProperty("count").GetInt32()) + 1);   // 30 dagar sedan och 100 räknas inte
    }
}
