using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;
using static Cloze.Tests.Core.AccuracyTests;

namespace Cloze.Tests.Postgres;

/// <summary>
/// ADR 0020 mot riktig Postgres: vänsterkopplingen mot <c>Clozes</c> och grupperingen i <c>AccuracyQuery</c> översätts annorlunda än i SQLite (testerna),
/// så de delade historikerna (tests/shared/accuracy-cases.json) körs även här genom veckan, svaga punkter och felstatistiken.
/// </summary>
public class AccuracyPostgresTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    [SkippableFact]
    public async Task The_shared_histories_give_the_same_percent_on_postgres()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        foreach (var h in Load().Histories)
        {
            using var pg = new PgDatabase();
            var clock = new Cloze.Tests.Api.FakeClock(new DateTimeOffset(2026, 11, 29, 20, 0, 0, TimeSpan.Zero));
            using var f = new PgApiFactory(pg.ConnectionString, s => { s.RemoveAll<TimeProvider>(); s.AddSingleton<TimeProvider>(clock); });
            f.Seed(db => { Cloze.Tests.Api.Seed.Clozes(db, 12); db.Clozes.Local.Single(c => c.Id == 11).GrammarTag = "preteritum"; });
            var (http, auth) = await f.RegisterAsync("a@example.se");
            f.Seed(db =>
            {
                var i = 0;
                foreach (var r in h.Rows)
                    for (var k = 0; k < r.N; k++)
                        db.ReviewLogs.Add(new ReviewLog
                        {
                            UserId = auth.User.Id, CourseId = 1, ClozeId = r.Gap == "grammar" ? 11 : 1, Mode = "type", Rating = 3, Verdict = r.Verdict,
                            ReviewedAt = new DateTime(2026, 11, 29, 12, 0, 0, DateTimeKind.Utc).AddMinutes(i++), Points = 0, ClientId = $"c{i}",
                        });
            });

            int? Pct(JsonElement e) => e.GetProperty("accuracyPct").ValueKind == JsonValueKind.Null ? null : e.GetProperty("accuracyPct").GetInt32();
            var week = J(await http.GetAsync("/api/v1/stats/week"));
            var errors = J(await http.GetAsync("/api/v1/stats/errors"));
            var weak = J(await http.GetAsync("/api/v1/stats/grammar")).EnumerateArray().ToList();
            Assert.True(h.All.Pct == Pct(week) && h.All.Pct == Pct(errors), h.Name);
            Assert.True(h.All.Nearly == week.GetProperty("nearly").GetInt32() && h.All.Nearly == errors.GetProperty("nearly").GetInt32(), h.Name + " (nästan)");
            if (h.Grammar is null) Assert.Empty(weak);
            else Assert.True(h.Grammar.Pct == Pct(Assert.Single(weak)), h.Name + " (grammatik)");
        }
    }
}
