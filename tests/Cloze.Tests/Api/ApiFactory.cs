using Microsoft.EntityFrameworkCore.Infrastructure;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Cloze.Api.Auth;
using Cloze.Data;
using Xunit;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Cloze.Tests.Api;

public sealed class FakeClock(DateTimeOffset start) : TimeProvider
{
    public DateTimeOffset Now { get; set; } = start;
    public override DateTimeOffset GetUtcNow() => Now;
    public void Advance(TimeSpan t) => Now += t;
}

/// <summary>Hela API:t mot SQLite i minnet och en klocka vi styr.</summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    // Söndag 29 nov 2026, 20:00 UTC = 21:00 i Stockholm.
    public FakeClock Clock { get; } = new(new DateTimeOffset(2026, 11, 29, 20, 0, 0, TimeSpan.Zero));
    /// <summary>Gör testerna oberoende av hastighetsgränsen mot /auth.</summary>
    public int RateLimitPerMinute { get; init; } = 10_000;

    /// <summary>Långlivad som standard så att tester som flyttar klockan dagar framåt inte tappar sin inloggning. Token-utgång testas separat.</summary>
    public int AccessTokenMinutes { get; init; } = 60 * 24 * 365 * 60;
    public bool AdoptLegacyData { get; init; } = true;
    public bool RequireVerifiedEmail { get; init; }
    public string? AdminEmail { get; init; }
    public int RefreshReuseGraceSeconds { get; init; } = 10;
    public bool TrustForwardedHeaders { get; init; }
    public bool ExplainerEnabled { get; init; }
    public int ExplainDailyLimit { get; init; } = 30;
    public int ExplainGlobalDailyLimit { get; init; } = 100_000;
    public int ExplainMaxConcurrent { get; init; } = 64;
    /// <summary>Gränser för skrivande anrop och export: höga som standard så att inga andra tester märker dem.</summary>
    public int UserRateLimitPerMinute { get; init; } = 100_000;
    public int ExportRateLimitPerMinute { get; init; } = 100_000;
    /// <summary>Miljö (Development som standard). Production provas i tester av startkrav och stängda vägar.</summary>
    public string Environment { get; init; } = "Development";
    public Dictionary<string, string?> ExtraSettings { get; } = [];
    /// <summary>
    /// Fil-databas med WAL i stället för en delad minnesanslutning, så att anrop kan köras på riktigt samtidigt (en delad
    /// SQLite-anslutning tål inte flera samtidiga kontexter). Används av parallellitetstester.
    /// </summary>
    public bool ParallelDatabase { get; init; }
    private string? _dbFile;

    /// <summary>Förklaringsmotorn i testet: räknar anrop och går att få att misslyckas.</summary>
    public FakeExplainer Explainer { get; } = new();
    public string? WebDirectory { get; init; }
    public string[] MediaSources { get; init; } = [];

    /// <summary>Låt e-postsändaren kasta, som när SMTP-servern ligger nere.</summary>
    public bool EmailSenderThrows { get; init; }

    /// <summary>Alla mejl som API:t "skickat".</summary>
    public CapturingEmailSender Emails { get; } = new();

    private readonly SqliteConnection _connection = new("DataSource=:memory:");

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        _connection.Open();
        builder.UseEnvironment(Environment);
        // Program.cs läser en del konfiguration innan testets inställningar läggs på, så de som styr uppstarten sätts som host-inställningar.
        builder.UseSetting("Auth:SigningKey", "test-signing-key-test-signing-key-0123456789");
        foreach (var (key, value) in ExtraSettings) builder.UseSetting(key, value);
        if (AdminEmail is not null) builder.UseSetting("Auth:AdminEmails:0", AdminEmail);
        for (var i = 0; i < MediaSources.Length; i++)
            builder.UseSetting($"Security:MediaSources:{i}", MediaSources[i]);
        builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Auth:SigningKey"] = "test-signing-key-test-signing-key-0123456789",
            ["Auth:RateLimitPerMinute"] = RateLimitPerMinute.ToString(),
            ["Auth:AccessTokenMinutes"] = AccessTokenMinutes.ToString(),
            ["Auth:AdoptLegacyData"] = AdoptLegacyData.ToString(),
            ["Auth:RequireVerifiedEmail"] = RequireVerifiedEmail.ToString(),
            ["Auth:RefreshReuseGraceSeconds"] = RefreshReuseGraceSeconds.ToString(),
            ["Auth:PublicUrl"] = "https://hueco.test",
            ["Security:TrustForwardedHeaders"] = TrustForwardedHeaders.ToString(),
            ["Explain:DailyLimitPerUser"] = ExplainDailyLimit.ToString(),
            ["Explain:GlobalDailyLimit"] = ExplainGlobalDailyLimit.ToString(),
            ["Explain:MaxConcurrent"] = ExplainMaxConcurrent.ToString(),
            ["Security:UserRateLimitPerMinute"] = UserRateLimitPerMinute.ToString(),
            ["Security:ExportRateLimitPerMinute"] = ExportRateLimitPerMinute.ToString(),
            ["Web:Directory"] = WebDirectory ?? "",
            ["Database:MigrateOnStartup"] = "false",
        }.Concat(ExtraSettings).ToDictionary(kv => kv.Key, kv => kv.Value)));
        builder.ConfigureServices(s =>
        {
            s.RemoveAll<DbContextOptions<ClozeDb>>();
            s.RemoveAll<IDbContextOptionsConfiguration<ClozeDb>>();   // EF Core 9+: appens Npgsql-konfiguration ligger kvar annars
            s.RemoveAll<DbContextOptions>();
            s.RemoveAll<ClozeDb>();
            if (ParallelDatabase)
            {
                _dbFile = Path.Combine(Path.GetTempPath(), $"hueco-test-{Guid.NewGuid():N}.db");
                var cs = $"Data Source={_dbFile};Default Timeout=30;Pooling=True";
                using (var c = new SqliteConnection(cs)) { c.Open(); using var cmd = c.CreateCommand(); cmd.CommandText = "PRAGMA journal_mode=WAL;"; cmd.ExecuteNonQuery(); }
                s.AddDbContext<ClozeDb>(o => o.UseSqlite(cs));
            }
            else s.AddDbContext<ClozeDb>(o => o.UseSqlite(_connection));
            s.RemoveAll<Cloze.Api.Email.IEmailSender>();
            if (EmailSenderThrows) s.AddSingleton<Cloze.Api.Email.IEmailSender, ThrowingEmailSender>();
            else s.AddSingleton<Cloze.Api.Email.IEmailSender>(Emails);
            Explainer.EnabledFlag = ExplainerEnabled;
            s.RemoveAll<Cloze.Api.Explain.IExplainer>();
            s.AddSingleton<Cloze.Api.Explain.IExplainer>(Explainer);
            s.RemoveAll<TimeProvider>();
            s.AddSingleton<TimeProvider>(Clock);
        });
    }

    public const string DefaultPassword = "correct-horse-battery";

    /// <summary>Registrerar en användare och ger en HttpClient som redan har rätt Authorization-header.</summary>
    public async Task<TestUser> RegisterAsync(string email = "user@example.se", string password = DefaultPassword, string name = "Test")
    {
        EnsureDatabase();
        var http = CreateClient();
        var r = await http.PostAsJsonAsync("/api/v1/auth/register", new { email, password, displayName = name });
        r.EnsureSuccessStatusCode();
        var auth = (await r.Content.ReadFromJsonAsync<AuthResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return new TestUser(http, auth.User.Id, email, auth);
    }

    /// <summary>Som <see cref="RegisterAsync"/>, men med bekräftad e-post (förklaringar kräver det).</summary>
    public async Task<TestUser> RegisterVerifiedAsync(string email = "user@example.se", string password = DefaultPassword, string name = "Test")
    {
        var user = await RegisterAsync(email, password, name);
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        db.Users.Where(u => u.Id == user.Id).ExecuteUpdate(s => s.SetProperty(u => u.EmailVerifiedAt, Clock.Now.UtcDateTime));
        return user;
    }

    /// <summary>Skapar schemat (och seed-data: kurs och legacy-användare) om det inte finns.</summary>
    public void EnsureDatabase()
    {
        using var scope = Services.CreateScope();
        scope.ServiceProvider.GetRequiredService<ClozeDb>().Database.EnsureCreated();
    }

    public void Init(Action<ClozeDb> seed)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        db.Database.EnsureCreated();
        seed(db);
        db.SaveChanges();
    }

    public T Query<T>(Func<ClozeDb, T> f)
    {
        using var scope = Services.CreateScope();
        return f(scope.ServiceProvider.GetRequiredService<ClozeDb>());
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing)
        {
            _connection.Dispose();
            if (_dbFile is not null)
            {
                SqliteConnection.ClearAllPools();
                foreach (var f in new[] { _dbFile, _dbFile + "-wal", _dbFile + "-shm" }) try { File.Delete(f); } catch (IOException) { }
            }
        }
    }
}

public sealed class CapturingEmailSender : Cloze.Api.Email.IEmailSender
{
    private readonly List<Cloze.Api.Email.EmailMessage> _sent = [];
    public IReadOnlyList<Cloze.Api.Email.EmailMessage> Sent { get { lock (_sent) return _sent.ToList(); } }

    public Task SendAsync(Cloze.Api.Email.EmailMessage message, CancellationToken ct)
    {
        lock (_sent) _sent.Add(message);
        return Task.CompletedTask;
    }

    public void Clear() { lock (_sent) _sent.Clear(); }

    /// <summary>Plockar ut token ur den senaste länken i ett mejl till <paramref name="to"/>.</summary>
    public string LastToken(string to)
    {
        var m = Sent.Last(x => x.To == to);
        var match = System.Text.RegularExpressions.Regex.Match(m.Body, @"token=([A-Za-z0-9_\-%]+)");
        Assert.True(match.Success, "mejlet innehåller ingen länk med token: " + m.Body);
        return Uri.UnescapeDataString(match.Groups[1].Value);
    }
}

public sealed class FakeExplainer : Cloze.Api.Explain.IExplainer
{
    private readonly List<Cloze.Api.Explain.ExplainInput> _calls = [];
    public bool EnabledFlag { get; set; }
    public Exception? Throw { get; set; }
    /// <summary>Om satt väntar varje anrop på den här uppgiften (för att hålla anrop pågående samtidigt).</summary>
    public Task? Hold { get; set; }
    private int _inFlight, _maxInFlight;
    /// <summary>Flest samtidigt pågående anrop som sett.</summary>
    public int MaxInFlight => Volatile.Read(ref _maxInFlight);
    public bool Enabled => EnabledFlag;
    public IReadOnlyList<Cloze.Api.Explain.ExplainInput> Calls { get { lock (_calls) return _calls.ToList(); } }

    public async Task<Cloze.Api.Explain.ExplainOutput> ExplainAsync(Cloze.Api.Explain.ExplainInput input, CancellationToken ct)
    {
        lock (_calls) _calls.Add(input);
        var now = Interlocked.Increment(ref _inFlight);
        int seen;
        while ((seen = Volatile.Read(ref _maxInFlight)) < now && Interlocked.CompareExchange(ref _maxInFlight, now, seen) != seen) { }
        try
        {
            if (Hold is not null) await Hold;
            if (Throw is not null) throw Throw;
            return new Cloze.Api.Explain.ExplainOutput(
                $"Förklaring ({input.Language}) av {input.Answer}: {input.Translation}", "test-model", 120, 80);
        }
        finally { Interlocked.Decrement(ref _inFlight); }
    }
}

public sealed class ThrowingEmailSender : Cloze.Api.Email.IEmailSender
{
    public Task SendAsync(Cloze.Api.Email.EmailMessage message, CancellationToken ct) => throw new InvalidOperationException("SMTP-servern svarar inte");
}

public sealed record TestUser(HttpClient Http, Guid Id, string Email, AuthResponse Auth);

public static class Seed
{
    /// <summary>
    /// Skapar <paramref name="count"/> cloze-kort med stigande rang. Ord n har lemma "lemma{n}", svar "ord{n}"
    /// och tre distraktorer. Mening n har ljud om <paramref name="withAudio"/>.
    /// </summary>
    public static void Clozes(ClozeDb db, int count, string collection = "top-1000", bool withAudio = true, int firstId = 1)
    {
        for (var i = 0; i < count; i++)
        {
            var n = firstId + i;
            var answer = $"ord{n}";
            var text = $"Yo quiero {answer}, por favor.";
            db.Sentences.Add(new Sentence
            {
                Id = 1000 + n,
                Text = text,
                Translation = $"I want word {n}, please.",
                TranslationId = 5000 + n,
                AuthorEs = "autor",
                AuthorEn = "author",
                QualityScore = 3,
                AudioUrl = withAudio ? $"/audio/{1000 + n}.mp3" : null,
                Voice = "es-ES-ElviraNeural",
            });
            db.Words.Add(new Word { Id = n, Lemma = $"lemma{n}", Form = answer, FrequencyRank = n * 10, PartOfSpeech = "NOUN" });
            db.Clozes.Add(new Cloze.Data.Cloze
            {
                Id = n,
                SentenceId = 1000 + n,
                WordId = n,
                TokenIndex = 2,
                CharStart = text.IndexOf(answer, StringComparison.Ordinal),
                CharLength = answer.Length,
                Answer = answer,
                Distractors = [$"x{n}a", $"x{n}b", $"x{n}c"],
                Collection = collection,
                Rank = n,
            });
        }
    }
}
