using System.Text.Json;

namespace Cloze.Importer.Steps;

/// <summary>
/// Steg 4: frekvensrankning. Lemman rankas mot en frekvenslista byggd på undertexter (OpenSubtitles), som speglar
/// talad spanska bättre än Tatoeba själv. Lemman utanför topp 20 000 räknas som sällsynta.
/// </summary>
public static class RankStep
{
    public const int RareAfterRank = 20_000;

    /// <param name="frequencyLines">Rader som "ord antal".</param>
    /// <param name="formLemmas">Ordform -> lemma. Former som saknas räknas som sitt eget lemma.</param>
    public static Dictionary<string, int> Rank(IEnumerable<string> frequencyLines, IReadOnlyDictionary<string, string> formLemmas) =>
        RankWithCounts(frequencyLines, formLemmas).Ranks;

    /// <summary>
    /// Som <see cref="Rank"/>, men ger också antalet förekomster per lemma (summerat över lemmats former i listan). Antalen är
    /// nämnaren och täljaren i ordförrådstäckningen: andel av löpande text som ett lemma står för.
    /// </summary>
    public static (Dictionary<string, int> Ranks, Dictionary<string, long> Counts) RankWithCounts(IEnumerable<string> frequencyLines, IReadOnlyDictionary<string, string> formLemmas)
    {
        var entries = new List<(string Form, long Count)>();
        foreach (var line in frequencyLines)
        {
            var parts = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 2 || !long.TryParse(parts[1], out var n)) continue;
            var form = parts[0].ToLowerInvariant();
            if (!form.All(char.IsLetter)) continue; // siffror, skiljetecken, ord med bindestreck
            entries.Add((form, n));
        }

        // Ett lemma måste självt vara ett belagt ord i listan. spaCy lemmatiserar ibland imperativ med pronomen till ord som inte finns
        // ("olvídalo" -> "olvídalir", "dijiste" -> "dijistar"); de formerna räknas då som sitt eget lemma i stället för att ge
        // luckor med ett påhittat grundord.
        var attested = entries.Select(e => e.Form).ToHashSet();
        var counts = new Dictionary<string, long>();
        foreach (var (form, n) in entries)
        {
            var lemma = formLemmas.TryGetValue(form, out var l) && l.Length > 0 && attested.Contains(l) ? l : form;
            counts[lemma] = counts.GetValueOrDefault(lemma) + n;
        }

        var ranks = counts
            .OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key, StringComparer.Ordinal)
            .Select((kv, i) => (kv.Key, Rank: i + 1))
            .ToDictionary(x => x.Key, x => x.Rank);
        return (ranks, counts);
    }

    public static void Run(WorkDir work)
    {
        var forms = File.Exists(work.FormLemmas)
            ? JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(work.FormLemmas)) ?? []
            : [];
        if (forms.Count == 0)
            Console.WriteLine("Varning: form_lemmas.json saknas eller är tom; ranken räknas på ordformer, inte lemman.");

        var (ranks, counts) = RankWithCounts(File.ReadLines(work.FrequencyList), forms);
        File.WriteAllText(work.LemmaRanks, JsonSerializer.Serialize(ranks, Jsonl.Options));
        File.WriteAllText(work.LemmaCounts, JsonSerializer.Serialize(counts.OrderBy(kv => ranks[kv.Key]).ToDictionary(kv => kv.Key, kv => kv.Value), Jsonl.Options));
        Console.WriteLine($"Rank: {ranks.Count} lemman -> {work.LemmaRanks}, {work.LemmaCounts}");
    }
}
