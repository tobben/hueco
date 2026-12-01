using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using Cloze.Api.Services;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Push;

/// <summary>Vad en omgång gjorde. Inga adresser och inga användar-id: bara antal.</summary>
public sealed class TickStats
{
    private int _users, _delivered, _gone, _rejected, _transient, _skipped, _removed;
    /// <summary>Användare som fick sin dagliga påminnelse försökt skickad.</summary>
    public int Users => _users;
    /// <summary>Enheter som tog emot ett meddelande.</summary>
    public int Delivered => _delivered;
    /// <summary>404/410: prenumerationen var borta.</summary>
    public int Gone => _gone;
    public int Rejected => _rejected;
    /// <summary>429/5xx/tidsgräns: planerade om.</summary>
    public int Transient => _transient;
    /// <summary>Användare som inte fick något eftersom de redan övat idag.</summary>
    public int Skipped => _skipped;
    /// <summary>Prenumerationer som togs bort (410, för många fel eller för gamla).</summary>
    public int Removed => _removed;
    internal void Add(PushOutcome o)
    {
        switch (o)
        {
            case PushOutcome.Delivered: Interlocked.Increment(ref _delivered); break;
            case PushOutcome.Gone: Interlocked.Increment(ref _gone); break;
            case PushOutcome.Transient: Interlocked.Increment(ref _transient); break;
            case PushOutcome.Rejected: Interlocked.Increment(ref _rejected); break;
        }
    }
    internal void User() => Interlocked.Increment(ref _users);
    internal void Skip() => Interlocked.Increment(ref _skipped);
    internal void Remove(int n = 1) => Interlocked.Add(ref _removed, n);
    public bool Any => _users + _delivered + _gone + _rejected + _transient + _skipped + _removed > 0;
}

/// <summary>
/// Det dagliga utskicket (ADR 0013). <see cref="RunOnceAsync"/> körs en gång i minuten av <see cref="ReminderScheduler"/>:
/// hittar användare vars påminnelsetid (i deras tidszon) har passerat, som inte pausat, inte redan fått dagens påminnelse, inte redan övat idag och som har
/// bekräftad e-post, och skickar ett meddelande till deras enheter.
/// <list type="bullet">
/// <item>Högst ett meddelande per dag: <c>LastSentOn</c> sätts med ett villkorat UPDATE innan något skickas, så att två instanser eller en omstart aldrig skickar dubbelt.</item>
/// <item>404/410 tar bort prenumerationen. 429, 5xx, tidsgräns och nätfel försöks igen med växande väntetid (och <c>Retry-After</c>), som mest till <see cref="ReminderRules.CatchUpMinutes"/>
/// efter första försöket, utan att dagens påminnelse tappas och utan att räknas som fel på prenumerationen. Väntande omförsök ligger i minnet: en omstart släpper dem (hellre inget än två).</item>
/// <item>Övriga fel räknas upp i <c>FailureCount</c>; vid <see cref="MaxFailures"/> i följd tas prenumerationen bort. Prenumerationer som inte setts på <see cref="StaleDays"/> dagar städas bort.</item>
/// <item>Samtidigheten begränsas av <c>Push:MaxConcurrency</c>.</item>
/// </list>
/// </summary>
public sealed class ReminderDispatcher
{
    public const int MaxFailures = 5;
    public const int StaleDays = 90;
    public const int MaxAttempts = 7;

    private static readonly Meter Meter = new("Hueco.Push");
    private static readonly Counter<long> Delivered = Meter.CreateCounter<long>("hueco.push.delivered");
    private static readonly Counter<long> Rejected = Meter.CreateCounter<long>("hueco.push.rejected");
    private static readonly Counter<long> Removed = Meter.CreateCounter<long>("hueco.push.removed");

    private sealed record Retry(Guid SubId, Guid UserId, byte[] Payload, int Attempt, DateTime NextAt, DateTime Deadline);
    internal sealed record Candidate(Guid UserId, int LocalMinute, DateOnly? PausedUntil, DateOnly? LastSentOn, string Zone, int? ActiveCourseId, int MaxReviewsPerDay);

    private readonly IServiceScopeFactory _scopes;
    private readonly IPushSender _sender;
    private readonly TimeProvider _clock;
    private readonly PushOptions _opts;
    private readonly ILogger<ReminderDispatcher> _log;
    private readonly ConcurrentDictionary<Guid, Retry> _retries = new();
    private DateTime _lastCleanup = DateTime.MinValue;

    public ReminderDispatcher(IServiceScopeFactory scopes, IPushSender sender, TimeProvider clock, IOptions<PushOptions> options, ILogger<ReminderDispatcher> log)
    {
        _scopes = scopes; _sender = sender; _clock = clock; _opts = options.Value; _log = log;
    }

    /// <summary>Kan utskick ske alls: påslaget och nycklarna giltiga.</summary>
    public bool CanSend => _opts.Enabled && _sender.Ready;

    /// <summary>Antal omförsök som väntar (för tester och drift).</summary>
    public int PendingRetries => _retries.Count;

    private int Degree => Math.Clamp(_opts.MaxConcurrency, 1, 64);

    public async Task<TickStats> RunOnceAsync(CancellationToken ct)
    {
        var stats = new TickStats();
        if (!CanSend) return stats;
        var now = _clock.GetUtcNow().UtcDateTime;
        using var gate = new SemaphoreSlim(Degree);

        await CleanupAsync(now, stats, ct);

        List<Candidate> candidates;
        using (var scope = _scopes.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
            candidates = await CandidateQuery(db).ToListAsync(ct);
        }

        var due = candidates.Where(c => ReminderRules.Evaluate(now, c.Zone, c.LocalMinute, c.PausedUntil, c.LastSentOn, out _) == ReminderDecision.Send).ToList();
        await Parallel.ForEachAsync(due, new ParallelOptions { MaxDegreeOfParallelism = Degree, CancellationToken = ct }, async (c, token) =>
        {
            try { await ProcessUserAsync(c, now, gate, stats, token); }
            catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
            catch (Exception ex) { _log.LogError("Påminnelsen till en användare misslyckades ({Error}).", ex.GetType().Name); }
        });

        await RetryPendingAsync(gate, stats, ct);

        if (stats.Any)
            _log.LogInformation("Påminnelser: {Users} användare, {Delivered} levererade, {Transient} planerade om, {Rejected} avvisade, {Gone} borta, {Skipped} hoppade över (redan övat), {Removed} prenumerationer borttagna.",
                stats.Users, stats.Delivered, stats.Transient, stats.Rejected, stats.Gone, stats.Skipped, stats.Removed);
        return stats;
    }

    /// <summary>Användare som kan komma i fråga: påslagen påminnelse, bekräftad e-post och minst en webbpush-enhet. Tid och dag avgörs sedan av <see cref="ReminderRules"/>.</summary>
    internal static IQueryable<Candidate> CandidateQuery(ClozeDb db) =>
        from p in db.ReminderPreferences.IgnoreQueryFilters().AsNoTracking()
        where p.Enabled
        join u in db.Users.IgnoreQueryFilters().AsNoTracking() on p.UserId equals u.Id
        where u.EmailVerifiedAt != null
        where db.PushSubscriptions.IgnoreQueryFilters().Any(s => s.UserId == p.UserId && s.Kind == PushSubscription.WebPush)
        select new Candidate(
            p.UserId, p.LocalMinute, p.PausedUntil, p.LastSentOn,
            db.Settings.IgnoreQueryFilters().Where(s => s.UserId == p.UserId).Select(s => s.TimeZone).FirstOrDefault() ?? "Europe/Stockholm",
            u.ActiveCourseId,
            db.Settings.IgnoreQueryFilters().Where(s => s.UserId == p.UserId).Select(s => (int?)s.MaxReviewsPerDay).FirstOrDefault() ?? 200);

    /// <summary>Förfallna kort i aktiv kurs som inte är dolda eller avstängda (samma urval som rundan använder).</summary>
    internal static IQueryable<Card> DueCards(ClozeDb db, Guid userId, DateTime now, int courseId) =>
        db.Cards.IgnoreQueryFilters()
            .Where(k => k.UserId == userId && k.Due <= now && k.Cloze.Sentence.CourseId == courseId && !k.Cloze.Disabled && k.Cloze.RetiredAt == null
                        && !db.HiddenClozes.IgnoreQueryFilters().Any(h => h.UserId == userId && h.ClozeId == k.ClozeId));

    private async Task ProcessUserAsync(Candidate c, DateTime now, SemaphoreSlim gate, TickStats stats, CancellationToken ct)
    {
        using var scope = _scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        var window = DayWindow.For(c.Zone, now);
        var today = window.Today;

        // Redan övat idag: ingen påminnelse. Dagen räknas som avgjord så att frågan inte ställs varje minut.
        var practiced = await db.ReviewLogs.IgnoreQueryFilters().AnyAsync(l => l.UserId == c.UserId && l.ReviewedAt >= window.TodayStartUtc, ct);
        if (practiced)
        {
            if (await ClaimAsync(db, c.UserId, today, ct)) stats.Skip();
            return;
        }

        // Dagens enda försök tas här, innan något skickas.
        if (!await ClaimAsync(db, c.UserId, today, ct)) return;
        stats.User();

        List<Guid> subIds;
        byte[] payload;
        try
        {
            var course = c.ActiveCourseId ?? Course.SpanishFromEnglishId;
            var dueCards = await DueCards(db, c.UserId, now, course).Take(Math.Max(1, c.MaxReviewsPerDay)).CountAsync(ct);
            payload = ReminderMessage.Payload(dueCards, today);
            subIds = (await db.PushSubscriptions.IgnoreQueryFilters().AsNoTracking().Where(s => s.UserId == c.UserId).Select(s => new { s.Id, s.Kind }).ToListAsync(ct))
                .Where(s => _sender.Supports(s.Kind)).Select(s => s.Id).ToList();
        }
        catch
        {
            // Inget har skickats än: ge tillbaka dagens försök så att nästa minut kan pröva igen.
            await db.ReminderPreferences.IgnoreQueryFilters().Where(p => p.UserId == c.UserId && p.LastSentOn == today)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.LastSentOn, c.LastSentOn), CancellationToken.None);
            throw;
        }

        var deadline = now.AddMinutes(ReminderRules.CatchUpMinutes);
        await Task.WhenAll(subIds.Select(id => SendAndApplyAsync(id, c.UserId, payload, 0, deadline, gate, stats, ct)));
    }

    /// <summary>Tar dagens plats: sant bara för det anrop som faktiskt satte datumet (villkorat UPDATE, så två servrar kan inte båda lyckas).</summary>
    private static async Task<bool> ClaimAsync(ClozeDb db, Guid userId, DateOnly today, CancellationToken ct) =>
        await db.ReminderPreferences.IgnoreQueryFilters()
            .Where(p => p.UserId == userId && p.Enabled && (p.LastSentOn == null || p.LastSentOn != today))
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.LastSentOn, (DateOnly?)today), ct) == 1;

    /// <summary>Skickar till en prenumeration och för in resultatet: levererad nollställer felräknaren, 404/410 tar bort raden, övergående fel planeras om.</summary>
    private async Task SendAndApplyAsync(Guid subId, Guid userId, byte[] payload, int attempt, DateTime deadline, SemaphoreSlim gate, TickStats stats, CancellationToken ct)
    {
        using var scope = _scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        var sub = await db.PushSubscriptions.IgnoreQueryFilters().FirstOrDefaultAsync(s => s.Id == subId, ct);
        if (sub is null || sub.UserId != userId) { _retries.TryRemove(subId, out _); return; }   // borttagen eller flyttad till en annan användare
        if (attempt > 0 && !await db.ReminderPreferences.IgnoreQueryFilters().AnyAsync(p => p.UserId == userId && p.Enabled, ct)) { _retries.TryRemove(subId, out _); return; }

        PushResult r;
        await gate.WaitAsync(ct);
        try { r = await _sender.SendAsync(sub, payload, ct); }
        finally { gate.Release(); }
        stats.Add(r.Outcome);

        var failed = false;
        switch (r.Outcome)
        {
            case PushOutcome.Delivered:
                _retries.TryRemove(subId, out _);
                Delivered.Add(1);
                if (sub.FailureCount != 0) { sub.FailureCount = 0; await db.SaveChangesAsync(ct); }
                return;
            case PushOutcome.Gone:
                _retries.TryRemove(subId, out _);
                db.PushSubscriptions.Remove(sub);
                await db.SaveChangesAsync(ct);
                stats.Remove(); Removed.Add(1);
                return;
            case PushOutcome.Transient:
                var next = attempt + 1;
                var wait = Backoff(next, r.RetryAfter);
                var at = _clock.GetUtcNow().UtcDateTime + wait;
                if (next >= MaxAttempts || at > deadline) { _retries.TryRemove(subId, out _); failed = true; }   // gav upp: räknas som fel
                else _retries[subId] = new Retry(subId, userId, payload, next, at, deadline);
                break;
            default:
                _retries.TryRemove(subId, out _);
                failed = true;
                break;
        }

        if (failed)
        {
            Rejected.Add(1);
            sub.FailureCount++;
            if (sub.FailureCount >= MaxFailures) { db.PushSubscriptions.Remove(sub); stats.Remove(); Removed.Add(1); }
            await db.SaveChangesAsync(ct);
        }
    }

    /// <summary>1, 2, 4, 8, 16 och 30 minuter. <c>Retry-After</c> från push-tjänsten väger tyngre, men aldrig mer än en timme.</summary>
    public static TimeSpan Backoff(int attempt, TimeSpan? retryAfter)
    {
        var own = TimeSpan.FromMinutes(Math.Min(30, Math.Pow(2, Math.Max(0, attempt - 1))));
        var wait = retryAfter is { } ra && ra > own ? ra : own;
        return wait > TimeSpan.FromHours(1) ? TimeSpan.FromHours(1) : wait;
    }

    private async Task RetryPendingAsync(SemaphoreSlim gate, TickStats stats, CancellationToken ct)
    {
        if (_retries.IsEmpty) return;
        var now = _clock.GetUtcNow().UtcDateTime;
        var ready = _retries.Values.Where(r => r.NextAt <= now).ToList();
        await Parallel.ForEachAsync(ready, new ParallelOptions { MaxDegreeOfParallelism = Degree, CancellationToken = ct }, async (r, token) =>
        {
            try { await SendAndApplyAsync(r.SubId, r.UserId, r.Payload, r.Attempt, r.Deadline, gate, stats, token); }
            catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
            catch (Exception ex) { _log.LogError("Ett omförsök av en påminnelse misslyckades ({Error}).", ex.GetType().Name); }
        });
    }

    /// <summary>En gång i timmen: ta bort prenumerationer som appen inte förnyat på <see cref="StaleDays"/> dagar (avinstallerad eller bortglömd enhet).</summary>
    private async Task CleanupAsync(DateTime now, TickStats stats, CancellationToken ct)
    {
        if (now - _lastCleanup < TimeSpan.FromHours(1)) return;
        _lastCleanup = now;
        using var scope = _scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        var cutoff = now.AddDays(-StaleDays);
        var n = await db.PushSubscriptions.IgnoreQueryFilters().Where(s => s.LastSeenAt < cutoff).ExecuteDeleteAsync(ct);
        if (n > 0) { stats.Remove(n); Removed.Add(n); }
    }
}
