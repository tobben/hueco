using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Den enda platsen där loggrader blir träffsäkerhet (ADR 0020). Veckorapporten, grammatikens svaga punkter och "Dina vanligaste fel" läser alla
/// via den här, så att samma svarshistorik ger samma procent. Reglerna står i <see cref="Accuracy"/>.
/// </summary>
public static class AccuracyQuery
{
    /// <summary>Loggraderna grupperade på (grammatikspår eller null, verdict), en fråga. Rader vars lucka saknas räknas som vanliga luckor.</summary>
    public static async Task<List<(string? Tag, string Verdict, int N)>> GroupAsync(ClozeDb db, IQueryable<ReviewLog> logs, CancellationToken ct)
    {
        var rows = await (
            from l in logs
            join z in db.Clozes on l.ClozeId equals z.Id into zs
            from z in zs.DefaultIfEmpty()
            group l by new { Tag = z.GrammarTag, l.Verdict } into g
            select new { Tag = (string?)g.Key.Tag, g.Key.Verdict, N = g.Count() }).ToListAsync(ct);
        return rows.Select(r => ((string?)r.Tag, r.Verdict, r.N)).ToList();
    }

    public static AccuracyTally Tally(IEnumerable<(string? Tag, string Verdict, int N)> rows)
    {
        var t = new AccuracyTally();
        foreach (var r in rows) t = t.Add(r.Verdict, r.Tag != null, r.N);
        return t;
    }

    public static async Task<AccuracyTally> TallyAsync(ClozeDb db, IQueryable<ReviewLog> logs, CancellationToken ct) =>
        Tally(await GroupAsync(db, logs, ct));
}
