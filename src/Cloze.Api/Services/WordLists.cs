using System.Collections.Concurrent;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Känd ordlista per kurs (<see cref="IWordList"/>), läst ur tabellen <c>KnownForms</c> som importen fyller ur korpusen.
/// Singleton med minnescache (några tiotusen korta strängar, ett par MB): rättningen frågar efter varje svar.
/// Cachen tappas efter <see cref="Ttl"/> så att en ny import syns utan omstart.
/// <para>
/// Tom tabell (utvecklingsdatabas som inte importerats) ger en tom lista: då kan ett stavfel inte skiljas från ett annat ord,
/// och alla nära svar blir <c>almost</c> (som före E15). Det är den säkra riktningen: aldrig strängare än användaren väntar sig.
/// </para>
/// </summary>
public sealed class WordLists(IServiceScopeFactory scopes, TimeProvider clock)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromMinutes(10);
    /// <summary>Högst så många lookalikes per kort skickas till klienten.</summary>
    public const int MaxConfusables = 60;

    private sealed class Loaded(DateTime at, SetWordList list)
    {
        public DateTime At { get; } = at;
        public SetWordList List { get; } = list;
        /// <summary>Formerna per längd (utan accent), med accentlös variant, för närsökning.</summary>
        public Dictionary<int, List<(string Form, string Plain, byte[] Sig)>> ByLength { get; } = [];
        public ConcurrentDictionary<string, string[]> Confusables { get; } = new(StringComparer.Ordinal);
    }

    private readonly ConcurrentDictionary<int, Loaded> _cache = new();
    private readonly SemaphoreSlim _gate = new(1, 1);

    public void Invalidate() => _cache.Clear();

    private async Task<Loaded> LoadAsync(int courseId, CancellationToken ct)
    {
        if (_cache.TryGetValue(courseId, out var hit) && clock.GetUtcNow().UtcDateTime - hit.At < Ttl) return hit;
        await _gate.WaitAsync(ct);
        try
        {
            if (_cache.TryGetValue(courseId, out hit) && clock.GetUtcNow().UtcDateTime - hit.At < Ttl) return hit;
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
            var forms = await db.KnownForms.AsNoTracking().Where(f => f.CourseId == courseId).Select(f => f.Form).ToListAsync(ct);
            var loaded = new Loaded(clock.GetUtcNow().UtcDateTime, new SetWordList(forms));
            foreach (var f in loaded.List.All)
            {
                var plain = AnswerChecker.StripAccents(f);
                if (!loaded.ByLength.TryGetValue(plain.Length, out var l)) loaded.ByLength[plain.Length] = l = [];
                l.Add((f, plain, Signature(plain)));
            }
            _cache[courseId] = loaded;
            return loaded;
        }
        finally { _gate.Release(); }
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
