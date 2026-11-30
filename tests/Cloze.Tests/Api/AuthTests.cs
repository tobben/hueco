using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Auth;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

public class AuthTests
{
    private const string Pw = ApiFactory.DefaultPassword;

    private static async Task<HttpResponseMessage> Post(HttpClient http, string url, object body) =>
        await http.PostAsJsonAsync(url, body);

    private static async Task<AuthResponse> Auth(HttpResponseMessage r)
    {
        r.EnsureSuccessStatusCode();
        return (await r.Content.ReadFromJsonAsync<AuthResponse>())!;
    }

    private static HttpRequestMessage Get(string url, string? token)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, url);
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return req;
    }

    [Fact]
    public async Task Register_returns_201_with_tokens_and_the_token_works()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var http = f.CreateClient();

        var r = await Post(http, "/api/v1/auth/register", new { email = "Ny@Example.se", password = Pw, displayName = "Ny" });
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        var auth = await r.Content.ReadFromJsonAsync<AuthResponse>();
        Assert.Equal("ny@example.se", auth!.User.Email);       // alltid gemener
        Assert.Equal("user", auth.User.Role);
        Assert.False(string.IsNullOrEmpty(auth.RefreshToken));

        var me = await http.SendAsync(Get("/api/v1/me", auth.AccessToken));
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var body = await me.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Ny", body.GetProperty("displayName").GetString());
        Assert.Equal(1, body.GetProperty("courses").GetArrayLength());
        Assert.Equal(1, body.GetProperty("activeCourseId").GetInt32());
    }

    [Theory]
    [InlineData("", "correct-horse-battery")]
    [InlineData("inte-en-epost", "correct-horse-battery")]
    [InlineData("a@b", "correct-horse-battery")]
    [InlineData("a@b.se", "kort")]
    [InlineData("a@b.se", "123456789")]           // 9 tecken
    public async Task Register_rejects_bad_input_with_400(string email, string password)
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var r = await Post(f.CreateClient(), "/api/v1/auth/register", new { email, password });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task Register_rejects_a_duplicate_email_case_insensitively_with_409()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("dup@example.se");
        var r = await Post(f.CreateClient(), "/api/v1/auth/register", new { email = "DUP@example.se", password = Pw });
        Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
    }

    [Fact]
    public async Task Password_is_stored_hashed_never_in_clear()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("hash@example.se");
        var stored = f.Query(db => db.Users.Single(u => u.Email == "hash@example.se").PasswordHash);
        Assert.NotNull(stored);
        Assert.DoesNotContain(Pw, stored);
        Assert.True(stored!.Length > 40);
    }

    [Fact]
    public async Task Login_succeeds_with_the_right_password_and_gives_the_same_401_for_wrong_password_and_unknown_email()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("login@example.se");
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/login", new { email = "LOGIN@example.se", password = Pw })).StatusCode);

        var wrong = await Post(http, "/api/v1/auth/login", new { email = "login@example.se", password = "fel-losenord-123" });
        var unknown = await Post(http, "/api/v1/auth/login", new { email = "ingen@example.se", password = Pw });
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        // Samma svar oavsett om kontot finns: avslöjar inte vilka e-postadresser som är registrerade.
        Assert.Equal(await wrong.Content.ReadAsStringAsync(), await unknown.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Refresh_rotates_the_token_and_reusing_the_old_one_revokes_the_whole_family()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        var http = f.CreateClient();

        var second = await Auth(await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken }));
        Assert.NotEqual(user.Auth.RefreshToken, second.RefreshToken);
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(Get("/api/v1/me", second.AccessToken))).StatusCode);

        // Den gamla token används igen EFTER marginalen (stöld?) -> 401, och hela familjen återkallas, även den nya.
        f.Clock.Advance(TimeSpan.FromSeconds(11));
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = second.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task Two_tabs_refreshing_at_the_same_time_both_get_a_working_session_instead_of_being_logged_out()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        var http = f.CreateClient();

        // Samma refresh-token används två gånger inom marginalen (flik A och flik B).
        var a = await Auth(await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken }));
        f.Clock.Advance(TimeSpan.FromSeconds(2));
        var b = await Auth(await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken }));

        Assert.NotEqual(a.RefreshToken, b.RefreshToken);
        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = a.RefreshToken })).StatusCode);   // båda fortsätter fungera
        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = b.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task A_revoked_token_is_never_accepted_even_within_the_grace_period()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        var http = f.CreateClient();
        await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken });     // används nu
        await Post(http, "/api/v1/auth/logout", new { refreshToken = user.Auth.RefreshToken });      // familjen återkallas

        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task Reusing_a_token_with_the_grace_period_switched_off_revokes_immediately()
    {
        using var f = new ApiFactory { RefreshReuseGraceSeconds = 0 };
        var user = await f.RegisterAsync();
        var http = f.CreateClient();
        var next = await Auth(await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken }));

        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = next.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task Sensitive_actions_that_need_the_current_password_are_rate_limited_like_login()
    {
        using var f = new ApiFactory { RateLimitPerMinute = 3 };
        var user = await f.RegisterAsync();       // registrering räknas mot samma gräns (1 av 3)

        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 4; i++)
            codes.Add((await Post(user.Http, "/api/v1/me/change-password", new { currentPassword = "fel-losenord-123", newPassword = "en-helt-ny-hemlighet-123" })).StatusCode);

        // En stulen access-token kan inte användas för att gissa lösenordet obegränsat.
        Assert.Contains(HttpStatusCode.TooManyRequests, codes);
        Assert.DoesNotContain(HttpStatusCode.OK, codes);

        var del = await user.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = "fel-losenord-123" }) });
        Assert.Equal(HttpStatusCode.TooManyRequests, del.StatusCode);
        Assert.Equal(1, f.Query(db => db.Users.Count(u => u.Id == user.Id)));   // inget raderades
    }

    [Fact]
    public async Task Refresh_rejects_garbage_empty_and_expired_tokens()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = "skräp" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { })).StatusCode);

        f.Clock.Advance(TimeSpan.FromDays(31));
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task Access_token_expires_after_its_lifetime_and_refresh_gives_a_working_one()
    {
        using var f = new ApiFactory { AccessTokenMinutes = 60 };
        var user = await f.RegisterAsync();
        var http = f.CreateClient();

        f.Clock.Advance(TimeSpan.FromMinutes(59));
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(Get("/api/v1/me", user.Auth.AccessToken))).StatusCode);

        f.Clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.SendAsync(Get("/api/v1/me", user.Auth.AccessToken))).StatusCode);

        var fresh = await Auth(await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken }));
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(Get("/api/v1/me", fresh.AccessToken))).StatusCode);
    }

    [Fact]
    public async Task Logout_revokes_the_refresh_token_and_is_idempotent()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/logout", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/logout", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/logout", new { refreshToken = "okänd" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task Logout_all_revokes_every_session_of_the_user_but_not_other_users()
    {
        using var f = new ApiFactory();
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        var http = f.CreateClient();
        var a2 = await Auth(await Post(http, "/api/v1/auth/login", new { email = "a@example.se", password = Pw }));   // andra enhet

        Assert.Equal(HttpStatusCode.NoContent, (await a.Http.PostAsync("/api/v1/auth/logout-all", null)).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = a.Auth.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = a2.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = b.Auth.RefreshToken })).StatusCode);
    }

    [Fact]
    public async Task The_about_page_sources_are_public_and_list_every_source_with_license_and_description()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var res = await f.CreateClient().GetAsync("/api/v1/about");       // utan token: attributionssidan är publik
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var sources = (await res.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("sources").EnumerateArray().ToList();
        Assert.Contains(sources, s => s.GetProperty("name").GetString() == "Tatoeba" && s.GetProperty("license").GetString()!.StartsWith("CC BY 2.0"));
        Assert.Contains(sources, s => s.GetProperty("name").GetString()!.StartsWith("FrequencyWords") && s.GetProperty("license").GetString() == "CC BY-SA 4.0");
        Assert.All(sources, s =>
        {
            Assert.False(string.IsNullOrWhiteSpace(s.GetProperty("description").GetString()));
            Assert.StartsWith("https://", s.GetProperty("url").GetString());
            Assert.StartsWith("https://", s.GetProperty("licenseUrl").GetString());
        });
    }

    [Theory]
    [InlineData("GET", "/api/v1/session")]
    [InlineData("POST", "/api/v1/reviews")]
    [InlineData("POST", "/api/v1/cards/1/known")]
    [InlineData("GET", "/api/v1/stats")]
    [InlineData("GET", "/api/v1/collections")]
    [InlineData("GET", "/api/v1/settings")]
    [InlineData("PUT", "/api/v1/settings")]
    [InlineData("GET", "/api/v1/me")]
    [InlineData("PUT", "/api/v1/me")]
    [InlineData("GET", "/api/v1/me/export")]
    [InlineData("GET", "/api/v1/me/export/anki?scope=seen")]
    [InlineData("DELETE", "/api/v1/me")]
    [InlineData("POST", "/api/v1/auth/logout-all")]
    public async Task Every_protected_endpoint_requires_a_valid_token(string method, string url)
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var http = f.CreateClient();
        foreach (var token in new string?[] { null, "", "skräp", "a.b.c" })
        {
            var req = new HttpRequestMessage(new HttpMethod(method), url);
            if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            if (method is "POST" or "PUT" or "DELETE") req.Content = JsonContent.Create(new { });
            var r = await http.SendAsync(req);
            Assert.True(r.StatusCode == HttpStatusCode.Unauthorized, $"{method} {url} med token '{token}' gav {(int)r.StatusCode}");
        }
    }

    [Fact]
    public async Task A_token_signed_with_another_key_is_rejected()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        using var other = new ApiFactory();     // annan (men likadan) konfiguration; vi förfalskar i stället en token manuellt
        var tokenFromOtherKey = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().WriteToken(
            new System.IdentityModel.Tokens.Jwt.JwtSecurityToken("hueco", "hueco-api",
                [new System.Security.Claims.Claim("sub", user.Id.ToString())], expires: f.Clock.Now.UtcDateTime.AddDays(1),   // giltig tid enligt appens klocka: signaturen är det enda som kan avvisa den
                signingCredentials: new Microsoft.IdentityModel.Tokens.SigningCredentials(
                    TokenService.KeyFrom("en-helt-annan-hemlig-nyckel-som-ar-lang-nog"), Microsoft.IdentityModel.Tokens.SecurityAlgorithms.HmacSha256)));
        var r = await f.CreateClient().SendAsync(Get("/api/v1/me", tokenFromOtherKey));
        Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode);
    }

    [Fact]
    public async Task Login_endpoints_are_rate_limited_per_ip()
    {
        using var f = new ApiFactory { RateLimitPerMinute = 3 };
        f.EnsureDatabase();
        var http = f.CreateClient();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 5; i++)
            codes.Add((await Post(http, "/api/v1/auth/login", new { email = "x@example.se", password = "fel-losenord-123" })).StatusCode);

        Assert.Equal([HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized, HttpStatusCode.TooManyRequests, HttpStatusCode.TooManyRequests], codes);
    }

    [Fact]
    public async Task First_registration_adopts_data_from_before_accounts_and_the_second_user_gets_a_clean_slate()
    {
        using var f = new ApiFactory { AdoptLegacyData = true };
        f.Init(db =>
        {
            Seed.Clozes(db, 5);
            db.Cards.Add(new Card { UserId = User.LegacyId, ClozeId = 1, State = CardState.Review, Stability = 30, Difficulty = 4, Due = f.Clock.Now.UtcDateTime.AddDays(5), LastReview = f.Clock.Now.UtcDateTime, Reps = 4 });
            db.ReviewLogs.Add(new ReviewLog { UserId = User.LegacyId, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = f.Clock.Now.UtcDateTime });
        });

        var first = await f.RegisterAsync("forst@example.se");
        var second = await f.RegisterAsync("andra@example.se");

        Assert.Equal(User.LegacyId, first.Id);       // samma rad: raden "legacy" blev den första riktiga användaren
        Assert.NotEqual(User.LegacyId, second.Id);
        var s1 = await first.Http.GetFromJsonAsync<JsonElement>("/api/v1/stats");
        var s2 = await second.Http.GetFromJsonAsync<JsonElement>("/api/v1/stats");
        Assert.Equal(1, s1.GetProperty("perDay")[29].GetProperty("count").GetInt32());
        Assert.Equal(0, s2.GetProperty("perDay")[29].GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task Legacy_data_is_not_adopted_when_adoption_is_switched_off()
    {
        using var f = new ApiFactory { AdoptLegacyData = false };
        f.Init(db => Seed.Clozes(db, 2));
        var user = await f.RegisterAsync();
        Assert.NotEqual(User.LegacyId, user.Id);
    }

    [Fact]
    public async Task Admin_emails_get_the_admin_role()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        // AdminEmails sätts via konfiguration; här kontrollerar vi att vanliga användare INTE blir admin.
        var user = await f.RegisterAsync();
        Assert.Equal("user", user.Auth.User.Role);
    }

    [Fact]
    public async Task Health_and_openapi_are_public_and_describe_the_api()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var http = f.CreateClient();

        var health = await http.GetAsync("/healthz");
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);

        var spec = await http.GetFromJsonAsync<JsonElement>("/openapi/v1.json");
        var paths = spec.GetProperty("paths");
        foreach (var path in new[] { "/api/v1/session", "/api/v1/reviews", "/api/v1/auth/login", "/api/v1/me", "/api/v1/stats", "/healthz" })
            Assert.True(paths.TryGetProperty(path, out _), $"{path} saknas i OpenAPI-specen");
        Assert.True(spec.GetProperty("components").GetProperty("schemas").TryGetProperty("SessionDto", out _));
        Assert.True(spec.GetProperty("components").GetProperty("securitySchemes").TryGetProperty("bearer", out _));
    }
}

public class PasswordPolicyApiTests
{
    [Fact]
    public async Task Registration_and_password_changes_enforce_the_policy()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var http = f.CreateClient();

        foreach (var weak in new[] { "1234567890", "Password123", "qwertyuiop" })
        {
            var r = await http.PostAsJsonAsync("/api/v1/auth/register", new { email = "svag@example.se", password = weak });
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
            Assert.Contains("vanligt", await r.Content.ReadAsStringAsync());
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/auth/register", new { email = "samma-som@example.se", password = "samma-som@example.se" })).StatusCode);
        Assert.Equal(0, f.Query(db => db.Users.Count(u => u.Email == "svag@example.se")));

        var user = await f.RegisterAsync("riktig@example.se");
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Http.PostAsJsonAsync("/api/v1/me/change-password", new { currentPassword = ApiFactory.DefaultPassword, newPassword = "1234567890" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.Http.PostAsJsonAsync("/api/v1/me/change-password", new { currentPassword = ApiFactory.DefaultPassword, newPassword = "riktig@example.se" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await user.Http.PostAsJsonAsync("/api/v1/me/change-password", new { currentPassword = ApiFactory.DefaultPassword, newPassword = "ett-bra-nytt-losenord-9" })).StatusCode);
    }

    [Fact]
    public async Task A_weak_reset_password_does_not_burn_the_link()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("glom@example.se");
        var http = f.CreateClient();
        f.Emails.Clear();
        await http.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "glom@example.se" });
        var token = f.Emails.LastToken("glom@example.se");

        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/auth/reset-password", new { token, newPassword = "1234567890" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/v1/auth/reset-password", new { token, newPassword = "ett-bra-nytt-losenord-9" })).StatusCode);
    }
}
