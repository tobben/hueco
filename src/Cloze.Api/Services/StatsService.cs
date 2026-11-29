using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public class StatsService(ClozeDb db, SettingsService settingsService, SessionService sessions, TimeProvider clock)
{
    /// <summary>Ett lemma räknas som inlärt när något av dess kort är 100 % mastered (se <see cref="Mastery"/>).</summary>
    public const double LearnedStabilityDays = Mastery.LearnedStabilityDays;

    public async Task<StatsDto> GetAsync(int courseId, CancellationToken ct)
    {
        var settings = await settingsService.GetAsync(ct);
        var now = clock.GetUtcNow().UtcDateTime;
        var window = DayWindow.For(settings.TimeZone, now);

        // --- repetitioner per dag (30 dagar) och streak ---
        var firstDay = window.Today.AddDays(-29);
        var streakHorizon = window.StartOfDayUtc(window.Today.AddDays(-400));
        var stamps = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.CourseId == courseId && l.ReviewedAt >= streakHorizon)
            .Select(l => l.ReviewedAt)
            .ToListAsync(ct);
        var byDay = stamps.GroupBy(window.ToLocalDate).ToDictionary(g => g.Key, g => g.Count());

        var perDay = Enumerable.Range(0, 30)
            .Select(i => firstDay.AddDays(i))
            .Select(d => new DayCountDto(d.ToString("yyyy-MM-dd"), byDay.GetValueOrDefault(d)))
            .ToList();

        // Har du inte spelat ännu idag bryts streaken först när dagen är slut.
        var cursor = byDay.ContainsKey(window.Today) ? window.Today : window.Today.AddDays(-1);
        var streak = 0;
        while (byDay.ContainsKey(cursor)) { streak++; cursor = cursor.AddDays(-1); }

        // --- inlärda lemman ---
        var learned = await db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.State == CardState.Review && c.Stability >= LearnedStabilityDays)
            .Select(c => c.Cloze.Word.Lemma)
            .Distinct()
            .CountAsync(ct);

        var weekAgo = now.AddDays(-7);
        var learnedThisWeek = await db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId)
            .Join(db.Clozes, l => l.ClozeId, z => z.Id, (l, z) => new { l.ReviewedAt, z.Word.Lemma })
            .GroupBy(x => x.Lemma)
            .Where(g => g.Min(x => x.ReviewedAt) >= weekAgo)
            .CountAsync(ct);

        // --- retention: andel repetitioner av redan sedda kort som inte blev Again, senaste 30 dagarna ---
        var since = window.StartOfDayUtc(firstDay);
        var reviews = await db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId && l.ReviewedAt >= since && !l.WasNew).CountAsync(ct);
        int? retention = null;
        if (reviews > 0)
        {
            var kept = await db.ReviewLogs.AsNoTracking()
                .Where(l => l.CourseId == courseId && l.ReviewedAt >= since && !l.WasNew && l.Rating > (int)Rating.Again).CountAsync(ct);
            retention = (int)Math.Round(100.0 * kept / reviews);
        }

        // --- idag / imorgon ---
        var startRank = await sessions.GetStartRankAsync(courseId, ct);
        var today = await sessions.TodayCountsAsync(settings, window, null, false, courseId, startRank, ct);
        var reviewedToday = byDay.GetValueOrDefault(window.Today);

        var dueByTomorrowEnd = await db.Cards.Where(c => c.Cloze.Sentence.CourseId == courseId && c.Due < window.DayAfterTomorrowStartUtc).Take(Math.Max(1, settings.MaxReviewsPerDay)).CountAsync(ct);
        var newAvailable = await db.Clozes.Where(z => z.Sentence.CourseId == courseId && z.Rank >= startRank && !z.Disabled && !db.HiddenClozes.Any(h => h.ClozeId == z.Id) && !db.Cards.Any(c => c.ClozeId == z.Id)).Take(Math.Max(1, settings.NewPerDay)).CountAsync(ct);

        // --- svårast just nu ---
        var recent = now.AddDays(-60);
        var hardest = await db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.Reps >= 2 && c.LastReview >= recent)
            .OrderByDescending(c => c.Difficulty)
            .Select(c => c.Cloze.Word.Lemma)
            .Take(20)
            .ToListAsync(ct);

        // --- poäng ---
        var pointLogs = db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId);
        var pointsToday = await pointLogs.Where(l => l.ReviewedAt >= window.TodayStartUtc).SumAsync(l => (int?)l.Points, ct) ?? 0;
        var pointsWeek = await pointLogs.Where(l => l.ReviewedAt >= now.AddDays(-7)).SumAsync(l => (int?)l.Points, ct) ?? 0;
        var pointsTotal = await pointLogs.SumAsync(l => (int?)l.Points, ct) ?? 0;

        return new StatsDto(
            streak,
            learned,
            learnedThisWeek,
            retention,
            (int)Math.Round(settings.TargetRetention * 100),
            perDay,
            new TodayStatsDto(reviewedToday, today.DueRemaining, today.NewRemaining),
            new TomorrowStatsDto(Math.Min(dueByTomorrowEnd, settings.MaxReviewsPerDay), Math.Min(newAvailable, settings.NewPerDay)),
            hardest.Distinct().Take(4).ToList(),
            new PointsDto(pointsToday, pointsWeek, pointsTotal),
            new GoalDto(settings.DailyGoalPoints, pointsToday, settings.DailyGoalPoints > 0 && pointsToday >= settings.DailyGoalPoints));
    }
}
