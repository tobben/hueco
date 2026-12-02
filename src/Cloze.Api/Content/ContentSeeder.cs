using System.Diagnostics;
using Cloze.Api.Services;
using Cloze.Data;
using Cloze.Importer.Steps;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;

namespace Cloze.Api.Content;

/// <summary>
/// Fyller en tom databas med innehåll vid uppstart, i bakgrunden (API:t svarar på /healthz direkt). Kontrollerar om kursen saknar innehåll
/// (se <see cref="ContentSeedDecision"/>) och packar i så fall upp innehållspaketet och kör SAMMA laddningslogik som importerns <c>load</c>
/// (<see cref="LoadStep.LoadWorkDirAsync"/>). Säkerhet:
/// <list type="bullet">
/// <item>Postgres advisory lock: bara en instans läser in åt gången; en annan väntar och ser sedan att innehållet finns (ingen dubbelimport).</item>
/// <item>Idempotent: <c>LoadStep</c> matchar på Tatoeba-id och samling, så en andra körning ger samma databas och rör aldrig kort eller ReviewLog.</item>
/// <item>Drar aldrig tillbaka luckor (<c>Retire = false</c>, ADR 0021); luckor som redan är indragna men finns i urvalet återställs som i <c>load</c>.</item>
/// <item>Fel loggas tydligt men stoppar aldrig API:t.</item>
/// </list>
/// </summary>
public sealed class ContentSeeder(
    IServiceScopeFactory scopes,
    IOptions<ContentSeedOptions> options,
    IHostEnvironment env,
    ContentStatus status,
    WordLists wordLists,
    CoverageService coverage,
    ConjugationBank conjugation,
    ILogger<ContentSeeder> log) : BackgroundService
{
    /// <summary>Tabellerna som får färsk statistik efter en stor inläsning (annars väljer Postgres dåliga planer tills autovacuum hunnit).</summary>
    private static readonly string[] AnalyzeTables = ["Sentences", "Words", "Clozes", "ClozeAlternatives", "KnownForms", "LemmaFrequencies", "WordGlosses"];

    /// <summary>Ett lås per process för databaser utan advisory locks (SQLite i tester).</summary>
    private static readonly SemaphoreSlim LocalGate = new(1, 1);
    internal const long AdvisoryKey = 0x4855_4543_4F01;   // "HUECO" + 1

    /// <summary>Hur ofta en väntande instans provar låset (test sätter ett kort värde).</summary>
    internal TimeSpan LockPollInterval { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>Antal laddningar den här instansen gjort (test).</summary>
    internal int Loads { get; private set; }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();   // lämna uppstarten direkt: allt nedan sker i bakgrunden
        await RunAsync(stoppingToken);
    }

    /// <summary>En hel kontroll och eventuell inläsning. Kastar aldrig (utom vid avbrott).</summary>
    public async Task RunAsync(CancellationToken ct)
    {
        try { await RunCoreAsync(ct); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { log.LogWarning("Innehållsinläsningen avbröts (servern stängs ner)."); }
        catch (Exception ex) { log.LogError(ex, "Innehållsinläsningen misslyckades. API:t fortsätter utan innehåll; åtgärda orsaken och starta om (eller sätt Content__ForceSeed=true)."); }
        finally { status.SetSeeding(false); }
    }

    private async Task RunCoreAsync(CancellationToken ct)
    {
        var o = options.Value;
        if (o.AutoSeed == false)
        {
            log.LogInformation("Innehållsinläsning avstängd (Content__AutoSeed=false).");
            return;
        }

        if (o.AutoSeed is null && !o.ForceSeed && !env.IsProduction())
        {
            log.LogInformation("Ingen innehållsinläsning: bara påslagen i Production (sätt Content__AutoSeed=true för att slå på i {Environment}).", env.EnvironmentName);
            return;
        }

        var counts = await CountAsync(o, ct);
        var decision = ContentSeedDecision.Decide(o, env.IsProduction(), counts);
        if (!decision.Run)
        {
            log.LogInformation("Ingen innehållsinläsning: {Reason}. ({Glosses} ordboksrader, {Frequency} frekvensluckor, {Grammar} grammatikluckor)",
                decision.Reason, counts.Glosses, counts.FrequencyClozes, counts.GrammarClozes);
            return;
        }

        status.SetSeeding(true);
        log.LogInformation("Innehåll saknas ({Reason}). Läser in innehållspaketet i bakgrunden; det tar någon minut.", decision.Reason);

        await using var gate = await WaitForLockAsync(o, ct);
        if (gate is null) return;
        if (gate.Waited || !o.ForceSeed)
        {
            // Kontrollera om en annan instans hann klart medan vi väntade på låset, så att vi inte gör om jobbet (en tvingad inläsning görs alltid av den som först tar låset).
            counts = await CountAsync(o, ct);
            if (ContentSeedDecision.Missing(counts, o) is null)
            {
                log.LogInformation("En annan instans har läst in innehållet ({Clozes} luckor). Inget att göra.", counts.Clozes);
                return;
            }
        }

        var started = Stopwatch.StartNew();
        var package = o.ResolvePath();
        var work = o.WorkDirectory is { Length: > 0 } w ? w : Path.Combine(Path.GetTempPath(), "hueco-content-" + Guid.NewGuid().ToString("N"));
        try
        {
            log.LogInformation("Packar upp {Package} ...", package);
            var dir = await ContentPackage.ExtractAsync(package, work, ct);

            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
            db.Database.SetCommandTimeout(TimeSpan.FromMinutes(15));
            if (!await db.Courses.AnyAsync(c => c.Id == o.CourseId, ct)) throw new InvalidOperationException($"Kursen {o.CourseId} finns inte i databasen.");

            log.LogInformation("Läser in innehållet (meningar, luckor, ordbok, grammatikspår) ...");
            var summary = await LoadStep.LoadWorkDirAsync(db, dir, o.CourseId, new RetireOptions(Retire: false), warning => log.LogWarning("Innehållspaketet: {Warning}", warning), ct);
            Loads++;
            log.LogInformation("Inläst: {Summary}", LoadStep.Describe(summary));

            if (db.Database.IsNpgsql())
            {
                foreach (var table in AnalyzeTables) await db.Database.ExecuteSqlRawAsync($"ANALYZE \"{table}\"", ct);
                log.LogInformation("ANALYZE klart.");
            }

            wordLists.Invalidate();
            coverage.Invalidate();
            conjugation.Invalidate();
            counts = await ContentStatus.CountAsync(db, o.CourseId, ct);
            status.Set(counts);
            log.LogInformation("Innehållet är klart efter {Seconds:0} s: {Clozes} luckor ({Grammar} i grammatikspåren), {Glosses} ordboksrader.",
                started.Elapsed.TotalSeconds, counts.Clozes, counts.GrammarClozes, counts.Glosses);
        }
        finally
        {
            if (o.WorkDirectory is not { Length: > 0 })
            {
                try { if (Directory.Exists(work)) Directory.Delete(work, recursive: true); }
                catch (Exception ex) { log.LogWarning(ex, "Kunde inte ta bort den temporära katalogen {Directory}.", work); }
            }
        }
    }

    private async Task<ContentCounts> CountAsync(ContentSeedOptions o, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var counts = await ContentStatus.CountAsync(scope.ServiceProvider.GetRequiredService<ClozeDb>(), o.CourseId, ct);
        status.Set(counts);
        return counts;
    }

    private sealed class Gate(Func<ValueTask> release, bool waited) : IAsyncDisposable
    {
        public bool Waited { get; } = waited;
        public ValueTask DisposeAsync() => release();
    }

    /// <summary>Tar låset (väntar på en annan instans upp till <see cref="ContentSeedOptions.LockWaitMinutes"/>). Null om väntan tog slut.</summary>
    private async Task<Gate?> WaitForLockAsync(ContentSeedOptions o, CancellationToken ct)
    {
        var until = DateTime.UtcNow.AddMinutes(Math.Max(1, o.LockWaitMinutes));
        var waited = false;
        while (true)
        {
            if (await TryLockAsync(ct) is { } release) return new Gate(release, waited);
            if (!waited) log.LogInformation("En annan instans läser in innehållet just nu; väntar på att den blir klar.");
            waited = true;
            if (DateTime.UtcNow > until)
            {
                log.LogError("Gav upp efter {Minutes} minuter: en annan instans håller fortfarande innehållsinläsningens lås.", o.LockWaitMinutes);
                return null;
            }
            await Task.Delay(LockPollInterval, ct);
        }
    }

    private async Task<Func<ValueTask>?> TryLockAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        if (!db.Database.IsNpgsql())
        {
            if (!await LocalGate.WaitAsync(0, ct)) return null;
            return () => { LocalGate.Release(); return ValueTask.CompletedTask; };
        }

        // Ett sessionslås på en egen anslutning som hålls öppen under hela inläsningen. Släpps när anslutningen stängs (också om processen dör).
        var conn = new NpgsqlConnection(db.Database.GetConnectionString());
        try
        {
            await conn.OpenAsync(ct);
            await using var cmd = new NpgsqlCommand("SELECT pg_try_advisory_lock($1)", conn) { Parameters = { new() { Value = AdvisoryKey } } };
            if (await cmd.ExecuteScalarAsync(ct) is true)
                return async () =>
                {
                    try
                    {
                        await using var unlock = new NpgsqlCommand("SELECT pg_advisory_unlock($1)", conn) { Parameters = { new() { Value = AdvisoryKey } } };
                        await unlock.ExecuteScalarAsync(CancellationToken.None);
                    }
                    catch (Exception ex) { log.LogDebug(ex, "Kunde inte släppa låset explicit (det släpps när anslutningen stängs)."); }
                    finally { await conn.DisposeAsync(); }
                };
        }
        catch { await conn.DisposeAsync(); throw; }
        await conn.DisposeAsync();
        return null;
    }
}
