using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>Framstegsserien och produktmätningen (ADR 0027) mot riktig Postgres: migreringen, nyckeln, täckningens villkorliga summa och datumgrupperingen.</summary>
public class ProgressPostgresTests
{
    [SkippableFact]
    public async Task The_snapshot_series_and_the_owner_metrics_translate_and_run_on_postgres()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db =>
        {
            Cloze.Tests.Api.Seed.Clozes(db, 3);
            foreach (var (id, rank, count) in new[] { (1, 1, 600L), (2, 2, 300L), (3, 3, 100L) })
            {
                var w = db.Words.Local.First(x => x.Id == id);
                w.FrequencyRank = rank; w.FrequencyCount = count;
                db.LemmaFrequencies.Add(new LemmaFrequency { Lemma = w.Lemma, Rank = rank, Count = count });
            }
        });
        var (http, a) = await f.RegisterAsync("a@example.se");
        var (_, b) = await f.RegisterAsync("b@example.se");
        var now = DateTime.UtcNow;
        f.Seed(db =>
        {
            db.Cards.Add(new Card { UserId = a.User.Id, ClozeId = 1, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-5), Reps = 5 });
            db.Cards.Add(new Card { UserId = a.User.Id, ClozeId = 2, State = CardState.Review, Stability = 10, Difficulty = 4, Due = now.AddDays(3), LastReview = now.AddDays(-5), Reps = 5 });
            db.ReviewLogs.Add(new ReviewLog { UserId = a.User.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = now.AddMinutes(-5), ElapsedMs = 60_000, ClientId = "x1" });
            db.ReviewLogs.Add(new ReviewLog { UserId = b.User.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = now.AddDays(-3), ElapsedMs = 180_000, ClientId = "y1" });
        });

        var r = await http.GetAsync("/api/v1/stats/progress?days=30");
        r.EnsureSuccessStatusCode();
        var points = (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("points").EnumerateArray().ToList();
        var p = Assert.Single(points);
        Assert.Equal(1, p.GetProperty("knownLemmas").GetInt32());
        Assert.Equal(60.0, p.GetProperty("coveragePct").GetDouble());   // 600 av 1000
        Assert.Equal(1.0, p.GetProperty("studyMinutes").GetDouble());

        using var scope = f.Services.CreateScope();
        var m = await scope.ServiceProvider.GetRequiredService<ProductMetricsService>().GetAsync(default);
        Assert.Equal(2, m.TotalUsers);   // a och b; den gamla-data-användaren räknas inte
        Assert.Equal(2, m.Active.Day30);
        Assert.Equal(1, m.Active.Day1);
        Assert.Equal(4, m.StudyWeeks.Count);
        Assert.All(m.Cohorts, c => Assert.True(c.Size > 0));
    }
}
