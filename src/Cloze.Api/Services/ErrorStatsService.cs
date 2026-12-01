using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// "Dina vanligaste fel" (ADR 0015). Rent härlett ur <c>ReviewLog.ErrorKind</c> (satt när svaret rättades) för den inloggade användaren (frågefiltret på
/// <c>ReviewLog</c> gör det; ingen annans rader går att nå). Ingen egen tabell. Rader från före felanalysen har ingen klass och räknas inte.
/// </summary>
public class ErrorStatsService(ClozeDb db, TimeProvider clock)
{
    /// <summary>Så många klassificerade fel krävs i fönstret innan något visas: färre säger mer om slump än om mönster.</summary>
    public const int MinErrors = 10;
    public const int MaxKinds = 5;
    public const int ExamplesPerKind = 3;
    /// <summary>Fönstret som "Träna det här" hämtar luckor ur (<see cref="SessionService.BuildErrorPracticeAsync"/>).</summary>
    public const int PracticeWindowDays = 90;

    public Task<ErrorStatsDto> GetAsync(int courseId, int days, CancellationToken ct) => GetAsync(courseId, days, true, ct);

    /// <param name="withExamples">Falskt hoppar över exemplen (en fråga per klass): veckorapporten behöver bara klassen och siffrorna.</param>
    public async Task<ErrorStatsDto> GetAsync(int courseId, int days, bool withExamples, CancellationToken ct)
    {
        var since = clock.GetUtcNow().UtcDateTime.AddDays(-days);
        var counts = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.CourseId == courseId && l.ReviewedAt >= since && l.ErrorKind != null)
            .GroupBy(l => l.ErrorKind!)
            .Select(g => new { Kind = g.Key, Count = g.Count() })
            .ToListAsync(ct);
        var total = counts.Sum(c => c.Count);
        // Samma träffsäkerhet som veckorapporten och grammatikens svaga punkter (ADR 0020): rätt av alla svar i fönstret.
        var tally = await AccuracyQuery.TallyAsync(db, db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId && l.ReviewedAt >= since), ct);
        var accuracy = tally.Percent(Accuracy.MinAnswersToShow);
        if (total < MinErrors) return new ErrorStatsDto(days, total, MinErrors, false, [], tally.Answers, tally.Nearly, accuracy);

        var order = ErrorKinds.All.Select(k => k.Kind).ToList();
        var top = counts.Where(c => ErrorKinds.IsValid(c.Kind))
            .OrderByDescending(c => c.Count).ThenBy(c => order.IndexOf(c.Kind))
            .Take(MaxKinds).ToList();

        var kinds = new List<ErrorKindDto>();
        foreach (var c in top)
        {
            // De senaste felen först, en per lucka; ett exempel utan svar (tomt svar) säger inget.
            var examples = withExamples ? await ExamplesAsync(courseId, since, c.Kind, ct) : [];
            var meta = ErrorKinds.All.First(k => k.Kind == c.Kind);
            kinds.Add(new ErrorKindDto(c.Kind, meta.Name, meta.Description, c.Count, (int)Math.Round(100.0 * c.Count / total), examples));
        }
        return new ErrorStatsDto(days, total, MinErrors, true, kinds, tally.Answers, tally.Nearly, accuracy);
    }

    private async Task<List<ErrorExampleDto>> ExamplesAsync(int courseId, DateTime since, string kind, CancellationToken ct)
    {
        var rows = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.CourseId == courseId && l.ReviewedAt >= since && l.ErrorKind == kind && l.Answer != null)
            .OrderByDescending(l => l.ReviewedAt).ThenByDescending(l => l.Id)
            .Take(30)
            .Join(db.Clozes.Where(z => !z.Disabled && z.RetiredAt == null), l => l.ClozeId, z => z.Id,
                (l, z) => new { l.ClozeId, Given = l.Answer, Expected = z.Answer, z.CharStart, z.CharLength, Text = z.Sentence.Text })
            .ToListAsync(ct);
        return rows.DistinctBy(r => r.ClozeId).Take(ExamplesPerKind).Select(r =>
        {
            var start = Math.Clamp(r.CharStart, 0, r.Text.Length);
            var len = Math.Clamp(r.CharLength, 0, r.Text.Length - start);
            return new ErrorExampleDto(r.Text[..start], r.Given!.Trim(), r.Expected, r.Text[(start + len)..]);
        }).ToList();
    }
}
