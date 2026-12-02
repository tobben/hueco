using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>"Ge feedback": skicka, validera, begränsa, isolera mellan användare, administratörens vy, radering, export och mejlnotisen.</summary>
public class FeedbackTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static Task<HttpResponseMessage> Send(HttpClient h, object body) => h.PostAsJsonAsync("/api/v1/feedback", body);
    private static object Ok(string message = "Det saknas ord om mat.", string kind = "content") => new { kind, message, route = "/runda/type", build = "abc123" };

    private static async Task<string?> CodeOf(HttpResponseMessage r) => (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    // ---------- skicka och validera ----------

    [Fact]
    public async Task A_message_is_stored_with_screen_version_and_device_family_but_nothing_else()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 2));
        var user = await f.RegisterAsync();
        user.Http.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1");

        var r = await Send(user.Http, new { kind = "bug", message = "  Knappen syns inte.  ", route = "/runda/type?x=hemligt#a", build = "abc123", clozeId = 1, word = "comer" });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);

        var row = f.Query(db => db.Feedbacks.Single());
        Assert.Equal(user.Id, row.UserId);
        Assert.Equal("bug", row.Kind);
        Assert.Equal("Knappen syns inte.", row.Message);
        Assert.False(row.Handled);
        var ctx = JsonDocument.Parse(row.Context!).RootElement;
        Assert.Equal("/runda/type", ctx.GetProperty("route").GetString());    // söksträng och fragment faller bort
        Assert.Equal("abc123", ctx.GetProperty("build").GetString());
        Assert.Equal("iOS Safari", ctx.GetProperty("device").GetString());      // familj, aldrig hela User-Agent
        Assert.Equal(1, ctx.GetProperty("clozeId").GetInt64());
        Assert.Equal("comer", ctx.GetProperty("word").GetString());
        Assert.DoesNotContain("605", row.Context);
        Assert.DoesNotContain("127.0.0.1", row.Context);
    }

    [Fact]
    public async Task Unknown_clozes_and_odd_context_values_are_dropped_not_stored()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        Assert.Equal(HttpStatusCode.NoContent, (await Send(user.Http, new { kind = "idea", message = "Hej", route = "javascript:alert(1)", build = "a b<c>", clozeId = 999, word = new string('x', 61) })).StatusCode);
        var ctx = JsonDocument.Parse(f.Query(db => db.Feedbacks.Single()).Context!).RootElement;
        Assert.False(ctx.TryGetProperty("route", out _));
        Assert.False(ctx.TryGetProperty("build", out _));
        Assert.False(ctx.TryGetProperty("clozeId", out _));
        Assert.False(ctx.TryGetProperty("word", out _));
    }

    [Theory]
    [InlineData("nonsens", "Hej", 400, "invalid_kind")]
    [InlineData(null, "Hej", 400, "invalid_kind")]
    [InlineData("bug", "", 400, "empty")]
    [InlineData("bug", "    ", 400, "empty")]
    [InlineData("bug", "<script>alert(1)</script>", 400, "no_html")]
    [InlineData("bug", "Titta <b>fet</b>", 400, "no_html")]
    [InlineData("bug", "ett\u0000nul", 400, "invalid_text")]
    [InlineData("bug", "klocka\u0007", 400, "invalid_text")]
    public async Task Bad_input_is_rejected_with_a_clear_code(string? kind, string message, int status, string code)
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        var r = await Send(user.Http, new { kind, message });
        Assert.Equal(status, (int)r.StatusCode);
        Assert.Equal(code, await CodeOf(r));
        Assert.Equal(0, f.Query(db => db.Feedbacks.Count()));
    }

    [Fact]
    public async Task Length_is_limited_to_2000_characters_and_plain_less_than_signs_are_fine()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        Assert.Equal(HttpStatusCode.NoContent, (await Send(user.Http, Ok(new string('å', 2000)))).StatusCode);
        var r = await Send(user.Http, Ok(new string('å', 2001)));
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Equal("too_long", await CodeOf(r));
        Assert.Equal(HttpStatusCode.NoContent, (await Send(user.Http, Ok("2 < 3 och 5 > 4, fast ordet \"mañana\" saknas"))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Send(user.Http, Ok("Vad betyder <3 i en mening?"))).StatusCode);
    }

    [Fact]
    public async Task Feedback_needs_a_login_and_is_limited_to_ten_per_hour_per_user()
    {
        using var f = new ApiFactory();
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(f.CreateClient(), Ok())).StatusCode);

        for (var i = 0; i < 10; i++) Assert.Equal(HttpStatusCode.NoContent, (await Send(a.Http, Ok($"Nummer {i}"))).StatusCode);
        var limited = await Send(a.Http, Ok("Nummer 11"));
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.True(limited.Headers.Contains("Retry-After"));
        Assert.Equal(HttpStatusCode.NoContent, (await Send(b.Http, Ok("B är inte påverkad"))).StatusCode);   // egen budget per användare
        Assert.Equal(11, f.Query(db => db.Feedbacks.Count()));
    }

    // ---------- administratörens vy ----------

    [Fact]
    public async Task The_admin_area_for_feedback_is_closed_to_normal_users_and_anonymous_requests()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        var user = await f.RegisterAsync("vanlig@example.se");
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.GetAsync("/api/v1/admin/feedback")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.PostAsync("/api/v1/admin/feedback/1/handled", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/v1/admin/feedback")).StatusCode);
    }

    [Fact]
    public async Task Users_never_see_each_others_feedback_but_the_admin_sees_all_and_can_filter_page_and_mark_handled()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        var admin = await f.RegisterAsync("admin@example.se", name: "Chefen");
        await f.VerifyEmailAsync("admin@example.se");
        var a = await f.RegisterAsync("a@example.se", name: "Anna");
        var b = await f.RegisterAsync("b@example.se", name: "Bo");

        await Send(a.Http, Ok("A:s fel", "bug"));
        f.Clock.Advance(TimeSpan.FromMinutes(1));
        await Send(a.Http, Ok("A:s idé", "idea"));
        f.Clock.Advance(TimeSpan.FromMinutes(1));
        await Send(b.Http, Ok("B:s beröm", "praise"));

        // Användare har ingen läs-väg till feedback, vare sig sin egen eller andras (bara via exporten).
        Assert.Equal(HttpStatusCode.Forbidden, (await a.Http.GetAsync("/api/v1/admin/feedback")).StatusCode);
        var exportA = J(await a.Http.GetAsync("/api/v1/me/export")).GetProperty("feedback");
        Assert.Equal(2, exportA.GetArrayLength());
        Assert.All(exportA.EnumerateArray(), x => Assert.StartsWith("A:s", x.GetProperty("message").GetString()));

        var all = J(await admin.Http.GetAsync("/api/v1/admin/feedback"));
        Assert.Equal(3, all.GetProperty("total").GetInt32());
        Assert.Equal(3, all.GetProperty("unhandled").GetInt32());
        var items = all.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(["B:s beröm", "A:s idé", "A:s fel"], items.Select(i => i.GetProperty("message").GetString()));   // senaste först
        Assert.Equal("Bo", items[0].GetProperty("from").GetString());
        Assert.Equal("/runda/type", items[0].GetProperty("context").GetProperty("route").GetString());

        var onlyBugs = J(await admin.Http.GetAsync("/api/v1/admin/feedback?kind=bug"));
        Assert.Equal(1, onlyBugs.GetProperty("total").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.Http.GetAsync("/api/v1/admin/feedback?kind=konstig")).StatusCode);

        var page2 = J(await admin.Http.GetAsync("/api/v1/admin/feedback?pageSize=2&page=2"));
        Assert.Equal(3, page2.GetProperty("total").GetInt32());
        Assert.Equal(["A:s fel"], page2.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("message").GetString()));

        var id = items[1].GetProperty("id").GetInt64();
        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.PostAsync($"/api/v1/admin/feedback/{id}/handled", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.PostAsync($"/api/v1/admin/feedback/{id}/handled", null)).StatusCode);   // idempotent
        Assert.Equal(HttpStatusCode.NotFound, (await admin.Http.PostAsync("/api/v1/admin/feedback/99999/handled", null)).StatusCode);

        var fresh = J(await admin.Http.GetAsync("/api/v1/admin/feedback"));
        Assert.Equal(2, fresh.GetProperty("total").GetInt32());
        Assert.Equal(2, fresh.GetProperty("unhandled").GetInt32());
        var done = J(await admin.Http.GetAsync("/api/v1/admin/feedback?handled=true"));
        Assert.Equal(["A:s idé"], done.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("message").GetString()));
        Assert.NotEqual(JsonValueKind.Null, done.GetProperty("items")[0].GetProperty("handledAt").ValueKind);
    }

    // ---------- radering och export ----------

    [Fact]
    public async Task Feedback_follows_the_account_into_the_export_and_is_deleted_with_it()
    {
        using var f = new ApiFactory();
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        await Send(a.Http, Ok("A skriver"));
        await Send(b.Http, Ok("B skriver"));

        var export = J(await a.Http.GetAsync("/api/v1/me/export")).GetProperty("feedback");
        Assert.Equal(1, export.GetArrayLength());
        Assert.Equal("A skriver", export[0].GetProperty("message").GetString());

        var del = await a.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(0, f.Query(db => db.Feedbacks.Count(x => x.UserId == a.Id)));
        Assert.Equal(1, f.Query(db => db.Feedbacks.Count()));          // B:s ligger kvar
    }

    // ---------- mejlnotis ----------

    [Fact]
    public async Task The_admin_mail_is_off_by_default_and_never_sent_without_an_address()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        await Send(user.Http, Ok());
        var digest = f.Services.GetRequiredService<FeedbackDigest>();
        Assert.False(await digest.RunOnceAsync(CancellationToken.None));
        Assert.DoesNotContain(f.Emails.Sent, m => m.Subject.Contains("feedback"));
    }

    [Fact]
    public async Task The_admin_mail_is_a_summary_at_most_once_an_hour_without_text_names_or_addresses()
    {
        using var f = new ApiFactory();
        f.ExtraSettings["Email:AdminNotify"] = "chef@example.se";
        var user = await f.RegisterAsync("hemlig-person@example.se", name: "Hemlig Person");
        var digest = f.Services.GetRequiredService<FeedbackDigest>();

        Assert.False(await digest.RunOnceAsync(CancellationToken.None));       // inget nytt: inget mejl
        await Send(user.Http, Ok("Superhemlig text om mat", "idea"));
        await Send(user.Http, Ok("Något annat", "bug"));
        f.Emails.Clear();
        Assert.True(await digest.RunOnceAsync(CancellationToken.None));
        var mail = Assert.Single(f.Emails.Sent);
        Assert.Equal("chef@example.se", mail.To);
        Assert.Equal("Hueco: 2 ny feedback", mail.Subject);
        foreach (var text in new[] { mail.Subject, mail.Body })
        {
            Assert.DoesNotContain("hemlig-person", text);
            Assert.DoesNotContain("Hemlig Person", text);
            Assert.DoesNotContain("Superhemlig", text);
        }
        Assert.Contains("https://hueco.test/admin/feedback", mail.Body);

        await Send(user.Http, Ok("Tredje", "praise"));
        f.Clock.Advance(TimeSpan.FromMinutes(59));
        Assert.False(await digest.RunOnceAsync(CancellationToken.None));       // för tidigt
        f.Clock.Advance(TimeSpan.FromMinutes(2));
        Assert.True(await digest.RunOnceAsync(CancellationToken.None));
        Assert.Equal("Hueco: 1 ny feedback", f.Emails.Sent.Last().Subject);
        Assert.False(await digest.RunOnceAsync(CancellationToken.None));
        Assert.Equal(0, f.Query(db => db.Feedbacks.Count(x => x.NotifiedAt == null)));
    }

    // ---------- enhetsfamilj ----------

    [Theory]
    [InlineData("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36", "Android Chrome")]
    [InlineData("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15", "macOS Safari")]
    [InlineData("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36 Edg/124.0", "Windows Edge")]
    [InlineData("", "okänd enhet okänd webbläsare")]
    public void Device_family_is_coarse(string ua, string expected) => Assert.Equal(expected, FeedbackService.DeviceFamily(ua));
}
