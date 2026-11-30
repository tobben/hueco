using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api;
using Cloze.Data;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Prenumerationer och daglig påminnelse (ADR 0013). Utskicket är inte byggt än och provas därför inte här.</summary>
public class PushReminderTests
{
    private const string Key = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
    private const string Ep = "https://web.push.apple.com/QGMy6o0xtest-endpoint-1";

    private static ApiFactory On() => new() { ExtraSettings = { ["Push:Enabled"] = "true", ["Push:VapidPublicKey"] = Key } };
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }
    private static Task<HttpResponseMessage> Sub(HttpClient h, string endpoint = Ep, string? p = "p256dh-key", string? a = "auth-secret", string? kind = null) =>
        h.PutAsJsonAsync("/api/v1/push/subscription", new { endpoint, p256dh = p, auth = a, kind });
    private static Task<HttpResponseMessage> Set(HttpClient h, bool enabled, string? time = "19:00", string? pausedUntil = null) =>
        h.PutAsJsonAsync("/api/v1/reminders", new { enabled, time, pausedUntil });

    [Fact]
    public async Task Default_is_off_and_hidden_when_the_server_has_push_disabled()
    {
        using var f = new ApiFactory();   // Push:Enabled saknas
        var http = (await f.RegisterAsync()).Http;

        var r = J(await http.GetAsync("/api/v1/reminders"));
        Assert.False(r.GetProperty("pushAvailable").GetBoolean());
        Assert.Equal(JsonValueKind.Null, r.GetProperty("vapidPublicKey").ValueKind);
        Assert.False(r.GetProperty("enabled").GetBoolean());
        Assert.Equal("19:00", r.GetProperty("time").GetString());

        var denied = await Sub(http);
        Assert.Equal(HttpStatusCode.Conflict, denied.StatusCode);
        Assert.Equal("push_unavailable", (await denied.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await Set(http, true)).StatusCode);
        Assert.Equal(0, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task Subscribing_stores_one_row_renews_it_and_unsubscribing_removes_it()
    {
        using var f = On();
        var http = (await f.RegisterAsync()).Http;

        Assert.Equal(Key, J(await http.GetAsync("/api/v1/reminders")).GetProperty("vapidPublicKey").GetString());
        Assert.Equal(HttpStatusCode.NoContent, (await Sub(http)).StatusCode);
        f.Clock.Advance(TimeSpan.FromDays(2));
        Assert.Equal(HttpStatusCode.NoContent, (await Sub(http, p: "ny-nyckel")).StatusCode);   // förnyelse vid appstart

        var row = f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single());
        Assert.Equal("ny-nyckel", row.P256dh);
        Assert.Equal(f.Clock.Now.UtcDateTime, row.LastSeenAt, TimeSpan.FromSeconds(1));
        Assert.Equal(1, J(await http.GetAsync("/api/v1/reminders")).GetProperty("devices").GetInt32());

        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/v1/push/unsubscribe", new { endpoint = Ep })).StatusCode);
        Assert.Equal(0, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Count()));
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/v1/push/unsubscribe", new { endpoint = Ep })).StatusCode);   // avanmälan lyckas alltid
    }

    [Fact]
    public async Task Invalid_subscriptions_are_rejected()
    {
        using var f = On();
        var http = (await f.RegisterAsync()).Http;

        Assert.Equal(HttpStatusCode.BadRequest, (await Sub(http, endpoint: "http://insecure.example/x")).StatusCode);   // webbpush kräver https
        Assert.Equal(HttpStatusCode.BadRequest, (await Sub(http, endpoint: "")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Sub(http, endpoint: "https://x.example/" + new string('a', 2000))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Sub(http, p: null)).StatusCode);                                   // nycklar krävs
        Assert.Equal(HttpStatusCode.BadRequest, (await Sub(http, kind: "carrier-pigeon")).StatusCode);
        Assert.Equal(0, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Count()));

        // En native token (Capacitor, senare) behöver varken https eller nycklar.
        Assert.Equal(HttpStatusCode.NoContent, (await Sub(http, endpoint: "apns-token-abc123", p: null, a: null, kind: "apns")).StatusCode);
        Assert.Equal("apns", f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single().Kind));
    }

    [Fact]
    public async Task Subscriptions_are_private_and_a_shared_device_moves_to_the_latest_user()
    {
        using var f = On();
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        await Sub(a.Http);
        Assert.Equal(1, J(await a.Http.GetAsync("/api/v1/reminders")).GetProperty("devices").GetInt32());
        Assert.Equal(0, J(await b.Http.GetAsync("/api/v1/reminders")).GetProperty("devices").GetInt32());

        // B kan inte ta bort A:s prenumeration.
        await b.Http.PostAsJsonAsync("/api/v1/push/unsubscribe", new { endpoint = Ep });
        Assert.Equal(1, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Count(s => s.UserId == a.Id)));

        // Samma enhet, ny inloggning: prenumerationen flyttas, så A inte får B:s påminnelser (eller tvärtom).
        await Sub(b.Http);
        var row = f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single());
        Assert.Equal(b.Id, row.UserId);
        Assert.Equal(0, J(await a.Http.GetAsync("/api/v1/reminders")).GetProperty("devices").GetInt32());
    }

    [Fact]
    public async Task At_most_ten_devices_per_user_and_the_least_recently_seen_makes_room()
    {
        using var f = On();
        var http = (await f.RegisterAsync()).Http;
        for (var i = 0; i < PushService_Max(); i++)
        {
            await Sub(http, endpoint: $"https://push.example/{i}");
            f.Clock.Advance(TimeSpan.FromMinutes(1));
        }
        await Sub(http, endpoint: "https://push.example/ny");
        var endpoints = f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Select(s => s.Endpoint).ToList());
        Assert.Equal(PushService_Max(), endpoints.Count);
        Assert.DoesNotContain("https://push.example/0", endpoints);   // äldst försvann
        Assert.Contains("https://push.example/ny", endpoints);
    }

    private static int PushService_Max() => Cloze.Api.Services.PushService.MaxDevicesPerUser;

    [Fact]
    public async Task Reminder_time_pause_and_validation()
    {
        using var f = On();
        var http = (await f.RegisterAsync()).Http;   // klockan: 29 nov 2026

        var ok = J(await Set(http, true, "07:30", "2026-12-05"));
        Assert.True(ok.GetProperty("enabled").GetBoolean());
        Assert.Equal("07:30", ok.GetProperty("time").GetString());
        Assert.Equal("2026-12-05", ok.GetProperty("pausedUntil").GetString());
        Assert.Equal("Europe/Stockholm", ok.GetProperty("timeZone").GetString());

        var again = J(await http.GetAsync("/api/v1/reminders"));
        Assert.Equal("07:30", again.GetProperty("time").GetString());
        Assert.Equal(1, f.Query(db => db.ReminderPreferences.IgnoreQueryFilters().Count()));   // uppdaterad, inte dubblerad

        // Passerat datum betyder ingen paus; av går att spara.
        var off = J(await Set(http, false, "07:30", "2026-01-01"));
        Assert.False(off.GetProperty("enabled").GetBoolean());
        Assert.Equal(JsonValueKind.Null, off.GetProperty("pausedUntil").ValueKind);

        foreach (var bad in new[] { "7:30", "24:00", "12:60", "ab:cd", "", null, "07.30" })
            Assert.Equal(HttpStatusCode.BadRequest, (await Set(http, true, bad)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Set(http, true, "19:00", "imorgon")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Set(http, true, "19:00", "2030-01-01")).StatusCode);   // för långt fram
    }

    [Fact]
    public async Task Reminders_are_private_need_login_and_disappear_with_the_account()
    {
        using var f = On();
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        await Set(a.Http, true, "08:00");
        await Sub(a.Http);

        Assert.False(J(await b.Http.GetAsync("/api/v1/reminders")).GetProperty("enabled").GetBoolean());
        var anon = f.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/v1/reminders")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PutAsJsonAsync("/api/v1/push/subscription", new { endpoint = Ep })).StatusCode);

        var del = await a.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(0, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.ReminderPreferences.IgnoreQueryFilters().Count()));
    }
}

public class PwaCacheTests
{
    [Theory]
    [InlineData("sw.js", "/sw.js", "no-cache")]
    [InlineData("push-sw.js", "/push-sw.js", "no-cache")]
    [InlineData("index.html", "/index.html", "no-cache")]
    [InlineData("manifest.webmanifest", "/manifest.webmanifest", "no-cache")]
    [InlineData("icon-192.png", "/icon-192.png", "no-cache")]
    [InlineData("index-abc123.js", "/assets/index-abc123.js", "public,max-age=31536000,immutable")]
    [InlineData("workbox-021cdb90.js", "/workbox-021cdb90.js", "public,max-age=31536000,immutable")]
    public void Shell_and_service_workers_always_revalidate_but_hashed_assets_are_immutable(string file, string path, string expected) =>
        Assert.Equal(expected, PwaCache.For(file, new PathString(path)));

    [Fact]
    public async Task The_served_app_shell_and_service_worker_carry_no_cache_headers_that_could_pin_an_old_version()
    {
        var dir = Directory.CreateTempSubdirectory("hueco-web");
        try
        {
            File.WriteAllText(Path.Combine(dir.FullName, "index.html"), "<!doctype html><title>t</title>");
            File.WriteAllText(Path.Combine(dir.FullName, "sw.js"), "self.skipWaiting();");
            Directory.CreateDirectory(Path.Combine(dir.FullName, "assets"));
            File.WriteAllText(Path.Combine(dir.FullName, "assets", "app-1a2b.js"), "1");
            using var f = new ApiFactory { WebDirectory = dir.FullName };
            f.EnsureDatabase();
            var http = f.CreateClient();

            Assert.Equal("no-cache", (await http.GetAsync("/sw.js")).Headers.CacheControl?.ToString());
            Assert.Equal("no-cache", (await http.GetAsync("/")).Headers.CacheControl?.ToString());
            Assert.Equal("no-cache", (await http.GetAsync("/statistik")).Headers.CacheControl?.ToString());   // PWA-fallbacken
            Assert.Equal("public, max-age=31536000, immutable", (await http.GetAsync("/assets/app-1a2b.js")).Headers.CacheControl?.ToString());
        }
        finally { dir.Delete(true); }
    }
}
