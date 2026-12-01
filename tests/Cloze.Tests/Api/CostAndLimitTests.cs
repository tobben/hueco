using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Kostnadsskydd, utskick och gränser (granskningsfynd H2, M4, L4, L5 och info). Se ADR 0006.</summary>
public class CostAndLimitTests
{
    private static Task<HttpResponseMessage> Ask(HttpClient http, long id) => http.PostAsJsonAsync("/api/v1/explain", new { clozeId = id, language = "sv" });
    private static async Task<string?> Code(HttpResponseMessage r) => (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
    private static int Usage(ApiFactory f) => f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count());

    // ---------- H2: kostnad ----------

    [Fact]
    public async Task Parallel_explanations_never_exceed_the_daily_limit_and_never_call_the_provider_more_than_the_limit()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainDailyLimit = 3, ParallelDatabase = true };
        f.Init(db => Seed.Clozes(db, 15));
        var http = (await f.RegisterVerifiedAsync()).Http;

        var results = await Task.WhenAll(Enumerable.Range(1, 15).Select(i => Ask(http, i)));

        var statuses = string.Join(",", results.Select(r => (int)r.StatusCode));
        Assert.True(3 == results.Count(r => r.StatusCode == HttpStatusCode.OK), statuses);
        Assert.True(12 == results.Count(r => r.StatusCode == HttpStatusCode.TooManyRequests), statuses);
        Assert.Equal(3, f.Explainer.Calls.Count);             // det som kostar pengar: anrop till leverantören
        Assert.Equal(3, Usage(f));
    }

    [Fact]
    public async Task The_global_daily_limit_covers_all_users_and_leaves_cached_explanations_readable()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainGlobalDailyLimit = 2 };
        f.Init(db => Seed.Clozes(db, 6));
        var a = await f.RegisterVerifiedAsync("a@example.se");
        var b = await f.RegisterVerifiedAsync("b@example.se");
        var c = await f.RegisterVerifiedAsync("c@example.se");

        Assert.Equal(HttpStatusCode.OK, (await Ask(a.Http, 1)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Ask(b.Http, 2)).StatusCode);
        var blocked = await Ask(c.Http, 3);
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
        var body = await blocked.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("global_limit_reached", body.GetProperty("code").GetString());
        Assert.Contains("Försök igen senare", body.GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.OK, (await Ask(c.Http, 1)).StatusCode);     // redan genererad: gratis
        Assert.Equal(2, f.Explainer.Calls.Count);

        f.Clock.Advance(TimeSpan.FromHours(25));                               // rullande dygn: nya förklaringar igen
        Assert.Equal(HttpStatusCode.OK, (await Ask(c.Http, 3)).StatusCode);
    }

    [Fact]
    public async Task The_global_limit_is_checked_under_parallel_load_too()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainGlobalDailyLimit = 4, ParallelDatabase = true };
        f.Init(db => Seed.Clozes(db, 20));
        var users = new List<TestUser>();
        for (var i = 0; i < 5; i++) users.Add(await f.RegisterVerifiedAsync($"u{i}@example.se"));

        var results = await Task.WhenAll(Enumerable.Range(1, 20).Select(i => Ask(users[i % 5].Http, i)));

        Assert.Equal(4, results.Count(r => r.StatusCode == HttpStatusCode.OK));
        Assert.Equal(4, f.Explainer.Calls.Count);
    }

    [Fact]
    public async Task The_concurrency_limit_rejects_extra_calls_with_busy_without_using_quota()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainMaxConcurrent = 2, ParallelDatabase = true };
        f.Init(db => Seed.Clozes(db, 6));
        var http = (await f.RegisterVerifiedAsync()).Http;
        var release = new TaskCompletionSource();
        f.Explainer.Hold = release.Task;

        var first = new[] { Ask(http, 1), Ask(http, 2) };
        await Eventually(() => f.Explainer.Calls.Count == 2);                      // båda pågår hos leverantören

        var busy = await Ask(http, 3);
        Assert.Equal(HttpStatusCode.TooManyRequests, busy.StatusCode);
        Assert.Equal("busy", await Code(busy));
        Assert.Equal(2, f.Explainer.Calls.Count);

        release.SetResult();
        Assert.All(await Task.WhenAll(first), r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(2, f.Explainer.MaxInFlight);
        Assert.Equal(2, Usage(f));                                                  // busy åt ingen kvot
        Assert.Equal(HttpStatusCode.OK, (await Ask(http, 3)).StatusCode);          // utrymmet är fritt igen
    }

    [Fact]
    public async Task Explain_requires_a_verified_email_even_when_the_site_does_not()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, RequireVerifiedEmail = false };
        f.Init(db => Seed.Clozes(db, 2));
        var unverified = await f.RegisterAsync("o@example.se");

        Assert.Equal(HttpStatusCode.OK, (await unverified.Http.GetAsync("/api/v1/session?mode=choice&size=2")).StatusCode);   // övrigt fungerar
        var r = await Ask(unverified.Http, 1);
        Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
        Assert.Equal("email_not_verified", await Code(r));
        Assert.Empty(f.Explainer.Calls);
        Assert.Equal(0, Usage(f));

        var verified = await f.RegisterVerifiedAsync("v@example.se");
        Assert.Equal(HttpStatusCode.OK, (await Ask(verified.Http, 1)).StatusCode);
    }

    [Fact]
    public async Task Provider_failures_do_not_eat_the_quota_even_under_parallel_load()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainDailyLimit = 2, ParallelDatabase = true };
        f.Init(db => Seed.Clozes(db, 8));
        var http = (await f.RegisterVerifiedAsync()).Http;
        f.Explainer.Throw = new HttpRequestException("Anthropic API svarade 529.");

        var failed = await Task.WhenAll(Enumerable.Range(1, 6).Select(i => Ask(http, i)));

        // Medan två reservationer är pågående får övriga 429 (kvoten är hållen); resten ger 502. Inget lyckas.
        Assert.All(failed, r => Assert.Contains(r.StatusCode, new[] { HttpStatusCode.BadGateway, HttpStatusCode.TooManyRequests }));
        Assert.Contains(failed, r => r.StatusCode == HttpStatusCode.BadGateway);
        Assert.Equal(0, Usage(f));                                                   // alla reservationer frigjordes

        f.Explainer.Throw = null;
        Assert.Equal(HttpStatusCode.OK, (await Ask(http, 1)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Ask(http, 2)).StatusCode);            // hela kvoten finns kvar
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Ask(http, 3)).StatusCode);
    }

    [Fact]
    public async Task A_cancelled_provider_call_releases_the_reservation()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainDailyLimit = 1 };
        f.Init(db => Seed.Clozes(db, 2));
        var http = (await f.RegisterVerifiedAsync()).Http;
        f.Explainer.Throw = new TaskCanceledException();                             // timeout mot leverantören

        Assert.Equal(HttpStatusCode.BadGateway, (await Ask(http, 1)).StatusCode);
        f.Explainer.Throw = null;
        Assert.Equal(HttpStatusCode.OK, (await Ask(http, 1)).StatusCode);            // gränsen på 1 är orörd
    }

    private static async Task Eventually(Func<bool> cond)
    {
        for (var i = 0; i < 200 && !cond(); i++) await Task.Delay(25);
        Assert.True(cond(), "villkoret uppfylldes inte i tid");
    }

    // ---------- M4: mejl och visningsnamn ----------

    [Theory]
    [InlineData("Anna\nBrådskande: logga in på http://evil.test")]
    [InlineData("Anna\r\nBrådskande")]
    [InlineData("Anna\tLind")]
    [InlineData("Anna\u202Egnil")]               // höger-till-vänster-åsidosättning
    [InlineData("An\u200Bna")]                    // nollbreddsmellanrum
    [InlineData("Anna\u2028Lind")]                // radseparator
    public async Task Display_names_with_line_breaks_control_or_invisible_characters_are_rejected_and_no_mail_is_sent(string name)
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var r = await f.CreateClient().PostAsJsonAsync("/api/v1/auth/register", new { email = "ny@example.se", password = ApiFactory.DefaultPassword, displayName = name });

        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Contains("Namnet", (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Empty(f.Emails.Sent);
        Assert.Equal(0, f.Query(db => db.Users.IgnoreQueryFilters().Count(u => u.Email == "ny@example.se")));

        var u = await f.RegisterAsync("ok@example.se");
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PutAsJsonAsync("/api/v1/me", new { displayName = name })).StatusCode);   // samma regler vid ändring
    }

    [Fact]
    public async Task Display_names_are_limited_to_50_characters_and_whitespace_is_normalised()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var http = f.CreateClient();
        var tooLong = await http.PostAsJsonAsync("/api/v1/auth/register", new { email = "a@example.se", password = ApiFactory.DefaultPassword, displayName = new string('x', 51) });
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);

        var ok = await http.PostAsJsonAsync("/api/v1/auth/register", new { email = "b@example.se", password = ApiFactory.DefaultPassword, displayName = "  Anna \u00A0  Lind  " });
        Assert.Equal(HttpStatusCode.Created, ok.StatusCode);
        Assert.Equal("Anna Lind", (await ok.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("user").GetProperty("displayName").GetString());
        Assert.Equal(HttpStatusCode.Created, (await http.PostAsJsonAsync("/api/v1/auth/register", new { email = "c@example.se", password = ApiFactory.DefaultPassword, displayName = new string('å', 50) })).StatusCode);
    }

    [Fact]
    public async Task No_mail_template_contains_the_display_name_and_re_registering_an_existing_address_sends_nothing()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var u = await f.RegisterAsync("alva@example.se", name: "Alva Hemlignamn");
        await u.Http.PostAsync("/api/v1/auth/resend-verification", null);
        await f.CreateClient().PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "alva@example.se" });
        await u.Http.PostAsJsonAsync("/api/v1/me/change-email", new { newEmail = "alva2@example.se", password = ApiFactory.DefaultPassword });

        Assert.True(f.Emails.Sent.Count >= 3);
        Assert.All(f.Emails.Sent, m =>
        {
            Assert.DoesNotContain("Alva", m.Body);
            Assert.DoesNotContain("Hemlignamn", m.Body + m.Subject);
            Assert.StartsWith("Hej!\n", m.Body);
        });

        var before = f.Emails.Sent.Count;
        var again = await f.CreateClient().PostAsJsonAsync("/api/v1/auth/register", new { email = "alva@example.se", password = ApiFactory.DefaultPassword, displayName = "Angripare" });
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.Equal(before, f.Emails.Sent.Count);
    }

    // ---------- L4: e-postleverantör i Production ----------

    private static Exception Startup(ApiFactory f)
    {
        var ex = Assert.ThrowsAny<Exception>(() => f.CreateClient());
        while (ex.InnerException is not null && !ex.Message.Contains("Email:Provider")) ex = ex.InnerException;
        return ex;
    }

    [Fact]
    public void Production_refuses_the_log_email_provider_unless_it_is_explicitly_allowed()
    {
        using var f = new ApiFactory { Environment = "Production", ExtraSettings = { ["Email:Provider"] = "log" } };
        var ex = Startup(f);
        Assert.Contains("Email:AllowLogProviderInProduction", ex.Message);
        Assert.Contains("smtp", ex.Message);

        using var allowed = new ApiFactory { Environment = "Production", ExtraSettings = { ["Email:Provider"] = "log", ["Email:AllowLogProviderInProduction"] = "true" } };
        allowed.EnsureDatabase();
        Assert.Equal(HttpStatusCode.OK, Blocking.Run(() => allowed.CreateClient().GetAsync("/healthz")).StatusCode);
    }

    [Fact]
    public void Production_starts_with_smtp_and_development_still_defaults_to_log()
    {
        using var f = new ApiFactory { Environment = "Production", ExtraSettings = { ["Email:Provider"] = "smtp", ["Email:SmtpHost"] = "smtp.example.test" } };
        f.EnsureDatabase();
        Assert.Equal(HttpStatusCode.OK, Blocking.Run(() => f.CreateClient().GetAsync("/healthz")).StatusCode);

        using var dev = new ApiFactory { ExtraSettings = { ["Email:Provider"] = "log" } };
        dev.EnsureDatabase();
        Assert.Equal(HttpStatusCode.OK, Blocking.Run(() => dev.CreateClient().GetAsync("/healthz")).StatusCode);
    }

    // ---------- L5: hastighetsgränser per användare ----------

    [Fact]
    public async Task One_hundred_answers_in_a_minute_go_through_with_the_default_limit_like_an_offline_queue_being_flushed()
    {
        using var f = new ApiFactory { UserRateLimitPerMinute = new Cloze.Api.SecurityOptions().UserRateLimitPerMinute };
        f.Init(db => Seed.Clozes(db, 100));
        var http = (await f.RegisterAsync()).Http;

        for (var i = 1; i <= 100; i++)
        {
            var r = await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = i, mode = "type", answer = $"ord{i}", elapsedMs = 1500, clientId = $"c{i}" });
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        }
        Assert.Equal(120, new Cloze.Api.SecurityOptions().UserRateLimitPerMinute);
    }

    [Fact]
    public async Task Writes_over_the_limit_get_429_with_retry_after_per_user_and_reads_are_not_limited()
    {
        using var f = new ApiFactory { UserRateLimitPerMinute = 4 };
        f.Init(db => Seed.Clozes(db, 10));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        Assert.Equal(HttpStatusCode.OK, (await a.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "ord1", elapsedMs = 1000, clientId = "x1" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.Http.PutAsJsonAsync("/api/v1/cards/1/note", new { text = "n" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.Http.PostAsync("/api/v1/cards/2/hide", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.Http.DeleteAsync("/api/v1/cards/2/hide")).StatusCode);

        // Femte skrivningen över gränsen: varje skrivande endpoint nekas, och svaret säger hur länge man ska vänta.
        var blocked = await a.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 2, mode = "type", answer = "ord2", elapsedMs = 1000, clientId = "x2" });
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
        Assert.InRange(int.Parse(blocked.Headers.GetValues("Retry-After").Single()), 1, 60);
        Assert.Equal("rate_limited", await Code(blocked));
        Assert.Equal(HttpStatusCode.TooManyRequests, (await a.Http.PostAsync("/api/v1/cards/3/known", null)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await a.Http.PostAsJsonAsync("/api/v1/cards/3/report", new { reason = "other", comment = "x" })).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await a.Http.PostAsync("/api/v1/reviews/x1/undo", null)).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/v1/stats")).StatusCode);                 // läsning påverkas inte
        Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/v1/session?mode=choice&size=3")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await b.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "ord1", elapsedMs = 1000, clientId = "y1" })).StatusCode);   // egen kvot
    }

    private static readonly string[] ReadPaths =
    [
        "/api/v1/session?mode=choice&size=3", "/api/v1/stats", "/api/v1/stats/grammar", "/api/v1/stats/errors",
        "/api/v1/me/words", "/api/v1/me/achievements", "/api/v1/collections",
    ];

    [Fact]
    public async Task Reads_are_limited_per_user_with_one_shared_counter_and_do_not_affect_writes_or_other_users()
    {
        using var f = new ApiFactory { ReadRateLimitPerMinute = 7, UserRateLimitPerMinute = 100 };
        f.Init(db => Seed.Clozes(db, 10));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        // Sju läsningar över sju olika endpoints delar en räknare.
        foreach (var path in ReadPaths) Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync(path)).StatusCode);
        foreach (var path in ReadPaths)
        {
            var blocked = await a.Http.GetAsync(path);
            Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
            Assert.InRange(int.Parse(blocked.Headers.GetValues("Retry-After").Single()), 1, 60);
            Assert.Equal("rate_limited", await Code(blocked));
        }

        // Skrivande, ordslagning och export har egna gränser; en annan användare har egen kvot.
        Assert.Equal(HttpStatusCode.OK, (await a.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "ord1", elapsedMs = 1000, clientId = "r1" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/v1/me/export")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/v1/settings")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await b.Http.GetAsync("/api/v1/stats")).StatusCode);
        Assert.Equal(240, new Cloze.Api.SecurityOptions().ReadRateLimitPerMinute);                           // standardvärdet
    }

    [Fact]
    public async Task Writes_do_not_consume_the_read_quota()
    {
        using var f = new ApiFactory { ReadRateLimitPerMinute = 2, UserRateLimitPerMinute = 100 };
        f.Init(db => Seed.Clozes(db, 10));
        var a = await f.RegisterAsync("a@example.se");
        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.OK, (await a.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "ord1", elapsedMs = 1000, clientId = "w" + i })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/v1/stats")).StatusCode);
    }

    [Fact]
    public async Task A_read_limit_of_zero_turns_the_limit_off()
    {
        using var f = new ApiFactory { ReadRateLimitPerMinute = 0 };
        f.Init(db => Seed.Clozes(db, 10));
        var a = await f.RegisterAsync("a@example.se");
        for (var i = 0; i < 30; i++)
            Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/v1/stats")).StatusCode);
    }

    [Fact]
    public async Task The_data_export_is_limited_to_one_per_minute_and_user()
    {
        using var f = new ApiFactory { ExportRateLimitPerMinute = 1 };
        f.EnsureDatabase();
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/v1/me/export")).StatusCode);
        var second = await a.Http.GetAsync("/api/v1/me/export");
        Assert.Equal(HttpStatusCode.TooManyRequests, second.StatusCode);
        Assert.True(second.Headers.Contains("Retry-After"));
        Assert.Equal(HttpStatusCode.OK, (await b.Http.GetAsync("/api/v1/me/export")).StatusCode);
        Assert.Equal(1, new Cloze.Api.SecurityOptions().ExportRateLimitPerMinute);                           // standardvärdet
    }

    // ---------- Info ----------

    [Fact]
    public async Task The_openapi_document_is_only_served_in_development()
    {
        using var dev = new ApiFactory();
        dev.EnsureDatabase();
        Assert.Equal(HttpStatusCode.OK, (await dev.CreateClient().GetAsync("/openapi/v1.json")).StatusCode);

        using var prod = new ApiFactory { Environment = "Production", ExtraSettings = { ["Email:Provider"] = "smtp", ["Email:SmtpHost"] = "smtp.example.test" } };
        prod.EnsureDatabase();
        Assert.Equal(HttpStatusCode.NotFound, (await prod.CreateClient().GetAsync("/openapi/v1.json")).StatusCode);
    }

    [Fact]
    public async Task Unknown_api_paths_give_a_json_404_not_the_app_shell_while_other_paths_still_get_it()
    {
        var dir = Directory.CreateTempSubdirectory("hueco-web");
        try
        {
            File.WriteAllText(Path.Combine(dir.FullName, "index.html"), "<!doctype html><title>t</title>");
            using var f = new ApiFactory { WebDirectory = dir.FullName };
            f.EnsureDatabase();
            var http = f.CreateClient();

            var api = await http.GetAsync("/api/v1/finns-inte");
            Assert.Equal(HttpStatusCode.NotFound, api.StatusCode);
            Assert.Equal("application/json", api.Content.Headers.ContentType?.MediaType);
            Assert.Equal("Vägen finns inte.", (await api.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
            Assert.Equal(HttpStatusCode.NotFound, (await http.PostAsync("/api/okand", null)).StatusCode);

            Assert.Contains("<title>t</title>", await http.GetStringAsync("/statistik"));                  // PWA-routing oförändrad
            Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/v1/me")).StatusCode);     // riktiga vägar är orörda
        }
        finally { dir.Delete(true); }
    }
}
