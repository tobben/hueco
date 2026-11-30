using Microsoft.Extensions.Options;

namespace Cloze.Api.Demo;

/// <summary>
/// Återställer demokontot en gång per dygn kl. 04:00 Europe/Stockholm, så att besökare inte ärver varandras ändringar.
/// Bara demokontots data berörs (se <see cref="DemoAccountService"/>). Registreras bara när demot är på och <c>Demo__ResetDaily</c> inte är avstängt.
/// </summary>
public sealed class DemoResetService(IServiceScopeFactory scopes, TimeProvider clock, ILogger<DemoResetService> log) : BackgroundService
{
    public const string ZoneId = "Europe/Stockholm";
    public static readonly TimeSpan ResetTime = TimeSpan.FromHours(4);

    /// <summary>Nästa 04:00 i Stockholm efter <paramref name="nowUtc"/> (strikt senare: kl. 04:00 exakt ger nästa dygns 04:00).</summary>
    public static DateTime NextResetUtc(DateTime nowUtc)
    {
        TimeZoneInfo zone;
        try { zone = TimeZoneInfo.FindSystemTimeZoneById(ZoneId); }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException) { zone = TimeZoneInfo.Utc; }

        var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc), zone);
        var candidate = local.Date + ResetTime;
        if (candidate <= local) candidate = candidate.AddDays(1);
        // 04:00 ligger efter sommartidsskiftena (02:00 och 03:00), så tiden är aldrig ogiltig eller tvetydig.
        return TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(candidate, DateTimeKind.Unspecified), zone);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                var target = NextResetUtc(clock.GetUtcNow().UtcDateTime);
                // Vänta i omgångar: en lång fördröjning kan vakna lite för tidigt (klockjustering), och då ska vi inte återställa i förtid.
                while (clock.GetUtcNow().UtcDateTime < target)
                {
                    var left = target - clock.GetUtcNow().UtcDateTime;
                    await Task.Delay(left > TimeSpan.FromHours(1) ? TimeSpan.FromHours(1) : left + TimeSpan.FromMilliseconds(50), clock, stoppingToken);
                }
                await RunOnceAsync(stoppingToken);
            }
        }
        catch (OperationCanceledException) { }
    }

    /// <summary>En återställning. Fel loggas med typ (inte text) och avbryter inte tjänsten: nästa försök är nästa natt.</summary>
    public async Task RunOnceAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopes.CreateScope();
            await scope.ServiceProvider.GetRequiredService<DemoAccountService>().ResetAsync(ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            log.LogError("Den dagliga återställningen av demokontot misslyckades ({Error}).", ex.GetType().Name);
        }
    }
}
