using System.Collections.Concurrent;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Ordförrådstäckning (E3): hur stor andel av orden i löpande (talad) spanska som tillhör lemman användaren har lärt sig.
/// <para>
/// <b>Definition.</b> Täljare: summan av <c>Word.FrequencyCount</c> över användarens <i>inlärda</i> lemman (samma definition som Statistik:
/// kortets tillstånd är Review och stabiliteten minst <see cref="Mastery.LearnedStabilityDays"/> dagar; ett lemma räknas en gång även om flera
/// av dess kort är inlärda), bara lemman inom topp <see cref="LemmaFrequency.MaxRank"/>. Nämnare: summan av <c>LemmaFrequencies.Count</c> över
/// alla lemman i topp 20 000. Nämnaren begränsas så att den långa svansen av sällsynta lemman (som tillsammans är en liten del av texten men
/// många till antalet) inte späder ut siffran så att den aldrig rör sig.
/// </para>
/// <para>
/// Täljaren räknas i databasen (en aggregering över användarens kort, så Statistik inte hämtar några loggrader); nämnaren och kurvan är
/// samma för alla användare och cachas (<see cref="Ttl"/>), så en ny import syns utan omstart.
/// </para>
/// </summary>
public sealed class CoverageService(IServiceScopeFactory scopes, TimeProvider clock)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromMinutes(10);
    public static readonly int[] GoalPercents = [80, 90, 95];
    private static readonly int[] CurveWords = [50, 100, 250, 500, 1000, 2000, 3000, 5000, 8000, 12000, 16000, 20000];

    private sealed class Curve(DateTime at, long total, long[] cumulative, int[] ranks)
    {
        public DateTime At { get; } = at;
        public long Total { get; } = total;
        /// <summary>ranks[i] = rangen hos det (i+1):a lemmat. Rangerna är i praktiken 1, 2, 3 … utan hål, men beräkningarna förlitar sig inte på det.</summary>
        public int[] Ranks { get; } = ranks;
        /// <summary>cumulative[i] = antal förekomster hos de i+1 vanligaste lemmana.</summary>
        public long[] Cumulative { get; } = cumulative;
    }

    private readonly ConcurrentDictionary<int, Curve> _cache = new();
    private readonly SemaphoreSlim _gate = new(1, 1);

    public void Invalidate() => _cache.Clear();

    private async Task<Curve> LoadAsync(int courseId, CancellationToken ct)
    {
        if (_cache.TryGetValue(courseId, out var hit) && clock.GetUtcNow().UtcDateTime - hit.At < Ttl) return hit;
        await _gate.WaitAsync(ct);
        try
        {
            if (_cache.TryGetValue(courseId, out hit) && clock.GetUtcNow().UtcDateTime - hit.At < Ttl) return hit;
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
            var rows = await db.LemmaFrequencies.AsNoTracking()
                .Where(f => f.CourseId == courseId && f.Rank >= 1 && f.Rank <= LemmaFrequency.MaxRank)
                .OrderBy(f => f.Rank).Select(f => new { f.Rank, f.Count }).ToListAsync(ct);
            var cumulative = new long[rows.Count];
            long sum = 0;
            for (var i = 0; i < rows.Count; i++) cumulative[i] = sum += rows[i].Count;
            return _cache[courseId] = new Curve(clock.GetUtcNow().UtcDateTime, sum, cumulative, rows.Select(r => r.Rank).ToArray());
        }
        finally { _gate.Release(); }
    }

    /// <summary>Hur många av de vanligaste lemmana som behövs för att tillsammans nå <paramref name="pct"/> procent av texten (heltalsräkning, utan avrundningsfel).</summary>
    internal static int WordsFor(long[] cumulative, long total, int pct)
    {
        for (var i = 0; i < cumulative.Length; i++)
            if (cumulative[i] * 100 >= total * pct) return i + 1;
        return cumulative.Length;
    }

    /// <summary>Null om kursen saknar frekvensdata (databasen är inte importerad med frekvenserna).</summary>
    public async Task<CoverageDto?> GetAsync(ClozeDb db, int courseId, CancellationToken ct)
    {
        var curve = await LoadAsync(courseId, ct);
        if (curve.Total <= 0) return null;

        var goalWords = GoalPercents.Select(p => WordsFor(curve.Cumulative, curve.Total, p)).ToArray();
        var (g0, g1, g2) = (curve.Ranks[goalWords[0] - 1], curve.Ranks[goalWords[1] - 1], curve.Ranks[goalWords[2] - 1]);   // lemman i topp-N = de med rang högst så stor som det N:te lemmats

        // Användarens inlärda lemman (en rad per lemma), summerade och räknade i databasen. Global filter på Cards ger bara den inloggades kort.
        var learnedLemmas = db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.State == CardState.Review && c.Stability >= Mastery.LearnedStabilityDays
                        && c.Cloze.Word.FrequencyRank >= 1 && c.Cloze.Word.FrequencyRank <= LemmaFrequency.MaxRank)
            // En rad per lemma: alla former av ett lemma har samma rang och antal (importen sätter dem ur samma lemma), så DISTINCT räcker.
            // (En GROUP BY med min/max per lemma blir korrelerade delfrågor i EF och är kvadratisk för användare med tusentals lärda ord.)
            .Select(c => new { c.Cloze.Word.Lemma, Rank = c.Cloze.Word.FrequencyRank, Count = c.Cloze.Word.FrequencyCount })
            .Distinct();
        var agg = await learnedLemmas
            .GroupBy(_ => 1)
            .Select(g => new { Sum = g.Sum(x => x.Count), N = g.Count(), In0 = g.Count(x => x.Rank <= g0), In1 = g.Count(x => x.Rank <= g1), In2 = g.Count(x => x.Rank <= g2) })
            .FirstOrDefaultAsync(ct);

        var sum = Math.Min(agg?.Sum ?? 0, curve.Total);
        var pct = Percent(sum, curve.Total);
        var inTop = new[] { agg?.In0 ?? 0, agg?.In1 ?? 0, agg?.In2 ?? 0 };
        var goals = GoalPercents.Select((p, i) => new CoverageGoalDto(p, goalWords[i], Math.Max(0, goalWords[i] - inTop[i]), sum * 100 >= curve.Total * p)).ToList();

        var points = CurveWords.Where(w => w < curve.Cumulative.Length).Append(curve.Cumulative.Length)
            .Select(w => new CoveragePointDto(w, Percent(curve.Cumulative[w - 1], curve.Total))).ToList();
        return new CoverageDto(pct, agg?.N ?? 0, curve.Cumulative.Length, goals, points);
    }

    /// <summary>Mått för ögonblicksbilden (ADR 0027). <see cref="Pct"/> är null om kursen saknar frekvensdata.</summary>
    public sealed record Measure(int KnownLemmas, int BeyondHead, double? Pct);

    /// <summary>
    /// Antal inlärda lemman, hur många av dem som ligger utanför de <paramref name="headRank"/> vanligaste (placeringstestets överhoppade huvud; de
    /// inom huvudet räknas av <c>ProgressService</c> som kända ändå) och täckningen i procent. Samma definition av "inlärd" som <see cref="GetAsync"/>.
    /// </summary>
    public async Task<Measure> MeasureAsync(ClozeDb db, int courseId, int headRank, CancellationToken ct)
    {
        var curve = await LoadAsync(courseId, ct);
        var learned = db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.State == CardState.Review && c.Stability >= Mastery.LearnedStabilityDays)
            .Select(c => new { c.Cloze.Word.Lemma, Rank = c.Cloze.Word.FrequencyRank, Count = c.Cloze.Word.FrequencyCount })
            .Distinct();
        var max = LemmaFrequency.MaxRank;
        var agg = await learned.GroupBy(_ => 1)
            .Select(g => new { N = g.Count(), Beyond = g.Count(x => x.Rank <= 0 || x.Rank > headRank), Sum = g.Sum(x => x.Rank >= 1 && x.Rank <= max ? x.Count : 0) })
            .FirstOrDefaultAsync(ct);
        double? pct = curve.Total > 0 ? Percent(Math.Min(agg?.Sum ?? 0, curve.Total), curve.Total) : null;
        return new Measure(agg?.N ?? 0, agg?.Beyond ?? 0, pct);
    }

    /// <summary>
    /// Täckningens ändring i procentenheter när lemmana i <paramref name="gained"/> blev inlärda och de i <paramref name="lost"/> slutade vara det
    /// (veckorapporten, ADR 0018). Räknas bara på de lemman som ändrats: täljaren är en summa, så ändringen är summan av deras
    /// <c>FrequencyCount</c> (bara topp <see cref="LemmaFrequency.MaxRank"/>, som i <see cref="GetAsync"/>) delat med samma nämnare. Två decimaler.
    /// Null om kursen saknar frekvensdata.
    /// </summary>
    public async Task<double?> ChangeAsync(ClozeDb db, int courseId, IReadOnlyCollection<string> gained, IReadOnlyCollection<string> lost, CancellationToken ct)
    {
        var curve = await LoadAsync(courseId, ct);
        if (curve.Total <= 0) return null;
        var lemmas = gained.Concat(lost).Distinct().ToList();
        if (lemmas.Count == 0) return 0;
        // Alla former av ett lemma har samma antal (se GetAsync), så ett värde per lemma räcker.
        var rows = await db.Words.AsNoTracking()
            .Where(w => w.CourseId == courseId && lemmas.Contains(w.Lemma) && w.FrequencyRank >= 1 && w.FrequencyRank <= LemmaFrequency.MaxRank)
            .Select(w => new { w.Lemma, w.FrequencyCount })
            .ToListAsync(ct);
        var counts = rows.GroupBy(r => r.Lemma).ToDictionary(g => g.Key, g => g.Max(r => r.FrequencyCount));
        var delta = gained.Sum(l => counts.GetValueOrDefault(l)) - lost.Sum(l => counts.GetValueOrDefault(l));
        return Math.Round(100.0 * delta / curve.Total, 2, MidpointRounding.AwayFromZero);
    }

    private static double Percent(long part, long total) => total <= 0 ? 0 : Math.Round(100.0 * part / total, 1, MidpointRounding.AwayFromZero);
}
