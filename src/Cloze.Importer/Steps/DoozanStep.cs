using System.Text.RegularExpressions;

namespace Cloze.Importer.Steps;

/// <summary>
/// Källan <c>doozan</c>: <see href="https://github.com/doozan/spanish_data">doozan/spanish_data</see> har ett utdrag av Tatoeba
/// (engelska–spanska par, CC BY 2.0 FR) på GitHub. Används när tatoeba.org inte går att nå. <c>fetch --source doozan</c> hämtar
/// filen och <c>pair --source doozan</c> gör om den till pairs.jsonl; resten av kedjan är densamma.
/// <para>
/// <c>sentences.tsv</c> har sex kolumner: engelska, spanska, attribution ("... #&lt;engelskt id&gt; (författare) &amp; #&lt;spanskt id&gt;
/// (författare)"), engelsk författares nivå, spansk författares nivå (0 = okänd, 4–6 = Tatoebas självrapporterade nivåer) och taggar.
/// </para>
/// </summary>
public static class DoozanStep
{
    public const string SentencesUrl = "https://raw.githubusercontent.com/doozan/spanish_data/master/sentences.tsv";
    public static readonly string[] AllowedHosts = ["raw.githubusercontent.com"];

    /// <summary>Filen är ca 42 MB; gränserna är väl över det men stoppar en felaktig eller utbytt källa.</summary>
    public const long MaxSentencesBytes = 200L * 1024 * 1024;
    public const long MaxFrequencyBytes = 20L * 1024 * 1024;

    /// <summary>Lägsta nivå för den spanska författaren (Tatoebas självrapporterade 1–6; 0 = okänd räknas som för låg).</summary>
    public const int DefaultMinLevel = 5;

    private static readonly Regex Attribution = new(@"#([0-9]+) \(([^)]*)\) & #([0-9]+) \(([^)]*)\)", RegexOptions.CultureInvariant);

    public sealed record Stats(int Read, int Kept, int Broken, int NoAttribution, int LowLevel, int OutsideLength, int Duplicates)
    {
        public override string ToString() =>
            $"{Kept} par av {Read} rader; bort: {Broken} trasiga, {NoAttribution} utan attribution, {LowLevel} med för låg nivå, " +
            $"{OutsideLength} utanför {PairStep.MinWords}–{PairStep.MaxWords} ord, {Duplicates} dubbletter";
    }

    /// <summary>
    /// Konverterar raderna. Behåller bara rader med komplett attribution där den spanska författaren har minst
    /// <paramref name="minLevel"/>, med 3–20 ord, och släpper dubbletter (samma spanska id eller samma text,
    /// skiftlägesokänsligt; den första behålls).
    /// </summary>
    public static (List<PairRecord> Pairs, Stats Stats) Convert(IEnumerable<string> lines, int minLevel = DefaultMinLevel)
    {
        var seenIds = new HashSet<long>();
        var seenText = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var pairs = new List<PairRecord>();
        int read = 0, broken = 0, noAttr = 0, low = 0, dup = 0, length = 0;

        foreach (var line in lines)
        {
            read++;
            var p = line.Split('\t');
            if (p.Length != 6) { broken++; continue; }
            var en = p[0].Trim();
            var es = p[1].Trim();
            if (en.Length == 0 || es.Length == 0) { broken++; continue; }

            var m = Attribution.Match(p[2]);
            if (!m.Success || !long.TryParse(m.Groups[1].Value, out var enId) || !long.TryParse(m.Groups[3].Value, out var esId))
            {
                noAttr++;
                continue;
            }
            if (p[4].Length == 0 || !p[4].All(char.IsAsciiDigit) || !int.TryParse(p[4], out var level) || level < minLevel) { low++; continue; }
            if (PairStep.WordCount(es) is < PairStep.MinWords or > PairStep.MaxWords) { length++; continue; }
            if (seenIds.Contains(esId) || !seenText.Add(es)) { dup++; continue; }
            seenIds.Add(esId);

            pairs.Add(new PairRecord(esId, es, enId, en, m.Groups[4].Value, m.Groups[2].Value));
        }
        return (pairs, new Stats(read, pairs.Count, broken, noAttr, low, length, dup));
    }

    public static void Run(WorkDir work, int minLevel = DefaultMinLevel)
    {
        if (!File.Exists(work.DoozanSentences))
            throw new FileNotFoundException("Hittar inte doozan-filen. Kör först: fetch --source doozan", work.DoozanSentences);
        var (pairs, stats) = Convert(File.ReadLines(work.DoozanSentences), minLevel);
        Jsonl.Write(work.Pairs, pairs);
        Console.WriteLine($"Para (doozan, nivå >= {minLevel}): {stats} -> {work.Pairs}");
    }

    public static async Task FetchAsync(WorkDir work, bool force, HttpClient? http = null, CancellationToken ct = default)
    {
        Directory.CreateDirectory(work.Raw);
        var own = http is null;
        http ??= SafeDownload.CreateClient();
        try
        {
            await Get(http, SentencesUrl, work.DoozanSentences, MaxSentencesBytes, force, ct);
            await Get(http, FetchStep.FrequencyUrl, work.FrequencyList, MaxFrequencyBytes, force, ct);
        }
        finally
        {
            if (own) http.Dispose();
        }
    }

    private static async Task Get(HttpClient http, string url, string target, long max, bool force, CancellationToken ct)
    {
        if (File.Exists(target) && !force) { Console.WriteLine($"Finns redan: {target}"); return; }
        Console.WriteLine($"Hämtar {url}");
        var bytes = await SafeDownload.DownloadAsync(http, url, target, max, AllowedHosts, ct);
        Console.WriteLine($"  {bytes / 1024} kB -> {target}");
    }
}
