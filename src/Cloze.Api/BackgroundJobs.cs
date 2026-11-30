using System.Threading.Channels;

namespace Cloze.Api;

/// <summary>
/// Enkel köad bakgrundstjänst (Channel + BackgroundService). Används för mejl från publika endpoints: svaret ska inte vänta på databas eller
/// SMTP, annars avslöjar svarstiden om ett konto finns (en känd adress tar längre tid än en okänd). Kön är begränsad; när den är full släpps
/// nya jobb (och loggas) i stället för att minnet växer. Jobb som ligger i kön när processen stoppas går förlorade: användaren kan begära ett nytt mejl.
/// </summary>
public sealed class BackgroundJobs(IServiceScopeFactory scopes, ILogger<BackgroundJobs> log) : BackgroundService
{
    public const int Capacity = 1000;

    private readonly Channel<(string Name, Func<IServiceProvider, CancellationToken, Task> Run)> _queue =
        Channel.CreateBounded<(string, Func<IServiceProvider, CancellationToken, Task>)>(new BoundedChannelOptions(Capacity)
        {
            FullMode = BoundedChannelFullMode.Wait,   // TryWrite returnerar då false; vi släpper jobbet
            SingleReader = true,
        });
    private int _pending;

    /// <summary>Antal jobb som väntar eller körs.</summary>
    public int Pending => Volatile.Read(ref _pending);

    /// <summary>Köar ett jobb. Körs i en egen scope (egen DbContext). Returnerar false om kön är full.</summary>
    public bool TryEnqueue(string name, Func<IServiceProvider, CancellationToken, Task> job)
    {
        Interlocked.Increment(ref _pending);
        if (_queue.Writer.TryWrite((name, job))) return true;
        Interlocked.Decrement(ref _pending);
        log.LogWarning("Bakgrundskön är full: jobbet {Job} släpptes.", name);
        return false;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await foreach (var (name, run) in _queue.Reader.ReadAllAsync(stoppingToken))
            {
                try
                {
                    using var scope = scopes.CreateScope();
                    await run(scope.ServiceProvider, stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception ex)
                {
                    // Undantagets meddelande kan innehålla mottagarens adress (SMTP-fel brukar göra det): logga bara typen.
                    log.LogError("Bakgrundsjobbet {Job} misslyckades ({Error}).", name, ex.GetType().Name);
                }
                finally { Interlocked.Decrement(ref _pending); }
            }
        }
        catch (OperationCanceledException) { }
    }

    /// <summary>Väntar tills kön är tom och inget jobb körs. Till för tester och kontrollerad nedstängning.</summary>
    public async Task WhenIdleAsync(TimeSpan timeout)
    {
        var until = DateTime.UtcNow + timeout;
        while (Pending > 0)
        {
            if (DateTime.UtcNow > until) throw new TimeoutException("Bakgrundskön tömdes inte i tid.");
            await Task.Delay(5);
        }
    }
}
