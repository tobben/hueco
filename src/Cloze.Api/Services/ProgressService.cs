using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Framsteg över tid (E14-03, ADR 0027): en ögonblicksbild per användare, kurs och lokal dag i <c>ProgressSnapshots</c>. Inget bakgrundsjobb:
/// bilden skrivs av första svaret en dag (<see cref="EnsureTodayAsync"/>, anropas av <c>ReviewService</c>) eller när Statistik öppnas, och uppdateras
/// därefter högst var <see cref="RefreshAfter"/>. Alla frågor går genom frågefiltren, så en användare når bara sina egna rader.
/// </summary>
public class ProgressService(ClozeDb db, SettingsService settingsService, SessionService sessions, CoverageService coverage, TimeProvider clock)
{
    public static readonly TimeSpan RefreshAfter = TimeSpan.FromMinutes(30);
    public const int DefaultDays = 90;
    public const int MaxDays = 730;
    /// <summary>Ett svar räknas som längst så här många sekunder studietid: en flik som lämnats uppslagen ska inte ge timmar.</summary>
    public const int MaxAnswerSeconds = 120;

    /// <summary>
    /// Skriver (eller uppdaterar, om den är äldre än <see cref="RefreshAfter"/>) dagens bild. Ger ingen bild åt ett konto utan kort. En kapplöpning mellan
    /// två anrop löses genom att den andras rad vinner. Den som anropar från ett svar sväljer undantag, så att ett fel här aldrig stoppar svaret.
    /// </summary>
    public async Task EnsureTodayAsync(int courseId, CancellationToken ct)
    {
        var settings = await settingsService.GetAsync(ct);
        var now = clock.GetUtcNow().UtcDateTime;
        var window = DayWindow.For(settings.TimeZone, now);
        var existing = await db.ProgressSnapshots.FirstOrDefaultAsync(p => p.CourseId == courseId && p.Date == window.Today, ct);
        if (existing is not null && now - existing.UpdatedAt < RefreshAfter) return;
        if (existing is null && !await db.Cards.AnyAsync(c => c.Cloze.Sentence.CourseId == courseId, ct)) return;

        var startRank = await sessions.GetStartRankAsync(courseId, ct);
        var m = await coverage.MeasureAsync(db, courseId, startRank, ct);
        var retention = await RetentionAsync(courseId, window, ct);
        var msToday = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.CourseId == courseId && l.ReviewedAt >= window.TodayStartUtc && l.ReviewedAt < window.TomorrowStartUtc)
            .SumAsync(l => (long?)(l.ElapsedMs > MaxAnswerSeconds * 1000 ? MaxAnswerSeconds * 1000 : l.ElapsedMs), ct) ?? 0;

        var row = existing ?? new ProgressSnapshot { UserId = db.CurrentUserId, CourseId = courseId, Date = window.Today };
        row.KnownLemmas = m.KnownLemmas;
        row.EstimatedVocab = Estimate(m.KnownLemmas, m.BeyondHead, startRank);
        row.CoveragePct = m.Pct;
        row.RetentionPct = retention;
        row.StudyMinutes = Math.Round(msToday / 60000.0, 1);
        row.UpdatedAt = now;
        if (existing is null) db.ProgressSnapshots.Add(row);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { db.Entry(row).State = EntityState.Detached; }   // någon annan hann före: deras rad räcker
    }

    /// <summary>
    /// Uppskattat ordförråd: de <paramref name="headRank"/> vanligaste orden som placeringstestet lät användaren hoppa över räknas som kända, plus de
    /// inlärda lemman som ligger utanför dem. Utan placering (<paramref name="headRank"/> 0) är det bara de inlärda lemmana. Aldrig färre än de inlärda.
    /// </summary>
    public static int Estimate(int knownLemmas, int beyondHead, int headRank) => Math.Max(knownLemmas, Math.Max(0, headRank) + beyondHead);

    private async Task<int?> RetentionAsync(int courseId, DayWindow window, CancellationToken ct)
    {
        var since = window.StartOfDayUtc(window.Today.AddDays(-29));
        var seen = db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId && l.ReviewedAt >= since && !l.WasNew);
        var reviews = await seen.CountAsync(ct);
        if (reviews == 0) return null;
        var kept = await seen.CountAsync(l => l.Rating > (int)Rating.Again, ct);
        return (int)Math.Round(100.0 * kept / reviews);
    }

    public async Task<ProgressDto> GetAsync(int courseId, int days, CancellationToken ct)
    {
        days = Math.Clamp(days, 1, MaxDays);
        var settings = await settingsService.GetAsync(ct);
        var window = DayWindow.For(settings.TimeZone, clock.GetUtcNow().UtcDateTime);
        var from = window.Today.AddDays(-(days - 1));
        var rows = await db.ProgressSnapshots.AsNoTracking()
            .Where(p => p.CourseId == courseId && p.Date >= from && p.Date <= window.Today)
            .OrderBy(p => p.Date).ToListAsync(ct);
        return new ProgressDto(rows.Select(r => new ProgressPointDto(r.Date.ToString("yyyy-MM-dd"), r.KnownLemmas, r.EstimatedVocab, r.CoveragePct, r.RetentionPct, r.StudyMinutes)).ToList());
    }
}
