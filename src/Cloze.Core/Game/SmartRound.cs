namespace Cloze.Core.Game;

/// <summary>Varför ett kort kom med i "Dagens runda" (ADR 0016). Strängarna är API-kontraktet (<c>CardDto.Reason</c>).</summary>
public enum SmartReason { Due, Weak, New, Mine }

public static class SmartReasonExtensions
{
    public static string ToWire(this SmartReason r) => r switch
    {
        SmartReason.Due => "due",
        SmartReason.Weak => "weak",
        SmartReason.New => "new",
        _ => "mine",
    };
}

/// <summary>Ett kort som en källa föreslår. <paramref name="Lemma"/> används bara för att inte ge två nya kort på samma ord.</summary>
/// <param name="IsNew">Kortet har aldrig setts (räknas mot dagens gräns för nya kort); annars är det en repetition.</param>
/// <param name="UniqueLemma">Kortet får inte komma på ett lemma som redan finns i rundan (nya frekvensord; grammatikspåren är undantagna).</param>
public sealed record SmartCandidate(long ClozeId, long SentenceId, SmartReason Reason, bool IsNew, string Lemma = "", bool UniqueLemma = false, string? Label = null);

/// <summary>
/// "Dagens runda" (E15-05, ADR 0016): en deterministisk blandning som appen väljer åt användaren. Ren funktion av tre kandidatlistor
/// (förfallna, svaga punkter, nya) och gränserna, så att den går att testa utan databas.
///
/// Kvot: 60 % förfallna, 20 % svaga grammatikpunkter, 20 % nya (största-rest-metoden, så att summan alltid blir rundstorleken).
/// Tar en källa slut eller hindrar en gräns den, omfördelas det som blev över i prioritetsordningen förfallna, svaga punkter, nya.
/// Samma kort tas aldrig två gånger: varken samma lucka, samma mening (två luckor i en mening avslöjar varandra) eller, för nya
/// frekvensord, samma lemma. Rundan ordnas förfallna först, sedan svaga punkter, sedan nya.
/// </summary>
public static class SmartRound
{
    public const int DuePct = 60;
    public const int WeakPct = 20;
    public const int NewPct = 20;

    /// <summary>Kvoten per källa för en runda av <paramref name="size"/> kort. Summan är alltid <paramref name="size"/>.</summary>
    public static (int Due, int Weak, int New) Quotas(int size)
    {
        size = Math.Max(0, size);
        int[] pct = [DuePct, WeakPct, NewPct];
        var floor = pct.Select(p => size * p / 100).ToArray();
        var rest = pct.Select((p, i) => (Index: i, Rem: size * p % 100)).OrderByDescending(x => x.Rem).ThenBy(x => x.Index).ToList();
        var missing = size - floor.Sum();
        for (var i = 0; i < missing; i++) floor[rest[i].Index]++;
        return (floor[0], floor[1], floor[2]);
    }

    /// <param name="maxRepetitions">Högst så många kort som inte är nya (dagens kvarvarande repetitioner, begränsat av inställningen per runda).</param>
    /// <param name="maxNew">Högst så många nya kort (dagens kvarvarande nya).</param>
    public static IReadOnlyList<SmartCandidate> Compose(int size, int maxRepetitions, int maxNew,
        IReadOnlyList<SmartCandidate> due, IReadOnlyList<SmartCandidate> weak, IReadOnlyList<SmartCandidate> fresh)
    {
        size = Math.Max(0, size);
        var q = Quotas(size);
        var sources = new[] { due, weak, fresh };
        var quota = new[] { q.Due, q.Weak, q.New };
        var taken = new List<SmartCandidate>[] { [], [], [] };

        var clozes = new HashSet<long>();
        var sentences = new HashSet<long>();
        var lemmas = new HashSet<string>(StringComparer.Ordinal);
        int repetitions = 0, news = 0, total = 0;

        void Fill(int source, int limit)
        {
            foreach (var c in sources[source])
            {
                if (taken[source].Count >= limit || total >= size) return;
                if (c.IsNew ? news >= maxNew : repetitions >= maxRepetitions) continue;
                if (clozes.Contains(c.ClozeId) || sentences.Contains(c.SentenceId)) continue;
                if (c.UniqueLemma && c.Lemma.Length > 0 && lemmas.Contains(c.Lemma)) continue;
                taken[source].Add(c);
                clozes.Add(c.ClozeId);
                sentences.Add(c.SentenceId);
                if (c.Lemma.Length > 0) lemmas.Add(c.Lemma);
                if (c.IsNew) news++; else repetitions++;
                total++;
            }
        }

        for (var s = 0; s < 3; s++) Fill(s, quota[s]);
        // Det som blev över (en tom källa, eller en gräns som stoppade den) fördelas i prioritetsordning.
        for (var s = 0; s < 3 && total < size; s++) Fill(s, int.MaxValue);

        return taken.SelectMany(t => t).ToList();
    }

    /// <summary>
    /// Blandar två nya-kandidatlistor jämnt, <paramref name="first"/> först: första kortet från den, andra kortet från <paramref name="second"/> och så vidare.
    /// Tar den ena slut fortsätter den andra. Används för sparade ord och frekvensord inom nya-kvoten.
    /// </summary>
    public static List<SmartCandidate> Interleave(IReadOnlyList<SmartCandidate> first, IReadOnlyList<SmartCandidate> second)
    {
        var result = new List<SmartCandidate>(first.Count + second.Count);
        for (var i = 0; i < Math.Max(first.Count, second.Count); i++)
        {
            if (i < first.Count) result.Add(first[i]);
            if (i < second.Count) result.Add(second[i]);
        }
        return result;
    }
}
