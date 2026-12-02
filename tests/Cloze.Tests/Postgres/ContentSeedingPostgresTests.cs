using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api;
using Cloze.Api.Content;
using Cloze.Data;
using Cloze.Tests.Content;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Npgsql;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>ContentSeeder mot en riktig Postgres: bakgrundsstart, advisory lock och två samtidiga instanser.</summary>
public class ContentSeedingPostgresTests
{
    private static long Count(string connection, string sql)
    {
        using var c = new NpgsqlConnection(connection);
        c.Open();
        using var cmd = new NpgsqlCommand(sql, c);
        return Convert.ToInt64(cmd.ExecuteScalar());
    }

    private static ContentSeeder NewSeeder(PgApiFactory f, string package)
    {
        var options = Options.Create(new ContentSeedOptions { AutoSeed = true, Path = package, MinFrequencyClozes = 2, LockWaitMinutes = 1 });
        return new ContentSeeder(f.Services.GetRequiredService<IServiceScopeFactory>(), options, f.Services.GetRequiredService<IHostEnvironment>(),
            f.Services.GetRequiredService<ContentStatus>(), f.Services.GetRequiredService<Cloze.Api.Services.WordLists>(),
            f.Services.GetRequiredService<Cloze.Api.Services.CoverageService>(), f.Services.GetRequiredService<Cloze.Api.Services.ConjugationBank>(),
            NullLogger<ContentSeeder>.Instance) { LockPollInterval = TimeSpan.FromMilliseconds(50) };
    }

    [SkippableFact]
    public async Task The_hosted_seeder_fills_an_empty_database_in_the_background_while_healthz_answers_at_once()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        var dir = ContentFixture.TempDir();
        try
        {
            var package = ContentFixture.Build(dir);
            using var pg = new PgDatabase();
            using var f = new PgApiFactory(pg.ConnectionString);
            using var configured = f.WithWebHostBuilder(b => b.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Content:AutoSeed"] = "true", ["Content:Path"] = package, ["Content:MinFrequencyClozes"] = "2",
            })));
            var http = configured.CreateClient();   // startar API:t (migrerar) och därmed seedern
            Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/healthz")).StatusCode);

            ContentStatusDto? last = null;
            var deadline = DateTime.UtcNow.AddSeconds(60);
            while (DateTime.UtcNow < deadline)
            {
                var about = await http.GetFromJsonAsync<JsonElement>("/api/v1/about");
                var c = about.GetProperty("content");
                last = new ContentStatusDto(c.GetProperty("ready").GetBoolean(), c.GetProperty("seeding").GetBoolean(), c.GetProperty("clozes").GetInt32());
                if (last.Ready) break;
                await Task.Delay(100);
            }
            Assert.True(last is { Ready: true, Seeding: false, Clozes: 3 }, $"innehållet blev inte klart: {last}");
            Assert.Equal(3L, Count(pg.ConnectionString, """SELECT count(*) FROM "WordGlosses" """));
        }
        finally { Directory.Delete(dir, true); }
    }

    [SkippableFact]
    public async Task Two_instances_at_once_load_exactly_once()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        var dir = ContentFixture.TempDir();
        try
        {
            var package = ContentFixture.Build(dir);
            using var pg = new PgDatabase();
            using var f = new PgApiFactory(pg.ConnectionString);
            f.CreateClient();   // migrerar
            var a = NewSeeder(f, package);
            var b = NewSeeder(f, package);

            await Task.WhenAll(Task.Run(() => a.RunAsync(CancellationToken.None)), Task.Run(() => b.RunAsync(CancellationToken.None)));

            Assert.Equal(1, a.Loads + b.Loads);
            Assert.Equal(3L, Count(pg.ConnectionString, """SELECT count(*) FROM "Clozes" """));
            Assert.Equal(3L, Count(pg.ConnectionString, """SELECT count(*) FROM "Sentences" """));
        }
        finally { Directory.Delete(dir, true); }
    }

    [SkippableFact]
    public async Task A_held_advisory_lock_makes_the_seeder_wait_and_then_see_that_the_other_one_finished()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        var dir = ContentFixture.TempDir();
        try
        {
            var package = ContentFixture.Build(dir);
            using var pg = new PgDatabase();
            using var f = new PgApiFactory(pg.ConnectionString);
            f.CreateClient();
            var seeder = NewSeeder(f, package);

            await using var holder = new NpgsqlConnection(pg.ConnectionString);
            await holder.OpenAsync();
            await using (var take = new NpgsqlCommand($"SELECT pg_advisory_lock({ContentSeeder.AdvisoryKey})", holder)) await take.ExecuteNonQueryAsync();

            var run = Task.Run(() => seeder.RunAsync(CancellationToken.None));
            await Task.Delay(600);
            Assert.False(run.IsCompleted);   // väntar på låset
            Assert.Equal(0L, Count(pg.ConnectionString, """SELECT count(*) FROM "Clozes" """));

            // "Den andra instansen" blir klar medan vi väntar: innehållet finns när låset släpps, så vi laddar inget.
            f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 2));
            f.Seed(db => { db.Clozes.Add(new Cloze.Data.Cloze { Id = 99, SentenceId = 1001, WordId = 1, TokenIndex = 0, CharStart = 0, CharLength = 1, Answer = "x", Distractors = ["a", "b", "c"], Collection = "gram-futurum", Rank = 1 }); });
            f.Seed(db => db.WordGlosses.Add(new WordGloss { CourseId = 1, Form = "x", Sense = 0, Lemma = "x", PartOfSpeech = "noun", Glosses = ["x"] }));
            await using (var release = new NpgsqlCommand($"SELECT pg_advisory_unlock({ContentSeeder.AdvisoryKey})", holder)) await release.ExecuteNonQueryAsync();
            await run.WaitAsync(TimeSpan.FromSeconds(30));

            Assert.Equal(0, seeder.Loads);
            Assert.Equal(3L, Count(pg.ConnectionString, """SELECT count(*) FROM "Clozes" """));
        }
        finally { Directory.Delete(dir, true); }
    }

    [SkippableFact]
    public async Task Seeding_twice_with_force_gives_the_same_database_and_analyze_runs_without_error()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        var dir = ContentFixture.TempDir();
        try
        {
            var package = ContentFixture.Build(dir);
            using var pg = new PgDatabase();
            using var f = new PgApiFactory(pg.ConnectionString);
            f.CreateClient();
            var seeder = NewSeeder(f, package);
            await seeder.RunAsync(CancellationToken.None);

            var snapshot = () => (Count(pg.ConnectionString, """SELECT count(*) FROM "Clozes" """), Count(pg.ConnectionString, """SELECT count(*) FROM "WordGlosses" """),
                Count(pg.ConnectionString, """SELECT count(*) FROM "KnownForms" """), Count(pg.ConnectionString, """SELECT count(*) FROM "LemmaFrequencies" """));
            var first = snapshot();
            Assert.Equal(3L, first.Item1);

            var forced = Options.Create(new ContentSeedOptions { AutoSeed = true, ForceSeed = true, Path = package, MinFrequencyClozes = 2 });
            var again = new ContentSeeder(f.Services.GetRequiredService<IServiceScopeFactory>(), forced, f.Services.GetRequiredService<IHostEnvironment>(),
                f.Services.GetRequiredService<ContentStatus>(), f.Services.GetRequiredService<Cloze.Api.Services.WordLists>(),
                f.Services.GetRequiredService<Cloze.Api.Services.CoverageService>(), f.Services.GetRequiredService<Cloze.Api.Services.ConjugationBank>(), NullLogger<ContentSeeder>.Instance);
            await again.RunAsync(CancellationToken.None);

            Assert.Equal(1, again.Loads);
            Assert.Equal(first, snapshot());
        }
        finally { Directory.Delete(dir, true); }
    }
}
