using Cloze.Api.Demo;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Services;

/// <summary>
/// Produktmätning för ägaren (E14-12, ADR 0027). Bara aggregat: antal, andelar och medianer. Inget som pekar ut en person lämnar tjänsten (varken e-post,
/// namn eller id), inget skickas till tredje part och ingen ny insamling tillkommer: allt räknas ur svarsloggen och <c>User.CreatedAt</c>, som redan finns.
/// Läsningen går förbi det vanliga användarfiltret (<c>IgnoreQueryFilters</c>) och är därför bara nåbar via administratörsgruppen. Demokontot och den
/// reserverade gamla-data-användaren räknas inte. Dagar och veckor är UTC (veckan börjar måndag), så att siffrorna inte hänger på någons tidszon.
/// </summary>
public class ProductMetricsService(ClozeDb db, IOptions<DemoOptions> demo, TimeProvider clock)
{
    public const int CohortWindowDays = 90;
    public const int CohortWeeks = 8;
    public const int StudyWeekCount = 4;
    /// <summary>Samma tak per svar som i <see cref="ProgressService"/>.</summary>
    private const long MaxAnswerMs = ProgressService.MaxAnswerSeconds * 1000L;

    public async Task<AdminMetricsDto> GetAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var today = DateOnly.FromDateTime(now);
        var excluded = await ExcludedAsync(ct);

        var users = db.Users.AsNoTracking().Where(u => !excluded.Contains(u.Id));
        var total = await users.CountAsync(ct);

        // --- aktiva användare: senaste svar per användare de senaste 30 dagarna ---
        var logs = db.ReviewLogs.IgnoreQueryFilters().AsNoTracking().Where(l => !excluded.Contains(l.UserId));
        var last = await logs.Where(l => l.ReviewedAt >= now.AddDays(-30))
            .GroupBy(l => l.UserId).Select(g => g.Max(l => l.ReviewedAt)).ToListAsync(ct);
        var active = new ActiveUsersDto(last.Count(t => t >= now.AddDays(-1)), last.Count(t => t >= now.AddDays(-7)), last.Count);

        // --- retention för registreringskohorter ---
        var cohortFrom = now.AddDays(-CohortWindowDays);
        var cohortUsers = await users.Where(u => u.CreatedAt >= cohortFrom).Select(u => new { u.Id, u.CreatedAt }).ToListAsync(ct);
        var cohortIds = cohortUsers.Select(u => u.Id).ToHashSet();
        var activity = (await logs.Where(l => l.ReviewedAt >= cohortFrom)
                .Select(l => new { l.UserId, Day = l.ReviewedAt.Date }).Distinct().ToListAsync(ct))
            .Where(a => cohortIds.Contains(a.UserId))
            .GroupBy(a => a.UserId).ToDictionary(g => g.Key, g => g.Select(a => DateOnly.FromDateTime(a.Day)).ToHashSet());
        var returned = cohortUsers.Select(u => new CohortUser(DateOnly.FromDateTime(u.CreatedAt), activity.GetValueOrDefault(u.Id) ?? [])).ToList();

        var cohorts = Cohorts(returned, today, CohortWeeks);
        var retention = new RetentionTotalsDto(Totals(returned, today, 1), Totals(returned, today, 7), Totals(returned, today, 30));

        // --- studietid per vecka (median över de som studerade den veckan) ---
        var monday = Monday(today);
        var weeks = new List<StudyWeekDto>();
        for (var w = StudyWeekCount - 1; w >= 0; w--)
        {
            var from = monday.AddDays(-7 * w).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            var to = from.AddDays(7);
            var perUser = await logs.Where(l => l.ReviewedAt >= from && l.ReviewedAt < to)
                .GroupBy(l => l.UserId)
                .Select(g => g.Sum(l => l.ElapsedMs > MaxAnswerMs ? MaxAnswerMs : l.ElapsedMs))
                .ToListAsync(ct);
            weeks.Add(new StudyWeekDto(DateOnly.FromDateTime(from).ToString("yyyy-MM-dd"), perUser.Count, Math.Round(Median(perUser.Select(ms => ms / 60000.0).ToList()), 1)));
        }

        return new AdminMetricsDto(now, total, active, cohorts, retention, weeks);
    }

    private async Task<List<Guid>> ExcludedAsync(CancellationToken ct)
    {
        var ids = new List<Guid> { User.LegacyId };
        var o = demo.Value;
        if (o.Enabled && o.NormalizedEmail.Length > 0)
            ids.AddRange(await db.Users.AsNoTracking().Where(u => u.Email == o.NormalizedEmail).Select(u => u.Id).ToListAsync(ct));
        return ids;
    }

    /// <summary>En användare i en kohort: registreringsdag och de UTC-dagar användaren svarade på.</summary>
    internal sealed record CohortUser(DateOnly Registered, HashSet<DateOnly> Days);

    internal static DateOnly Monday(DateOnly d) => d.AddDays(-(((int)d.DayOfWeek + 6) % 7));

    /// <summary>Hunnit dag N: dag N efter registreringen har tagit slut (en pågående dag räknas inte, då skulle retentionen alltid se för låg ut).</summary>
    private static bool Eligible(CohortUser u, DateOnly today, int n) => u.Registered.AddDays(n) < today;
    private static bool Returned(CohortUser u, int n) => u.Days.Contains(u.Registered.AddDays(n));

    internal static RetentionPointDto Totals(IReadOnlyList<CohortUser> users, DateOnly today, int n)
    {
        var eligible = users.Where(u => Eligible(u, today, n)).ToList();
        var back = eligible.Count(u => Returned(u, n));
        return new RetentionPointDto(eligible.Count, back, eligible.Count == 0 ? null : Math.Round(100.0 * back / eligible.Count, 1));
    }

    /// <summary>Kohorter per registreringsvecka, nyast först, högst <paramref name="weeks"/> stycken (veckor utan nya användare utelämnas).</summary>
    internal static List<CohortRetentionDto> Cohorts(IReadOnlyList<CohortUser> users, DateOnly today, int weeks)
    {
        var firstMonday = Monday(today).AddDays(-7 * (weeks - 1));
        return users.Where(u => Monday(u.Registered) >= firstMonday)
            .GroupBy(u => Monday(u.Registered)).OrderByDescending(g => g.Key)
            .Select(g =>
            {
                var list = g.ToList();
                return new CohortRetentionDto(g.Key.ToString("yyyy-MM-dd"), list.Count, Totals(list, today, 1).Pct, Totals(list, today, 7).Pct, Totals(list, today, 30).Pct);
            }).ToList();
    }

    internal static double Median(IReadOnlyList<double> values)
    {
        if (values.Count == 0) return 0;
        var s = values.Order().ToList();
        var mid = s.Count / 2;
        return s.Count % 2 == 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
    }
}
