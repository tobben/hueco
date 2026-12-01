using Cloze.Core.Fsrs;
using Cloze.Data;

namespace Cloze.Api.Services;

/// <summary>En loggrad i fönstret: vad som behövs för att följa kortets stabilitet framåt.</summary>
public sealed record LearnedLog(long Id, long ClozeId, DateTime At, Rating Rating, bool WasNew, CardMemory? Before);

/// <summary>Ett kort som rörts i fönstret (senaste repetition eller "kan redan" inom det), med dess faktiska tillstånd nu.</summary>
public sealed record LearnedCard(long ClozeId, string Lemma, CardState State, double Stability, DateTime? LastReview);

/// <summary>
/// Rekonstruerar hur många ord (lemman) som var "inlärda" i slutet av varje vecka (E14-03).
///
/// Metod: ingen separat historiktabell. <c>ReviewLog.BeforeJson</c> sparar kortets exakta tillstånd före varje svar, så
/// för varje kort som rörts i fönstret (12 veckor) startar vi från tillståndet före dess första svar i fönstret och spelar upp svaren
/// genom <see cref="FsrsScheduler"/>. Kort som inte rörts i fönstret har samma stabilitet under hela fönstret och räknas som konstanta.
/// Kostnaden följer alltså fönstrets storlek (högst en fjärdedel av ett års loggrader), inte hela historiken.
///
/// "Kan redan" skapar ingen loggrad. Det hanteras så här, så att diagrammet aldrig säger emot dagens totalsiffra:
/// (1) Varje loggrads sparade tillstånd ersätter det uppspelade, så ett "kan redan" mellan två svar följer med in i nästa svar
///     (och bytet dateras då till det svaret).
/// (2) Om kortets faktiska tillstånd efter sista loggraden skiljer sig från det uppspelade (till exempel "kan redan" efter sista svaret)
///     sker bytet vid kortets <c>LastReview</c>. Ett kort med bara "kan redan" i fönstret räknas som inlärt från den veckan.
/// Därför är sista veckans värde alltid exakt <c>learnedLemmas</c>. Datumet för "kan redan" är en uppskattning (i fall 1 senast vid nästa svar).
/// Loggrader från före BeforeJson fanns kan inte spelas upp; de kortens tillstånd byter först vid <c>LastReview</c>.
/// </summary>
public static class LearnedHistory
{
    /// <summary>Samma definition som <see cref="StatsService.LearnedStabilityDays"/>: Review-tillstånd och stabilitet ≥ 60 dagar.</summary>
    public static bool IsLearned(CardState state, double stability) => state == CardState.Review && stability >= Mastery.LearnedStabilityDays;

    private sealed record Change(DateTime At, int Bucket, bool Learned);

    /// <param name="weekCount">Antal veckor (index 0 äldst).</param>
    /// <param name="bucketOf">Vilken vecka (0..weekCount-1) en tidpunkt hör till, i användarens tidszon.</param>
    /// <param name="baselineLemmas">Lemman med ett inlärt kort som inte rörts i fönstret: inlärda hela tiden.</param>
    /// <returns>Antal inlärda lemman i slutet av varje vecka.</returns>
    public static int[] CountPerWeek(
        int weekCount,
        Func<DateTime, int> bucketOf,
        ISet<string> baselineLemmas,
        IReadOnlyCollection<LearnedCard> touchedCards,
        IEnumerable<LearnedLog> logs,
        FsrsScheduler scheduler)
    {
        var perLemma = Reconstruct(weekCount, bucketOf, touchedCards, logs, scheduler);
        var result = new int[weekCount];
        for (var w = 0; w < weekCount; w++)
            result[w] = baselineLemmas.Count + perLemma.Count(kv => kv.Value[w] && !baselineLemmas.Contains(kv.Key));
        return result;
    }

    /// <summary>
    /// Samma rekonstruktion som <see cref="CountPerWeek"/>, men de inlärda lemmana själva (veckorapporten behöver veta <i>vilka</i>, inte bara hur många).
    /// <c>result[w]</c> är mängden lemman som var inlärda i slutet av vecka w; <c>result[w].Count</c> är lika med <see cref="CountPerWeek"/> för w.
    /// </summary>
    public static HashSet<string>[] LemmasPerWeek(
        int weekCount,
        Func<DateTime, int> bucketOf,
        ISet<string> baselineLemmas,
        IReadOnlyCollection<LearnedCard> touchedCards,
        IEnumerable<LearnedLog> logs,
        FsrsScheduler scheduler)
    {
        var perLemma = Reconstruct(weekCount, bucketOf, touchedCards, logs, scheduler);
        var result = new HashSet<string>[weekCount];
        for (var w = 0; w < weekCount; w++)
        {
            result[w] = new HashSet<string>(baselineLemmas);
            foreach (var kv in perLemma) if (kv.Value[w]) result[w].Add(kv.Key);
        }
        return result;
    }

    private static Dictionary<string, bool[]> Reconstruct(
        int weekCount,
        Func<DateTime, int> bucketOf,
        IReadOnlyCollection<LearnedCard> touchedCards,
        IEnumerable<LearnedLog> logs,
        FsrsScheduler scheduler)
    {
        var logsByCard = logs.GroupBy(l => l.ClozeId).ToDictionary(g => g.Key, g => g.OrderBy(l => l.Id).ToList());
        var perLemma = new Dictionary<string, bool[]>();

        foreach (var card in touchedCards)
        {
            var (initial, changes) = Timeline(card, logsByCard.GetValueOrDefault(card.ClozeId) ?? [], bucketOf, scheduler);
            var ordered = changes.OrderBy(c => c.At).ToList();
            if (!perLemma.TryGetValue(card.Lemma, out var sum)) perLemma[card.Lemma] = sum = new bool[weekCount];
            var current = initial;
            var i = 0;
            for (var w = 0; w < weekCount; w++)
            {
                while (i < ordered.Count && ordered[i].Bucket <= w) current = ordered[i++].Learned;
                // Sista veckan är nu: kortets faktiska tillstånd gäller, hur loggen än såg ut (äldre eller osammanhängande rader, svar ur ordning).
                sum[w] |= w == weekCount - 1 ? IsLearned(card.State, card.Stability) : current;
            }
        }
        return perLemma;
    }

    private static (bool Initial, List<Change> Changes) Timeline(LearnedCard card, List<LearnedLog> logs, Func<DateTime, int> bucketOf, FsrsScheduler scheduler)
    {
        var changes = new List<Change>();
        var initial = false;
        CardMemory? memory = null;

        if (logs.Count > 0)
        {
            var first = logs[0];
            if (first.Before is not null) { memory = first.Before; initial = IsLearned(memory.State, memory.Stability); }
            else if (first.WasNew) memory = CardMemory.New;
            // Annars en äldre loggrad utan sparat tillstånd: kan inte spelas upp (memory förblir null).
        }

        var current = initial;
        void Set(DateTime at, bool learned)
        {
            if (learned == current) return;
            current = learned;
            changes.Add(new Change(at, bucketOf(at), learned));
        }

        foreach (var log in logs)
        {
            if (log.Before is not null)
            {
                memory = log.Before;   // exakt tillstånd före svaret: fångar "kan redan" (eller annan ändring) sedan förra svaret
            }
            if (memory is null) continue;
            memory = scheduler.Review(memory, log.Rating, log.At).Memory;
            Set(log.At, IsLearned(memory.State, memory.Stability));
        }

        DateTime? lastLog = logs.Count > 0 ? logs[^1].At : null;
        var actualAt = card.LastReview is { } lr && (lastLog is null || lr > lastLog) ? lr : lastLog ?? card.LastReview;
        if (actualAt is { } at2) Set(at2, IsLearned(card.State, card.Stability));
        return (initial, changes);
    }
}
