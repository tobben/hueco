using System.Net;
using System.Net.Http.Json;
using Xunit;

namespace Cloze.Tests.Api;

public class SecurityTests
{
    [Fact]
    public async Task Api_responses_carry_security_headers_and_are_never_cached()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var user = await f.RegisterAsync();

        foreach (var r in new[] { await user.Http.GetAsync("/api/v1/me"), await f.CreateClient().GetAsync("/healthz") })
        {
            Assert.Equal("nosniff", r.Headers.GetValues("X-Content-Type-Options").Single());
            Assert.Equal("DENY", r.Headers.GetValues("X-Frame-Options").Single());
            Assert.Equal("no-referrer", r.Headers.GetValues("Referrer-Policy").Single());
            Assert.Contains("camera=()", r.Headers.GetValues("Permissions-Policy").Single());
        }
        // Personuppgifter och tokens får aldrig hamna i en cache.
        Assert.Equal("no-store", (await user.Http.GetAsync("/api/v1/me")).Headers.CacheControl?.ToString());
        var login = await f.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { email = "user@example.se", password = ApiFactory.DefaultPassword });
        Assert.Equal("no-store", login.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task Html_pages_get_a_strict_content_security_policy_and_api_responses_do_not()
    {
        var dir = Directory.CreateTempSubdirectory("hueco-web");
        try
        {
            File.WriteAllText(Path.Combine(dir.FullName, "index.html"), "<!doctype html><title>t</title>");
            using var f = new ApiFactory { WebDirectory = dir.FullName, MediaSources = ["https://cdn.example.test"] };
            f.EnsureDatabase();
            var http = f.CreateClient();

            var page = await http.GetAsync("/");
            Assert.Equal(HttpStatusCode.OK, page.StatusCode);
            var csp = page.Headers.GetValues("Content-Security-Policy").Single();
            Assert.Contains("default-src 'self'", csp);
            Assert.Contains("script-src 'self'", csp);
            Assert.DoesNotContain("script-src 'self' 'unsafe-inline'", csp);     // inga inline-skript
            Assert.DoesNotContain("'unsafe-eval'", csp);
            Assert.Contains("object-src 'none'", csp);
            Assert.Contains("frame-ancestors 'none'", csp);
            Assert.Contains("media-src 'self' data: https://cdn.example.test", csp);   // data: för iOS-upplåsningens tysta WAV   // ljud-CDN går att tillåta uttryckligen

            // Ett okänt klientläge faller tillbaka på index.html (SPA) och får samma policy.
            var spa = await http.GetAsync("/statistik");
            Assert.Equal(HttpStatusCode.OK, spa.StatusCode);
            Assert.True(spa.Headers.Contains("Content-Security-Policy"));

            Assert.False((await http.GetAsync("/healthz")).Headers.Contains("Content-Security-Policy"));   // CSP hör till HTML
        }
        finally { dir.Delete(true); }
    }

    private static Task<HttpResponseMessage> LoginFrom(HttpClient http, string? forwardedFor)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/login") { Content = JsonContent.Create(new { email = "x@example.se", password = "fel-losenord-123" }) };
        if (forwardedFor is not null) req.Headers.Add("X-Forwarded-For", forwardedFor);
        return http.SendAsync(req);
    }

    [Fact]
    public async Task Behind_a_trusted_proxy_the_rate_limit_is_per_client_ip_not_shared_by_everyone()
    {
        using var f = new ApiFactory { RateLimitPerMinute = 1, TrustForwardedHeaders = true };
        f.EnsureDatabase();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginFrom(http, "203.0.113.1")).StatusCode);         // första från IP 1
        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginFrom(http, "203.0.113.2")).StatusCode);         // IP 2 har egen kvot
        Assert.Equal(HttpStatusCode.TooManyRequests, (await LoginFrom(http, "203.0.113.1")).StatusCode);       // IP 1 igen: bromsad
    }

    [Fact]
    public async Task Without_proxy_trust_a_forged_forwarded_header_cannot_dodge_the_rate_limit()
    {
        using var f = new ApiFactory { RateLimitPerMinute = 1, TrustForwardedHeaders = false };
        f.EnsureDatabase();
        var http = f.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await LoginFrom(http, "203.0.113.1")).StatusCode);
        // En angripare byter "IP" i headern för att slippa gränsen. Utan proxy-förtroende ignoreras den.
        Assert.Equal(HttpStatusCode.TooManyRequests, (await LoginFrom(http, "203.0.113.99")).StatusCode);
    }
}
