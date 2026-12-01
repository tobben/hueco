using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Cloze.Importer.Steps;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>
/// Indragna luckor (ADR 0021) mot en riktig Postgres: migrationen (från tom databas och som uppgradering av en lucka som finns), att importens
/// <c>ExecuteUpdate</c> sätter och nollställer <c>RetiredAt</c>, och att frågorna bakom rundorna, statistiken och exporten översätts och utesluter indragna luckor.
/// </summary>
public class RetirePostgresTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    [SkippableFact]
    public async Task The_migration_adds_a_nullable_column_without_default_and_keeps_existing_clozes_active()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(pg.ConnectionString).Options;

        await using (var db = new ClozeDb(options))
            await db.GetService<IMigrator>().MigrateAsync("ErrorKinds");
        PgDatabase.Exec(pg.ConnectionString, """
            INSERT INTO "Sentences" ("Id","Text","Translation","TranslationId","AuthorEs","AuthorEn","License","QualityScore","AudioUrl","Voice","CourseId")
              VALUES (1001,'Yo quiero pan, por favor.','I want bread, please.',5001,'a','b','CC BY 2.0 FR',3,NULL,NULL,1);
            INSERT INTO "Words" ("Id","Lemma","Form","FrequencyRank","PartOfSpeech","CourseId") VALUES (1,'pan','pan',300,'NOUN',1);
            INSERT INTO "Clozes" ("Id","SentenceId","WordId","TokenIndex","CharStart","CharLength","Answer","Distractors","Collection","Rank","Disabled")
              VALUES (1,1001,1,2,10,3,'pan','["vino","agua","sal"]','top-1000',300,false);
            """);

        await using (var db = new ClozeDb(options)) await db.Database.MigrateAsync();

        await using (var db = new ClozeDb(options))
        {
            Assert.Null((await db.Clozes.SingleAsync()).RetiredAt);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync());
        }
        var runner = new NpgsqlCommandRunner(pg.ConnectionString);
        Assert.Equal(1L, await runner.ScalarAsync(
            """SELECT count(*) FROM information_schema.columns WHERE table_name = 'Clozes' AND column_name = 'RetiredAt' AND column_default IS NULL AND is_nullable = 'YES' AND data_type = 'timestamp with time zone'"""));

        // Ner och upp igen: Down tar bort kolumnen, Up lägger tillbaka den.
        await using (var db = new ClozeDb(options))
        {
            await db.GetService<IMigrator>().MigrateAsync("ErrorKinds");
            Assert.Equal(0L, await runner.ScalarAsync("""SELECT count(*) FROM information_schema.columns WHERE table_name = 'Clozes' AND column_name = 'RetiredAt'"""));
            await db.Database.MigrateAsync();
        }
    }

    [SkippableFact]
    public async Task Retire_sets_and_clears_the_stamp_on_postgres_without_touching_cards_or_logs()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(pg.ConnectionString).Options;
        await using var db = new ClozeDb(options);
        await db.Database.MigrateAsync();
        Cloze.Tests.Api.Seed.Clozes(db, 10);
        await db.SaveChangesAsync();
        db.Sentences.Single(s => s.Id == 1003).Text = "Qué mierda, ord3";
        var user = Guid.NewGuid();
        db.Users.Add(new User { Id = user, Email = "p@x.se", DisplayName = "p", CreatedAt = DateTime.UtcNow });
        await db.SaveChangesAsync();
        db.Cards.Add(new Card { UserId = user, ClozeId = 3, State = Cloze.Core.Fsrs.CardState.Review, Stability = 5, Difficulty = 5, Due = DateTime.UtcNow, Reps = 2 });
        db.ReviewLogs.Add(new ReviewLog { UserId = user, ClozeId = 3, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = DateTime.UtcNow, Points = 1 });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var stamp = new DateTime(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);
        var r = await RetireStep.RunAsync(db, 1, null, null, new RetireOptions(), stamp);
        Assert.Equal(1, r.Retired);
        Assert.Equal(stamp, (await db.Clozes.AsNoTracking().SingleAsync(z => z.Id == 3)).RetiredAt);
        Assert.Equal(1, await db.Cards.IgnoreQueryFilters().CountAsync());
        Assert.Equal(1, await db.ReviewLogs.IgnoreQueryFilters().CountAsync());

        // Urvalet innehåller alla utom 5: 5 dras tillbaka, 3 är fortfarande blockerad, och en lucka (4) som kommer med igen återställs.
        await db.Clozes.Where(z => z.Id == 4).ExecuteUpdateAsync(s => s.SetProperty(z => z.RetiredAt, stamp));
        var selection = Enumerable.Range(1, 10).Where(i => i != 5).Select(i => ((long)(1000 + i), "top-1000")).ToHashSet();
        var again = await RetireStep.RunAsync(db, 1, selection, new HashSet<string> { "top-1000" }, new RetireOptions(Force: true), stamp.AddDays(1));
        Assert.Equal(1, again.ToRetire[RetireReason.NotInSelection]);
        Assert.Equal(1, again.Restored);
        Assert.Equal(new long[] { 3, 5 }, await db.Clozes.AsNoTracking().Where(z => z.RetiredAt != null).Select(z => z.Id).OrderBy(x => x).ToArrayAsync());
    }

    [SkippableFact]
    public async Task Sessions_stats_collections_and_export_leave_out_retired_clozes_on_postgres()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 12));
        var (a, _) = await f.RegisterAsync("a@example.se");

        // Öva tre kort så att de finns som kort och i loggen.
        var first = J(await a.GetAsync("/api/v1/session?mode=choice&size=3")).GetProperty("cards").EnumerateArray().Select(c => (id: c.GetProperty("clozeId").GetInt64(), answer: c.GetProperty("answer").GetString()!)).ToList();
        foreach (var c in first)
            (await a.PostAsJsonAsync("/api/v1/reviews", new { clozeId = c.id, mode = "choice", answer = c.answer, elapsedMs = 3000, clientId = Guid.NewGuid().ToString() })).EnsureSuccessStatusCode();
        var statsBefore = J(await a.GetAsync("/api/v1/stats"));

        var retiredIds = new[] { first[0].id, 9L, 10L };
        f.Seed(db => { foreach (var id in retiredIds) db.Clozes.Single(z => z.Id == id).RetiredAt = DateTime.UtcNow; });

        static IEnumerable<long> Cards(JsonElement s) => s.GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64());
        foreach (var mode in new[] { "choice", "type", "listen" })
            Assert.DoesNotContain(Cards(J(await a.GetAsync($"/api/v1/session?mode={mode}&size=50&tts=true"))), id => retiredIds.Contains(id));
        Assert.DoesNotContain(Cards(J(await a.GetAsync("/api/v1/session?mode=type&smart=true&size=20"))), id => retiredIds.Contains(id));
        Assert.DoesNotContain(Cards(J(await a.GetAsync("/api/v1/session?mode=type&focus=hard"))), id => retiredIds.Contains(id));
        Assert.DoesNotContain(J(await a.GetAsync("/api/v1/placement")).GetProperty("items").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64()), id => retiredIds.Contains(id));

        var statsAfter = J(await a.GetAsync("/api/v1/stats"));
        Assert.Equal(statsBefore.GetProperty("streak").GetInt32(), statsAfter.GetProperty("streak").GetInt32());
        Assert.Equal(statsBefore.GetProperty("today").GetProperty("reviewed").GetInt32(), statsAfter.GetProperty("today").GetProperty("reviewed").GetInt32());
        Assert.True(statsAfter.GetProperty("today").GetProperty("newRemaining").GetInt32() <= statsBefore.GetProperty("today").GetProperty("newRemaining").GetInt32());
        var top = J(await a.GetAsync("/api/v1/collections"))[0];
        Assert.Equal(12 - 2, top.GetProperty("total").GetInt32());     // 9 och 10 utan kort räknas inte; den övade och indragna finns kvar
        Assert.Equal(3, top.GetProperty("seen").GetInt32());
        Assert.Equal(3, J(await a.GetAsync("/api/v1/me/export")).GetProperty("cards").GetArrayLength());
        var seen = await (await a.GetAsync("/api/v1/me/export/anki?scope=seen")).Content.ReadAsStringAsync();
        Assert.Contains($"hueco:{first[0].id}\t", seen);
        var coll = await (await a.GetAsync("/api/v1/me/export/anki?scope=collection&collection=top-1000")).Content.ReadAsStringAsync();
        Assert.DoesNotContain($"hueco:{first[0].id}\t", coll);
        Assert.DoesNotContain("hueco:9\t", coll);
    }
}
