using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Framsteg över tid (E14-03) och produktmätning för ägaren (E14-12), ADR 0027.</summary>
public class ProgressSnapshotTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static JsonElement Progress(HttpClient h, string query = "") => J(Blocking.Run(() => h.GetAsync("/api/v1/stats/progress" + query)));
    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string clientId) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = $"ord{id}", elapsedMs = 6000, clientId });

    private static readonly DateTime Now = new(2026, 11, 29, 20, 0, 0, DateTimeKind.Utc);

    private static void SeedCards(ClozeDb db, Guid userId)
    {
        // Inlärda: Review och stabilitet minst 60 dagar. Kort 3 är för svagt, kort 4 är nytt (Learning) trots hög stabilitet.
        db.Cards.Add(new Card { UserId = userId, ClozeId = 1, State = CardState.Review, Stability = 90, Difficulty = 4, Due = Now.AddDays(30), LastReview = Now.AddDays(-5), Reps = 5 });
        db.Cards.Add(new Card { UserId = userId, ClozeId = 2, State = CardState.Review, Stability = 60, Difficulty = 4, Due = Now.AddDays(30), LastReview = Now.AddDays(-5), Reps = 5 });
        db.Cards.Add(new Card { UserId = userId, ClozeId = 3, State = CardState.Review, Stability = 59.9, Difficulty = 4, Due = Now.AddDays(3), LastReview = Now.AddDays(-5), Reps = 5 });
        db.Cards.Add(new Card { UserId = userId, ClozeId = 4, State = CardState.Learning, Stability = 99, Difficulty = 4, Due = Now.AddDays(3), LastReview = Now.AddDays(-5), Reps = 1 });
    }

    // ---------- ögonblicksbilden ----------

    [Fact]
    public async Task A_new_account_has_an_empty_series_and_no_snapshot()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 6));
        var user = await f.RegisterAsync();

        Assert.Empty(Progress(user.Http).GetProperty("points").EnumerateArray());
        Assert.Equal(0, f.Query(db => db.ProgressSnapshots.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task The_first_answer_of_the_day_writes_a_snapshot_with_the_documented_definition_of_known_words()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 6));
        var user = await f.RegisterAsync();
        f.Init(db => SeedCards(db, user.Id));

        Assert.Equal(HttpStatusCode.OK, (await Answer(user.Http, 5, "a1")).StatusCode);

        var row = f.Query(db => db.ProgressSnapshots.IgnoreQueryFilters().Single());
        Assert.Equal(user.Id, row.UserId);
        Assert.Equal(new DateOnly(2026, 11, 29), row.Date);        // 21:00 i Stockholm, samma dag
        Assert.Equal(2, row.KnownLemmas);                          // kort 1 (90 d) och 2 (exakt 60 d); inte 59,9 d och inte Learning
        Assert.Equal(2, row.EstimatedVocab);                       // ingen placering: bara de inlärda
        Assert.Null(row.CoveragePct);                              // ingen frekvensdata i testdatabasen
        Assert.Null(row.RetentionPct);                             // inga repetitioner av redan sedda kort
        Assert.Equal(0.1, row.StudyMinutes);                       // 6 s
    }

    [Fact]
    public async Task The_snapshot_is_refreshed_at_most_every_half_hour_and_a_new_day_gets_a_new_row()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 6));
        var user = await f.RegisterAsync();
        f.Init(db => SeedCards(db, user.Id));

        await Answer(user.Http, 5, "a1");
        f.Init(db => db.Cards.Add(new Card { UserId = user.Id, ClozeId = 6, State = CardState.Review, Stability = 100, Difficulty = 4, Due = Now.AddDays(30), LastReview = Now, Reps = 4 }));

        f.Clock.Advance(TimeSpan.FromMinutes(10));
        await Answer(user.Http, 5, "a2");
        Assert.Equal(2, f.Query(db => db.ProgressSnapshots.IgnoreQueryFilters().Single().KnownLemmas));   // för tidigt: oförändrad

        f.Clock.Advance(TimeSpan.FromMinutes(25));
        await Answer(user.Http, 5, "a3");
        Assert.Equal(3, f.Query(db => db.ProgressSnapshots.IgnoreQueryFilters().Single().KnownLemmas));   // uppdaterad

        f.Clock.Advance(TimeSpan.FromDays(1));
        await Answer(user.Http, 5, "a4");
        var series = Progress(user.Http).GetProperty("points").EnumerateArray().ToList();
        Assert.Equal(["2026-11-29", "2026-11-30"], series.Select(p => p.GetProperty("date").GetString()).ToArray());
        Assert.Equal(3, series[1].GetProperty("knownLemmas").GetInt32());
    }

    [Fact]
    public async Task Opening_statistics_writes_todays_snapshot_for_an_account_that_has_cards_and_days_limits_the_series()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 6));
        var user = await f.RegisterAsync();
        f.Init(db => SeedCards(db, user.Id));
        f.Init(db => db.ProgressSnapshots.Add(new ProgressSnapshot { UserId = user.Id, Date = new DateOnly(2026, 8, 1), KnownLemmas = 1, EstimatedVocab = 1, UpdatedAt = Now.AddDays(-120) }));

        var all = Progress(user.Http, "?days=365").GetProperty("points").EnumerateArray().ToList();
        Assert.Equal(["2026-08-01", "2026-11-29"], all.Select(p => p.GetProperty("date").GetString()).ToArray());
        Assert.Equal(2, all[1].GetProperty("knownLemmas").GetInt32());

        var recent = Progress(user.Http, "?days=30").GetProperty("points").EnumerateArray().ToList();
        Assert.Single(recent);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Http.GetAsync("/api/v1/stats/progress?days=0")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Http.GetAsync("/api/v1/stats/progress?days=5000")).StatusCode);
    }

    [Fact]
    public async Task The_vocabulary_estimate_counts_the_skipped_head_and_coverage_comes_from_the_frequency_list()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Seed.Clozes(db, 6);
            // Ord 1-3 har rang 1-3 och 600/300/100 förekomster: tillsammans 1000.
            foreach (var (id, rank, count) in new[] { (1, 1, 600L), (2, 2, 300L), (3, 3, 100L) })
            {
                var w = db.Words.Local.First(x => x.Id == id);
                w.FrequencyRank = rank; w.FrequencyCount = count;
                db.LemmaFrequencies.Add(new LemmaFrequency { Lemma = w.Lemma, Rank = rank, Count = count });
            }
        });
        var user = await f.RegisterAsync();
        f.Init(db => SeedCards(db, user.Id));   // 1 och 2 inlärda

        var p = Progress(user.Http).GetProperty("points")[0];
        Assert.Equal(90.0, p.GetProperty("coveragePct").GetDouble());       // (600+300) av 1000
        Assert.Equal(2, p.GetProperty("estimatedVocab").GetInt32());

        // Placeringstestet kan ha låtit användaren hoppa över de 100 vanligaste orden: de räknas som kända, plus de inlärda utanför.
        Assert.Equal(100, ProgressService.Estimate(knownLemmas: 2, beyondHead: 0, headRank: 100));
        Assert.Equal(101, ProgressService.Estimate(knownLemmas: 3, beyondHead: 1, headRank: 100));
        Assert.Equal(3, ProgressService.Estimate(knownLemmas: 3, beyondHead: 3, headRank: 0));
        Assert.Equal(5, ProgressService.Estimate(knownLemmas: 5, beyondHead: 0, headRank: 2));   // aldrig färre än de inlärda
    }

    [Fact]
    public async Task Users_only_see_their_own_series_and_it_goes_with_the_account_and_into_the_export()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 6));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        f.Init(db => SeedCards(db, a.Id));
        f.Init(db => db.Cards.Add(new Card { UserId = b.Id, ClozeId = 6, State = CardState.Review, Stability = 80, Difficulty = 4, Due = Now.AddDays(30), LastReview = Now.AddDays(-5), Reps = 4 }));

        var pa = Progress(a.Http).GetProperty("points").EnumerateArray().ToList();
        var pb = Progress(b.Http).GetProperty("points").EnumerateArray().ToList();
        Assert.Equal(2, pa.Single().GetProperty("knownLemmas").GetInt32());
        Assert.Equal(1, pb.Single().GetProperty("knownLemmas").GetInt32());

        var exportA = J(await a.Http.GetAsync("/api/v1/me/export")).GetProperty("progress").EnumerateArray().ToList();
        Assert.Equal(2, exportA.Single().GetProperty("knownLemmas").GetInt32());
        Assert.Equal("2026-11-29", exportA.Single().GetProperty("date").GetString());

        var del = await a.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal([b.Id], f.Query(db => db.ProgressSnapshots.IgnoreQueryFilters().Select(s => s.UserId).ToList()));
    }

    // ---------- produktmätningen ----------

    private static User NewUser(string email, DateTime created) => new() { Id = Guid.NewGuid(), Email = email, DisplayName = "x", CreatedAt = created };
    private static ReviewLog Log(Guid user, DateTime at, long ms = 5000) => new() { UserId = user, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = at, ElapsedMs = ms };
    private static DateTime Noon(int month, int day) => new(2026, month, day, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task Metrics_are_closed_to_normal_users_and_anonymous_requests()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        var user = await f.RegisterAsync("vanlig@example.se");
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.GetAsync("/api/v1/admin/metrics")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/v1/admin/metrics")).StatusCode);
    }

    [Fact]
    public async Task Metrics_give_deterministic_active_users_cohort_retention_and_median_study_time_without_any_personal_data()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        f.Init(db => Seed.Clozes(db, 2));
        var admin = await f.RegisterAsync("admin@example.se", name: "Chefen");
        await f.VerifyEmailAsync("admin@example.se");
        var a = NewUser("hemlig.anna@example.se", Noon(11, 10));
        var b = NewUser("hemlig.bo@example.se", Noon(11, 10));
        var c = NewUser("hemlig.cecilia@example.se", Noon(11, 27));
        var d = NewUser("hemlig.david@example.se", Noon(11, 10));
        f.Init(db =>
        {
            db.Users.Where(u => u.Id == admin.Id).ExecuteUpdate(s => s.SetProperty(u => u.CreatedAt, Noon(1, 1)));   // utanför kohortfönstret
            db.Users.AddRange(a, b, c, d);
            db.ReviewLogs.AddRange(
                Log(a.Id, Noon(11, 11), 60_000), Log(a.Id, Noon(11, 17), 60_000), Log(a.Id, Noon(11, 29), 30_000),
                Log(b.Id, Noon(11, 11), 900_000),                     // en bortglömd flik: räknas som högst 2 minuter
                Log(c.Id, Noon(11, 28), 90_000),
                Log(User.LegacyId, Noon(11, 29), 600_000));           // gammal data räknas inte
        });

        var m = J(await admin.Http.GetAsync("/api/v1/admin/metrics"));

        Assert.Equal(5, m.GetProperty("totalUsers").GetInt32());      // chefen, a, b, c, d
        var active = m.GetProperty("active");
        Assert.Equal((1, 2, 3), (active.GetProperty("day1").GetInt32(), active.GetProperty("day7").GetInt32(), active.GetProperty("day30").GetInt32()));

        var ret = m.GetProperty("retention");
        Assert.Equal((4, 3, 75.0), (ret.GetProperty("d1").GetProperty("eligible").GetInt32(), ret.GetProperty("d1").GetProperty("returned").GetInt32(), ret.GetProperty("d1").GetProperty("pct").GetDouble()));
        Assert.Equal((3, 1, 33.3), (ret.GetProperty("d7").GetProperty("eligible").GetInt32(), ret.GetProperty("d7").GetProperty("returned").GetInt32(), ret.GetProperty("d7").GetProperty("pct").GetDouble()));
        Assert.Equal(0, ret.GetProperty("d30").GetProperty("eligible").GetInt32());
        Assert.Equal(JsonValueKind.Null, ret.GetProperty("d30").GetProperty("pct").ValueKind);

        var cohorts = m.GetProperty("cohorts").EnumerateArray().ToList();
        Assert.Equal(["2026-11-23", "2026-11-09"], cohorts.Select(x => x.GetProperty("weekStart").GetString()).ToArray());
        Assert.Equal((1, 100.0), (cohorts[0].GetProperty("size").GetInt32(), cohorts[0].GetProperty("d1").GetDouble()));
        Assert.Equal(JsonValueKind.Null, cohorts[0].GetProperty("d7").ValueKind);
        Assert.Equal((3, 66.7, 33.3), (cohorts[1].GetProperty("size").GetInt32(), cohorts[1].GetProperty("d1").GetDouble(), cohorts[1].GetProperty("d7").GetDouble()));

        var weeks = m.GetProperty("studyWeeks").EnumerateArray().Select(x => (x.GetProperty("weekStart").GetString(), x.GetProperty("activeUsers").GetInt32(), x.GetProperty("medianMinutes").GetDouble())).ToList();
        Assert.Equal([("2026-11-02", 0, 0.0), ("2026-11-09", 2, 1.5), ("2026-11-16", 1, 1.0), ("2026-11-23", 2, 1.0)], weeks);

        // Bara aggregat: varken e-post, namn eller id finns med.
        var raw = m.GetRawText();
        Assert.DoesNotContain("example.se", raw);
        Assert.DoesNotContain("Chefen", raw);
        Assert.DoesNotContain(a.Id.ToString(), raw);
    }

    [Fact]
    public void Median_and_retention_helpers_handle_empty_even_and_odd_inputs()
    {
        Assert.Equal(0, ProductMetricsService.Median([]));
        Assert.Equal(3, ProductMetricsService.Median([5, 1, 3]));
        Assert.Equal(2.5, ProductMetricsService.Median([4, 1, 2, 3]));
        Assert.Equal(new DateOnly(2026, 11, 23), ProductMetricsService.Monday(new DateOnly(2026, 11, 29)));
        Assert.Equal(new DateOnly(2026, 11, 23), ProductMetricsService.Monday(new DateOnly(2026, 11, 23)));

        var today = new DateOnly(2026, 11, 29);
        var u = new ProductMetricsService.CohortUser(new DateOnly(2026, 11, 28), []);
        Assert.Null(ProductMetricsService.Totals([u], today, 1).Pct);    // dag 1 är idag: ännu inte avslutad
    }
}
