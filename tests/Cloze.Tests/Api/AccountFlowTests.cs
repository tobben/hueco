using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Auth;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

public class AccountFlowTests
{
    private const string Pw = ApiFactory.DefaultPassword;
    private const string NewPw = "en-helt-ny-hemlighet-123";

    private static Task<HttpResponseMessage> Post(HttpClient http, string url, object body) => http.PostAsJsonAsync(url, body);
    private static async Task<JsonElement> Me(HttpClient http) => (await http.GetFromJsonAsync<JsonElement>("/api/v1/me"));

    // ---------- verifiering ----------

    [Fact]
    public async Task Registration_sends_a_verification_link_and_following_it_verifies_the_email()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync("ny@example.se", name: "Tobias");

        var mail = Assert.Single(f.Emails.Sent);
        Assert.Equal("ny@example.se", mail.To);
        Assert.Contains("https://hueco.test/verifiera-epost?token=", mail.Body);
        Assert.StartsWith("Hej!\n", mail.Body);               // neutral hälsning: visningsnamnet läggs inte i mejl (M4)
        Assert.DoesNotContain("Tobias", mail.Body);
        Assert.False((await Me(user.Http)).GetProperty("emailVerified").GetBoolean());

        var r = await Post(f.CreateClient(), "/api/v1/auth/verify-email", new { token = f.Emails.LastToken("ny@example.se") });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);
        Assert.True((await Me(user.Http)).GetProperty("emailVerified").GetBoolean());
    }

    [Fact]
    public async Task A_verification_link_works_once_and_garbage_or_expired_links_are_rejected_with_a_code()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("v@example.se");
        var token = f.Emails.LastToken("v@example.se");
        var http = f.CreateClient();

        var bad = await Post(http, "/api/v1/auth/verify-email", new { token = "skräp" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal("invalid_token", (await bad.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, "/api/v1/auth/verify-email", new { })).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/verify-email", new { token })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, "/api/v1/auth/verify-email", new { token })).StatusCode);   // engångs

        using var f2 = new ApiFactory();
        await f2.RegisterAsync("v2@example.se");
        var t2 = f2.Emails.LastToken("v2@example.se");
        f2.Clock.Advance(TimeSpan.FromHours(49));
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(f2.CreateClient(), "/api/v1/auth/verify-email", new { token = t2 })).StatusCode);
    }

    [Fact]
    public async Task Resending_is_throttled_and_only_the_newest_link_works()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync("r@example.se");
        var first = f.Emails.LastToken("r@example.se");

        Assert.Equal(HttpStatusCode.NoContent, (await user.Http.PostAsync("/api/v1/auth/resend-verification", null)).StatusCode);
        Assert.Single(f.Emails.Sent);                                          // inom 60 s: inget nytt mejl

        f.Clock.Advance(TimeSpan.FromSeconds(61));
        Assert.Equal(HttpStatusCode.NoContent, (await user.Http.PostAsync("/api/v1/auth/resend-verification", null)).StatusCode);
        Assert.Equal(2, f.Emails.Sent.Count);
        var second = f.Emails.LastToken("r@example.se");
        Assert.NotEqual(first, second);

        var http = f.CreateClient();
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, "/api/v1/auth/verify-email", new { token = first })).StatusCode);   // den gamla är ogiltig
        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/verify-email", new { token = second })).StatusCode);

        f.Emails.Clear();
        f.Clock.Advance(TimeSpan.FromMinutes(5));
        await user.Http.PostAsync("/api/v1/auth/resend-verification", null);
        Assert.Empty(f.Emails.Sent);                                           // redan verifierad: inget mejl
    }

    [Fact]
    public async Task When_verification_is_required_an_unverified_user_can_only_reach_profile_resend_and_logout()
    {
        using var f = new ApiFactory { RequireVerifiedEmail = true };
        f.Init(db => Seed.Clozes(db, 3));
        var user = await f.RegisterAsync("gate@example.se");

        Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync("/api/v1/me")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await user.Http.PostAsync("/api/v1/auth/resend-verification", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(user.Http, "/api/v1/auth/logout", new { refreshToken = user.Auth.RefreshToken })).StatusCode);

        foreach (var url in new[] { "/api/v1/session", "/api/v1/stats", "/api/v1/collections", "/api/v1/settings", "/api/v1/placement", "/api/v1/explain/status" })
        {
            var r = await user.Http.GetAsync(url);
            Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
            Assert.Equal("email_not_verified", (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        }
        Assert.Equal(HttpStatusCode.Forbidden, (await Post(user.Http, "/api/v1/reviews", new { clozeId = 1, mode = "type", elapsedMs = 1 })).StatusCode);

        await Post(f.CreateClient(), "/api/v1/auth/verify-email", new { token = f.Emails.LastToken("gate@example.se") });
        Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync("/api/v1/session")).StatusCode);   // samma token, nu verifierad
    }

    [Fact]
    public async Task An_unverified_user_can_still_manage_the_account_export_data_and_delete_it()
    {
        // Dataskydd: man ska kunna hämta och radera sin data utan att först bekräfta en adress.
        using var f = new ApiFactory { RequireVerifiedEmail = true };
        f.Init(db => Seed.Clozes(db, 2));
        var user = await f.RegisterAsync("overifierad@example.se");

        Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync("/api/v1/me/export")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await user.Http.PutAsJsonAsync("/api/v1/me", new { displayName = "Ny" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Post(user.Http, "/api/v1/me/change-password", new { currentPassword = Pw, newPassword = NewPw })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.GetAsync("/api/v1/session")).StatusCode);   // övningen är fortfarande spärrad

        var del = await user.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = NewPw }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(0, f.Query(db => db.Users.Count(u => u.Id == user.Id)));
    }

    [Fact]
    public async Task Without_the_requirement_unverified_users_can_use_the_app()
    {
        using var f = new ApiFactory { RequireVerifiedEmail = false };
        var user = await f.RegisterAsync();
        Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync("/api/v1/stats")).StatusCode);
    }

    // ---------- glömt lösenord ----------

    [Fact]
    public async Task Forgot_password_answers_the_same_for_unknown_emails_and_only_mails_real_accounts()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("finns@example.se");
        f.Emails.Clear();
        var http = f.CreateClient();

        var known = await Post(http, "/api/v1/auth/forgot-password", new { email = "FINNS@example.se" });
        var unknown = await Post(http, "/api/v1/auth/forgot-password", new { email = "finns-inte@example.se" });
        var empty = await Post(http, "/api/v1/auth/forgot-password", new { });

        Assert.Equal(HttpStatusCode.NoContent, known.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, unknown.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, empty.StatusCode);
        Assert.Equal(await known.Content.ReadAsStringAsync(), await unknown.Content.ReadAsStringAsync());
        var mail = Assert.Single(f.Emails.Sent);
        Assert.Equal("finns@example.se", mail.To);
        Assert.Contains("/aterstall-losenord?token=", mail.Body);
    }

    [Fact]
    public async Task Reset_password_sets_the_new_password_signs_out_everywhere_and_the_link_works_once()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync("reset@example.se");
        var http = f.CreateClient();
        f.Emails.Clear();
        await Post(http, "/api/v1/auth/forgot-password", new { email = "reset@example.se" });
        var token = f.Emails.LastToken("reset@example.se");

        var r = await Post(http, "/api/v1/auth/reset-password", new { token, newPassword = NewPw });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/login", new { email = "reset@example.se", password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/login", new { email = "reset@example.se", password = NewPw })).StatusCode);
        // Alla gamla sessioner är återkallade (någon annan kan ha haft kontot).
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
        // Länken fungerar bara en gång.
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, "/api/v1/auth/reset-password", new { token, newPassword = "annat-nytt-losenord-1" })).StatusCode);
        // Den som tog emot mejlet har visat att adressen är deras.
        var login = await (await Post(http, "/api/v1/auth/login", new { email = "reset@example.se", password = NewPw })).Content.ReadFromJsonAsync<AuthResponse>();
        var me = new HttpClient();   // ny klient via factory nedan
        using var authed = f.CreateClient();
        authed.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login!.AccessToken);
        Assert.True((await Me(authed)).GetProperty("emailVerified").GetBoolean());
        me.Dispose();
    }

    [Fact]
    public async Task A_too_weak_new_password_does_not_burn_the_reset_link()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("weak@example.se");
        var http = f.CreateClient();
        f.Emails.Clear();
        await Post(http, "/api/v1/auth/forgot-password", new { email = "weak@example.se" });
        var token = f.Emails.LastToken("weak@example.se");

        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, "/api/v1/auth/reset-password", new { token, newPassword = "kort" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/reset-password", new { token, newPassword = NewPw })).StatusCode);
    }

    [Fact]
    public async Task Reset_links_expire_and_a_token_for_another_purpose_is_not_accepted()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("exp@example.se");
        var verifyToken = f.Emails.LastToken("exp@example.se");
        var http = f.CreateClient();

        // En verifieringstoken kan inte återställa ett lösenord.
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, "/api/v1/auth/reset-password", new { token = verifyToken, newPassword = NewPw })).StatusCode);

        f.Emails.Clear();
        await Post(http, "/api/v1/auth/forgot-password", new { email = "exp@example.se" });
        var token = f.Emails.LastToken("exp@example.se");
        f.Clock.Advance(TimeSpan.FromMinutes(121));
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, "/api/v1/auth/reset-password", new { token, newPassword = NewPw })).StatusCode);
    }

    [Fact]
    public async Task Forgot_password_is_throttled_per_user()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("spam@example.se");
        f.Emails.Clear();
        var http = f.CreateClient();
        for (var i = 0; i < 5; i++) await Post(http, "/api/v1/auth/forgot-password", new { email = "spam@example.se" });
        Assert.Single(f.Emails.Sent);   // inte 5 mejl: skydd mot mejlbombning
    }

    [Fact]
    public async Task A_failing_email_sender_never_breaks_registration_and_forgot_password_does_not_reveal_it()
    {
        using var f = new ApiFactory { EmailSenderThrows = true };
        var user = await f.RegisterAsync("ok@example.se");                    // registreringen lyckas trots att mejlet inte kan skickas
        Assert.Equal(HttpStatusCode.OK, (await user.Http.GetAsync("/api/v1/me")).StatusCode);

        var http = f.CreateClient();
        var known = await Post(http, "/api/v1/auth/forgot-password", new { email = "ok@example.se" });
        var unknown = await Post(http, "/api/v1/auth/forgot-password", new { email = "ingen@example.se" });
        Assert.Equal(HttpStatusCode.NoContent, known.StatusCode);              // samma svar: ett mejlfel avslöjar inte vilka konton som finns
        Assert.Equal(HttpStatusCode.NoContent, unknown.StatusCode);
    }

    // ---------- byta lösenord ----------

    [Fact]
    public async Task Change_password_requires_the_current_password_and_signs_out_other_devices_but_not_this_one()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync("byt@example.se");
        var http = f.CreateClient();
        var otherDevice = (await (await Post(http, "/api/v1/auth/login", new { email = "byt@example.se", password = Pw })).Content.ReadFromJsonAsync<AuthResponse>())!;

        Assert.Equal(HttpStatusCode.Forbidden, (await Post(user.Http, "/api/v1/me/change-password", new { currentPassword = "fel-losenord-123", newPassword = NewPw })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(user.Http, "/api/v1/me/change-password", new { currentPassword = Pw, newPassword = "kort" })).StatusCode);

        var ok = await Post(user.Http, "/api/v1/me/change-password", new { currentPassword = Pw, newPassword = NewPw });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var fresh = (await ok.Content.ReadFromJsonAsync<AuthResponse>())!;

        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = otherDevice.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = user.Auth.RefreshToken })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/refresh", new { refreshToken = fresh.RefreshToken })).StatusCode);   // den nya sessionen lever
        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/login", new { email = "byt@example.se", password = NewPw })).StatusCode);
    }

    // ---------- byta e-post ----------

    [Fact]
    public async Task Change_email_needs_the_password_and_takes_effect_only_after_confirming_the_link_sent_to_the_new_address()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync("gammal@example.se");
        f.Emails.Clear();

        Assert.Equal(HttpStatusCode.Forbidden, (await Post(user.Http, "/api/v1/me/change-email", new { newEmail = "ny@example.se", password = "fel-losenord-123" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(user.Http, "/api/v1/me/change-email", new { newEmail = "inte-en-adress", password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(user.Http, "/api/v1/me/change-email", new { newEmail = "gammal@example.se", password = Pw })).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await Post(user.Http, "/api/v1/me/change-email", new { newEmail = "Ny@Example.se", password = Pw })).StatusCode);
        var mail = Assert.Single(f.Emails.Sent);
        Assert.Equal("ny@example.se", mail.To);                              // till den NYA adressen
        Assert.Equal("gammal@example.se", (await Me(user.Http)).GetProperty("email").GetString());   // ännu inte bytt

        var http = f.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, (await Post(http, "/api/v1/auth/confirm-email-change", new { token = f.Emails.LastToken("ny@example.se") })).StatusCode);
        Assert.Equal("ny@example.se", (await Me(user.Http)).GetProperty("email").GetString());
        Assert.True((await Me(user.Http)).GetProperty("emailVerified").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await Post(http, "/api/v1/auth/login", new { email = "ny@example.se", password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(http, "/api/v1/auth/login", new { email = "gammal@example.se", password = Pw })).StatusCode);
    }

    [Fact]
    public async Task Change_email_refuses_an_address_that_is_taken_even_if_someone_takes_it_after_the_mail_was_sent()
    {
        using var f = new ApiFactory();
        var a = await f.RegisterAsync("a@example.se");
        await f.RegisterAsync("b@example.se");
        Assert.Equal(HttpStatusCode.Conflict, (await Post(a.Http, "/api/v1/me/change-email", new { newEmail = "b@example.se", password = Pw })).StatusCode);

        f.Emails.Clear();
        Assert.Equal(HttpStatusCode.NoContent, (await Post(a.Http, "/api/v1/me/change-email", new { newEmail = "ledig@example.se", password = Pw })).StatusCode);
        var token = f.Emails.LastToken("ledig@example.se");
        await f.RegisterAsync("ledig@example.se");                           // någon annan hinner före
        Assert.Equal(HttpStatusCode.Conflict, (await Post(f.CreateClient(), "/api/v1/auth/confirm-email-change", new { token })).StatusCode);
        Assert.Equal("a@example.se", (await Me(a.Http)).GetProperty("email").GetString());
    }

    [Fact]
    public async Task Email_tokens_are_stored_only_as_hashes()
    {
        using var f = new ApiFactory();
        await f.RegisterAsync("hash@example.se");
        var token = f.Emails.LastToken("hash@example.se");
        var stored = f.Query(db => db.EmailTokens.Select(t => t.TokenHash).ToList());
        Assert.NotEmpty(stored);
        Assert.DoesNotContain(token, stored);
        Assert.All(stored, h => Assert.Equal(64, h.Length));
    }

    [Fact]
    public async Task Deleting_the_account_removes_its_email_tokens()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync("del@example.se");
        Assert.True(f.Query(db => db.EmailTokens.Count(t => t.UserId == user.Id)) > 0);
        var r = await user.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = Pw }) });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);
        Assert.Equal(0, f.Query(db => db.EmailTokens.Count(t => t.UserId == user.Id)));
    }
}
