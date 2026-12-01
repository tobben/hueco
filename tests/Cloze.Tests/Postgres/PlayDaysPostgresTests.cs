using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>
/// Speldagarna (streak, dagsdiagram, prestationer) räknas på två sätt: Postgres grupperar i databasen med <c>AT TIME ZONE</c>, och SQLite (testerna)
/// använder en gruppering i kvartar. De ska ge samma resultat, över sommartidsbyten och för zoner med halv- och kvartstimmar (E6, E11-11).
/// </summary>
public class PlayDaysPostgresTests
{
    private sealed class FixedUser(Guid id) : ICurrentUser { public Guid? UserId { get; } = id; }

    [SkippableTheory]
    [InlineData("Europe/Stockholm")]
    [InlineData("America/New_York")]
    [InlineData("Asia/Kolkata")]
    [InlineData("Asia/Kathmandu")]
    [InlineData("Pacific/Auckland")]
    [InlineData("UTC")]
    public async Task The_postgres_grouping_equals_the_generic_one_across_clock_changes_and_odd_offsets(string zoneId)
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 3));
        var (_, a) = await f.RegisterAsync("a@example.se");
        var (_, b) = await f.RegisterAsync("b@example.se");

        // Kring sommartidsbyten 2026 plus en slumpad spridning över året, för två användare.
        var rnd = new Random(7);
        var times = new List<DateTime>();
        foreach (var center in new[] { new DateTime(2026, 3, 8, 7, 0, 0), new DateTime(2026, 3, 29, 1, 0, 0), new DateTime(2026, 4, 5, 14, 0, 0), new DateTime(2026, 9, 27, 14, 0, 0), new DateTime(2026, 10, 25, 1, 0, 0), new DateTime(2026, 11, 1, 6, 0, 0) })
            for (var m = -240; m <= 240; m += 15) times.Add(DateTime.SpecifyKind(center.AddMinutes(m), DateTimeKind.Utc));
        for (var i = 0; i < 1500; i++) times.Add(DateTime.SpecifyKind(new DateTime(2026, 1, 1).AddMinutes(rnd.Next(0, 365 * 24 * 60)), DateTimeKind.Utc));
        f.Seed(db =>
        {
            var n = 0;
            foreach (var t in times)
            {
                n++;
                db.ReviewLogs.Add(new ReviewLog { UserId = a.User.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = t, Points = n % 5, ClientId = $"a{n}" });
                if (n % 3 == 0) db.ReviewLogs.Add(new ReviewLog { UserId = b.User.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = t, Points = 99, ClientId = $"b{n}" });
            }
        });

        var window = DayWindow.For(zoneId, new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc));
        await using var db = new ClozeDb(new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(pg.ConnectionString).Options, new FixedUser(a.User.Id));
        foreach (DateTime? from in new DateTime?[] { null, new DateTime(2026, 6, 1, 0, 0, 0, DateTimeKind.Utc) })
        {
            var viaPg = await PlayDays.LoadPostgresAsync(db, 1, window, from, default);
            var generic = await PlayDays.LoadGenericAsync(db, 1, window, from, default);
            Assert.Equal(generic, viaPg);
            Assert.NotEmpty(viaPg);
        }
        // Den andra användarens poäng (99 per rad) finns inte med.
        Assert.DoesNotContain(await PlayDays.LoadPostgresAsync(db, 1, window, null, default), d => d.Points >= 99);
    }

    [SkippableFact]
    public async Task Stats_and_achievements_work_end_to_end_on_postgres_with_a_shield_and_a_time_zone()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        var clock = new Cloze.Tests.Api.FakeClock(new DateTimeOffset(2026, 11, 29, 20, 0, 0, TimeSpan.Zero));
        using var f = new PgApiFactory(pg.ConnectionString, s =>
        {
            s.RemoveAll<TimeProvider>();
            s.AddSingleton<TimeProvider>(clock);
        });
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 3));
        var (http, auth) = await f.RegisterAsync("g@example.se");
        f.Seed(db =>
        {
            // sju dagar (8..2 dagar sedan), i går missad, idag spelad
            foreach (var d in new[] { 8, 7, 6, 5, 4, 3, 2, 0 })
                db.ReviewLogs.Add(new ReviewLog { UserId = auth.User.Id, CourseId = 1, ClozeId = 1, Mode = "translate", Rating = 3, Verdict = "correct", ReviewedAt = new DateTime(2026, 11, 29, 12, 0, 0, DateTimeKind.Utc).AddDays(-d), Points = 8, ClientId = $"p{d}" });
        });
        var s = await (await http.GetAsync("/api/v1/stats")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(8, s.GetProperty("streak").GetInt32());
        Assert.Equal("2026-11-28", s.GetProperty("shields").GetProperty("savedDays")[0].GetString());
        var ach = await (await http.GetAsync("/api/v1/me/achievements")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains(ach.GetProperty("items").EnumerateArray(), i => i.GetProperty("id").GetString() == "shield-used" && i.GetProperty("earned").GetBoolean());
        Assert.Contains(ach.GetProperty("items").EnumerateArray(), i => i.GetProperty("id").GetString() == "first-translate" && i.GetProperty("earned").GetBoolean());
    }

    /// <summary>Veckorapporten (ADR 0018) på riktig Postgres: grupperingen på dom, <c>AT TIME ZONE</c>, lemma-mängder och täckningsändringen översätts och ger samma svar som på SQLite.</summary>
    [SkippableFact]
    public async Task The_week_report_works_end_to_end_on_postgres_across_the_week_boundary_in_a_time_zone()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        var clock = new Cloze.Tests.Api.FakeClock(new DateTimeOffset(2026, 11, 29, 20, 0, 0, TimeSpan.Zero));
        using var f = new PgApiFactory(pg.ConnectionString, s =>
        {
            s.RemoveAll<TimeProvider>();
            s.AddSingleton<TimeProvider>(clock);
        });
        f.Seed(db =>
        {
            Cloze.Tests.Api.Seed.Clozes(db, 4);
            foreach (var w in db.Words.Local) { w.FrequencyRank = w.Id; w.FrequencyCount = 100 / w.Id; }
            for (var i = 1; i <= 4; i++) db.LemmaFrequencies.Add(new LemmaFrequency { Lemma = $"lemma{i}", Rank = i, Count = 100 / i });
        });
        var (http, auth) = await f.RegisterAsync("w@example.se");
        var now = clock.Now.UtcDateTime;
        f.Seed(db =>
        {
            // Söndag 22 nov 22:59 UTC = 23:59 i Stockholm (förra veckan), 23:00 UTC = måndag 00:00 (den här). Plus tre dagar i veckan och ett fel.
            foreach (var (at, verdict, kind) in new (DateTime, string, string?)[]
            {
                (new DateTime(2026, 11, 22, 22, 59, 0, DateTimeKind.Utc), "correct", null), (new DateTime(2026, 11, 22, 23, 0, 0, DateTimeKind.Utc), "wrong", "wrong"),
                (new DateTime(2026, 11, 25, 12, 0, 0, DateTimeKind.Utc), "correct", null), (new DateTime(2026, 11, 27, 12, 0, 0, DateTimeKind.Utc), "accent", "accent"), (new DateTime(2026, 11, 29, 12, 0, 0, DateTimeKind.Utc), "almost", "typo"),
            })
                db.ReviewLogs.Add(new ReviewLog { UserId = auth.User.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = verdict, ErrorKind = kind, Answer = kind is null ? null : "x", ReviewedAt = at, Points = verdict == "correct" ? 4 : 0, ClientId = $"w{at:ddHHmm}" });
            db.Cards.Add(new Card { UserId = auth.User.Id, ClozeId = 1, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-30), Reps = 5 });
            db.Cards.Add(new Card { UserId = auth.User.Id, ClozeId = 2, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-3), Reps = 5 });
        });

        var w = await (await http.GetAsync("/api/v1/stats/week")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal((4, 1, 4), (w.GetProperty("answers").GetInt32(), w.GetProperty("prevAnswers").GetInt32(), w.GetProperty("playedDays").GetInt32()));
        Assert.Equal([true, false, true, false, true, false, true], w.GetProperty("days").EnumerateArray().Select(d => d.GetProperty("played").GetBoolean()));
        Assert.Equal(1, w.GetProperty("newWords").GetInt32());
        Assert.Equal("lemma2", w.GetProperty("newWordSamples")[0].GetString());
        Assert.Equal(24.04, w.GetProperty("coverageChangePp").GetDouble());          // lemma2: 50 av 208 (100 + 50 + 33 + 25)
    }
}
