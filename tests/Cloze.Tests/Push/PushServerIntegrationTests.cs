using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Cloze.Api.Push;
using Cloze.Data;
using Cloze.Tests.Api;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Cloze.Tests.Push;

/// <summary>En låtsas push-tjänst (HttpListener på localhost) som noterar varje anrop och svarar som skriptet säger.</summary>
internal sealed class FakePushService : IDisposable
{
    public sealed record Hit(string Path, Dictionary<string, string> Headers, byte[] Body);

    private readonly HttpListener _listener = new();
    private readonly CancellationTokenSource _stop = new();
    public ConcurrentQueue<Hit> Hits { get; } = new();
    public string BaseUrl { get; }
    /// <summary>Skript per sökväg: statuskod, Retry-After (sekunder) och fördröjning. Standard 201.</summary>
    public ConcurrentDictionary<string, (int Status, int? RetryAfter, TimeSpan Delay, string? Location)> Script { get; } = new();

    public FakePushService()
    {
        var tcp = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        tcp.Start(); var port = ((IPEndPoint)tcp.LocalEndpoint).Port; tcp.Stop();
        BaseUrl = $"http://127.0.0.1:{port}";
        _listener.Prefixes.Add(BaseUrl + "/");
        _listener.Start();
        _ = Task.Run(Loop);
    }

    private async Task Loop()
    {
        while (!_stop.IsCancellationRequested)
        {
            HttpListenerContext ctx;
            try { ctx = await _listener.GetContextAsync(); } catch { return; }
            _ = Task.Run(async () =>
            {
                try
                {
                    using var ms = new MemoryStream();
                    await ctx.Request.InputStream.CopyToAsync(ms);
                    var headers = ctx.Request.Headers.AllKeys.Where(k => k is not null).ToDictionary(k => k!, k => ctx.Request.Headers[k]!, StringComparer.OrdinalIgnoreCase);
                    var path = ctx.Request.Url!.AbsolutePath;
                    Hits.Enqueue(new Hit(path, headers, ms.ToArray()));
                    var s = Script.TryGetValue(path, out var v) ? v : (201, null, TimeSpan.Zero, null);
                    if (s.Delay > TimeSpan.Zero) await Task.Delay(s.Delay, _stop.Token);
                    ctx.Response.StatusCode = s.Status;
                    if (s.RetryAfter is { } ra) ctx.Response.Headers["Retry-After"] = ra.ToString();
                    if (s.Location is { } loc) ctx.Response.Headers["Location"] = loc;
                    ctx.Response.Close();
                }
                catch { try { ctx.Response.Abort(); } catch { } }
            });
        }
    }

    public int HitsTo(string path) => Hits.Count(h => h.Path == path);
    public void Dispose() { _stop.Cancel(); try { _listener.Close(); } catch { } }
}

/// <summary>Webbläsarens sida: ett prenumerationsnyckelpar som kan avkryptera det servern skickar.</summary>
internal sealed class FakeBrowser : IDisposable
{
    private readonly ECDiffieHellman _key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
    public byte[] Auth { get; } = RandomNumberGenerator.GetBytes(16);
    public string P256dh => WebPushCrypto.ToBase64Url(WebPushCrypto.PublicPoint(_key));
    public string AuthB64 => WebPushCrypto.ToBase64Url(Auth);

    public string Decrypt(byte[] body)
    {
        var salt = body[..16];
        var asPublic = body[21..86];
        using var asPub = ECDiffieHellman.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = asPublic[1..33], Y = asPublic[33..65] } });
        var secret = _key.DeriveRawSecretAgreement(asPub.PublicKey);
        var ikm = HKDF.Expand(HashAlgorithmName.SHA256, HKDF.Extract(HashAlgorithmName.SHA256, secret, Auth), 32,
            [.. Encoding.ASCII.GetBytes("WebPush: info\0"), .. WebPushCrypto.PublicPoint(_key), .. asPublic]);
        var prk = HKDF.Extract(HashAlgorithmName.SHA256, ikm, salt);
        var cek = HKDF.Expand(HashAlgorithmName.SHA256, prk, 16, Encoding.ASCII.GetBytes("Content-Encoding: aes128gcm\0"));
        var nonce = HKDF.Expand(HashAlgorithmName.SHA256, prk, 12, Encoding.ASCII.GetBytes("Content-Encoding: nonce\0"));
        var plain = new byte[body.Length - 86 - 16];
        using (var gcm = new AesGcm(cek, 16)) gcm.Decrypt(nonce, body[86..^16], body[^16..], plain);
        Assert.Equal(0x02, plain[^1]);
        return Encoding.UTF8.GetString(plain[..^1]);
    }

    public void Dispose() => _key.Dispose();
}

/// <summary>Hela kedjan med den riktiga avsändaren (kryptering, VAPID, HTTP) mot en lokal låtsastjänst.</summary>
public sealed class PushServerIntegrationTests : IDisposable
{
    private readonly FakePushService _push = new();
    private readonly FakeBrowser _browser = new();
    private readonly string _pub, _priv;
    private readonly ApiFactory _f;

    public PushServerIntegrationTests()
    {
        (_pub, _priv) = VapidSigner.Generate();
        _f = new ApiFactory
        {
            ParallelDatabase = true,
            ExtraSettings =
            {
                ["Push:Enabled"] = "true", ["Push:VapidPublicKey"] = _pub, ["Push:VapidPrivateKey"] = _priv, ["Push:Subject"] = "mailto:ops@hueco.example",
                ["Push:AllowLocalEndpoints"] = "true", ["Push:RunScheduler"] = "false", ["Push:TimeoutSeconds"] = "1",
            },
        };
    }

    public void Dispose() { _f.Dispose(); _push.Dispose(); _browser.Dispose(); }

    /// <summary>En användare som valt kl. 19:00 via API:t och har en enhet på <paramref name="path"/> i låtsastjänsten.</summary>
    private async Task<Guid> ArrangeAsync(string path)
    {
        _f.Clock.Now = new DateTimeOffset(2026, 11, 30, 17, 0, 0, TimeSpan.Zero);
        var u = await _f.RegisterVerifiedAsync();
        var r = await u.Http.PutAsJsonAsync("/api/v1/reminders", new { enabled = true, time = "19:00" });
        r.EnsureSuccessStatusCode();
        _f.Init(db => db.PushSubscriptions.Add(new PushSubscription
        {
            Id = Guid.NewGuid(), UserId = u.Id, Kind = PushSubscription.WebPush, Endpoint = _push.BaseUrl + path,
            P256dh = _browser.P256dh, Auth = _browser.AuthB64, CreatedAt = _f.Clock.Now.UtcDateTime, LastSeenAt = _f.Clock.Now.UtcDateTime,
        }));
        _f.Clock.Now = new DateTimeOffset(2026, 11, 30, 18, 0, 0, TimeSpan.Zero);   // 19:00 lokalt
        return u.Id;
    }

    private ReminderDispatcher Dispatcher => _f.Services.GetRequiredService<ReminderDispatcher>();
    private int Subs() => _f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Count());

    [Fact]
    public async Task A_due_reminder_reaches_the_push_service_encrypted_and_signed()
    {
        await ArrangeAsync("/send/ok");
        Assert.True(Dispatcher.CanSend);
        var stats = await Dispatcher.RunOnceAsync(default);

        Assert.Equal(1, stats.Delivered);
        var hit = Assert.Single(_push.Hits);
        Assert.Equal("/send/ok", hit.Path);
        Assert.Equal("aes128gcm", hit.Headers["Content-Encoding"]);
        Assert.Equal("21600", hit.Headers["TTL"]);
        Assert.Equal("low", hit.Headers["Urgency"]);

        // VAPID: JWT för push-tjänstens ursprung, signerad av nyckeln som klienten fick som applicationServerKey.
        var auth = hit.Headers["Authorization"];
        Assert.StartsWith("vapid t=", auth);
        var parts = auth["vapid t=".Length..].Split(", k=");
        Assert.Equal(_pub, parts[1]);
        var jwt = parts[0].Split('.');
        var claims = JsonDocument.Parse(WebPushCrypto.FromBase64Url(jwt[1])).RootElement;
        Assert.Equal(_push.BaseUrl, claims.GetProperty("aud").GetString());
        Assert.Equal("mailto:ops@hueco.example", claims.GetProperty("sub").GetString());
        var pk = WebPushCrypto.FromBase64Url(_pub);
        using var verifier = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = pk[1..33], Y = pk[33..65] } });
        Assert.True(verifier.VerifyData(Encoding.ASCII.GetBytes($"{jwt[0]}.{jwt[1]}"), WebPushCrypto.FromBase64Url(jwt[2]), HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation));

        // Nyttolasten går att avkryptera med enhetens nyckel och är en svensk, kort notis.
        var json = JsonDocument.Parse(_browser.Decrypt(hit.Body)).RootElement;
        Assert.Equal("Hueco", json.GetProperty("title").GetString());
        Assert.Equal("/", json.GetProperty("url").GetString());
        Assert.Contains("spanska", json.GetProperty("body").GetString(), StringComparison.OrdinalIgnoreCase);

        await Dispatcher.RunOnceAsync(default);   // en gång per dag
        Assert.Single(_push.Hits);
    }

    [Fact]
    public async Task A_410_from_the_push_service_removes_the_subscription()
    {
        await ArrangeAsync("/send/gone");
        _push.Script["/send/gone"] = (410, null, TimeSpan.Zero, null);
        var stats = await Dispatcher.RunOnceAsync(default);
        Assert.Equal(1, stats.Removed);
        Assert.Equal(0, Subs());
        Assert.Equal(0, Dispatcher.PendingRetries);
    }

    [Fact]
    public async Task A_404_removes_it_too()
    {
        await ArrangeAsync("/send/missing");
        _push.Script["/send/missing"] = (404, null, TimeSpan.Zero, null);
        await Dispatcher.RunOnceAsync(default);
        Assert.Equal(0, Subs());
    }

    [Fact]
    public async Task A_429_with_Retry_After_keeps_the_subscription_and_succeeds_on_the_later_retry()
    {
        var uid = await ArrangeAsync("/send/busy");
        _push.Script["/send/busy"] = (429, 120, TimeSpan.Zero, null);
        await Dispatcher.RunOnceAsync(default);
        Assert.Equal(1, Dispatcher.PendingRetries);
        Assert.Equal(1, Subs());
        Assert.Equal(new DateOnly(2026, 11, 30), _f.Query(db => db.ReminderPreferences.IgnoreQueryFilters().Single(p => p.UserId == uid).LastSentOn));

        _push.Script["/send/busy"] = (201, null, TimeSpan.Zero, null);
        _f.Clock.Advance(TimeSpan.FromSeconds(100));
        await Dispatcher.RunOnceAsync(default);
        Assert.Equal(1, _push.HitsTo("/send/busy"));   // Retry-After (2 min) har inte gått
        _f.Clock.Advance(TimeSpan.FromSeconds(30));
        await Dispatcher.RunOnceAsync(default);
        Assert.Equal(2, _push.HitsTo("/send/busy"));
        Assert.Equal(0, Dispatcher.PendingRetries);
        Assert.Equal(0, _f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single().FailureCount));
    }

    [Fact]
    public async Task A_server_error_is_retried_and_a_hanging_service_hits_the_timeout_without_blocking_forever()
    {
        await ArrangeAsync("/send/slow");
        _push.Script["/send/slow"] = (201, null, TimeSpan.FromSeconds(5), null);   // Push:TimeoutSeconds = 1
        var started = DateTime.UtcNow;
        var stats = await Dispatcher.RunOnceAsync(default);
        Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(4), "tidsgränsen ska slå till långt före svaret");
        Assert.Equal(1, stats.Transient);
        Assert.Equal(1, Dispatcher.PendingRetries);
        Assert.Equal(1, Subs());
    }

    [Fact]
    public async Task Redirects_are_not_followed_and_count_as_a_failed_subscription()
    {
        await ArrangeAsync("/send/redirect");
        _push.Script["/send/redirect"] = (302, null, TimeSpan.Zero, "/send/elsewhere");
        var stats = await Dispatcher.RunOnceAsync(default);
        Assert.Equal(1, stats.Rejected);
        Assert.Equal(0, _push.HitsTo("/send/elsewhere"));
        Assert.Equal(1, _f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single().FailureCount));
    }

    [Fact]
    public async Task A_subscription_with_broken_keys_is_rejected_without_calling_the_push_service()
    {
        await ArrangeAsync("/send/ok");
        _f.Init(db => db.PushSubscriptions.IgnoreQueryFilters().Single().P256dh = "inte-en-nyckel");
        var stats = await Dispatcher.RunOnceAsync(default);
        Assert.Equal(1, stats.Rejected);
        Assert.Empty(_push.Hits);
    }

    [Fact]
    public async Task The_API_exposes_the_public_key_the_sender_signs_with_so_subscriptions_match_the_VAPID_identity()
    {
        var u = await _f.RegisterAsync();
        var r = await u.Http.GetFromJsonAsync<JsonElement>("/api/v1/reminders");
        Assert.True(r.GetProperty("pushAvailable").GetBoolean());
        Assert.Equal(_pub, r.GetProperty("vapidPublicKey").GetString());
        Assert.False(r.TryGetProperty("vapidPrivateKey", out _));
        Assert.DoesNotContain(_priv, await u.Http.GetStringAsync("/api/v1/reminders"));
    }
}

/// <summary>Uppstarten: påslaget utan nycklar i Production vägras med ett tydligt fel, och genererade nycklar duger.</summary>
public class PushStartupTests
{
    [Fact]
    public void Production_refuses_to_start_with_push_enabled_but_no_keys()
    {
        using var f = new ApiFactory { Environment = "Production", ExtraSettings = { ["Push:Enabled"] = "true", ["Email:Provider"] = "smtp", ["Email:SmtpHost"] = "smtp.example.test" } };
        var ex = Assert.ThrowsAny<Exception>(() => f.CreateClient());
        var root = ex; while (root.InnerException is not null) root = root.InnerException;
        Assert.Contains("Push__VapidPublicKey", root.Message);
        Assert.Contains("gen-vapid.sh", root.Message);
    }

    [Fact]
    public void Production_starts_with_push_enabled_and_real_keys_and_without_push_at_all()
    {
        var (pub, priv) = VapidSigner.Generate();
        using var on = new ApiFactory { Environment = "Production", ExtraSettings = { ["Push:Enabled"] = "true", ["Push:VapidPublicKey"] = pub, ["Push:VapidPrivateKey"] = priv, ["Push:Subject"] = "mailto:ops@hueco.example", ["Push:RunScheduler"] = "false", ["Email:Provider"] = "smtp", ["Email:SmtpHost"] = "smtp.example.test" } };
        on.CreateClient();
        Assert.True(on.Services.GetRequiredService<ReminderDispatcher>().CanSend);

        using var off = new ApiFactory { Environment = "Production", ExtraSettings = { ["Email:Provider"] = "smtp", ["Email:SmtpHost"] = "smtp.example.test" } };
        off.CreateClient();
        Assert.False(off.Services.GetRequiredService<ReminderDispatcher>().CanSend);
    }

    [Fact]
    public void Production_refuses_a_mismatched_key_pair_without_printing_the_keys()
    {
        var (pub, _) = VapidSigner.Generate();
        var (_, otherPriv) = VapidSigner.Generate();
        using var f = new ApiFactory { Environment = "Production", ExtraSettings = { ["Push:Enabled"] = "true", ["Push:VapidPublicKey"] = pub, ["Push:VapidPrivateKey"] = otherPriv, ["Push:Subject"] = "mailto:ops@hueco.example", ["Email:Provider"] = "smtp", ["Email:SmtpHost"] = "smtp.example.test" } };
        var ex = Assert.ThrowsAny<Exception>(() => f.CreateClient());
        var root = ex; while (root.InnerException is not null) root = root.InnerException;
        Assert.Contains("hör inte ihop", root.Message);
        Assert.DoesNotContain(otherPriv, root.Message);
    }

    [Fact]
    public async Task The_key_generator_script_produces_a_pair_the_server_accepts_and_signs_with()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "scripts", "gen-vapid.sh"))) dir = dir.Parent;
        if (dir is null || !File.Exists("/usr/bin/openssl") && !File.Exists("/bin/openssl") && !File.Exists("/usr/local/bin/openssl")) return;   // ingen openssl: hoppa över

        async Task<(int Code, string Out)> Run(params string[] args)
        {
            var psi = new System.Diagnostics.ProcessStartInfo("bash") { RedirectStandardOutput = true, RedirectStandardError = true };
            psi.ArgumentList.Add(Path.Combine(dir.FullName, "scripts", "gen-vapid.sh"));
            foreach (var a in args) psi.ArgumentList.Add(a);
            using var p = System.Diagnostics.Process.Start(psi)!;
            var o = await p.StandardOutput.ReadToEndAsync();
            await p.WaitForExitAsync();
            return (p.ExitCode, o);
        }

        var (code, output) = await Run("mailto:ops@hueco.example");
        Assert.Equal(0, code);
        var env = output.Split('\n').Where(l => l.Contains('=') && !l.StartsWith('#')).ToDictionary(l => l[..l.IndexOf('=')], l => l[(l.IndexOf('=') + 1)..]);
        Assert.Equal("true", env["PUSH_ENABLED"]);
        var opts = new Cloze.Api.Services.PushOptions { Enabled = true, VapidPublicKey = env["PUSH_VAPID_PUBLIC_KEY"], VapidPrivateKey = env["PUSH_VAPID_PRIVATE_KEY"], Subject = env["PUSH_SUBJECT"] };
        Assert.Null(PushPolicy.Check(opts, development: false));
        var header = new VapidSigner(opts.VapidPublicKey, opts.VapidPrivateKey, opts.Subject).AuthorizationHeader(new Uri("https://fcm.googleapis.com/fcm/send/x"), DateTimeOffset.UtcNow);
        Assert.StartsWith("vapid t=", header);

        Assert.NotEqual(0, (await Run()).Code);              // subject saknas
        Assert.NotEqual(0, (await Run("inte-en-adress")).Code);
    }
}
