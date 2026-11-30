using Cloze.Core.Fsrs;
using Cloze.Core.Game;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Prestationer (E6), härledda ur svarshistoriken och korten; ingen ny tabell. Allt är filtrerat på den inloggade användaren (query-filtret)
/// och kursen. Kostnaden följer antalet speldagar (grupperade i databasen) plus en liten sökning per läge, och för "Felfri tia" en läsning av
/// rätt/fel-flaggor i tidsordning; endpointen anropas bara från Statistik och efter en runda, inte från Hem.
/// </summary>
public class AchievementService(ClozeDb db, SettingsService settingsService, TimeProvider clock)
{
    public async Task<AchievementsDto> GetAsync(int courseId, CancellationToken ct)
    {
        var settings = await settingsService.GetAsync(ct);
        var window = DayWindow.For(settings.TimeZone, clock.GetUtcNow().UtcDateTime);
        var logs = db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId);

        var days = await PlayDays.LoadAsync(db, courseId, window, null, ct);
        // Streaken räknas som i /stats: dagar äldre än horisonten läses inte.
        var horizon = window.Today.AddDays(-StatsService.StreakHorizonDays);
        var streak = Streaks.Compute(days.Where(d => d.Date >= horizon).Select(d => d.Date), window.Today);

        async Task<DateOnly?> FirstModeAsync(string mode)
        {
            var at = await logs.Where(l => l.Mode == mode).MinAsync(l => (DateTime?)l.ReviewedAt, ct);
            return at is { } t ? window.ToLocalDate(t) : null;
        }

        var learnedWords = await db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.State == CardState.Review && c.Stability >= Mastery.LearnedStabilityDays)
            .Select(c => c.Cloze.Word.Lemma).Distinct().CountAsync(ct);

        var firstCorrect = await logs.Where(l => l.Points > 0).MinAsync(l => (DateTime?)l.ReviewedAt, ct);

        DateOnly? comeback = null;
        for (var i = 1; i < days.Count; i++)
            if (days[i].Date.DayNumber - days[i - 1].Date.DayNumber - 1 >= Achievements.ComebackPauseDays) { comeback = days[i].Date; break; }

        var thousand = days.Where(d => d.Points >= Achievements.PointsInADay).Select(d => (DateOnly?)d.Date).FirstOrDefault();
        var correctRun = await PerfectRunAsync(logs, window, ct);

        var results = Achievements.Evaluate(new AchievementFacts(
            firstCorrect is { } fc ? window.ToLocalDate(fc) : null,
            learnedWords,
            streak.BestStreak,
            streak.BestReachedOn,
            await FirstModeAsync("translate"),
            await FirstModeAsync("dictate"),
            correctRun,
            thousand,
            comeback,
            streak.ProtectedDays.Count > 0 ? streak.ProtectedDays[0] : null));

        var items = results.Select(r => new AchievementDto(r.Id, r.Name, r.Description, r.Earned, r.EarnedOn?.ToString("yyyy-MM-dd"), r.Progress, r.Target)).ToList();
        return new AchievementsDto(items, items.Count(i => i.Earned), items.Count);
    }

    /// <summary>Dagen då användaren första gången svarade rätt tio gånger i följd (svar i tidsordning; fel svar ger 0 poäng).</summary>
    private static async Task<DateOnly?> PerfectRunAsync(IQueryable<ReviewLog> logs, DayWindow window, CancellationToken ct)
    {
        // Billig förkontroll: utan tio rätta svar finns ingen följd, så den stora läsningen hoppas över för nya användare.
        if (await logs.Where(l => l.Points > 0).Take(Achievements.PerfectRunLength).CountAsync(ct) < Achievements.PerfectRunLength) return null;
        var rows = await logs.OrderBy(l => l.ReviewedAt).ThenBy(l => l.Id).Select(l => new { l.ReviewedAt, Ok = l.Points > 0 }).ToListAsync(ct);
        var run = 0;
        foreach (var r in rows)
        {
            run = r.Ok ? run + 1 : 0;
            if (run >= Achievements.PerfectRunLength) return window.ToLocalDate(r.ReviewedAt);
        }
        return null;
    }
}
