using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Auth;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Uppstart med egna inställningar i valfri miljö, utan databas (bara det som inte rör databasen provas härmed).</summary>
public sealed class RegistrationStartupFactory(string environment, Dictionary<string, string?> settings) : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(environment);
        builder.UseSetting("Auth:SigningKey", ApiFactory.StrongTestKey);
        builder.UseSetting("Email:Provider", "smtp");
        builder.UseSetting("Email:SmtpHost", "localhost");
        builder.UseSetting("ConnectionStrings:Cloze", "Host=localhost;Database=x;Username=cloze;Password=en-lang-slumpad-hemlighet-9f3k2j");
        builder.UseSetting("Database:MigrateOnStartup", "false");
        foreach (var (k, v) in settings) builder.UseSetting(k, v);
    }
}

/// <summary>Registreringsläge (open, invite, closed) och inbjudningskoder. Se ADR 0008.</summary>
public class RegistrationTests
{
    private const string Code = "Hemlig-kod-4711x";
    private const string OtherCode = "Annan-kod-9022yz";
    private const string AdminMail = "admin@example.se";

    private static ApiFactory Prod(string? mode, string[]? codes = null, string? admin = null, int rateLimit = 10_000) => new()
    {
        Environment = "Production",
        RegistrationMode = mode,
        InviteCodes = codes ?? [],
        AdminEmail = admin,
        RateLimitPerMinute = rateLimit,
        ExtraSettings = { ["Email:Provider"] = "smtp", ["Email:SmtpHost"] = "smtp.example.test" },
    };

    private static async Task<(HttpStatusCode Status, string Body)> Register(HttpClient http, string email, string? code = null, string password = ApiFactory.DefaultPassword)
    {
        var r = await http.PostAsJsonAsync("/api/v1/auth/register", new { email, password, displayName = "Test", inviteCode = code });
        return (r.StatusCode, await r.Content.ReadAsStringAsync());
    }

    private static string? ErrorCode(string body) => JsonDocument.Parse(body).RootElement.TryGetProperty("code", out var c) ? c.GetString() : null;

    private static async Task<string> ModeOf(HttpClient http)
    {
        var r = await http.GetAsync("/api/v1/auth/registration");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("mode").GetString()!;
    }

    // ---------------- standard per miljö och uppstartskontroller ----------------

    [Theory]
    [InlineData("Development", "open")]
    [InlineData("Production", "invite")]
    [InlineData("Staging", "invite")]   // allt utom Development räknas som produktion
    public async Task Default_mode_depends_on_the_environment(string environment, string expected)
    {
        using var f = new RegistrationStartupFactory(environment, []);
        Assert.Equal(expected, await ModeOf(f.CreateClient()));
    }

    [Theory]
    [InlineData("open")]
    [InlineData("invite")]
    [InlineData("closed")]
    [InlineData("INVITE")]
    public async Task An_explicit_mode_overrides_the_default_in_both_directions(string mode)
    {
        using var prod = new RegistrationStartupFactory("Production", new() { ["Auth:RegistrationMode"] = mode });
        Assert.Equal(mode.ToLowerInvariant(), await ModeOf(prod.CreateClient()));
        using var dev = new RegistrationStartupFactory("Development", new() { ["Auth:RegistrationMode"] = mode });
        Assert.Equal(mode.ToLowerInvariant(), await ModeOf(dev.CreateClient()));
    }

    [Theory]
    [InlineData("Development")]
    [InlineData("Production")]
    public void An_invalid_mode_stops_the_api_with_a_clear_swedish_error(string environment)
    {
        using var f = new RegistrationStartupFactory(environment, new() { ["Auth:RegistrationMode"] = "halvoppen" });
        var ex = Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        Assert.Contains("Auth:RegistrationMode", ex.Message);
        Assert.Contains("halvoppen", ex.Message);
        Assert.Contains("open", ex.Message);
        Assert.Contains("invite", ex.Message);
        Assert.Contains("closed", ex.Message);
    }

    [Theory]
    [InlineData("kort-kod-1")]                       // för kort
    [InlineData("elvatecken1")]                      // 11 tecken: ett för lite
    [InlineData("byt-mig-till-en-kod")]              // känd platshållare
    [InlineData("changeme-changeme")]                // känd platshållare
    [InlineData("example-code-123")]                 // känd platshållare
    [InlineData("abababababab")]                     // lång nog men upprepat mönster
    [InlineData("aaaaaaaaaaaaaaaa")]                 // ett enda tecken
    public void Production_refuses_short_or_placeholder_invite_codes_without_printing_the_code(string weak)
    {
        using var f = new RegistrationStartupFactory("Production", new() { ["Auth:RegistrationMode"] = "invite", ["Auth:InviteCodes:0"] = weak });
        var ex = Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        Assert.Contains("Auth:InviteCodes:0", ex.Message);
        Assert.DoesNotContain(weak, ex.Message);
    }

    [Fact]
    public void The_weak_code_is_found_in_any_position_and_the_error_names_the_position()
    {
        using var f = new RegistrationStartupFactory("Production", new() { ["Auth:InviteCodes:0"] = Code, ["Auth:InviteCodes:1"] = "kort" });
        var ex = Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        Assert.Contains("Auth:InviteCodes:1", ex.Message);
    }

    [Fact]
    public async Task Production_starts_with_strong_codes_and_ignores_empty_slots()
    {
        // En tom plats är vad compose skickar när HUECO_INVITE_CODE inte är satt.
        using var f = new RegistrationStartupFactory("Production", new() { ["Auth:InviteCodes:0"] = Code, ["Auth:InviteCodes:1"] = "", ["Auth:InviteCodes:2"] = "   " });
        Assert.Equal("invite", await ModeOf(f.CreateClient()));
    }

    [Fact]
    public async Task Development_accepts_short_codes_so_local_tests_stay_easy()
    {
        using var f = new RegistrationStartupFactory("Development", new() { ["Auth:RegistrationMode"] = "invite", ["Auth:InviteCodes:0"] = "abc" });
        Assert.Equal("invite", await ModeOf(f.CreateClient()));
    }

    // ---------------- open ----------------

    [Fact]
    public async Task Open_mode_registers_without_a_code_and_ignores_a_supplied_one()
    {
        using var f = new ApiFactory();    // Development: standard open
        f.EnsureDatabase();
        var http = f.CreateClient();
        Assert.Equal("open", await ModeOf(http));
        Assert.Equal(HttpStatusCode.Created, (await Register(http, "a@example.se")).Status);
        Assert.Equal(HttpStatusCode.Created, (await Register(http, "b@example.se", "vilken-kod-som-helst")).Status);
    }

    // ---------------- invite ----------------

    [Fact]
    public async Task Invite_without_or_with_a_wrong_code_gives_403_invite_required_and_creates_no_account()
    {
        using var f = Prod("invite", [Code]);
        f.EnsureDatabase();
        var http = f.CreateClient();

        foreach (var code in new string?[] { null, "", "   ", OtherCode, Code[..^1], Code + "x", Code.ToUpperInvariant() })
        {
            var (status, body) = await Register(http, "ny@example.se", code);
            Assert.Equal(HttpStatusCode.Forbidden, status);
            Assert.Equal("invite_required", ErrorCode(body));
            Assert.Equal("Registreringen kräver en inbjudningskod", JsonDocument.Parse(body).RootElement.GetProperty("error").GetString());
        }
        Assert.Equal(1, f.Query(db => db.Users.Count()));   // bara den gamla legacy-användaren
    }

    [Fact]
    public async Task Invite_with_the_right_code_creates_the_account_and_any_listed_code_works()
    {
        using var f = Prod("invite", [Code, OtherCode]);
        f.EnsureDatabase();
        var http = f.CreateClient();

        var first = await Register(http, "ett@example.se", Code);
        Assert.Equal(HttpStatusCode.Created, first.Status);
        Assert.Equal(HttpStatusCode.Created, (await Register(http, "tva@example.se", OtherCode)).Status);   // andra koden i listan
        Assert.Equal(HttpStatusCode.Created, (await Register(http, "tre@example.se", Code)).Status);        // samma kod flera gånger: inget engångsbruk
        Assert.Equal(HttpStatusCode.Created, (await Register(http, "fyra@example.se", "  " + Code + " ")).Status);   // inklistrat med blanksteg
        Assert.DoesNotContain(Code, first.Body);   // koden finns inte i svaret
    }

    [Fact]
    public async Task Invite_check_comes_before_validation_so_nothing_else_is_revealed_without_a_code()
    {
        using var f = Prod("invite", [Code]);
        f.EnsureDatabase();
        var http = f.CreateClient();

        // Ogiltig e-post, för kort lösenord och ogiltigt namn ger 403 utan kod, inte 400: svaret är detsamma oavsett vad som skickas.
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "inte-en-adress")).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "ok@example.se", null, "kort")).Status);
        // Med rätt kod gäller valideringen som vanligt.
        Assert.Equal(HttpStatusCode.BadRequest, (await Register(http, "inte-en-adress", Code)).Status);
        Assert.Equal(HttpStatusCode.BadRequest, (await Register(http, "ok@example.se", Code, "kort")).Status);
    }

    [Fact]
    public async Task No_account_enumeration_an_existing_address_with_a_wrong_code_looks_exactly_like_a_new_one()
    {
        using var f = Prod("invite", [Code]);
        f.EnsureDatabase();
        var http = f.CreateClient();
        Assert.Equal(HttpStatusCode.Created, (await Register(http, "finns@example.se", Code)).Status);

        var existingWrong = await Register(http, "finns@example.se", OtherCode);
        var newWrong = await Register(http, "finns-inte@example.se", OtherCode);
        var existingNone = await Register(http, "finns@example.se", null);
        var newNone = await Register(http, "finns-inte@example.se", null);

        Assert.Equal(newWrong, existingWrong);   // samma status och samma kropp
        Assert.Equal(newNone, existingNone);
        Assert.Equal(HttpStatusCode.Forbidden, existingWrong.Status);

        // Och med rätt kod får den som äger koden det vanliga beskedet, som tidigare.
        var existingRight = await Register(http, "finns@example.se", Code);
        Assert.Equal(HttpStatusCode.Conflict, existingRight.Status);
        Assert.Equal("E-postadressen används redan.", JsonDocument.Parse(existingRight.Body).RootElement.GetProperty("error").GetString());
    }

    [Fact]
    public async Task Failed_code_attempts_count_against_the_ip_rate_limit()
    {
        using var f = Prod("invite", [Code], rateLimit: 3);
        f.EnsureDatabase();
        var http = f.CreateClient();

        for (var i = 0; i < 3; i++) Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, $"gissa{i}@example.se", $"fel-kod-nummer-{i}")).Status);
        var blocked = await Register(http, "gissa9@example.se", Code);   // även rätt kod stoppas när gränsen är nådd
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.Status);
    }

    [Fact]
    public async Task Invite_mode_with_no_codes_configured_lets_nobody_in_except_admin_addresses()
    {
        using var f = Prod("invite", [], AdminMail);
        f.EnsureDatabase();
        var http = f.CreateClient();
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "vem@example.se", "")).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "vem@example.se", null)).Status);
        Assert.Equal(HttpStatusCode.Created, (await Register(http, AdminMail)).Status);
    }

    // ---------------- admin-adresser ----------------

    [Theory]
    [InlineData("invite")]
    [InlineData("closed")]
    public async Task Admin_addresses_may_always_register_without_a_code_but_do_not_get_the_role_until_verified(string mode)
    {
        using var f = Prod(mode, [Code], AdminMail, rateLimit: 10_000);
        f.EnsureDatabase();
        var http = f.CreateClient();

        var r = await http.PostAsJsonAsync("/api/v1/auth/register", new { email = " Admin@Example.se ", password = ApiFactory.DefaultPassword, displayName = "A" });
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        var auth = (await r.Content.ReadFromJsonAsync<AuthResponse>())!;
        Assert.Equal("user", auth.User.Role);   // rollen kräver verifierad e-post (F1), den regeln är orörd

        await f.VerifyEmailAsync(AdminMail);
        var login = await http.PostAsJsonAsync("/api/v1/auth/login", new { email = AdminMail, password = ApiFactory.DefaultPassword });
        Assert.Equal("admin", (await login.Content.ReadFromJsonAsync<AuthResponse>())!.User.Role);

        // En annan adress får inte följa med.
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "annan@example.se")).Status);
    }

    [Fact]
    public async Task Empty_admin_entries_never_open_the_door()
    {
        // docker-compose.prod.yml skickar Auth__AdminEmails__0 tom när HUECO_ADMIN_EMAIL saknas.
        using var f = Prod("invite", [Code]);
        f.ExtraSettings["Auth:AdminEmails:0"] = "";
        f.EnsureDatabase();
        var http = f.CreateClient();
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "")).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "   ")).Status);
    }

    // ---------------- closed ----------------

    [Fact]
    public async Task Closed_stops_everyone_except_admin_addresses_even_with_a_valid_code()
    {
        using var f = Prod("closed", [Code], AdminMail);
        f.EnsureDatabase();
        var http = f.CreateClient();
        Assert.Equal("closed", await ModeOf(http));

        foreach (var code in new string?[] { null, Code, OtherCode })
        {
            var (status, body) = await Register(http, "ny@example.se", code);
            Assert.Equal(HttpStatusCode.Forbidden, status);
            Assert.Equal("registration_closed", ErrorCode(body));
            Assert.Contains("stängd", JsonDocument.Parse(body).RootElement.GetProperty("error").GetString());
        }
        Assert.Equal(HttpStatusCode.Created, (await Register(http, AdminMail)).Status);
    }

    // ---------------- läget är publikt, koden är det inte ----------------

    [Fact]
    public async Task The_mode_endpoint_is_anonymous_and_never_contains_codes_or_admin_addresses()
    {
        using var f = Prod("invite", [Code, OtherCode], AdminMail);
        var http = f.CreateClient();   // ingen Authorization-header, ingen databas behövs
        var r = await http.GetAsync("/api/v1/auth/registration");
        var body = await r.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("{\"mode\":\"invite\"}", body);
        Assert.DoesNotContain(Code, body);
        Assert.DoesNotContain(OtherCode, body);
        Assert.DoesNotContain("admin", body);
    }

    // ---------------- hemligheten läcker inte ----------------

    [Fact]
    public async Task Codes_never_appear_in_logs_or_responses()
    {
        const string Secret = "Loggtest-kod-31337q";
        using var f = Prod("invite", [Secret], AdminMail);
        f.EnsureDatabase();
        var http = f.CreateClient();

        var responses = new List<string>
        {
            (await Register(http, "a@example.se", Secret)).Body,                // lyckad
            (await Register(http, "a@example.se", Secret)).Body,                // 409
            (await Register(http, "b@example.se", "Fel-kod-som-loggas-inte")).Body,   // nekad
            (await Register(http, "c@example.se", null)).Body,
            await http.GetStringAsync("/api/v1/auth/registration"),
        };
        await f.DrainAsync();

        Assert.All(f.Logs.Lines, l => Assert.DoesNotContain(Secret, l));
        Assert.All(f.Logs.Lines, l => Assert.DoesNotContain("Fel-kod-som-loggas-inte", l));
        Assert.All(responses, b => Assert.DoesNotContain(Secret, b));
        Assert.All(f.Emails.Sent, m => Assert.DoesNotContain(Secret, m.Body));
    }

    // ---------------- kodjämförelsen ----------------

    [Fact]
    public void The_comparison_uses_FixedTimeEquals_and_never_a_plain_string_comparison()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "Hueco.sln"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var source = File.ReadAllText(Path.Combine(dir!.FullName, "src", "Cloze.Api", "Auth", "Registration.cs"));

        Assert.Contains("CryptographicOperations.FixedTimeEquals", source);
        Assert.DoesNotContain("== inviteCode", source);
        Assert.DoesNotContain("== supplied", source);
        Assert.DoesNotContain("string.Equals", source);
        Assert.DoesNotContain(".SequenceEqual", source);
        Assert.DoesNotContain("InviteCodes.Contains", source);
        Assert.DoesNotContain("_codes.Contains", source);
        // Ingen kortslutning vid första träffen (|= i stället för || eller return i loopen).
        Assert.Contains("match |=", source);
    }

    [Fact]
    public async Task Codes_that_share_a_prefix_or_differ_in_length_are_all_rejected()
    {
        using var f = Prod("invite", [Code]);
        f.EnsureDatabase();
        var http = f.CreateClient();
        for (var len = 0; len < Code.Length; len++)
            Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, $"p{len}@example.se", Code[..len])).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await Register(http, "lang@example.se", Code + Code)).Status);
    }

    // ---------------- kontraktet ----------------

    [Fact]
    public void The_openapi_contract_has_inviteCode_and_registration_without_examples_or_defaults()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "Hueco.sln"))) dir = dir.Parent;
        var spec = JsonDocument.Parse(File.ReadAllText(Path.Combine(dir!.FullName, "docs", "openapi.json"))).RootElement;

        var invite = spec.GetProperty("components").GetProperty("schemas").GetProperty("RegisterRequest").GetProperty("properties").GetProperty("inviteCode");
        Assert.False(invite.TryGetProperty("example", out _));
        Assert.False(invite.TryGetProperty("default", out _));
        Assert.False(invite.TryGetProperty("enum", out _));
        Assert.True(spec.GetProperty("paths").TryGetProperty("/api/v1/auth/registration", out var path));
        Assert.True(path.GetProperty("get").TryGetProperty("responses", out _));
    }
}
