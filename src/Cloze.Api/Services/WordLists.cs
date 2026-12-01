using System.Collections.Concurrent;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Känd ordlista per kurs (<see cref="IWordList"/>), läst ur tabellen <c>KnownForms</c> som importen fyller ur korpusen.
/// Singleton med minnescache (några tiotusen korta strängar, ett par MB): rättningen frågar efter varje svar.
/// Efter <see cref="Ttl"/> serveras den gamla listan medan en bakgrundsuppdatering laddar en ny (stale-while-revalidate), så att en ny import syns utan omstart
/// och ingen rättning väntar på omladdningen (~1 s med 117 000 former).
/// <para>
/// Tom tabell (utvecklingsdatabas som inte importerats) ger en tom lista: då kan ett stavfel inte skiljas från ett annat ord,
/// och alla nära svar blir <c>almost</c> (som före E15). Det är den säkra riktningen: aldrig strängare än användaren väntar sig.
/// </para>
/// </summary>
public sealed class WordLists(IServiceScopeFactory scopes, TimeProvider clock, ILogger<WordLists>? logger = null)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromMinutes(10);
    /// <summary>Högst så många lookalikes per kort skickas till klienten.</summary>
    public const int MaxConfusables = 60;

    /// <summary>Efter ett misslyckat försök att uppdatera en utgången lista väntar vi så här länge innan nästa försök (den gamla listan serveras under tiden).</summary>
    public static readonly TimeSpan RetryDelay = TimeSpan.FromMinutes(1);

    private sealed class Loaded(DateTime at, SetWordList list)
    {
        public DateTime At { get; } = at;
        public SetWordList List { get; } = list;
        /// <summary>Tidigast när ett nytt uppdateringsförsök får göras efter ett misslyckat (UTC-ticks, 0 = direkt).</summary>
        public long RetryAtTicks;
        /// <summary>Formerna per längd (utan accent), med accentlös variant, för närsökning.</summary>
        public Dictionary<int, List<(string Form, string Plain, byte[] Sig)>> ByLength { get; } = [];
        public ConcurrentDictionary<string, string[]> Confusables { get; } = new(StringComparer.Ordinal);
    }

    private readonly ConcurrentDictionary<int, Loaded> _cache = new();
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly object _refreshLock = new();
    private readonly Dictionary<int, Task> _refreshing = [];
    private int _generation;

    /// <summary>Ersätter databasläsningen (bara i test, för styrda laddningar och fel).</summary>
    internal Func<int, CancellationToken, Task<List<string>>>? FormSource { get; set; }

    /// <summary>
    /// Tappar cachen så att nästa anrop väntar på en färsk läsning (till skillnad från utgången TTL, som serverar den gamla listan medan en
    /// bakgrundsuppdatering körs). En uppdatering som redan pågår kasseras: den kan ha läst före ändringen.
    /// </summary>
    public void Invalidate()
    {
        Interlocked.Increment(ref _generation);
        _cache.Clear();
    }

    /// <summary>Väntar in pågående bakgrundsuppdateringar (test).</summary>
    internal Task WhenIdleAsync()
    {
        lock (_refreshLock) return Task.WhenAll(_refreshing.Values.ToArray());
    }

    private async Task<Loaded> BuildAsync(int courseId, CancellationToken ct)
    {
        List<string> forms;
        if (FormSource is { } source) forms = await source(courseId, ct);
        else
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
            forms = await db.KnownForms.AsNoTracking().Where(f => f.CourseId == courseId).Select(f => f.Form).ToListAsync(ct);
        }
        var loaded = new Loaded(clock.GetUtcNow().UtcDateTime, new SetWordList(forms));
        foreach (var f in loaded.List.All)
        {
            var plain = AnswerChecker.StripAccents(f);
            if (!loaded.ByLength.TryGetValue(plain.Length, out var l)) loaded.ByLength[plain.Length] = l = [];
            l.Add((f, plain, Signature(plain)));
        }
        return loaded;
    }

    /// <summary>
    /// Färsk lista: träff inom TTL. Utgången lista serveras direkt (stale-while-revalidate) medan EN bakgrundsuppdatering per kurs laddar en ny;
    /// misslyckas den behålls den gamla och nästa försök görs först efter <see cref="RetryDelay"/>. Bara en kall start (ingen lista alls) väntar.
    /// </summary>
    private async Task<Loaded> LoadAsync(int courseId, CancellationToken ct)
    {
        if (_cache.TryGetValue(courseId, out var hit))
        {
            var now = clock.GetUtcNow().UtcDateTime;
            if (now - hit.At >= Ttl && now.Ticks >= Interlocked.Read(ref hit.RetryAtTicks)) StartRefresh(courseId, hit);
            return hit;
        }
        await _gate.WaitAsync(ct);
        try
        {
            if (_cache.TryGetValue(courseId, out hit)) return hit;
            var gen = Volatile.Read(ref _generation);
            var loaded = await BuildAsync(courseId, ct);
            if (gen == Volatile.Read(ref _generation)) _cache[courseId] = loaded;
            return loaded;
        }
        finally { _gate.Release(); }
    }

    private void StartRefresh(int courseId, Loaded stale)
    {
        lock (_refreshLock)
        {
            if (_refreshing.ContainsKey(courseId)) return;
            var gen = Volatile.Read(ref _generation);
            _refreshing[courseId] = Task.Run(async () =>
            {
                try
                {
                    var fresh = await BuildAsync(courseId, CancellationToken.None);
                    // En Invalidate under läsningen betyder att resultatet kan vara äldre än ändringen: släng det, nästa anrop laddar om.
                    if (gen == Volatile.Read(ref _generation)) _cache[courseId] = fresh;
                }
                catch (Exception ex)
                {
                    Interlocked.Exchange(ref stale.RetryAtTicks, (clock.GetUtcNow().UtcDateTime + RetryDelay).Ticks);
                    logger?.LogWarning(ex, "Uppdatering av ordlistan för kurs {CourseId} misslyckades; den gamla listan används tills vidare.", courseId);
                }
                finally { lock (_refreshLock) _refreshing.Remove(courseId); }
            });
        }
    }

    public async Task<IWordList> GetAsync(int courseId, CancellationToken ct) => (await LoadAsync(courseId, ct)).List;

    /// <summary>
    /// Kända former som ligger inom stavfelsmarginalen från <paramref name="answer"/> men inte är samma ord (utom accent): de svar som
    /// <c>pero</c> för <c>perro</c> ger. Skickas med kortet så att klienten (offline också) avgör <c>almost</c> mot <c>wrong</c> som servern.
    /// Ett godtaget alternativ för luckan tas bort av anroparen, så att alternativen aldrig syns i kortet.
    /// </summary>
    public async Task<IReadOnlyList<string>> ConfusablesAsync(int courseId, string answer, CancellationToken ct)
    {
        var loaded = await LoadAsync(courseId, ct);
        var e = AnswerChecker.Normalize(answer);
        return loaded.Confusables.GetOrAdd(e, key =>
        {
            var plainTarget = AnswerChecker.StripAccents(key);
            var max = AnswerChecker.MaxTypos(plainTarget.Length);
            if (max == 0) return [];
            var targetSig = Signature(plainTarget);
            var found = new List<(string Form, int Dist)>();
            for (var len = Math.Max(1, plainTarget.Length - max); len <= plainTarget.Length + max; len++)
            {
                if (!loaded.ByLength.TryGetValue(len, out var bucket)) continue;
                foreach (var (form, plain, sig) in bucket)
                {
                    if (plain == plainTarget) continue;   // samma ord med annan accent är verdict accent, inte ett stavfel
                    if (!MayBeWithin(sig, targetSig, max)) continue;   // billigt förfilter: de allra flesta former är långt ifrån
                    var d = AnswerChecker.DamerauLevenshtein(plain, plainTarget);
                    if (d <= max) found.Add((form, d));
                }
            }
            return found.OrderBy(f => f.Dist).ThenBy(f => f.Form, StringComparer.Ordinal).Take(MaxConfusables).Select(f => f.Form).ToArray();
        });
    }

    /// <summary>Hur många av varje (grov) bokstav ordet har. Bokstäver som delar fack (tecknets värde modulo 32) gör bara förfiltret mildare, aldrig fel.</summary>
    private static byte[] Signature(string plain)
    {
        var sig = new byte[32];
        foreach (var c in plain) { ref var n = ref sig[c & 31]; if (n < byte.MaxValue) n++; }
        return sig;
    }

    /// <summary>
    /// Nödvändigt villkor för att Damerau-Levenshtein-avståndet ska vara högst <paramref name="max"/>: varje redigeringssteg ändrar bokstavsantalen med
    /// högst två (ett byte tar bort en bokstav och lägger till en, en omkastning ändrar inget), så skillnaden i antal får vara högst 2 * max.
    /// Sparar den dyra matrisberäkningen för nästan alla former (annars 100 000 matriser per nytt kort när ordlistan är stor).
    /// </summary>
    internal static bool MayBeWithin(byte[] a, byte[] b, int max)
    {
        var diff = 0;
        for (var i = 0; i < 32; i++) diff += Math.Abs(a[i] - b[i]);
        return diff <= 2 * max;
    }
}
