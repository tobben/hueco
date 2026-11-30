using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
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
        var s = (await http.GetAsync("/api/v1/stats")).Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult();
        Assert.Equal(8, s.GetProperty("streak").GetInt32());
        Assert.Equal("2026-11-28", s.GetProperty("shields").GetProperty("savedDays")[0].GetString());
        var ach = (await http.GetAsync("/api/v1/me/achievements")).Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult();
        Assert.Contains(ach.GetProperty("items").EnumerateArray(), i => i.GetProperty("id").GetString() == "shield-used" && i.GetProperty("earned").GetBoolean());
        Assert.Contains(ach.GetProperty("items").EnumerateArray(), i => i.GetProperty("id").GetString() == "first-translate" && i.GetProperty("earned").GetBoolean());
    }
}
