namespace Cloze.Importer.Steps;

/// <summary>Steg 2: para ihop spanska meningar med en engelsk översättning via links.csv.</summary>
public static class PairStep
{
    public const int MinWords = 3;
    public const int MaxWords = 20;

    public record Row(long Id, string Text, string Author);

    /// <summary>
    /// Tatoebas <c>*_sentences_detailed.tsv</c>: id, språk, text, användarnamn, tillagd, ändrad. Användarnamnet är <c>\N</c> för
    /// meningar utan ägare.
    /// </summary>
    public static IEnumerable<Row> ParseDetailed(IEnumerable<string> lines)
    {
        foreach (var line in lines)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            var p = line.Split('\t');
            if (p.Length < 3 || !long.TryParse(p[0], out var id)) continue;
            var author = p.Length > 3 && p[3] is not ("" or "\\N") ? p[3] : "okänd";
            yield return new Row(id, p[2].Trim(), author);
        }
    }

    public static int WordCount(string text) =>
        text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length;

    /// <summary>
    /// Para: har en mening flera översättningar väljs den kortaste. Meningar under 3 eller över 20 ord slängs,
    /// liksom dubbletter av samma spanska text (den med lägst id behålls).
    /// </summary>
    public static List<PairRecord> Pair(
        IEnumerable<Row> spanish,
        IEnumerable<(long From, long To)> links,
        IReadOnlyDictionary<long, Row> english)
    {
        var candidates = spanish
            .Where(s => WordCount(s.Text) is >= MinWords and <= MaxWords)
            .ToDictionary(s => s.Id);

        var best = new Dictionary<long, Row>();
        foreach (var (from, to) in links)
        {
            if (!candidates.ContainsKey(from) || !english.TryGetValue(to, out var en)) continue;
            if (!best.TryGetValue(from, out var current)
                || en.Text.Length < current.Text.Length
                || (en.Text.Length == current.Text.Length && en.Id < current.Id))
                best[from] = en;
        }

        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var result = new List<PairRecord>();
        foreach (var id in best.Keys.OrderBy(k => k))
        {
            var es = candidates[id];
            if (!seen.Add(es.Text)) continue;
            var en = best[id];
            result.Add(new PairRecord(es.Id, es.Text, en.Id, en.Text, es.Author, en.Author));
        }
        return result;
    }

    public static void Run(WorkDir work)
    {
        var spanish = ParseDetailed(File.ReadLines(work.SpaSentences)).ToList();
        var wanted = spanish.Where(s => WordCount(s.Text) is >= MinWords and <= MaxWords).Select(s => s.Id).ToHashSet();

        var links = new List<(long, long)>();
        foreach (var line in File.ReadLines(work.Links))
        {
            var p = line.Split('\t');
            if (p.Length >= 2 && long.TryParse(p[0], out var a) && long.TryParse(p[1], out var b) && wanted.Contains(a))
                links.Add((a, b));
        }

        var targets = links.Select(l => l.Item2).ToHashSet();
        var english = ParseDetailed(File.ReadLines(work.EngSentences))
            .Where(r => targets.Contains(r.Id))
            .ToDictionary(r => r.Id);

        var pairs = Pair(spanish, links, english);
        Jsonl.Write(work.Pairs, pairs);
        Console.WriteLine($"Para: {pairs.Count} meningspar av {spanish.Count} spanska meningar -> {work.Pairs}");
    }
}
