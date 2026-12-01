using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public partial class SessionService
{
    /// <summary>
    /// "Träna det här" (ADR 0015): en runda på just de luckor där användaren de senaste <see cref="ErrorStatsService.PracticeWindowDays"/> dagarna gjort
    /// felet <paramref name="errorKind"/>, de som felats flest gånger först (därefter de senaste). Som "Träna mina svåra ord" är det frivillig extra övning:
    /// förfallodatum och dagens gränser ignoreras, men repetitionerna räknas som vanliga svar. Bara kort användaren redan har (ett fel kräver ett svar),
    /// aldrig avstängda eller dolda luckor. Egen metod i stället för en gren i <see cref="BuildAsync"/> så att smart-rundan och den här inte rör samma kod.
    /// </summary>
    public async Task<SessionDto> BuildErrorPracticeAsync(PlayMode mode, int? requestedSize, string errorKind, int courseId, CancellationToken ct, bool clientSpeech = false)
    {
        var settings = await settingsService.GetAsync(ct);
        var size = Math.Clamp(requestedSize ?? settings.RoundSize, 1, MaxRoundSize);
        var now = clock.GetUtcNow().UtcDateTime;
        var window = DayWindow.For(settings.TimeZone, now);
        var needAudio = (mode is PlayMode.Listen or PlayMode.Dictate) && !clientSpeech;
        var startRank = await GetStartRankAsync(courseId, ct);
        var counts = await TodayCountsAsync(settings, window, null, needAudio, courseId, startRank, ct);

        var since = now.AddDays(-ErrorStatsService.PracticeWindowDays);
        var ranked = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.CourseId == courseId && l.ReviewedAt >= since && l.ErrorKind == errorKind)
            .GroupBy(l => l.ClozeId)
            .Select(g => new { ClozeId = g.Key, Errors = g.Count(), Last = g.Max(l => l.ReviewedAt) })
            .OrderByDescending(x => x.Errors).ThenByDescending(x => x.Last).ThenBy(x => x.ClozeId)
            .Take(size * 3)
            .ToListAsync(ct);
        var ids = ranked.Select(r => r.ClozeId).ToList();

        var q = db.Cards.Where(c => ids.Contains(c.ClozeId) && c.Cloze.Sentence.CourseId == courseId && !c.Cloze.Disabled && c.Cloze.RetiredAt == null && !db.HiddenClozes.Any(h => h.ClozeId == c.ClozeId));
        if (needAudio) q = q.Where(c => c.Cloze.Sentence.AudioUrl != null);
        var rows = await q
            .Select(c => new Row(c.Cloze, c.Cloze.Sentence, c.Cloze.Word, c.Reps, false, c.State, c.Stability, db.CardNotes.Where(n => n.ClozeId == c.ClozeId).Select(n => n.Text).FirstOrDefault()))
            .ToListAsync(ct);
        var ordered = ids.Select(id => rows.FirstOrDefault(r => r.Cloze.Id == id)).Where(r => r is not null).Select(r => r!).Take(size).ToList();
        return new SessionDto(await ToDtosAsync(ordered, mode, courseId, ct), counts, settings.Accents);
    }
}
