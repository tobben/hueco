using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Content;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Cloze.Tests.Api;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace Cloze.Tests.Content;

/// <summary>Beslutet om innehållet ska laddas in (ren funktion).</summary>
public class ContentSeedDecisionTests
{
    private static readonly ContentCounts Empty = new(0, 0, 0);
    private static readonly ContentCounts Full = new(30_000, 17_000, 80_000);

    [Fact]
    public void Production_default_seeds_an_empty_database() => Assert.True(ContentSeedDecision.Decide(new ContentSeedOptions(), true, Empty).Run);

    [Fact]
    public void Other_environments_do_nothing_unless_switched_on()
    {
        Assert.False(ContentSeedDecision.Decide(new ContentSeedOptions(), false, Empty).Run);
        Assert.True(ContentSeedDecision.Decide(new ContentSeedOptions { AutoSeed = true }, false, Empty).Run);
    }

    [Fact]
    public void AutoSeed_false_never_runs_not_even_forced()
    {
        Assert.False(ContentSeedDecision.Decide(new ContentSeedOptions { AutoSeed = false }, true, Empty).Run);
        Assert.False(ContentSeedDecision.Decide(new ContentSeedOptions { AutoSeed = false, ForceSeed = true }, true, Empty).Run);
    }

    [Fact]
    public void A_complete_database_is_left_alone() => Assert.False(ContentSeedDecision.Decide(new ContentSeedOptions(), true, Full).Run);

    [Theory]
    [InlineData(0, 17_000, 80_000, "ordboken")]        // saknar ordbok
    [InlineData(30_000, 999, 80_000, "frekvensluckor")] // färre än N frekvensluckor
    [InlineData(30_000, 17_000, 0, "grammatik")]       // saknar grammatikspår
    public void Each_missing_part_triggers_a_load(int glosses, int frequency, int grammar, string reason)
    {
        var d = ContentSeedDecision.Decide(new ContentSeedOptions(), true, new ContentCounts(glosses, frequency, grammar));
        Assert.True(d.Run);
        Assert.Contains(reason, d.Reason);
    }

    [Fact]
    public void The_threshold_is_configurable_and_exact()
    {
        var o = new ContentSeedOptions { MinFrequencyClozes = 1000 };
        Assert.False(ContentSeedDecision.Decide(o, true, new ContentCounts(1, 1000, 1)).Run);
        Assert.True(ContentSeedDecision.Decide(o, true, new ContentCounts(1, 999, 1)).Run);
    }

    [Fact]
    public void ForceSeed_loads_even_when_complete() => Assert.True(ContentSeedDecision.Decide(new ContentSeedOptions { ForceSeed = true }, true, Full).Run);

    [Fact]
    public void Content_options_bind_from_double_underscore_environment_names()
    {
        var cfg = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Content:AutoSeed"] = "false", ["Content:ForceSeed"] = "true", ["Content:Path"] = "/x/y.tar.gz",
        }).Build();
        var o = cfg.GetSection(ContentSeedOptions.Section).Get<ContentSeedOptions>()!;
        Assert.False(o.AutoSeed);
        Assert.True(o.ForceSeed);
        Assert.Equal("/x/y.tar.gz", o.ResolvePath());
        Assert.EndsWith(Path.Combine("content", ContentSeedOptions.DefaultFileName), new ContentSeedOptions().ResolvePath());
    }
}

/// <summary>Seedern mot SQLite i minnet: samma kod som i produktion men utan advisory lock (ett lås per process).</summary>
public class ContentSeederTests
{
    private static (ContentSeedOptions Options, ContentSeeder Seeder, ContentStatus Status) Setup(ApiFactory f, string package, Action<ContentSeedOptions>? tweak = null)
    {
        f.EnsureDatabase();
        var o = f.Services.GetRequiredService<IOptions<ContentSeedOptions>>().Value;
        o.AutoSeed = true;
        o.Path = package;
        o.MinFrequencyClozes = 2;
        tweak?.Invoke(o);
        return (o, f.Services.GetRequiredService<ContentSeeder>(), f.Services.GetRequiredService<ContentStatus>());
    }

    private static (int Sentences, int Clozes, int Glosses, int Known) Counts(ApiFactory f) =>
        f.Query(db => (db.Sentences.Count(), db.Clozes.Count(), db.WordGlosses.Count(), db.KnownForms.Count()));

    [Fact]
    public async Task Seeds_an_empty_database_and_reports_ready_in_about_and_serves_lookups()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (_, seeder, status) = Setup(f, ContentFixture.Build(dir));
            var user = await f.RegisterAsync();

            var before = (await user.Http.GetFromJsonAsync<JsonElement>("/api/v1/about")).GetProperty("content");
            Assert.False(before.GetProperty("ready").GetBoolean());
            var unknown = await user.Http.GetFromJsonAsync<JsonElement>("/api/v1/lookup?word=dijo");
            Assert.False(unknown.GetProperty("found").GetBoolean());

            await seeder.RunAsync(CancellationToken.None);

            Assert.Equal((3, 3, 3), (Counts(f).Sentences, Counts(f).Clozes, Counts(f).Glosses));
            Assert.False(status.Seeding);
            var about = (await user.Http.GetFromJsonAsync<JsonElement>("/api/v1/about")).GetProperty("content");
            Assert.True(about.GetProperty("ready").GetBoolean());
            Assert.False(about.GetProperty("seeding").GetBoolean());
            Assert.Equal(3, about.GetProperty("clozes").GetInt32());

            var lookup = await user.Http.GetFromJsonAsync<JsonElement>("/api/v1/lookup?word=dijo");
            Assert.Equal("decir", lookup.GetProperty("lemma").GetString());
            var collections = await user.Http.GetFromJsonAsync<JsonElement>("/api/v1/collections");
            Assert.Contains(collections.EnumerateArray(), c => c.GetProperty("slug").GetString() == "gram-preteritum");
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task Is_idempotent_and_a_second_run_does_nothing()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (_, seeder, _) = Setup(f, ContentFixture.Build(dir));
            await seeder.RunAsync(CancellationToken.None);
            var first = Counts(f);
            await seeder.RunAsync(CancellationToken.None);
            Assert.Equal(first, Counts(f));
            Assert.Equal(1, seeder.Loads);   // andra körningen såg att innehållet fanns
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task ForceSeed_reloads_to_the_same_state_and_never_touches_cards_or_history()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (o, seeder, _) = Setup(f, ContentFixture.Build(dir));
            await seeder.RunAsync(CancellationToken.None);
            var user = await f.RegisterAsync();
            var clozeId = f.Query(db => db.Clozes.Where(c => c.Answer == "dijo").Select(c => c.Id).Single());
            f.Init(db =>
            {
                db.Cards.Add(new Card { UserId = user.Id, ClozeId = clozeId, Due = DateTime.UtcNow, State = CardState.Review, Stability = 12 });
                db.ReviewLogs.Add(new ReviewLog { UserId = user.Id, ClozeId = clozeId, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = DateTime.UtcNow });
            });
            var before = Counts(f);

            o.ForceSeed = true;
            await seeder.RunAsync(CancellationToken.None);

            Assert.Equal(2, seeder.Loads);
            Assert.Equal(before, Counts(f));
            Assert.Equal(1, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.ClozeId == clozeId)));
            Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(r => r.ClozeId == clozeId)));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task Never_retires_existing_clozes_that_are_not_in_the_package()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (_, seeder, _) = Setup(f, ContentFixture.Build(dir));
            f.Init(db => Seed.Clozes(db, 1));   // en tidigare (demo)lucka som paketet inte känner till
            await seeder.RunAsync(CancellationToken.None);
            Assert.Equal(4, Counts(f).Clozes);
            Assert.Equal(0, f.Query(db => db.Clozes.Count(c => c.RetiredAt != null)));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task AutoSeed_false_does_nothing_even_when_forced()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (_, seeder, status) = Setup(f, ContentFixture.Build(dir), o => { o.AutoSeed = false; o.ForceSeed = true; });
            await seeder.RunAsync(CancellationToken.None);
            Assert.Equal(0, seeder.Loads);
            Assert.Equal((0, 0, 0, 0), Counts(f));
            Assert.False(status.Seeding);
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task Without_a_setting_a_non_production_environment_does_nothing()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (_, seeder, _) = Setup(f, ContentFixture.Build(dir), o => o.AutoSeed = null);
            await seeder.RunAsync(CancellationToken.None);
            Assert.Equal(0, seeder.Loads);
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task A_missing_package_is_logged_and_does_not_stop_the_api()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (_, seeder, status) = Setup(f, Path.Combine(dir, "finns-inte.tar.gz"));
            await seeder.RunAsync(CancellationToken.None);
            Assert.Contains(f.Logs.Lines, l => l.StartsWith("Error") && l.Contains("Innehållsinläsningen misslyckades") && l.Contains("finns-inte.tar.gz"));
            Assert.False(status.Seeding);
            Assert.Equal(HttpStatusCode.OK, (await f.CreateClient().GetAsync("/healthz")).StatusCode);
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task A_corrupt_package_is_logged_leaves_the_database_untouched_and_the_api_running()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            var bad = Path.Combine(dir, "trasig.tar.gz");
            File.WriteAllText(bad, "det här är inte ett arkiv");
            using var f = new ApiFactory();
            var (_, seeder, status) = Setup(f, bad);
            await seeder.RunAsync(CancellationToken.None);
            Assert.Contains(f.Logs.Lines, l => l.StartsWith("Error") && l.Contains("Innehållsinläsningen misslyckades"));
            Assert.Equal((0, 0, 0, 0), Counts(f));
            Assert.False(status.Seeding);
            Assert.Equal(HttpStatusCode.OK, (await f.CreateClient().GetAsync("/healthz")).StatusCode);
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task A_package_without_the_required_files_is_rejected_before_any_write()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            var empty = Path.Combine(dir, "tom.tar.gz");
            using (var file = File.Create(empty))
            using (var gz = new System.IO.Compression.GZipStream(file, System.IO.Compression.CompressionLevel.Fastest))
            using (var tar = new System.Formats.Tar.TarWriter(gz))
                tar.WriteEntry(new System.Formats.Tar.PaxTarEntry(System.Formats.Tar.TarEntryType.RegularFile, "readme.txt") { DataStream = new MemoryStream("x"u8.ToArray()) });
            using var f = new ApiFactory();
            var (_, seeder, _) = Setup(f, empty);
            await seeder.RunAsync(CancellationToken.None);
            Assert.Contains(f.Logs.Lines, l => l.Contains("saknar pairs.jsonl"));
            Assert.Equal((0, 0, 0, 0), Counts(f));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task Only_the_needed_files_are_unpacked_and_never_outside_the_target_directory()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            var pkg = ContentFixture.Build(dir, withTraversal: true);
            var target = Path.Combine(dir, "ut", "inre");
            var work = await ContentPackage.ExtractAsync(pkg, target, CancellationToken.None);
            Assert.True(File.Exists(work.Pairs));
            Assert.False(File.Exists(work.ClozesGrammar));                         // behövs inte vid inläsningen
            Assert.False(File.Exists(Path.Combine(dir, "ut", "escaped.txt")));
            Assert.False(File.Exists(Path.Combine(target, "escaped.txt")));
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task An_explicitly_chosen_work_directory_is_kept()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var temp = Path.Combine(dir, "arbete");
            var (_, seeder, _) = Setup(f, ContentFixture.Build(dir), o => o.WorkDirectory = temp);
            await seeder.RunAsync(CancellationToken.None);
            Assert.True(Directory.Exists(temp));   // en uttryckligt vald katalog städas inte bort (den ägs av den som valde den)
            Assert.Equal(1, seeder.Loads);
        }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public async Task About_shows_seeding_while_a_load_is_in_progress()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var status = f.Services.GetRequiredService<ContentStatus>();
        var user = await f.RegisterAsync();
        status.SetSeeding(true);
        var c = (await user.Http.GetFromJsonAsync<JsonElement>("/api/v1/about")).GetProperty("content");
        Assert.True(c.GetProperty("seeding").GetBoolean());
        Assert.False(c.GetProperty("ready").GetBoolean());
        status.SetSeeding(false);
    }

    [Fact]
    public async Task Missing_dictionary_makes_the_seeder_warn_but_still_load()
    {
        var dir = ContentFixture.TempDir();
        try
        {
            using var f = new ApiFactory();
            var (_, seeder, _) = Setup(f, ContentFixture.Build(dir, withDictionary: false));
            await seeder.RunAsync(CancellationToken.None);
            Assert.Contains(f.Logs.Lines, l => l.StartsWith("Warning") && l.Contains("glosses.jsonl saknas"));
            Assert.Equal(3, Counts(f).Clozes);
        }
        finally { Directory.Delete(dir, true); }
    }
}
