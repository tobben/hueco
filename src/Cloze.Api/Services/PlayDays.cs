using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>Repetitioner och poäng en lokal dag.</summary>
public sealed record DayActivity(DateOnly Date, int Count, int Points);

/// <summary>
/// Speldagar per lokal dag, utan att läsa loggrader till appen. Databasen grupperar, så Hem betalar inte för hur mycket man spelat (E11-11):
///  - Postgres (drift): <c>date_trunc('day', ReviewedAt AT TIME ZONE tz)</c>, en rad per speldag (som mest några hundra per år). Sommartid och
///    tidszonens egna regler hanteras av databasen.
///  - Annars (SQLite i testerna) och som reserv om databasen inte känner tidszonen: gruppering i kvartar av UTC-tiden, som sedan läggs på lokal dag här.
///    Alla tidszoner ligger på hela kvartar och sommartidsbyten sker på hela kvartar, så en kvart hör alltid helt till en lokal dag.
/// De två vägarna ger samma resultat (PostgresTests kontrollerar det, även över sommartidsbyten).
/// </summary>
public static class PlayDays
{
    private sealed class DayRow
    {
        public DateOnly Day { get; set; }
        public int Count { get; set; }
        public int Points { get; set; }
    }

    public static async Task<List<DayActivity>> LoadAsync(ClozeDb db, int courseId, DayWindow window, DateTime? fromUtc, CancellationToken ct)
    {
        if (db.Database.IsNpgsql())
        {
            try { return await LoadPostgresAsync(db, courseId, window, fromUtc, ct); }
            catch (Exception ex) when (ex is Npgsql.PostgresException { SqlState: "22023" }) { /* tidszonen är okänd för databasen: använd den generella vägen */ }
        }
        return await LoadGenericAsync(db, courseId, window, fromUtc, ct);
    }

    internal static async Task<List<DayActivity>> LoadPostgresAsync(ClozeDb db, int courseId, DayWindow window, DateTime? fromUtc, CancellationToken ct)
    {
        var userId = db.CurrentUserId;
        var zone = window.Zone.Id;
        var from = DateTime.SpecifyKind(fromUtc ?? DateTime.UnixEpoch, DateTimeKind.Utc);
        var rows = await db.Database.SqlQuery<DayRow>($"""
            SELECT (date_trunc('day', "ReviewedAt" AT TIME ZONE {zone}))::date AS "Day", count(*)::int AS "Count", COALESCE(sum("Points"), 0)::int AS "Points"
            FROM "ReviewLogs"
            WHERE "UserId" = {userId} AND "CourseId" = {courseId} AND "ReviewedAt" >= {from}
            GROUP BY 1 ORDER BY 1
            """).ToListAsync(ct);
        return rows.Select(r => new DayActivity(r.Day, r.Count, r.Points)).ToList();
    }

    internal static async Task<List<DayActivity>> LoadGenericAsync(ClozeDb db, int courseId, DayWindow window, DateTime? fromUtc, CancellationToken ct)
    {
        var query = db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId);
        if (fromUtc is { } from) query = query.Where(l => l.ReviewedAt >= from);

        var quarters = await query
            .GroupBy(l => new { l.ReviewedAt.Year, l.ReviewedAt.Month, l.ReviewedAt.Day, l.ReviewedAt.Hour, Quarter = l.ReviewedAt.Minute / 15 })
            .Select(g => new { g.Key.Year, g.Key.Month, g.Key.Day, g.Key.Hour, g.Key.Quarter, Count = g.Count(), Points = g.Sum(x => x.Points) })
            .ToListAsync(ct);

        return quarters
            .GroupBy(q => window.ToLocalDate(new DateTime(q.Year, q.Month, q.Day, q.Hour, q.Quarter * 15, 0, DateTimeKind.Utc)))
            .Select(g => new DayActivity(g.Key, g.Sum(q => q.Count), g.Sum(q => q.Points)))
            .OrderBy(d => d.Date)
            .ToList();
    }
}
