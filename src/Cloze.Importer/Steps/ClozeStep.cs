using System.Text.Json;

namespace Cloze.Importer.Steps;

/// <summary>Steg 5: välj lucka och distraktorer för varje mening.</summary>
public static class ClozeStep
{
    private static readonly HashSet<string> ContentPos = ["NOUN", "VERB", "ADJ", "ADV"];
    public const int MinAnswerLength = 3;

    /// <summary>Samlingar efter lemmats frekvensrang. Icke överlappande så att ingen mening dyker upp i två samlingar.</summary>
    public static string CollectionFor(int rank) => rank switch
    {
        <= 1000 => "top-1000",
        <= 2000 => "top-2000",
        <= 5000 => "top-5000",
        _ => "top-20000",
    };

    internal sealed record PoolEntry(string Form, string Lemma, int Rank);

    /// <summary>Distraktorpoolerna och ordformernas kända böjningar, byggda en gång över hela korpusen (delas med <see cref="GrammarStep"/>).</summary>
    internal sealed record Pools(
        Dictionary<(string Pos, string Morph), List<PoolEntry>> ByMorph,
        Dictionary<string, List<PoolEntry>> ByPos,
        Dictionary<string, HashSet<(string Pos, string Morph)>> MorphsOfForm);

    internal static Pools BuildPools(IReadOnlyList<SentenceTokens> sentences, IReadOnlyDictionary<string, int> lemmaRanks)
    {
        // Pool per (ordklass, morfologi) och per ordklass, sorterad på rang, så att distraktorer kan väljas
        // med samma böjning och närliggande frekvens.
        var byMorph = new Dictionary<(string Pos, string Morph), List<PoolEntry>>();
        var byPos = new Dictionary<string, List<PoolEntry>>();
        var seenForms = new HashSet<(string, string, string)>();
        // Alla ordformer med de (ordklass, böjning) de förekommit med, för att kunna kontrollera att ett alternativ har samma som svaret.
        var morphsOfForm = new Dictionary<string, HashSet<(string Pos, string Morph)>>(StringComparer.Ordinal);

        foreach (var s in sentences)
            foreach (var t in s.Tokens)
            {
                if (t.IsAlpha && string.IsNullOrEmpty(t.Ent))
                {
                    var key = t.Text.ToLowerInvariant();
                    if (!morphsOfForm.TryGetValue(key, out var set)) morphsOfForm[key] = set = [];
                    set.Add((t.Pos, t.Morph));
                }
                if (!IsCandidateToken(t, lemmaRanks, out var rank)) continue;
                var form = t.Text.ToLowerInvariant();
                if (!seenForms.Add((t.Pos, t.Morph, form))) continue;
                var e = new PoolEntry(form, t.Lemma, rank);
                (byMorph.TryGetValue((t.Pos, t.Morph), out var l1) ? l1 : byMorph[(t.Pos, t.Morph)] = []).Add(e);
                (byPos.TryGetValue(t.Pos, out var l2) ? l2 : byPos[t.Pos] = []).Add(e);
            }
        foreach (var l in byMorph.Values.Concat(byPos.Values))
            l.Sort((a, b) => a.Rank != b.Rank ? a.Rank.CompareTo(b.Rank) : string.CompareOrdinal(a.Form, b.Form));

        return new Pools(byMorph, byPos, morphsOfForm);
    }

    /// <summary>
    /// Kandidater för luckor, och en pool av ordformer att hämta distraktorer ur. Med <paramref name="distractorFilter"/> hoppas
    /// distraktorer över som korpusen visar passar lika bra som svaret (nästa kandidat i frekvensordning tar då platsen), och en
    /// lucka som inte får tre distraktorer faller bort.
    /// </summary>
    public static List<ClozeRecord> Select(
        IReadOnlyList<SentenceTokens> sentences,
        IReadOnlyDictionary<string, int> lemmaRanks,
        DistractorFilter? distractorFilter = null,
        AlternativeFinder? alternativeFinder = null)
    {
        var pools = BuildPools(sentences, lemmaRanks);
        var byMorph = pools.ByMorph;
        var byPos = pools.ByPos;
        var morphsOfForm = pools.MorphsOfForm;

        var result = new List<ClozeRecord>();
        foreach (var s in sentences)
        {
            // Det mest sällsynta innehållsordet som låter sig gissas. Förekommer samma ordform två gånger är luckan tvetydig.
            var formCounts = s.Tokens.GroupBy(t => t.Text.ToLowerInvariant()).ToDictionary(g => g.Key, g => g.Count());
            var best = -1;
            var bestRank = -1;
            for (var i = 0; i < s.Tokens.Count; i++)
            {
                var t = s.Tokens[i];
                if (!IsCandidateToken(t, lemmaRanks, out var rank)) continue;
                if (formCounts[t.Text.ToLowerInvariant()] > 1) continue;
                if (rank > bestRank) { best = i; bestRank = rank; }
            }
            if (best < 0) continue;

            var token = s.Tokens[best];
            // Ord som korpusen visar fungerar i luckan med samma betydelse är aldrig distraktorer, vilken ordklass och böjning de än har.
            var siblings = alternativeFinder?.Find(s.Id, token.Start) ?? [];
            var rejectedBefore = distractorFilter?.Stats.Rejected ?? 0;
            var distractors = PickDistractors(token, bestRank, byMorph, byPos,
                d => siblings.Contains(d) || (distractorFilter?.Rejects(s.Id, token.Start, d) ?? false));
            if (distractorFilter is not null && distractorFilter.Stats.Rejected > rejectedBefore)
            {
                distractorFilter.Stats.ClozesWithRejection++;
                if (distractors.Count < 3) distractorFilter.Stats.ClozesDropped++;
            }
            if (distractors.Count < 3) continue;

            var alternatives = AcceptableAlternatives(token, siblings, distractors, morphsOfForm);

            result.Add(new ClozeRecord(
                s.Id, token.Lemma, token.Text.ToLowerInvariant(), token.Pos, best,
                token.Start, token.End - token.Start, token.Text,
                distractors.Select(d => MatchCase(d, token.Text)).ToList(),
                bestRank, CollectionFor(bestRank), alternatives, GrammarTag: null, Morph: GrammarTagger.MorphOf(s.Tokens, best)));
        }
        return result;
    }

    /// <summary>Högst så här många alternativ per lucka. Fler vore mest brus, och varje alternativ är en dörr för fel svar att slinka igenom.</summary>
    public const int MaxAlternatives = 5;

    /// <summary>
    /// Alternativen för en lucka: de syskonord (<see cref="AlternativeFinder"/>) som har <b>samma ordklass och böjning</b> som svaret
    /// (annars är det ett annat tempus, person eller kön, alltså ett fel svar även om meningen finns). Svaret, ord som bara skiljer sig
    /// från svaret på accent (verdict <c>accent</c>) och distraktorerna räknas bort; det senare är en säkerhetsspärr, eftersom syskonord
    /// redan hålls utanför distraktorerna.
    /// </summary>
    internal static List<string> AcceptableAlternatives(
        TokenRecord answer, IReadOnlyList<string> siblings, IReadOnlyList<string> distractors,
        IReadOnlyDictionary<string, HashSet<(string Pos, string Morph)>> morphsOfForm)
    {
        var form = answer.Text.ToLowerInvariant();
        var plain = Cloze.Core.Grading.AnswerChecker.StripAccents(form);
        var taken = distractors.Select(d => d.ToLowerInvariant()).ToHashSet();
        return siblings
            .Where(w => w != form && !taken.Contains(w) && Cloze.Core.Grading.AnswerChecker.StripAccents(w) != plain
                        && morphsOfForm.TryGetValue(w, out var morphs) && morphs.Contains((answer.Pos, answer.Morph)))
            .OrderBy(w => w, StringComparer.Ordinal).Take(MaxAlternatives).ToList();
    }

    /// <summary>Inget egennamn, ingen siffra, bara riktiga innehållsord inom topp 20 000.</summary>
    internal static bool IsCandidateToken(TokenRecord t, IReadOnlyDictionary<string, int> ranks, out int rank)
    {
        rank = 0;
        if (!t.IsAlpha || t.Text.Length < MinAnswerLength) return false;
        if (!ContentPos.Contains(t.Pos)) return false;
        if (!string.IsNullOrEmpty(t.Ent)) return false;
        if (!ranks.TryGetValue(t.Lemma, out rank)) return false;
        return rank <= RankStep.RareAfterRank;
    }

    /// <summary>Tre ord med samma ordklass och närliggande frekvensrang, helst samma böjning.</summary>
    internal static List<string> PickDistractors(
        TokenRecord answer, int rank,
        Dictionary<(string Pos, string Morph), List<PoolEntry>> byMorph,
        Dictionary<string, List<PoolEntry>> byPos,
        Func<string, bool>? rejects = null)
    {
        var form = answer.Text.ToLowerInvariant();
        var picked = new List<PoolEntry>();
        var lemmas = new HashSet<string> { answer.Lemma };

        void Fill(List<PoolEntry>? pool)
        {
            if (pool is null || picked.Count >= 3) return;
            foreach (var e in pool.Where(e => e.Form != form && !lemmas.Contains(e.Lemma))
                         .OrderBy(e => Math.Abs(e.Rank - rank)).ThenBy(e => e.Form, StringComparer.Ordinal))
            {
                if (picked.Count >= 3) break;
                if (rejects is not null && rejects(e.Form)) continue;
                if (lemmas.Add(e.Lemma)) picked.Add(e);
            }
        }

        Fill(byMorph.GetValueOrDefault((answer.Pos, answer.Morph)));
        Fill(byPos.GetValueOrDefault(answer.Pos));
        return picked.Select(p => p.Form).ToList();
    }

    internal static string MatchCase(string distractor, string answer) =>
        answer.Length > 0 && char.IsUpper(answer[0]) && distractor.Length > 0
            ? char.ToUpperInvariant(distractor[0]) + distractor[1..]
            : distractor;

    public const int DefaultMaxSentences = 10_000;
    public const int DefaultPerLemma = 2;

    /// <summary>Sentenslängd (ord) som är bäst för övning: tillräckligt mycket sammanhang utan att bli en textmassa.</summary>
    public const int IdealWords = 8;

    /// <summary>
    /// Urval: Tatoeba har hundratusentals meningspar, men appen siktar på ~10 000. Utan urval skulle LLM-filtret och TTS köras på allt
    /// och bli dyrt. Högst <paramref name="perLemma"/> meningar per ord (variation i stället för tio meningar om samma ord), de
    /// som har en längd nära <see cref="IdealWords"/> först, och sedan de vanligaste orden först tills <paramref name="max"/> är nått.
    /// </summary>
    public static List<ClozeRecord> Curate(
        IEnumerable<ClozeRecord> clozes,
        IReadOnlyDictionary<long, PairRecord> pairs,
        int max = DefaultMaxSentences,
        int perLemma = DefaultPerLemma)
    {
        int Words(ClozeRecord c) => pairs.TryGetValue(c.SentenceId, out var p) ? PairStep.WordCount(p.Text) : IdealWords;

        var picked = clozes
            .GroupBy(c => c.Lemma)
            .SelectMany(g => g
                .OrderBy(c => Math.Abs(Words(c) - IdealWords))
                .ThenBy(c => c.SentenceId)
                .Take(Math.Max(1, perLemma)));

        return picked
            .OrderBy(c => c.FrequencyRank)
            .ThenBy(c => c.SentenceId)
            .Take(Math.Max(0, max))
            .ToList();
    }

    public static void Run(WorkDir work, int max = DefaultMaxSentences, int perLemma = DefaultPerLemma, DistractorCheckOptions? check = null)
    {
        var ranks = JsonSerializer.Deserialize<Dictionary<string, int>>(File.ReadAllText(work.LemmaRanks)) ?? [];
        var sentences = Jsonl.Read<SentenceTokens>(work.Tokens).ToList();
        var pairList = Jsonl.Read<PairRecord>(work.Pairs).ToList();

        DistractorFilter? filter = check is { Mode: not DistractorCheckMode.Off } ? new DistractorFilter(pairList, check) : null;
        var finder = new AlternativeFinder(pairList);
        var all = Select(sentences, ranks, filter, finder);
        Jsonl.Write(work.ClozesAll, all);
        if (filter is not null)
            Console.WriteLine($"Distraktorkontroll ({check!.Mode}, minst {check.MinCount} förekomst i korpusen): {filter.Stats}");

        var pairs = pairList.ToDictionary(p => p.Id);
        var clozes = Curate(all, pairs, max, perLemma);
        Jsonl.Write(work.Clozes, clozes);

        Console.WriteLine($"Luckor: {all.Count} möjliga av {sentences.Count} meningar. Urval: {clozes.Count} (högst {perLemma} per ord, max {max}) -> {work.Clozes}");
        foreach (var g in clozes.GroupBy(c => c.Collection).OrderBy(g => g.Key))
            Console.WriteLine($"  {g.Key}: {g.Count()}");
    }
}
