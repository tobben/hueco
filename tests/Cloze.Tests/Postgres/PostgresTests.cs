using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Auth;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Cloze.Tests.Api;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>
/// Körs mot en riktig Postgres när <c>HUECO_TEST_PG</c> är satt till en anslutningssträng med rätt att skapa databaser,
/// till exempel <c>Host=localhost;Port=5432;Username=postgres;Password=...;Database=postgres</c>. Annars hoppas de över.
/// SQLite i övriga tester beter sig annorlunda på just migrationer, främmande nycklar och unika index.
/// </summary>
public sealed class PgDatabase : IDisposable
{
    public static readonly string? Admin = Environment.GetEnvironmentVariable("HUECO_TEST_PG");

    public string Name { get; } = "hueco_test_" + Guid.NewGuid().ToString("N");
    public string ConnectionString { get; }

    public PgDatabase()
    {
        ConnectionString = new NpgsqlConnectionStringBuilder(Admin) { Database = Name }.ConnectionString;
        Exec(Admin!, $"CREATE DATABASE \"{Name}\"");
    }

    public static void Exec(string connectionString, string sql)
    {
        using var c = new NpgsqlConnection(connectionString);
        c.Open();
        using var cmd = new NpgsqlCommand(sql, c);
        cmd.ExecuteNonQuery();
    }

    public void Dispose()
    {
        NpgsqlConnection.ClearAllPools();
        Exec(Admin!, $"DROP DATABASE IF EXISTS \"{Name}\" WITH (FORCE)");
    }
}

public sealed class PgApiFactory(string connectionString, Action<IServiceCollection>? configure = null) : WebApplicationFactory<Program>
{
    /// <summary>Övertagande av gammal data är avstängt som standard; uppgraderingstestet slår på det.</summary>
    public bool AdoptLegacyData { get; init; }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:Cloze"] = connectionString,
            ["Database:MigrateOnStartup"] = "true",
            ["Auth:SigningKey"] = "test-signing-key-test-signing-key-0123456789",
            ["Auth:RateLimitPerMinute"] = "10000",
            ["Explain:MaxConcurrent"] = "64",
            ["Security:ExportRateLimitPerMinute"] = "1000",
            ["Auth:RateLimitPerEmail"] = "10000",
            ["Auth:AdoptLegacyData"] = AdoptLegacyData.ToString(),
            ["Auth:RefreshReuseGraceSeconds"] = "0",   // strikt stöldupptäckt i dessa tester (marginalen testas separat med styrd klocka)
        }));
        if (configure is not null) builder.ConfigureServices(configure);
    }

    public async Task<(HttpClient Http, AuthResponse Auth)> RegisterAsync(string email, string password = ApiFactory.DefaultPassword)
    {
        var http = CreateClient();
        var r = await http.PostAsJsonAsync("/api/v1/auth/register", new { email, password, displayName = "Pg" });
        r.EnsureSuccessStatusCode();
        var auth = (await r.Content.ReadFromJsonAsync<AuthResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (http, auth);
    }

    public void Seed(Action<ClozeDb> seed)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        seed(db);
        db.SaveChanges();
    }

    public T Query<T>(Func<ClozeDb, T> f)
    {
        using var scope = Services.CreateScope();
        return f(scope.ServiceProvider.GetRequiredService<ClozeDb>());
    }
}

public class PostgresTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    [SkippableFact]
    public async Task Full_flow_on_real_postgres_from_an_empty_database()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 20));        // startar API:t, som migrerar databasen

        var (a, aAuth) = await f.RegisterAsync("a@example.se");
        var (b, _) = await f.RegisterAsync("b@example.se");

        var cards = J(await a.GetAsync("/api/v1/session?mode=choice&size=5")).GetProperty("cards");
        Assert.Equal(5, cards.GetArrayLength());
        foreach (var c in cards.EnumerateArray())
            (await a.PostAsJsonAsync("/api/v1/reviews", new { clozeId = c.GetProperty("clozeId").GetInt64(), mode = "choice", answer = c.GetProperty("answer").GetString(), elapsedMs = 3000, clientId = Guid.NewGuid().ToString() })).EnsureSuccessStatusCode();

        var id = cards[0].GetProperty("clozeId").GetInt64();
        (await a.PostAsync($"/api/v1/cards/{id}/known", null)).EnsureSuccessStatusCode();

        var sa = J(await a.GetAsync("/api/v1/stats"));
        var sb = J(await b.GetAsync("/api/v1/stats"));
        Assert.Equal(5, sa.GetProperty("today").GetProperty("reviewed").GetInt32());
        Assert.Equal(1, sa.GetProperty("streak").GetInt32());
        Assert.Equal(0, sb.GetProperty("today").GetProperty("reviewed").GetInt32());
        Assert.Equal(5, J(await a.GetAsync("/api/v1/collections"))[0].GetProperty("seen").GetInt32());
        Assert.Equal(0, J(await b.GetAsync("/api/v1/collections"))[0].GetProperty("seen").GetInt32());

        var export = J(await a.GetAsync("/api/v1/me/export"));
        Assert.Equal(5, export.GetProperty("cards").GetArrayLength());
        Assert.Equal(5, export.GetProperty("reviews").GetArrayLength());

        // Radering: främmande nycklar med cascade i Postgres tar bort allt för A, men inget för B.
        var del = await a.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == aAuth.User.Id)));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == aAuth.User.Id)));
        Assert.Equal(0, f.Query(db => db.RefreshTokens.Count(t => t.UserId == aAuth.User.Id)));
        Assert.Equal(20, f.Query(db => db.Clozes.Count()));
        Assert.Equal(HttpStatusCode.Unauthorized, (await a.GetAsync("/api/v1/me")).StatusCode);
    }

    /// <summary>R2: ett NUL-tecken i en fråga eller kropp gav 500 (Postgres 22021). Nu 400, och hela offline-kön i klienten stannar inte på en sådan post.</summary>
    [SkippableFact]
    public async Task A_nul_character_in_text_is_a_400_not_a_500_on_real_postgres()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 5));
        var (a, _) = await f.RegisterAsync("a@example.se");
        var id = J(await a.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64();

        Assert.Equal(HttpStatusCode.BadRequest, (await a.GetAsync("/api/v1/lookup?word=a%00b")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.GetAsync("/api/v1/session?mode=type&collection=a%00b")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = "a\0b", elapsedMs = 1000, clientId = "c1" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = "x", elapsedMs = 1000, clientId = "c\02" })).StatusCode);
        // Och vanliga anrop fungerar som förut.
        Assert.Equal(HttpStatusCode.OK, (await a.GetAsync("/api/v1/session?mode=type&size=1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = "x", elapsedMs = 1000, clientId = "c3" })).StatusCode);
    }

    [SkippableFact]
    public async Task Error_classes_are_logged_grouped_and_trained_on_real_postgres_and_stay_private()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 20));
        var (a, _) = await f.RegisterAsync("a@example.se");
        var (b, _) = await f.RegisterAsync("b@example.se");

        var cards = J(await a.GetAsync("/api/v1/session?mode=type&size=12")).GetProperty("cards").EnumerateArray().ToList();
        Assert.Equal(12, cards.Count);
        foreach (var c in cards)   // ett svar som inte liknar något ord: wrong
            (await a.PostAsJsonAsync("/api/v1/reviews", new { clozeId = c.GetProperty("clozeId").GetInt64(), mode = "type", answer = "xqzvk", elapsedMs = 5000, hintUsed = false })).EnsureSuccessStatusCode();

        var errors = J(await a.GetAsync("/api/v1/stats/errors"));
        Assert.True(errors.GetProperty("enough").GetBoolean());
        Assert.Equal(12, errors.GetProperty("total").GetInt32());
        var kind = errors.GetProperty("kinds")[0];
        Assert.Equal(("wrong", 12, 100), (kind.GetProperty("kind").GetString(), kind.GetProperty("count").GetInt32(), kind.GetProperty("sharePct").GetInt32()));
        Assert.Equal(3, kind.GetProperty("examples").GetArrayLength());
        Assert.Equal("xqzvk", kind.GetProperty("examples")[0].GetProperty("given").GetString());

        Assert.Equal(12, J(await a.GetAsync("/api/v1/session?mode=type&size=50&errorKind=wrong")).GetProperty("cards").GetArrayLength());
        Assert.False(J(await b.GetAsync("/api/v1/stats/errors")).GetProperty("enough").GetBoolean());
        Assert.Equal(0, J(await b.GetAsync("/api/v1/session?mode=type&errorKind=wrong")).GetProperty("cards").GetArrayLength());
    }

    [SkippableFact]
    public async Task Anki_export_streams_all_four_scopes_from_real_postgres_and_only_the_callers_cards()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 40));
        var (a, aAuth) = await f.RegisterAsync("a@example.se");
        var (b, _) = await f.RegisterAsync("b@example.se");
        foreach (var (http, n) in new[] { (a, 6), (b, 3) })
        {
            var cards = J(await http.GetAsync($"/api/v1/session?mode=choice&size={n}")).GetProperty("cards");
            foreach (var c in cards.EnumerateArray())
                for (var i = 0; i < 2; i++)
                    (await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = c.GetProperty("clozeId").GetInt64(), mode = "choice", answer = i == 0 ? "fel" : c.GetProperty("answer").GetString(), elapsedMs = 3000, clientId = Guid.NewGuid().ToString() })).EnsureSuccessStatusCode();
        }
        var hidden = f.Query(db => db.Cards.IgnoreQueryFilters().Where(c => c.UserId == aAuth.User.Id).OrderBy(c => c.ClozeId).Select(c => c.ClozeId).First());
        (await a.PostAsync($"/api/v1/cards/{hidden}/hide", null)).EnsureSuccessStatusCode();

        static string[] Rows(string body) => body.Split('\n', StringSplitOptions.RemoveEmptyEntries).Where(l => !l.StartsWith('#')).ToArray();
        var seen = await a.GetAsync("/api/v1/me/export/anki?scope=seen&tags=true");
        Assert.Equal(HttpStatusCode.OK, seen.StatusCode);
        Assert.Equal("text/plain; charset=utf-8", seen.Content.Headers.ContentType!.ToString());
        var rows = Rows(await seen.Content.ReadAsStringAsync());
        Assert.Equal(5, rows.Length);                                       // 6 sedda, 1 dold
        Assert.DoesNotContain(rows, r => r.StartsWith($"hueco:{hidden}\t"));
        Assert.All(rows, r => Assert.Contains("Tatoeba, ", r));

        var coll = await b.GetAsync("/api/v1/me/export/anki?scope=collection&collection=top-1000");
        Assert.Equal(40, Rows(await coll.Content.ReadAsStringAsync()).Length);   // hela samlingen, ändå bara B:s nivåtaggar
        var other = Rows(await (await b.GetAsync("/api/v1/me/export/anki?scope=hard")).Content.ReadAsStringAsync());
        Assert.Equal(3, other.Length);
        Assert.DoesNotContain(aAuth.User.Id.ToString(), string.Join('\n', other));
    }

    [SkippableFact]
    public async Task Upgrading_a_single_user_database_keeps_all_data_and_the_first_registration_adopts_it()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();

        // 1. Skapa databasen med det gamla schemat (före konton) och fyll den med data.
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(pg.ConnectionString).Options;
        await using (var db = new ClozeDb(options))
            await db.GetService<IMigrator>().MigrateAsync("Initial");

        PgDatabase.Exec(pg.ConnectionString, """
            INSERT INTO "Sentences" ("Id","Text","Translation","TranslationId","AuthorEs","AuthorEn","License","QualityScore","AudioUrl","Voice")
              VALUES (1001,'Yo quiero pan, por favor.','I want bread, please.',5001,'a','b','CC BY 2.0 FR',3,NULL,NULL);
            INSERT INTO "Words" ("Id","Lemma","Form","FrequencyRank","PartOfSpeech") VALUES (1,'pan','pan',300,'NOUN');
            INSERT INTO "Clozes" ("Id","SentenceId","WordId","TokenIndex","CharStart","CharLength","Answer","Distractors","Collection","Rank")
              VALUES (1,1001,1,2,10,3,'pan','["vino","agua","sal"]','top-1000',300);
            INSERT INTO "Cards" ("ClozeId","State","Stability","Difficulty","Due","LastReview","Reps","Lapses")
              VALUES (1,2,12.5,5.1,now() + interval '10 days',now(),4,0);
            INSERT INTO "ReviewLogs" ("ClozeId","Mode","Rating","Verdict","Answer","ElapsedMs","HintUsed","WasNew","ReviewedAt","ClientId")
              VALUES (1,'type',3,'correct','pan',3000,false,true,now(),'gammal-klient-1');
            INSERT INTO "Settings" ("Id","NewPerDay","MaxReviewsPerDay","TargetRetention","PreferredVoice","TimeZone")
              VALUES (1,7,150,0.9,'es-MX-DaliaNeural','Europe/Stockholm')
              ON CONFLICT ("Id") DO UPDATE SET "NewPerDay" = 7, "MaxReviewsPerDay" = 150, "PreferredVoice" = 'es-MX-DaliaNeural';
            """);

        // 2. Uppgradera till senaste schemat.
        await using (var db = new ClozeDb(options))
            await db.Database.MigrateAsync();

        // 3. Allt finns kvar och hör till legacy-användaren, kursen är satt, och inga tysta standardvärden återstår.
        await using (var db = new ClozeDb(options))
        {
            Assert.Equal(1, await db.Cards.IgnoreQueryFilters().CountAsync(c => c.UserId == User.LegacyId && c.ClozeId == 1 && c.Reps == 4));
            Assert.Equal(1, await db.ReviewLogs.IgnoreQueryFilters().CountAsync(l => l.UserId == User.LegacyId && l.CourseId == 1 && l.ClientId == "gammal-klient-1"));
            Assert.Equal(1, await db.Sentences.CountAsync(s => s.CourseId == 1));
            Assert.Equal(1, await db.Words.CountAsync(w => w.CourseId == 1));
            var s = await db.Settings.IgnoreQueryFilters().SingleAsync();
            Assert.Equal(User.LegacyId, s.UserId);
            Assert.Equal((7, 150), (s.NewPerDay, s.MaxReviewsPerDay));
            Assert.Equal((10, 50), (s.RoundSize, s.MaxReviewsPerRound));   // standardvärden för rader som fanns före kolumnerna
            Assert.Equal(0, await db.ReviewLogs.IgnoreQueryFilters().SumAsync(l => l.Points));   // historiska svar har ingen poäng
            Assert.Equal(1, await db.UserCourses.CountAsync(c => c.UserId == User.LegacyId && c.CourseId == 1));
            // Nya kolumnen SessionsValidFrom får ett datum före alla nyutfärdade tokens på befintliga rader.
            Assert.Equal(new DateTime(2026, 11, 29, 0, 0, 0, DateTimeKind.Utc), (await db.Users.SingleAsync(u => u.Id == User.LegacyId)).SessionsValidFrom.ToUniversalTime());
        }
        var defaults = await new NpgsqlCommandRunner(pg.ConnectionString).ScalarAsync(
            """SELECT count(*) FROM information_schema.columns WHERE column_default IS NOT NULL AND column_name IN ('UserId','CourseId') AND table_name IN ('Cards','ReviewLogs','Settings','Sentences','Words')""");
        Assert.Equal(0L, defaults);

        // 4. Den första som registrerar sig övertar datan, och ser den via API:t.
        using var f = new PgApiFactory(pg.ConnectionString) { AdoptLegacyData = true };
        var (http, auth) = await f.RegisterAsync("agare@example.se");
        Assert.Equal(User.LegacyId, auth.User.Id);
        var settings = J(await http.GetAsync("/api/v1/settings"));
        Assert.Equal(7, settings.GetProperty("newPerDay").GetInt32());
        var export = J(await http.GetAsync("/api/v1/me/export"));
        Assert.Equal(1, export.GetProperty("cards").GetArrayLength());
        Assert.Equal(1, export.GetProperty("reviews").GetArrayLength());

        // 5. En andra användare får en ren början.
        var (other, _) = await f.RegisterAsync("annan@example.se");
        Assert.Equal(0, J(await other.GetAsync("/api/v1/me/export")).GetProperty("cards").GetArrayLength());
    }

    [SkippableFact]
    public async Task Two_simultaneous_registrations_with_the_same_email_give_exactly_one_account()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(_ => { });

        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ =>
            f.CreateClient().PostAsJsonAsync("/api/v1/auth/register", new { email = "race@example.se", password = ApiFactory.DefaultPassword })));

        Assert.Equal(1, results.Count(r => r.StatusCode == HttpStatusCode.Created));
        Assert.Equal(5, results.Count(r => r.StatusCode == HttpStatusCode.Conflict));
        Assert.Equal(1, f.Query(db => db.Users.Count(u => u.Email == "race@example.se")));
    }

    [SkippableFact]
    public async Task Many_simultaneous_first_reviews_of_the_same_card_never_fail()
    {
        // Regression: två samtidiga första repetitioner kolliderade på PK_Cards och gav 500 (hittat vid belastningstest).
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 3));
        var (http, auth) = await f.RegisterAsync("race2@example.se");

        var results = await Task.WhenAll(Enumerable.Range(0, 16).Select(i =>
            http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "ord1", elapsedMs = 3000, clientId = $"c-{i}" })));

        Assert.All(results, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(1, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == auth.User.Id)));
        Assert.Equal(16, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == auth.User.Id)));   // ingen repetition tappas i loggen
        // Ingen uppdatering tappas: kortets räknare stämmer med loggen (annars skrev samtidiga repetitioner över varandra).
        Assert.Equal(16, f.Query(db => db.Cards.IgnoreQueryFilters().Single(c => c.UserId == auth.User.Id).Reps));
        Assert.Equal(16, f.Query(db => db.Cards.IgnoreQueryFilters().Single(c => c.UserId == auth.User.Id).Version));
    }

    [SkippableFact]
    public async Task First_load_of_a_new_user_with_parallel_requests_never_fails_even_without_a_settings_row()
    {
        // Regression (hittat i webbläsartest): klienten hämtar stats, samlingar och session samtidigt. Alla försökte skapa
        // användarens inställningsrad och förloraren fick 500 (PK_Settings).
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 5));
        var (http, auth) = await f.RegisterAsync("forsta@example.se");

        // Registrering skapar raden direkt. Ta bort den för att pröva även den lata vägen.
        using (var scope = f.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<ClozeDb>().Settings.IgnoreQueryFilters()
                .Where(s => s.UserId == auth.User.Id).ExecuteDeleteAsync();

        var urls = new[] { "/api/v1/stats", "/api/v1/collections", "/api/v1/session?mode=choice&size=10", "/api/v1/settings" };
        var results = await Task.WhenAll(Enumerable.Range(0, 24).Select(i => http.GetAsync(urls[i % urls.Length])));

        Assert.All(results, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(1, f.Query(db => db.Settings.IgnoreQueryFilters().Count(s => s.UserId == auth.User.Id)));
    }

    [SkippableFact]
    public async Task Simultaneous_requests_for_the_same_new_explanation_all_succeed_and_store_one_row()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        var fake = new FakeExplainer { EnabledFlag = true };
        using var f = new PgApiFactory(pg.ConnectionString, s =>
        {
            s.RemoveAll<Cloze.Api.Explain.IExplainer>();
            s.AddSingleton<Cloze.Api.Explain.IExplainer>(fake);
        });
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 3));
        var (http, auth) = await f.RegisterAsync("exp@example.se");
        f.Seed(db => db.Users.Single(u => u.Id == auth.User.Id).EmailVerifiedAt = DateTime.UtcNow);   // förklaringar kräver bekräftad e-post

        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => http.PostAsJsonAsync("/api/v1/explain", new { clozeId = 1, language = "sv" })));

        Assert.All(results, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(1, f.Query(db => db.Explanations.Count(e => e.ClozeId == 1 && e.Language == "sv")));   // exakt en delad förklaring
        // Varje faktiskt LLM-anrop kostade och loggades, även de som förlorade kapplöpningen.
        Assert.Equal(fake.Calls.Count, f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count(u => u.UserId == auth.User.Id)));
    }

    [SkippableFact]
    public async Task Parallel_explanations_on_real_postgres_respect_the_daily_limit()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        var fake = new FakeExplainer { EnabledFlag = true };
        using var f = new PgApiFactory(pg.ConnectionString, s =>
        {
            s.RemoveAll<Cloze.Api.Explain.IExplainer>();
            s.AddSingleton<Cloze.Api.Explain.IExplainer>(fake);
            s.Configure<Cloze.Api.Explain.ExplainOptions>(o => o.DailyLimitPerUser = 3);
        });
        f.Seed(db => Cloze.Tests.Api.Seed.Clozes(db, 15));
        var (http, auth) = await f.RegisterAsync("kvot@example.se");
        f.Seed(db => db.Users.Single(u => u.Id == auth.User.Id).EmailVerifiedAt = DateTime.UtcNow);

        var results = await Task.WhenAll(Enumerable.Range(1, 15).Select(i => http.PostAsJsonAsync("/api/v1/explain", new { clozeId = i, language = "sv" })));

        Assert.Equal(3, results.Count(r => r.StatusCode == HttpStatusCode.OK));
        Assert.Equal(12, results.Count(r => r.StatusCode == HttpStatusCode.TooManyRequests));
        Assert.Equal(3, fake.Calls.Count);                                   // bara 3 anrop till leverantören
        Assert.Equal(3, f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count(u => u.UserId == auth.User.Id)));
    }

    [SkippableFact]
    public async Task Refresh_reuse_detection_works_with_real_transactions()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        f.Seed(_ => { });
        var (http, auth) = await f.RegisterAsync("r@example.se");

        var second = await http.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = auth.RefreshToken });
        second.EnsureSuccessStatusCode();
        var newToken = (await second.Content.ReadFromJsonAsync<AuthResponse>())!.RefreshToken;

        Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = auth.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = newToken })).StatusCode);
    }

    [SkippableFact]
    public async Task Migration_keeps_existing_words_and_lookup_and_coverage_work_on_real_postgres()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();

        // 1. Databas på schemat före E3 med ett ord, en mening och en lucka.
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(pg.ConnectionString).Options;
        await using (var db = new ClozeDb(options))
            await db.GetService<IMigrator>().MigrateAsync("WeeklyDays");
        PgDatabase.Exec(pg.ConnectionString, """
            INSERT INTO "Sentences" ("Id","Text","Translation","TranslationId","AuthorEs","AuthorEn","License","QualityScore","AudioUrl","Voice","CourseId")
              VALUES (1001,'Yo quiero pan, por favor.','I want bread, please.',5001,'a','b','CC BY 2.0 FR',3,NULL,NULL,1);
            INSERT INTO "Words" ("Id","Lemma","Form","FrequencyRank","PartOfSpeech","CourseId") VALUES (1,'pan','pan',300,'NOUN',1);
            INSERT INTO "Clozes" ("Id","SentenceId","WordId","TokenIndex","CharStart","CharLength","Answer","Distractors","Collection","Rank","Disabled")
              VALUES (1,1001,1,2,10,3,'pan','["vino","agua","sal"]','top-1000',300,false);
            """);

        // 2. Uppgradera. Ordet finns kvar med standardvärdet 0, och de nya tabellerna är tomma.
        await using (var db = new ClozeDb(options))
            await db.Database.MigrateAsync();
        await using (var db = new ClozeDb(options))
        {
            var w = await db.Words.SingleAsync();
            Assert.Equal(("pan", 300, 0L), (w.Lemma, w.FrequencyRank, w.FrequencyCount));
            Assert.Equal(0, await db.WordGlosses.CountAsync());
            Assert.Equal(0, await db.LemmaFrequencies.CountAsync());
        }

        // 3. Importerad data: frekvenser (pan är nr 2 av tre), ordbok med en pekare, och användaren har lärt sig pan.
        using var f = new PgApiFactory(pg.ConnectionString);
        var (http, auth) = await f.RegisterAsync("e3@example.se");
        f.Seed(db =>
        {
            db.LemmaFrequencies.AddRange(
                new LemmaFrequency { Lemma = "de", Rank = 1, Count = 700 },
                new LemmaFrequency { Lemma = "pan", Rank = 2, Count = 200 },
                new LemmaFrequency { Lemma = "casa", Rank = 3, Count = 100 });
            db.Words.Single().FrequencyCount = 200;
            db.WordGlosses.AddRange(
                new WordGloss { Form = "pan", Sense = 0, Lemma = "pan", PartOfSpeech = "noun", Gender = "m", Glosses = ["bread", "loaf"] },
                new WordGloss { Form = "panes", Sense = 0, Lemma = "pan", PartOfSpeech = "noun", Glosses = [], Relation = "plural av pan" });
            db.Cards.Add(new Card { UserId = auth.User.Id, ClozeId = 1, State = CardState.Review, Stability = 90, Difficulty = 4, Due = DateTime.UtcNow.AddDays(30), LastReview = DateTime.UtcNow, Reps = 5 });
        });

        var panes = J(await http.GetAsync("/api/v1/lookup?word=PANES"));
        Assert.Equal(("pan", "pan", "plural av pan", 2), (panes.GetProperty("lemma").GetString(), panes.GetProperty("inflectedFrom").GetString(), panes.GetProperty("relation").GetString(), panes.GetProperty("frequencyRank").GetInt32()));
        Assert.Equal(["bread", "loaf"], panes.GetProperty("glosses").EnumerateArray().Select(g => g.GetString()).ToArray());
        var nada = await http.GetAsync("/api/v1/lookup?word=nada");   // okänt ord: 200 med found=false (ADR 0023), inte 404
        Assert.Equal(HttpStatusCode.OK, nada.StatusCode);
        Assert.False(J(nada).GetProperty("found").GetBoolean());

        var coverage = J(await http.GetAsync("/api/v1/stats?progress=true")).GetProperty("coverage");
        Assert.Equal(20.0, coverage.GetProperty("pct").GetDouble());      // 200 av 1 000
        Assert.Equal((1, 3), (coverage.GetProperty("learnedLemmas").GetInt32(), coverage.GetProperty("ofTop").GetInt32()));
        Assert.Equal(JsonValueKind.Null, J(await http.GetAsync("/api/v1/stats")).GetProperty("coverage").ValueKind);

        // 4. En annan användare ser ingenting av den förras täckning.
        var (other, _) = await f.RegisterAsync("e3b@example.se");
        Assert.Equal(0.0, J(await other.GetAsync("/api/v1/stats?progress=true")).GetProperty("coverage").GetProperty("pct").GetDouble());
    }
}

/// <summary>Minimal hjälpare för enstaka SQL-frågor i testerna.</summary>
internal sealed class NpgsqlCommandRunner(string connectionString)
{
    public async Task<object?> ScalarAsync(string sql)
    {
        await using var c = new NpgsqlConnection(connectionString);
        await c.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, c);
        return await cmd.ExecuteScalarAsync();
    }
}
