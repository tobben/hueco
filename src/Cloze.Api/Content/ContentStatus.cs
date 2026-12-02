using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Content;

/// <summary>
/// Läget för innehållet, för <c>GET /about</c> (fältet <c>content</c>): klienten visar "Innehållet laddas in" i stället för tomma samlingar och
/// uppslagsfel medan <see cref="Seeding"/> är sant. Antalen räknas högst var <see cref="CacheFor"/> (och efter varje inläsning).
/// </summary>
public sealed class ContentStatus(TimeProvider clock, IOptions<ContentSeedOptions> options)
{
    public static readonly TimeSpan CacheFor = TimeSpan.FromSeconds(30);
    private const string GrammarPrefix = "gram-";

    private readonly object _lock = new();
    private ContentCounts? _counts;
    private DateTime _at;
    private volatile bool _seeding;

    public bool Seeding => _seeding;
    public void SetSeeding(bool value) => _seeding = value;

    public void Set(ContentCounts counts)
    {
        lock (_lock) { _counts = counts; _at = clock.GetUtcNow().UtcDateTime; }
    }

    public static async Task<ContentCounts> CountAsync(ClozeDb db, int courseId, CancellationToken ct)
    {
        var glosses = await db.WordGlosses.AsNoTracking().CountAsync(g => g.CourseId == courseId, ct);
        var active = db.Clozes.AsNoTracking().Where(z => z.Sentence.CourseId == courseId && z.RetiredAt == null);
        var grammar = await active.CountAsync(z => z.Collection.StartsWith(GrammarPrefix), ct);
        var frequency = await active.CountAsync(z => !z.Collection.StartsWith(GrammarPrefix), ct);
        return new ContentCounts(glosses, frequency, grammar);
    }

    public async Task<ContentStatusDto> GetAsync(ClozeDb db, CancellationToken ct)
    {
        var o = options.Value;
        ContentCounts? counts;
        bool fresh;
        lock (_lock) { counts = _counts; fresh = counts is not null && clock.GetUtcNow().UtcDateTime - _at < CacheFor; }
        if (!fresh && !Seeding)
        {
            try
            {
                counts = await CountAsync(db, o.CourseId, ct);
                Set(counts);
            }
            catch (Exception ex) when (ex is not OperationCanceledException) { /* databasen svarar inte: visa det vi vet */ }
        }
        var ready = counts is not null && ContentSeedDecision.Missing(counts, o) is null && !Seeding;
        return new ContentStatusDto(ready, Seeding, counts?.Clozes ?? 0);
    }
}
