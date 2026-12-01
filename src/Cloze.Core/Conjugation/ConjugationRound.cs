namespace Cloze.Core.Conjugation;

/// <summary>
/// Väljer en runda "Böj verbet" ur verbtabellen (ADR 0017). Ren och deterministisk: samma indata ger samma runda (ordningen i rundan blandas av anroparen).
/// <list type="number">
/// <item>Rättade om-försök först (<c>retry</c>, högst hälften av rundan): det klienten minns att användaren missade.</item>
/// <item>Tempus: ett valt tempus, annars alla i standardordning där de <i>svaga</i> punkterna (<c>weak</c>, ur <c>/stats/grammar</c>) kommer först och räknas dubbelt. Rundan delas ut tur och ordning mellan dem.</item>
/// <item>Verb: de vanligaste först (lemmats rang), ett tempus och en person per verb; <c>skip</c> (nyligen rätt, minns klienten) tas sist.</item>
/// <item>Ett verb högst en gång per runda så länge det finns andra; räcker inte kombinationerna tillåts samma verb igen i en annan person eller ett annat tempus.</item>
/// </list>
/// </summary>
public static class ConjugationRound
{
    public const int MinSize = 5;
    public const int MaxSize = 20;
    public const int DefaultSize = 10;
    public const int MaxSkip = 150;
    public const int MaxRetry = 10;
    public const int MaxIdLength = 48;

    public static int ClampSize(int? size) => Math.Clamp(size ?? DefaultSize, MinSize, MaxSize);

    /// <summary>Stabil, lätt "slump" per kombination (inte <c>string.GetHashCode</c>, som varierar mellan körningar), så att personerna varierar mellan verben.</summary>
    internal static uint Mix(string lemma, string tense, string? person)
    {
        var h = 2166136261u;
        foreach (var c in $"{lemma}|{tense}|{person}") h = (h ^ c) * 16777619u;
        h ^= h >> 15; h *= 0x2c1b3c6du; h ^= h >> 12; h *= 0x297a2d39u; h ^= h >> 15;   // blandning, så att en enda tecken skillnad slår igenom överallt
        return h;
    }

    /// <param name="bank">Verbtabellen, vanligaste verb först.</param>
    /// <param name="tense">Ett valt tempus, eller null för alla.</param>
    /// <param name="weakTenses">Svaga tempus, svagast först. Används bara när <paramref name="tense"/> är null.</param>
    /// <param name="skip">Id:n som användaren nyligen svarat rätt på.</param>
    /// <param name="retry">Id:n som användaren nyligen missat.</param>
    public static IReadOnlyList<ConfirmedForm> Compose(
        IReadOnlyList<ConfirmedForm> bank, int size, string? tense, IReadOnlyList<string> weakTenses, IReadOnlySet<string> skip, IReadOnlyList<string> retry)
    {
        size = ClampSize(size);
        var pool = tense is null ? bank : bank.Where(f => f.Tense == tense).ToList();
        var byId = pool.ToDictionary(f => f.Id, StringComparer.Ordinal);
        var taken = new List<ConfirmedForm>();
        var takenIds = new HashSet<string>(StringComparer.Ordinal);
        var lemmas = new HashSet<string>(StringComparer.Ordinal);

        void Take(ConfirmedForm f) { taken.Add(f); takenIds.Add(f.Id); lemmas.Add(f.Lemma); }

        // 1. Om-försök: högst hälften, ett per verb.
        foreach (var id in retry)
        {
            if (taken.Count >= Math.Max(1, size / 2)) break;
            if (byId.TryGetValue(id, out var f) && !takenIds.Contains(id) && !lemmas.Contains(f.Lemma)) Take(f);
        }

        // 2. Tempusens turordning: svaga dubbelt. Per tempus en kö, vanligaste verb först och personerna blandade per verb.
        var cycle = new List<string>();
        if (tense is not null) cycle.Add(tense);
        else
        {
            var present = Tenses.Order.Where(t => pool.Any(f => f.Tense == t)).ToList();
            var weak = weakTenses.Where(present.Contains).Distinct().ToList();
            cycle.AddRange(weak.Concat(weak));
            cycle.AddRange(present.Where(t => !weak.Contains(t)));
        }
        var queues = cycle.Distinct().ToDictionary(t => t, t => pool.Where(f => f.Tense == t)
            .OrderBy(f => f.Rank).ThenBy(f => f.Lemma, StringComparer.Ordinal).ThenBy(f => Mix(f.Lemma, f.Tense, f.Person)).ToList());

        // 3. Fyra vändor, från strängast till mildast: (nyligen rätt utanför, ett verb en gång), (…, samma verb igen), (nyligen rätt med, ett verb en gång), (…, samma verb igen).
        foreach (var (allowSkipped, distinctLemma) in new[] { (false, true), (false, false), (true, true), (true, false) })
        {
            bool progress;
            do
            {
                progress = false;
                foreach (var t in cycle)
                {
                    if (taken.Count >= size) break;
                    var next = queues[t].FirstOrDefault(f => !takenIds.Contains(f.Id) && (allowSkipped || !skip.Contains(f.Id)) && (!distinctLemma || !lemmas.Contains(f.Lemma)));
                    if (next is null) continue;
                    Take(next);
                    progress = true;
                }
            } while (progress && taken.Count < size);
            if (taken.Count >= size) break;
        }
        return taken;
    }

    /// <summary>Id:n ur en kommaseparerad lista: tomma delar och dubbletter bort, högst <paramref name="max"/>. Null om något id är orimligt långt eller listan är för lång.</summary>
    public static List<string>? ParseIds(string? raw, int max)
    {
        if (string.IsNullOrWhiteSpace(raw)) return [];
        var parts = raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct(StringComparer.Ordinal).ToList();
        if (parts.Count > max || parts.Any(p => p.Length > MaxIdLength)) return null;
        return parts;
    }
}
