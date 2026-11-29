using Cloze.Data;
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
    public string? ApiKey { get; init; }

    private readonly SqliteConnection _connection = new("DataSource=:memory:");

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        _connection.Open();
        builder.UseEnvironment("Development");
        builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Auth:ApiKey"] = ApiKey ?? "",
            ["Database:MigrateOnStartup"] = "false",
        }));
        builder.ConfigureServices(s =>
        {
            s.RemoveAll<DbContextOptions<ClozeDb>>();
            s.RemoveAll<DbContextOptions>();
            s.RemoveAll<ClozeDb>();
            s.AddDbContext<ClozeDb>(o => o.UseSqlite(_connection));
            s.RemoveAll<TimeProvider>();
            s.AddSingleton<TimeProvider>(Clock);
        });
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
        if (disposing) _connection.Dispose();
    }
}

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
