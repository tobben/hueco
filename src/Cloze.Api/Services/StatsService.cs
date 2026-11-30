using Cloze.Core.Fsrs;
using Cloze.Core.Game;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public class StatsService(ClozeDb db, SettingsService settingsService, SessionService sessions, CoverageService coverage, TimeProvider clock)
{
    /// <summary>Ett lemma räknas som inlärt när något av dess kort är 100 % mastered (se <see cref="Mastery"/>).</summary>
    public const double LearnedStabilityDays = Mastery.LearnedStabilityDays;

    /// <summary>Hur långt bak streaken räknas. Äldre dagar läses inte; en streak längre än så börjar alltså räknas om härifrån.</summary>
    public const int StreakHorizonDays = 400;

    /// <param name="includeProgress">
    /// Räkna ut veckoserierna (<see cref="StatsDto.PerWeek"/>). De kostar en läsning av de senaste 12 veckornas loggrader, så Hem, som bara
    /// behöver streak och dagens siffror, frågar inte efter dem; Statistik gör det.
    /// </param>
    public async Task<StatsDto> GetAsync(int courseId, bool includeProgress, CancellationToken ct)
    {
        var settings = await settingsService.GetAsync(ct);
        var now = clock.GetUtcNow().UtcDateTime;
        var window = DayWindow.For(settings.TimeZone, now);

        // --- repetitioner per dag (30 dagar) och streak med streakskydd ---
        // Speldagarna (högst ~400) hämtas färdiggrupperade från databasen, inte som loggrader (se PlayDays). Både dagsdiagrammet och streaken räknas ur dem.
        var firstDay = window.Today.AddDays(-29);
        var horizonDay = window.Today.AddDays(-StreakHorizonDays);
        var days = await PlayDays.LoadAsync(db, courseId, window, window.StartOfDayUtc(horizonDay), ct);
        var byDay = days.ToDictionary(d => d.Date, d => d.Count);

        var perDay = Enumerable.Range(0, 30)
            .Select(i => firstDay.AddDays(i))
            .Select(d => new DayCountDto(d.ToString("yyyy-MM-dd"), byDay.GetValueOrDefault(d)))
            .ToList();

        var streak = Streaks.Compute(days.Select(d => d.Date), window.Today);
        var shields = new ShieldsDto(streak.Shields, Streaks.MaxShields, streak.DaysToNextShield,
            streak.ProtectedDays.Where(d => d >= firstDay).Select(d => d.ToString("yyyy-MM-dd")).ToList());

        // --- inlärda lemman ---
        // Alla inlärda kort hämtas en gång: de ger både dagens total och, för kort som inte rörts de senaste 12 veckorna, veckodiagrammets utgångsläge.
        var weeksFirstMonday = FirstWeekStart(window.Today);
        var windowStartUtc = window.StartOfDayUtc(weeksFirstMonday);
        var learnedCards = await db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.State == CardState.Review && c.Stability >= LearnedStabilityDays)
            .Select(c => new { c.Cloze.Word.Lemma, c.LastReview })
            .ToListAsync(ct);
        var learned = learnedCards.Select(c => c.Lemma).Distinct().Count();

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
        var newAvailable = await db.Clozes.Where(z => z.Sentence.CourseId == courseId && z.GrammarTag == null && z.Rank >= startRank && !z.Disabled && !db.HiddenClozes.Any(h => h.ClozeId == z.Id) && !db.Cards.Any(c => c.ClozeId == z.Id)).Take(Math.Max(1, settings.NewPerDay)).CountAsync(ct);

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

        // --- framsteg per vecka (E14-03) ---
        IReadOnlyList<WeekDto> perWeek = includeProgress
            ? await WeeklyAsync(courseId, window, weeksFirstMonday, windowStartUtc, learnedCards.Where(c => c.LastReview is null || c.LastReview < windowStartUtc).Select(c => c.Lemma).ToHashSet(), ct)
            : [];

        var coverageDto = includeProgress ? await coverage.GetAsync(db, courseId, ct) : null;

        return new StatsDto(
            streak.Streak,
            learned,
            learnedThisWeek,
            retention,
            (int)Math.Round(settings.TargetRetention * 100),
            perDay,
            new TodayStatsDto(reviewedToday, today.DueRemaining, today.NewRemaining),
            new TomorrowStatsDto(Math.Min(dueByTomorrowEnd, settings.MaxReviewsPerDay), Math.Min(newAvailable, settings.NewPerDay)),
            hardest.Distinct().Take(4).ToList(),
            new PointsDto(pointsToday, pointsWeek, pointsTotal),
            new GoalDto(settings.DailyGoalPoints, pointsToday, settings.DailyGoalPoints > 0 && pointsToday >= settings.DailyGoalPoints),
            perWeek,
            shields,
            LevelDto.From(Levels.For(pointsTotal)),
            coverageDto);
    }

    /// <summary>
    /// Svagaste grammatikpunkterna (ADR 0011): träffsäkerhet per grammatikspår de senaste <see cref="GrammarTracks.WindowDays"/> dagarna, svagast först,
    /// bara spår med minst <see cref="GrammarTracks.MinAnswers"/> svar. Rent härlett ur <c>ReviewLog</c> och <c>Cloze.GrammarTag</c>: ingen egen tabell.
    /// En träff är rätt, ett godtaget alternativ eller ett stavfel (man kunde formen); en saknad accent räknas som miss i grammatiken, eftersom den ofta
    /// är hela skillnaden (entro/entró). Egen endpoint så att /stats, som Hem anropar, förblir snabb.
    /// </summary>
    public async Task<List<WeakPointDto>> WeakPointsAsync(int courseId, CancellationToken ct)
    {
        var since = clock.GetUtcNow().UtcDateTime.AddDays(-GrammarTracks.WindowDays);
        var rows = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.CourseId == courseId && l.ReviewedAt >= since)
            .Join(db.Clozes.Where(z => z.GrammarTag != null), l => l.ClozeId, z => z.Id, (l, z) => new { Tag = z.GrammarTag!, l.Verdict })
            .GroupBy(x => x.Tag)
            .Select(g => new
            {
                Tag = g.Key,
                Answers = g.Count(),
                Correct = g.Count(x => x.Verdict == "correct" || x.Verdict == "alternative" || x.Verdict == "almost"),
            })
            .ToListAsync(ct);

        return rows
            .Where(r => r.Answers >= GrammarTracks.MinAnswers && GrammarTracks.All.Any(t => t.Tag == r.Tag))
            .Select(r =>
            {
                var track = GrammarTracks.All.First(t => t.Tag == r.Tag);
                return new WeakPointDto(r.Tag, track.Collection, track.Name, r.Answers, r.Correct, (int)Math.Round(100.0 * r.Correct / r.Answers));
            })
            .OrderBy(w => w.AccuracyPct).ThenByDescending(w => w.Answers).ThenBy(w => w.Tag, StringComparer.Ordinal)
            .ToList();
    }

    /// <summary>Antal veckor i framstegsdiagrammet: den pågående veckan och de elva före.</summary>
    public const int WeekCount = 12;

    /// <summary>Måndag (ISO-vecka) i den äldsta veckan, i användarens tidszon.</summary>
    private static DateOnly FirstWeekStart(DateOnly today) =>
        today.AddDays(-(((int)today.DayOfWeek + 6) % 7) - 7 * (WeekCount - 1));

    /// <summary>
    /// Inlärda ord och poäng per vecka, 12 veckor, äldst först. Veckan börjar måndag i användarens tidszon; den sista är pågående (måndag till nu).
    /// Inlärda ord = antal lemman som var inlärda (stabilitet ≥ 60 dagar) vid veckans slut, rekonstruerat enligt <see cref="LearnedHistory"/>.
    /// </summary>
    private async Task<IReadOnlyList<WeekDto>> WeeklyAsync(int courseId, DayWindow window, DateOnly firstMonday, DateTime windowStartUtc, HashSet<string> untouchedLearned, CancellationToken ct)
    {
        int Bucket(DateTime utc) => Math.Clamp((window.ToLocalDate(utc).DayNumber - firstMonday.DayNumber) / 7, 0, WeekCount - 1);

        // Loggraderna hämtas utan join (lemmat följer med kortet) och bara i fönstret.
        var rows = await db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId && l.ReviewedAt >= windowStartUtc)
            .Select(l => new { l.Id, l.ClozeId, l.ReviewedAt, l.Rating, l.WasNew, l.Points, l.BeforeJson })
            .ToListAsync(ct);
        var touched = await db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.LastReview >= windowStartUtc)
            .Select(c => new LearnedCard(c.ClozeId, c.Cloze.Word.Lemma, c.State, c.Stability, c.LastReview))
            .ToListAsync(ct);

        var logs = rows.Select(r =>
        {
            var before = CardSnapshot.FromJson(r.BeforeJson);
            return new LearnedLog(r.Id, r.ClozeId, r.ReviewedAt, (Rating)r.Rating, r.WasNew,
                before is null ? null : new CardMemory(before.State, before.Stability, before.Difficulty, before.LastReview, before.Reps, before.Lapses));
        });
        var learnedPerWeek = LearnedHistory.CountPerWeek(WeekCount, Bucket, untouchedLearned, touched, logs, new FsrsScheduler());

        var points = new int[WeekCount];
        foreach (var r in rows) points[Bucket(r.ReviewedAt)] += r.Points;

        return Enumerable.Range(0, WeekCount)
            .Select(w => new WeekDto(firstMonday.AddDays(7 * w).ToString("yyyy-MM-dd"), learnedPerWeek[w], points[w]))
            .ToList();
    }
}
