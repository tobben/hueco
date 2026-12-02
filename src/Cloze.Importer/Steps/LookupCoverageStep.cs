using System.Text;
using Cloze.Core.Lexicon;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Importer.Steps;

/// <summary>
/// Mäter hur stor andel av ordformerna i appens egna meningar som ordslagningen löser (ADR 0023). Läser meningarna, ordboken och de kända formerna ur
/// databasen, delar meningarna i ord som klienten (<see cref="SpanishText.SentenceLookupWords"/>: versal bara mitt i meningen) och kör samma
/// <see cref="LookupResolver"/> som <c>GET /lookup</c>, en gång med bara exakt form ("före") och en gång med hela kedjan ("efter").
/// "Löst" = allt utom ett okänt ord med förslag. Inget nätverk, inga anrop mot API:t (och därmed ingen gräns på 60 uppslag per minut).
/// </summary>
public static class LookupCoverageStep
{
    public static async Task RunAsync(string connection, int courseId, string? outPath, int top, CancellationToken ct)
    {
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(connection).Options;
        await using var db = new ClozeDb(options);

        var texts = await db.Sentences.AsNoTracking().Where(s => s.CourseId == courseId).Select(s => s.Text).ToListAsync(ct);
        var glosses = (await db.WordGlosses.AsNoTracking().Where(g => g.CourseId == courseId).ToListAsync(ct))
            .Select(g => new GlossRow(g.Form, g.Sense, g.Lemma, g.PartOfSpeech, g.Gender, g.Glosses, g.Relation, g.Rank)).ToList();
        var known = await db.KnownForms.AsNoTracking().Where(k => k.CourseId == courseId).Select(k => k.Form).ToListAsync(ct);
        var ranks = await db.LemmaFrequencies.AsNoTracking().Where(f => f.CourseId == courseId).ToDictionaryAsync(f => f.Lemma, f => f.Rank, ct);
        Console.WriteLine($"{texts.Count} meningar, {glosses.Count} ordboksrader, {known.Count} kända former.");

        var tokens = new Dictionary<(string Word, bool Start), int>();
        foreach (var t in texts)
            foreach (var w in SpanishText.SentenceLookupWords(t)) tokens[w] = tokens.GetValueOrDefault(w) + 1;
        var totalTokens = tokens.Values.Sum();
        Console.WriteLine($"{totalTokens} ordförekomster, {tokens.Count} unika former (med versaler som i meningen; en versal först i meningen räknas inte som namn).");

        var lexicon = new InMemoryLexicon(glosses, known, ranks);
        var report = new StringBuilder();
        foreach (var (label, rules) in new[] { ("FÖRE (bara exakt form och pekare)", false), ("EFTER (hela fallback-kedjan, ADR 0023)", true) })
        {
            var resolver = new LookupResolver(lexicon, rules);
            var byRule = new Dictionary<string, (int Forms, int Tokens)>();
            var unresolved = new List<(string Form, int Count, Resolution R)>();
            foreach (var ((form, start), count) in tokens)
            {
                var r = await resolver.ResolveAsync(form, start, ct);
                if (r.Kind == ResultKind.Unknown) { unresolved.Add((form, count, r)); continue; }
                var key = r.Kind == ResultKind.Entry ? r.Rule ?? "exakt form" : r.Kind.ToString().ToLowerInvariant();
                var (f, tk) = byRule.GetValueOrDefault(key);
                byRule[key] = (f + 1, tk + count);
            }
            var resolvedForms = byRule.Values.Sum(v => v.Forms);
            var resolvedTokens = byRule.Values.Sum(v => v.Tokens);
            report.AppendLine($"=== {label} ===");
            report.AppendLine($"Lösta ordförekomster: {resolvedTokens} av {totalTokens} ({100.0 * resolvedTokens / totalTokens:0.00} %)");
            report.AppendLine($"Lösta unika former:   {resolvedForms} av {tokens.Count} ({100.0 * resolvedForms / tokens.Count:0.00} %)");
            foreach (var (rule, v) in byRule.OrderByDescending(x => x.Value.Tokens))
                report.AppendLine($"  {rule,-20} {v.Forms,7} former {v.Tokens,8} förekomster");

            var knownSet = known.ToHashSet(StringComparer.Ordinal);
            var byCause = unresolved.GroupBy(u => Cause(u.Form, knownSet, u.R)).OrderByDescending(g => g.Sum(x => x.Count));
            report.AppendLine($"Olösta: {unresolved.Count} unika former, {unresolved.Sum(u => u.Count)} förekomster, grupperade efter orsak:");
            foreach (var g in byCause)
            {
                report.AppendLine($"  {g.Key,-48} {g.Count(),7} former {g.Sum(x => x.Count),8} förekomster");
                foreach (var u in g.OrderByDescending(x => x.Count).Take(top))
                    report.AppendLine($"      {u.Form,-22} {u.Count,5}  {(u.R.Suggestions is { Count: > 0 } s ? "→ " + string.Join(", ", s) : "")}");
            }
            if (rules && outPath is not null)
                File.WriteAllLines(outPath, unresolved.OrderByDescending(u => u.Count).Select(u => $"{u.Form}\t{u.Count}\t{Cause(u.Form, knownSet, u.R)}\t{string.Join(",", u.R.Suggestions ?? [])}"));
            report.AppendLine();
        }
        Console.Write(report.ToString());
    }

    private static string Cause(string form, HashSet<string> known, Resolution r)
    {
        var lower = form.ToLowerInvariant();
        if (form != lower) return "versal, okänd form och inget namn";
        if (known.Contains(form)) return "känd form i korpusen, men utan ordbokspost eller regel";
        return r.Suggestions is { Count: > 0 } ? "okänd form, förslag finns" : "okänd form, inga förslag";
    }
}
