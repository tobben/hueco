using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Cloze.Api;
using Cloze.Api.Auth;
using Cloze.Core.Fsrs;
using Microsoft.EntityFrameworkCore;
using Cloze.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Uppstart i en annan miljö än Development, för att pröva nyckelkontrollerna. Databasen behövs inte (inga migreringar).</summary>
public sealed class StartupFactory(string environment, string signingKey, string connection = "Host=localhost;Database=x;Username=cloze;Password=en-lang-slumpad-hemlighet-9f3k2j") : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(environment);
        // UseSetting: Program.cs läser dessa direkt vid uppstart.
        builder.UseSetting("Auth:SigningKey", signingKey);
        // Production kräver smtp (log nekas där), så nyckelkontrollerna provas med en giltig e-postkonfiguration.
        builder.UseSetting("Email:Provider", "smtp");
        builder.UseSetting("Email:SmtpHost", "localhost");
        builder.UseSetting("ConnectionStrings:Cloze", connection);
        builder.UseSetting("Database:MigrateOnStartup", "false");
    }
}

public class SigningKeyStartupTests
{
    private static string RandomKey() => Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48));

    /// <summary>Det är exakt värdet som tidigare stod i .env.example: den som kopierade filen fick en publikt känd nyckel.</summary>
    [Theory]
    [InlineData("byt-mig-till-en-lang-slumpad-nyckel-minst-32-tecken")]
    [InlineData("change-me-change-me-change-me-change-me")]
    [InlineData("test-signing-key-test-signing-key-0123456789")]
    [InlineData("secretsecretsecretsecretsecretsecret")]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]       // en enda tecken
    [InlineData("abababababababababababababababab")]               // få unika tecken
    [InlineData("0123456789012345678901234567890123456789")]       // en teckenklass, upprepat mönster
    public void Production_refuses_known_placeholders_and_low_entropy_keys_with_instructions(string key)
    {
        using var f = new StartupFactory("Production", key);
        var ex = Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        Assert.Contains("openssl rand -base64 48", ex.Message);
    }

    [Fact]
    public void Staging_is_not_development_so_placeholders_are_refused_there_too()
    {
        using var f = new StartupFactory("Staging", "byt-mig-till-en-lang-slumpad-nyckel-minst-32-tecken");
        Assert.Throws<InvalidOperationException>(() => f.CreateClient());
    }

    [Fact]
    public void A_missing_key_is_refused_outside_development()
    {
        using var f = new StartupFactory("Staging", "");
        Assert.Throws<InvalidOperationException>(() => f.CreateClient());
    }

    [Fact]
    public void Production_starts_with_a_properly_random_key()
    {
        using var f = new StartupFactory("Production", RandomKey());
        using var http = f.CreateClient();   // kastar inte
    }

    [Fact]
    public void Development_may_use_a_well_known_test_key()
    {
        using var f = new StartupFactory("Development", "test-signing-key-test-signing-key-0123456789");
        using var http = f.CreateClient();
    }

    [Theory]
    [InlineData("byt-mig")]
    [InlineData("change-me")]
    [InlineData("cloze")]
    [InlineData("postgres")]
    public void Production_refuses_a_placeholder_database_password(string password)
    {
        using var f = new StartupFactory("Production", RandomKey(), $"Host=db;Database=cloze;Username=cloze;Password={password}");
        var ex = Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        Assert.Contains("lösenord", ex.Message);
    }

    [Fact]
    public void Env_example_ships_no_usable_secrets_so_docker_compose_fails_early()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, ".env.example"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var values = File.ReadAllLines(Path.Combine(dir!.FullName, ".env.example"))
            .Where(l => !l.TrimStart().StartsWith('#') && l.Contains('='))
            .ToDictionary(l => l.Split('=', 2)[0].Trim(), l => l.Split('=', 2)[1].Trim());
        Assert.Equal("", values["HUECO_SIGNING_KEY"]);       // tomt värde: compose-kontrollen ":?" stoppar
        Assert.Equal("", values["POSTGRES_PASSWORD"]);
    }
}

public class LegacyAdoptionDefaultTests
{
    [Fact]
    public void Adoption_is_off_unless_switched_on_explicitly()
    {
        Assert.False(new AuthOptions().AdoptLegacyData);
    }

    [Fact]
    public async Task A_stranger_who_registers_first_does_not_take_over_old_data_by_default()
    {
        using var f = new ApiFactory();    // appens egen standard
        f.Init(db =>
        {
            Seed.Clozes(db, 3);
            db.Cards.Add(new Card { UserId = User.LegacyId, ClozeId = 1, State = CardState.Review, Stability = 30, Difficulty = 4, Due = f.Clock.Now.UtcDateTime.AddDays(5), LastReview = f.Clock.Now.UtcDateTime, Reps = 4 });
        });

        var stranger = await f.RegisterAsync("fransling@example.se");

        Assert.NotEqual(User.LegacyId, stranger.Id);
        var export = await stranger.Http.GetFromJsonAsync<JsonElement>("/api/v1/me/export");
        Assert.Equal(0, export.GetProperty("cards").GetArrayLength());
        Assert.Equal(1, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == User.LegacyId)));   // orörd
        Assert.Null(f.Query(db => db.Users.Single(u => u.Id == User.LegacyId).PasswordHash));
    }
}

public class AdminRoleTests
{
    private const string AdminMail = "admin@example.se";

    [Fact]
    public async Task An_unverified_address_in_AdminEmails_does_not_get_the_admin_role_until_verified_and_it_takes_effect_without_logging_in_again()
    {
        using var f = new ApiFactory { AdminEmail = AdminMail };
        f.Init(db => Seed.Clozes(db, 2));
        // Den som registrerar adressen utan att äga den (versaler och blanksteg ska inte hjälpa).
        var squatter = await f.RegisterAsync("Admin@Example.se");

        Assert.Equal("user", squatter.Auth.User.Role);
        Assert.Equal(HttpStatusCode.Forbidden, (await squatter.Http.GetAsync("/api/v1/admin/reports")).StatusCode);
        Assert.Equal("user", (await squatter.Http.GetFromJsonAsync<JsonElement>("/api/v1/me")).GetProperty("role").GetString());

        // Ägaren bekräftar via länken i mejlet: samma access-token gäller nu som admin.
        var token = f.Emails.LastToken(AdminMail);
        Assert.Equal(HttpStatusCode.NoContent, (await f.CreateClient().PostAsJsonAsync("/api/v1/auth/verify-email", new { token })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await squatter.Http.GetAsync("/api/v1/admin/reports")).StatusCode);
        Assert.Equal("admin", (await squatter.Http.GetFromJsonAsync<JsonElement>("/api/v1/me")).GetProperty("role").GetString());
    }

    [Fact]
    public async Task Removing_an_address_from_AdminEmails_takes_effect_on_the_very_next_request()
    {
        using var f = new ApiFactory { AdminEmail = AdminMail };
        f.Init(db => Seed.Clozes(db, 2));
        var admin = await f.RegisterAsync(AdminMail);
        await f.CreateClient().PostAsJsonAsync("/api/v1/auth/verify-email", new { token = f.Emails.LastToken(AdminMail) });
        Assert.Equal(HttpStatusCode.OK, (await admin.Http.GetAsync("/api/v1/admin/reports")).StatusCode);

        f.Services.GetRequiredService<IOptions<AuthOptions>>().Value.AdminEmails = [];

        Assert.Equal(HttpStatusCode.Forbidden, (await admin.Http.GetAsync("/api/v1/admin/reports")).StatusCode);
    }

    [Fact]
    public async Task The_role_is_not_carried_in_the_access_token_and_a_role_claim_in_an_old_token_is_overridden()
    {
        using var f = new ApiFactory { AdminEmail = AdminMail };
        f.Init(db => Seed.Clozes(db, 2));
        var normal = await f.RegisterAsync("vanlig@example.se");

        var jwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(normal.Auth.AccessToken);
        Assert.DoesNotContain(jwt.Claims, c => c.Type == "role");

        // En token utfärdad av en äldre version (med role=admin) ska inte ge admin åt någon som inte är det.
        var iat = new DateTimeOffset(f.Clock.Now.UtcDateTime).ToUnixTimeSeconds().ToString();
        var old = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().WriteToken(new System.IdentityModel.Tokens.Jwt.JwtSecurityToken("hueco", "hueco-api",
            [new Claim("sub", normal.Id.ToString()), new Claim("role", "admin"), new Claim("iat", iat, ClaimValueTypes.Integer64)],
            expires: f.Clock.Now.UtcDateTime.AddDays(1),
            signingCredentials: new Microsoft.IdentityModel.Tokens.SigningCredentials(TokenService.KeyFrom(ApiFactory.TestSigningKey), Microsoft.IdentityModel.Tokens.SecurityAlgorithms.HmacSha256)));
        var http = f.CreateClient();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", old);
        Assert.Equal(HttpStatusCode.Forbidden, (await http.GetAsync("/api/v1/admin/reports")).StatusCode);
    }
}

public class SessionInvalidationTests
{
    private const string Pw = ApiFactory.DefaultPassword;

    private static async Task<HttpStatusCode> Me(ApiFactory f, string accessToken)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, "/api/v1/me");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return (await f.CreateClient().SendAsync(req)).StatusCode;
    }

    private static async Task<AuthResponse> Login(ApiFactory f, string email, string password = Pw)
    {
        var r = await f.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        r.EnsureSuccessStatusCode();
        return (await r.Content.ReadFromJsonAsync<AuthResponse>())!;
    }

    [Fact]
    public async Task Logout_all_kills_every_access_token_at_once_not_after_an_hour_and_new_logins_work()
    {
        using var f = new ApiFactory { AccessTokenMinutes = 60 };
        var phone = await f.RegisterAsync("ett@example.se");
        var laptop = await Login(f, "ett@example.se");
        var other = await f.RegisterAsync("annan@example.se");
        f.Clock.Advance(TimeSpan.FromSeconds(5));

        Assert.Equal(HttpStatusCode.NoContent, (await phone.Http.PostAsync("/api/v1/auth/logout-all", null)).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, await Me(f, phone.Auth.AccessToken));
        Assert.Equal(HttpStatusCode.Unauthorized, await Me(f, laptop.AccessToken));
        Assert.Equal(HttpStatusCode.OK, await Me(f, other.Auth.AccessToken));      // andra användare påverkas inte
        Assert.Equal(HttpStatusCode.OK, await Me(f, (await Login(f, "ett@example.se")).AccessToken));   // en ny inloggning samma sekund fungerar
    }

    [Fact]
    public async Task Changing_the_password_kills_other_devices_access_tokens_but_not_the_new_session()
    {
        using var f = new ApiFactory { AccessTokenMinutes = 60 };
        var phone = await f.RegisterAsync("byt@example.se");
        var stolen = await Login(f, "byt@example.se");
        f.Clock.Advance(TimeSpan.FromSeconds(5));

        var r = await phone.Http.PostAsJsonAsync("/api/v1/me/change-password", new { currentPassword = Pw, newPassword = "ett-nytt-hemligt-losenord-77" });
        var fresh = (await r.Content.ReadFromJsonAsync<AuthResponse>())!;

        Assert.Equal(HttpStatusCode.Unauthorized, await Me(f, stolen.AccessToken));
        Assert.Equal(HttpStatusCode.Unauthorized, await Me(f, phone.Auth.AccessToken));
        Assert.Equal(HttpStatusCode.OK, await Me(f, fresh.AccessToken));
    }

    [Fact]
    public async Task Resetting_a_forgotten_password_kills_existing_access_tokens()
    {
        using var f = new ApiFactory { AccessTokenMinutes = 60 };
        var victim = await f.RegisterAsync("glomt@example.se");
        f.Clock.Advance(TimeSpan.FromSeconds(120));    // förbi e-poststrypet
        f.Emails.Clear();
        await f.CreateClient().PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "glomt@example.se" });
        var token = f.Emails.LastToken("glomt@example.se");
        f.Clock.Advance(TimeSpan.FromSeconds(5));

        Assert.Equal(HttpStatusCode.NoContent, (await f.CreateClient().PostAsJsonAsync("/api/v1/auth/reset-password", new { token, newPassword = "ett-nytt-hemligt-losenord-77" })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, await Me(f, victim.Auth.AccessToken));
        Assert.Equal(HttpStatusCode.OK, await Me(f, (await Login(f, "glomt@example.se", "ett-nytt-hemligt-losenord-77")).AccessToken));
    }

    [Fact]
    public async Task A_plain_logout_only_revokes_the_refresh_token_other_devices_keep_working()
    {
        using var f = new ApiFactory { AccessTokenMinutes = 60 };
        var phone = await f.RegisterAsync("enskild@example.se");
        var laptop = await Login(f, "enskild@example.se");
        f.Clock.Advance(TimeSpan.FromSeconds(5));

        await f.CreateClient().PostAsJsonAsync("/api/v1/auth/logout", new { refreshToken = phone.Auth.RefreshToken });

        Assert.Equal(HttpStatusCode.OK, await Me(f, laptop.AccessToken));
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = phone.Auth.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task Tokens_survive_when_the_revocation_happened_before_they_were_issued_and_iat_is_second_resolution()
    {
        using var f = new ApiFactory { AccessTokenMinutes = 60 };
        var user = await f.RegisterAsync("sekund@example.se");
        f.Clock.Advance(TimeSpan.FromMilliseconds(2500));
        await user.Http.PostAsync("/api/v1/auth/logout-all", null);
        f.Clock.Advance(TimeSpan.FromMilliseconds(300));        // fortfarande samma sekund, men efter återkallelsen
        var after = await Login(f, "sekund@example.se");
        Assert.Equal(HttpStatusCode.OK, await Me(f, after.AccessToken));
        Assert.Equal(HttpStatusCode.Unauthorized, await Me(f, user.Auth.AccessToken));
    }

    [Fact]
    public async Task A_token_without_iat_is_rejected()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        var noIat = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().WriteToken(new System.IdentityModel.Tokens.Jwt.JwtSecurityToken("hueco", "hueco-api",
            [new Claim("sub", user.Id.ToString())], expires: f.Clock.Now.UtcDateTime.AddDays(1),
            signingCredentials: new Microsoft.IdentityModel.Tokens.SigningCredentials(TokenService.KeyFrom(ApiFactory.TestSigningKey), Microsoft.IdentityModel.Tokens.SecurityAlgorithms.HmacSha256)));
        Assert.Equal(HttpStatusCode.Unauthorized, await Me(f, noIat));
    }
}

public class AuthRateLimitTests
{
    private static Task<HttpResponseMessage> Post(HttpClient http, string url, object body, string? from = null)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body) };
        if (from is not null) req.Headers.Add("X-Forwarded-For", from);
        return http.SendAsync(req);
    }

    private static Task<HttpResponseMessage> Login(HttpClient http, string email, string? from = null) =>
        Post(http, "/api/v1/auth/login", new { email, password = "fel-losenord-123" }, from);

    [Fact]
    public async Task Login_attempts_per_email_are_limited_across_many_ip_addresses_and_spellings()
    {
        using var f = new ApiFactory { RateLimitPerEmail = 3, TrustForwardedHeaders = true };
        f.EnsureDatabase();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "offer@example.se", "203.0.113.1")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "OFFER@example.se", "203.0.113.2")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "  offer@Example.se ", "203.0.113.3")).StatusCode);
        var blocked = await Login(http, "offer@example.se", "203.0.113.4");   // ny IP, men samma konto

        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
        Assert.NotNull(blocked.Headers.RetryAfter);
        Assert.True(blocked.Headers.RetryAfter!.Delta > TimeSpan.Zero);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "annan@example.se", "203.0.113.4")).StatusCode);   // andra konton påverkas inte
    }

    [Fact]
    public async Task The_per_email_limit_opens_again_after_the_window()
    {
        using var f = new ApiFactory { RateLimitPerEmail = 2, TrustForwardedHeaders = true };
        f.EnsureDatabase();
        var http = f.CreateClient();
        await Login(http, "x@example.se", "203.0.113.1");
        await Login(http, "x@example.se", "203.0.113.2");
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login(http, "x@example.se", "203.0.113.3")).StatusCode);

        f.Clock.Advance(TimeSpan.FromMinutes(16));

        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "x@example.se", "203.0.113.3")).StatusCode);
    }

    [Fact]
    public async Task Forgot_password_is_limited_per_email_too_and_separately_from_login()
    {
        using var f = new ApiFactory { RateLimitPerEmail = 2, TrustForwardedHeaders = true };
        f.EnsureDatabase();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/forgot-password", new { email = "Y@example.se" }, "203.0.113.1")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/forgot-password", new { email = "y@example.se" }, "203.0.113.2")).StatusCode);
        var blocked = await Post(http, "/api/v1/auth/forgot-password", new { email = "y@example.se" }, "203.0.113.3");
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
        Assert.NotNull(blocked.Headers.RetryAfter);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "y@example.se", "203.0.113.3")).StatusCode);    // login har egen budget
    }

    [Fact]
    public async Task Refresh_has_its_own_higher_budget_not_shared_with_login()
    {
        using var f = new ApiFactory { RateLimitPerMinute = 1, RefreshRateLimitPerMinute = 5 };
        f.EnsureDatabase();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "a@example.se")).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login(http, "a@example.se")).StatusCode);      // login-budgeten är slut

        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = "okand" })).StatusCode);   // refresh opåverkad
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = "okand" })).StatusCode);   // men inte obegränsad
    }

    [Fact]
    public async Task Refreshing_does_not_eat_the_login_budget()
    {
        using var f = new ApiFactory { RateLimitPerMinute = 2, RefreshRateLimitPerMinute = 50 };
        f.EnsureDatabase();
        var http = f.CreateClient();
        for (var i = 0; i < 10; i++) await Post(http, "/api/v1/auth/refresh", new { refreshToken = "okand" });
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "a@example.se")).StatusCode);
    }

    [Fact]
    public async Task Ipv6_addresses_are_grouped_per_slash_64()
    {
        using var f = new ApiFactory { RateLimitPerMinute = 1, TrustForwardedHeaders = true };
        f.EnsureDatabase();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "a@example.se", "2001:db8:1:2::1")).StatusCode);
        // En annan adress i samma /64 (en angripare med ett helt prefix) delar budget.
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Login(http, "b@example.se", "2001:db8:1:2:ffff:abcd:1:9")).StatusCode);
        // Ett annat /64 har egen budget.
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(http, "c@example.se", "2001:db8:1:3::1")).StatusCode);
    }

    [Fact]
    public void Ip_key_masks_ipv6_to_64_bits_and_unwraps_ipv4_mapped_addresses()
    {
        Assert.Equal("2001:db8:1:2::", RateLimitKeys.Ip(IPAddress.Parse("2001:db8:1:2:aaaa:bbbb:cccc:dddd")));
        Assert.Equal("203.0.113.7", RateLimitKeys.Ip(IPAddress.Parse("::ffff:203.0.113.7")));
        Assert.Equal("203.0.113.7", RateLimitKeys.Ip(IPAddress.Parse("203.0.113.7")));
        Assert.Equal("ingen", RateLimitKeys.Ip(null));
    }
}

public class BackgroundMailTests
{
    [Fact]
    public async Task Forgot_password_answers_immediately_without_waiting_for_the_mail_to_be_sent_for_known_and_unknown_addresses()
    {
        using var f = new ApiFactory { EmailSenderBlocks = true };
        await f.RegisterAsync("finns@example.se");       // verifieringsmejlet hänger i kön: sändaren är blockerad
        f.Clock.Advance(TimeSpan.FromMinutes(5));
        var http = f.CreateClient();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));   // väntade svaret på sändaren (blockerad) hängde det här för evigt; gränsen är generös så att belastning inte fäller testet

        var known = await http.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "finns@example.se" }, cts.Token);
        var unknown = await http.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "finns-inte@example.se" }, cts.Token);

        Assert.Equal(HttpStatusCode.NoContent, known.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, unknown.StatusCode);

        f.Blocker.Release();
        await f.DrainAsync();
        Assert.Equal(2, f.Blocker.Calls);       // verifiering och återställning till det riktiga kontot, inget till det okända
    }

    [Fact]
    public async Task Registration_and_verification_mail_are_sent_in_the_background_too()
    {
        using var f = new ApiFactory { EmailSenderBlocks = true };
        var http = f.CreateClient();
        f.EnsureDatabase();
        // Timern startar först efter uppvärmningen (värdstart, migrering, JIT), annars räknas de med och testet fäller under belastning.
        // Sändaren är blockerad tills testet släpper den: väntade anropet in mejlet skulle det hänga för evigt, så en generös gräns bevisar lika mycket.
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var r = await http.PostAsJsonAsync("/api/v1/auth/register", new { email = "ny@example.se", password = ApiFactory.DefaultPassword }, cts.Token);
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        f.Blocker.Release();
        await f.DrainAsync();
        Assert.Equal(1, f.Blocker.Calls);
    }

    [Fact]
    public async Task A_failing_mail_server_is_logged_without_address_or_token_and_does_not_break_the_request()
    {
        using var f = new ApiFactory { EmailSenderThrows = true };
        var user = await f.RegisterAsync("hemlig-adress@example.se");
        f.Clock.Advance(TimeSpan.FromMinutes(5));
        var r = await f.CreateClient().PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "hemlig-adress@example.se" });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);
        await f.DrainAsync();

        var log = string.Join("\n", f.Logs.Lines);
        Assert.Contains("Kunde inte skicka e-post", log);
        Assert.DoesNotContain("hemlig-adress", log);
        Assert.DoesNotContain("token=", log);
        Assert.DoesNotContain("verifiera-epost", log);
        Assert.NotNull(user);
    }
}
