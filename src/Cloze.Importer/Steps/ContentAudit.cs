using System.Security.Cryptography;
using System.Text;

namespace Cloze.Importer.Steps;

/// <summary>
/// Innehållsgranskning (docs/CONTENT-QUALITY.md): ett upprepbart stickprov ur clozes.jsonl, bedömt av en granskare, och en rapport med
/// felandel per kategori. Steget <c>audit</c> har tre lägen: <c>sample</c> (dra stickprovet), <c>report</c> (felandel ur bedömningsfilen)
/// och <c>scan</c> (de automatiska reglerna över hela urvalet, se <see cref="ContentScan"/>).
/// <para>
/// Stickprovet dras med SHA-256 över (frö, mening, samling), alltså utan <c>System.Random</c>: samma data och frö ger samma stickprov på
/// vilken maskin som helst, och en mening som finns kvar efter en ändrad import hamnar i stickprovet igen (före/efter-jämförelsen).
/// </para>
/// </summary>
public static class ContentAudit
{
    public const string DefaultSeed = "q3-2026";

    /// <summary>Bedömningskoderna. Allt som inte är <c>ok</c> är ett fel i sin kategori; en lucka kan ha flera.</summary>
    public static readonly IReadOnlyDictionary<string, (string Group, string Meaning)> Codes = new Dictionary<string, (string, string)>
    {
        ["PROPN"] = ("Luckan", "egennamn eller namnliknande ord som övningsord"),
        ["NUM"] = ("Luckan", "siffra, räkneord eller datum"),
        ["INTJ"] = ("Luckan", "interjektion, hälsning eller utrop"),
        ["FUNC"] = ("Luckan", "funktionsord eller adverb utan eget ordförrådsvärde"),
        ["PHRASE"] = ("Luckan", "del av fast fras som kräver kontext"),
        ["MULTI"] = ("Luckan", "fler än ett rimligt rätt svar utan registrerat alternativ"),
        ["UNNAT"] = ("Meningen", "onaturlig, trasig eller dialektal spanska"),
        ["CTX"] = ("Meningen", "inte självständig (kräver sammanhang)"),
        ["TRANS"] = ("Meningen", "översättningen är fel eller för fri"),
        ["OFFEND"] = ("Meningen", "stötande eller olämpligt"),
        ["LEN"] = ("Meningen", "för kort eller för lång"),
        ["CHAR"] = ("Meningen", "avvikande tecken"),
        ["DUP"] = ("Meningen", "dubblett eller nästan-dubblett av en annan"),
        ["D_ALSO"] = ("Distraktorer", "en distraktor är också ett rimligt rätt svar"),
        ["D_POS"] = ("Distraktorer", "en distraktor har fel ordklass eller böjning"),
        ["D_EASY"] = ("Distraktorer", "en distraktor är uppenbart fel (för lätt)"),
        ["TAG"] = ("Grammatik", "grammatiktaggen stämmer inte med luckan"),
    };

    public sealed record Item(string Key, ClozeRecord Cloze, PairRecord Pair)
    {
        public string Stratum => Cloze.Collection;
        public string Gap => FilterStep.GapText(Pair, Cloze);
    }

    public static string KeyOf(ClozeRecord c) => $"{c.SentenceId}|{c.Collection}";

    private static string Hash(string seed, string key) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(seed + "|" + key)));

    /// <summary>
    /// Drar <paramref name="perStratum"/> luckor ur varje samling (<c>gram-</c>-samlingarna får <paramref name="perTrack"/>). Ordningen inom en samling
    /// är hashordning, så ett större stickprov med samma frö innehåller det mindre.
    /// </summary>
    public static List<Item> Sample(IEnumerable<ClozeRecord> clozes, IReadOnlyDictionary<long, PairRecord> pairs, int perStratum, int perTrack, string seed) =>
        clozes.Where(c => pairs.ContainsKey(c.SentenceId))
            .GroupBy(c => c.Collection)
            .OrderBy(g => g.Key, StringComparer.Ordinal)
            .SelectMany(g => g.OrderBy(c => Hash(seed, KeyOf(c)), StringComparer.Ordinal)
                .Take(g.Key.StartsWith("gram-", StringComparison.Ordinal) ? perTrack : perStratum)
                .Select(c => new Item(KeyOf(c), c, pairs[c.SentenceId])))
            .ToList();

    /// <summary>En rad per lucka för granskaren: allt som behövs för att bedöma luckan, meningen och distraktorerna.</summary>
    public static string ReviewLine(Item i)
    {
        var c = i.Cloze;
        var tag = c.GrammarTag is null ? "" : $" [{c.GrammarTag} {c.Morph}]";
        var alt = c.Alternatives is { Count: > 0 } ? $" alt={string.Join('/', c.Alternatives)}" : "";
        return $"{i.Key}\t{c.PartOfSpeech}\t{i.Gap}\t={c.Answer}\t{i.Pair.Translation}\t{string.Join(", ", c.Distractors)}{alt}{tag}";
    }

    // ---------- bedömningsfilen ----------

    /// <summary>Rad i bedömningsfilen: <c>mening|samling</c>, tabb, koder åtskilda av komma (tomt eller <c>ok</c> = utan anmärkning).</summary>
    public static Dictionary<string, HashSet<string>> ParseVerdicts(IEnumerable<string> lines)
    {
        var result = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        foreach (var raw in lines)
        {
            var line = raw.Trim();
            if (line.Length == 0 || line[0] == '#') continue;
            var parts = line.Split('\t', 2);
            var codes = parts.Length > 1
                ? parts[1].Split([',', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .Select(s => s.ToUpperInvariant()).Where(s => s != "OK").ToHashSet()
                : [];
            foreach (var code in codes)
                if (!Codes.ContainsKey(code)) throw new InvalidDataException($"Okänd bedömningskod '{code}' på raden '{line}'.");
            result[parts[0]] = codes;
        }
        return result;
    }

    /// <summary>Wilsons 95-procentiga intervall för en andel (ger ett användbart intervall även vid 0 av n).</summary>
    public static (double Low, double High) Wilson(int k, int n)
    {
        if (n == 0) return (0, 1);
        const double z = 1.96;
        var p = (double)k / n;
        var denom = 1 + z * z / n;
        var centre = (p + z * z / (2 * n)) / denom;
        var half = z * Math.Sqrt(p * (1 - p) / n + z * z / (4.0 * n * n)) / denom;
        return (Math.Max(0, centre - half), Math.Min(1, centre + half));
    }

    /// <summary>Felandel per kategori och samling som markdown. <paramref name="items"/> är stickprovet; bara bedömda luckor räknas.</summary>
    public static string Report(IReadOnlyList<Item> items, IReadOnlyDictionary<string, HashSet<string>> verdicts)
    {
        var judged = items.Where(i => verdicts.ContainsKey(i.Key)).ToList();
        var sb = new StringBuilder();
        var strata = judged.GroupBy(i => i.Stratum).OrderBy(g => g.Key, StringComparer.Ordinal).ToList();

        string Pct(int k, int n)
        {
            var (lo, hi) = Wilson(k, n);
            return $"{100.0 * k / Math.Max(1, n):0.0} % ({k}/{n}; {100 * lo:0}-{100 * hi:0})";
        }

        void Table(string title, IEnumerable<IGrouping<string, Item>> groups, Func<Item, bool> relevant, Func<Item, bool> anyError)
        {
            sb.AppendLine($"### {title}").AppendLine();
            sb.AppendLine("| Samling | Bedömda | Minst ett fel | " + string.Join(" | ", Codes.Where(k => k.Value.Group != "Grammatik").Select(k => k.Key)) + " |");
            sb.AppendLine("|---|---|---|" + string.Concat(Codes.Where(k => k.Value.Group != "Grammatik").Select(_ => "---|")));
            foreach (var g in groups)
            {
                var rows = g.Where(relevant).ToList();
                if (rows.Count == 0) continue;
                sb.Append($"| {g.Key} | {rows.Count} | {Pct(rows.Count(anyError), rows.Count)} |");
                foreach (var code in Codes.Where(k => k.Value.Group != "Grammatik").Select(k => k.Key))
                    sb.Append($" {rows.Count(r => verdicts[r.Key].Contains(code))} |");
                sb.AppendLine();
            }
            sb.AppendLine();
        }

        Table("Frekvenssamlingar", strata.Where(g => !g.Key.StartsWith("gram-", StringComparison.Ordinal)),
            _ => true, i => verdicts[i.Key].Count > 0);
        Table("Grammatikspår", strata.Where(g => g.Key.StartsWith("gram-", StringComparison.Ordinal)),
            _ => true, i => verdicts[i.Key].Count > 0);

        sb.AppendLine("### Felandel per kategori (alla bedömda)").AppendLine();
        sb.AppendLine("| Kod | Betydelse | Antal | Andel (95 % Wilson) |").AppendLine("|---|---|---|---|");
        foreach (var (code, (_, meaning)) in Codes)
        {
            var k = judged.Count(i => verdicts[i.Key].Contains(code));
            if (code == "TAG") { var gram = judged.Where(i => i.Cloze.GrammarTag is not null).ToList(); sb.AppendLine($"| {code} | {meaning} (bara gram-) | {k} | {Pct(k, gram.Count)} |"); }
            else sb.AppendLine($"| {code} | {meaning} | {k} | {Pct(k, judged.Count)} |");
        }
        return sb.ToString();
    }

    // ---------- före/efter ----------

    public sealed record Comparison(int Judged, int Removed, int Changed, int Unchanged,
        int ErrorsBefore, int ErrorsRemoved, int ErrorsChanged, int ErrorsKept, int CleanRemoved, int CleanChanged);

    /// <summary>
    /// Jämför ett bedömt stickprov med ett nytt urval (<paramref name="after"/>, efter en ändrad import). En lucka är <i>borta</i> om meningen inte längre finns i
    /// samlingen, <i>ändrad</i> om svaret eller distraktorerna skiljer sig, annars <i>oförändrad</i>. De bedömda felen som tagits bort eller ändrats är
    /// de som reglerna träffat; en ändrad lucka är obedömd (den måste bedömas om, se rapporten), medan de oförändrade behåller sitt gamla omdöme.
    /// </summary>
    public static Comparison Compare(IReadOnlyList<Item> sample, IReadOnlyDictionary<string, HashSet<string>> verdicts, IEnumerable<ClozeRecord> after)
    {
        var now = after.GroupBy(KeyOf).ToDictionary(g => g.Key, g => g.First());
        int removed = 0, changed = 0, unchanged = 0, errBefore = 0, errRemoved = 0, errChanged = 0, errKept = 0, cleanRemoved = 0, cleanChanged = 0, judged = 0;
        foreach (var i in sample.Where(i => verdicts.ContainsKey(i.Key)))
        {
            judged++;
            var bad = verdicts[i.Key].Count > 0;
            if (bad) errBefore++;
            if (!now.TryGetValue(i.Key, out var c)) { removed++; if (bad) errRemoved++; else cleanRemoved++; continue; }
            var same = c.Answer == i.Cloze.Answer && c.Distractors.SequenceEqual(i.Cloze.Distractors) && c.CharStart == i.Cloze.CharStart;
            if (same) { unchanged++; if (bad) errKept++; }
            else { changed++; if (bad) errChanged++; else cleanChanged++; }
        }
        return new Comparison(judged, removed, changed, unchanged, errBefore, errRemoved, errChanged, errKept, cleanRemoved, cleanChanged);
    }

    // ---------- automatisk genomsökning ----------

    /// <summary>De automatiska kontrollernas utfall per samling: antal luckor och antal som träffas av varje regel (en lucka kan träffas av flera).</summary>
    public sealed record ScanResult(string Collection, int Clozes, IReadOnlyDictionary<string, int> Hits);

    public static readonly string[] ScanChecks =
    [
        "olämplig mening (svordom, sex, självmord)", "avvikande tecken", "siffror i meningen", "kort (< 4 ord)", "lång (> 18 ord)", "översättningen följer inte meningen",
        "luckord: interjektion eller hälsning", "luckord: funktionsadverb", "luckord: känt stavfel", "luckord: stor bokstav mitt i meningen", "luckord i stelnat uttryck",
        "distraktor: olämpligt ord", "distraktor: samma slutna mängd som svaret", "distraktor: synonym till svaret",
        "pretéritum/imperfekt: motsatt tempus som distraktor utan tidsangivelse", "imperativ: ingen tilltalsform och inga alternativ",
        "nästan-dubblett av en tidigare mening i samlingen",
    ];

    private static readonly System.Text.RegularExpressions.Regex ImperfectEnding = new(@"(aba|abas|ábamos|aban|(?<!r)ía|(?<!r)ías|(?<!r)íamos|(?<!r)ían)$", System.Text.RegularExpressions.RegexOptions.Compiled);
    private static readonly System.Text.RegularExpressions.Regex PreteriteEnding = new(@"((?<!r)é|ó|aste|iste|aron|ieron|ió)$", System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>
    /// Kör de deterministiska reglerna (samma som importen använder) över ett färdigt urval, utan att ändra det. Mätningen är den samma före och efter en ändring
    /// i importen, så träffarna kan jämföras rakt av; vad en träff betyder för en elev avgörs av granskningen (<see cref="Report"/>).
    /// </summary>
    public static List<ScanResult> Scan(IEnumerable<ClozeRecord> clozes, IReadOnlyDictionary<long, PairRecord> pairs)
    {
        var results = new List<ScanResult>();
        foreach (var g in clozes.GroupBy(c => c.Collection).OrderBy(g => g.Key, StringComparer.Ordinal))
        {
            var hits = ScanChecks.ToDictionary(c => c, _ => 0);
            var dupes = new ContentRules.DuplicateIndex();
            var n = 0;
            foreach (var c in g)
            {
                if (!pairs.TryGetValue(c.SentenceId, out var p)) continue;
                n++;
                void Hit(string check) => hits[check]++;
                var words = PairStep.WordCount(p.Text);
                var plainWords = ContentRules.PlainWords(p.Text);
                if (ContentRules.Assess(p.Text, p.Translation) != Offense.None) Hit(ScanChecks[0]);
                if (ContentRules.HasOddCharacters(p.Text) || ContentRules.HasOddCharacters(p.Translation)) Hit(ScanChecks[1]);
                if (p.Text.Any(char.IsDigit)) Hit(ScanChecks[2]);
                if (words < 4) Hit(ScanChecks[3]);
                if (words > 18) Hit(ScanChecks[4]);
                var ratio = (double)words / Math.Max(1, PairStep.WordCount(p.Translation));
                if (ratio < 0.5 || ratio > 2.0) Hit(ScanChecks[5]);

                var answer = c.Answer;
                var isGrammar = c.GrammarTag is not null;
                if (!isGrammar)
                {
                    if (ContentRules.IsInterjection(answer)) Hit(ScanChecks[6]);
                    if (c.PartOfSpeech == "ADV" && ContentRules.IsFunctionAdverb(answer)) Hit(ScanChecks[7]);
                }
                if (ContentRules.IsKnownMisspelling(answer)) Hit(ScanChecks[8]);
                var before = p.Text[..Math.Min(c.CharStart, p.Text.Length)].TrimEnd();
                if (!isGrammar && before.Length > 0 && char.IsUpper(answer[0]) && !".!?¡¿\"«“—-:(".Contains(before[^1])) Hit(ScanChecks[9]);
                var index = plainWords.IndexOf(ContentRules.Plain(answer));
                if (index >= 0 && !isGrammar && ContentRules.InFixedPhrase(plainWords, index)) Hit(ScanChecks[10]);

                if (c.Distractors.Any(ContentRules.IsBlockedWord)) Hit(ScanChecks[11]);
                if (!isGrammar && c.Distractors.Any(d => ContentRules.SameClosedSet(c.Lemma, d))) Hit(ScanChecks[12]);
                if (!isGrammar && c.Distractors.Any(d => ContentRules.AreSynonyms(c.Lemma, d))) Hit(ScanChecks[13]);
                if (c.GrammarTag == GrammarTags.Preteritum && !ContentRules.HasAspectCue(p.Text) && c.Distractors.Any(d => ImperfectEnding.IsMatch(d.ToLowerInvariant()))) Hit(ScanChecks[14]);
                if (c.GrammarTag == GrammarTags.Imperfekt && !ContentRules.HasAspectCue(p.Text) && c.Distractors.Any(d => PreteriteEnding.IsMatch(d.ToLowerInvariant()))) Hit(ScanChecks[14]);
                if (c.GrammarTag == GrammarTags.Imperativ && !ContentRules.HasAddresseeCue(p.Text) && (c.Alternatives is null || c.Alternatives.Count == 0)) Hit(ScanChecks[15]);
                if (!dupes.TryAdd(p.Text)) Hit(ScanChecks[16]);
            }
            results.Add(new ScanResult(g.Key, n, hits));
        }
        return results;
    }

    public static string ScanReport(IReadOnlyList<ScanResult> results)
    {
        var sb = new StringBuilder();
        sb.AppendLine("| Kontroll | " + string.Join(" | ", results.Select(r => $"{r.Collection} ({r.Clozes})")) + " | Totalt |");
        sb.AppendLine("|---|" + string.Concat(results.Select(_ => "---|")) + "---|");
        foreach (var check in ScanChecks)
            sb.AppendLine($"| {check} | " + string.Join(" | ", results.Select(r => r.Hits[check])) + $" | {results.Sum(r => r.Hits[check])} |");
        return sb.ToString();
    }
}
