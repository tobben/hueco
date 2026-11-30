using Cloze.Api.Services;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Push;

/// <summary>
/// Vaktposten: en omgång av <see cref="ReminderDispatcher"/> varje minut. Gör ingenting när push är avstängt eller nycklarna saknas
/// (i Development; i Production stoppar <see cref="PushPolicy"/> uppstarten). Ett fel i en omgång loggas med typ och stoppar inte tjänsten.
/// </summary>
public sealed class ReminderScheduler(ReminderDispatcher dispatcher, TimeProvider clock, IOptions<PushOptions> options, ILogger<ReminderScheduler> log) : BackgroundService
{
    public static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.RunScheduler) return;
        if (!dispatcher.CanSend)
        {
            if (options.Value.Enabled) log.LogWarning("Push är påslaget men VAPID-nycklarna saknas eller är ogiltiga: inga påminnelser skickas.");
            return;
        }
        log.LogInformation("Påminnelseutskicket är igång (en kontroll i minuten).");
        try
        {
            using var timer = new PeriodicTimer(Interval, clock);
            do
            {
                try { await dispatcher.RunOnceAsync(stoppingToken); }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception ex) { log.LogError("Påminnelseomgången misslyckades ({Error}).", ex.GetType().Name); }
            }
            while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) { }
    }
}
