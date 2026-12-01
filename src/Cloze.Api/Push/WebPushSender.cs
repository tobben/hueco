using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using Cloze.Api.Services;
using Cloze.Data;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Push;

public enum PushOutcome
{
    /// <summary>Push-tjänsten tog emot meddelandet (2xx).</summary>
    Delivered,
    /// <summary>404/410: prenumerationen finns inte längre. Ska tas bort.</summary>
    Gone,
    /// <summary>429, 5xx, tidsgräns eller nätfel: försök igen senare. Räknas inte som misslyckad prenumeration.</summary>
    Transient,
    /// <summary>Övriga fel (400, 401, 403, 413, trasiga nycklar): prenumerationen fungerar inte. Räknas upp mot gränsen.</summary>
    Rejected,
}

public readonly record struct PushResult(PushOutcome Outcome, TimeSpan? RetryAfter = null, int? Status = null);

/// <summary>Skickar ett färdigt meddelande till en prenumeration. En implementation per <see cref="PushSubscription.Kind"/> (ADR 0013: APNs och FCM kommer sedan).</summary>
public interface IPushSender
{
    /// <summary>Är avsändaren konfigurerad (nycklar giltiga) och därmed redo att skicka?</summary>
    bool Ready { get; }
    bool Supports(string kind);
    Task<PushResult> SendAsync(PushSubscription sub, byte[] payload, CancellationToken ct);
}

/// <summary>Webbpush (RFC 8030) med krypterad nyttolast (RFC 8291) och VAPID (RFC 8292).</summary>
public sealed class WebPushSender : IPushSender
{
    public const string ClientName = "webpush";
    /// <summary>En påminnelse som levereras nästa dag är fel: tjänsten kastar meddelandet efter sex timmar.</summary>
    public const int TtlSeconds = 6 * 60 * 60;

    private readonly IHttpClientFactory _http;
    private readonly TimeProvider _clock;
    private readonly PushOptions _opts;
    private readonly VapidSigner? _vapid;

    public WebPushSender(IHttpClientFactory http, IOptions<PushOptions> options, TimeProvider clock)
    {
        _http = http; _clock = clock; _opts = options.Value;
        if (_opts.Enabled && PushPolicy.Check(_opts, development: true) is null && !string.IsNullOrWhiteSpace(_opts.VapidPrivateKey) && !string.IsNullOrWhiteSpace(_opts.VapidPublicKey))
            _vapid = new VapidSigner(_opts.VapidPublicKey, _opts.VapidPrivateKey, _opts.Subject);
    }

    public bool Ready => _vapid is not null;
    public bool Supports(string kind) => kind == PushSubscription.WebPush;

    public async Task<PushResult> SendAsync(PushSubscription sub, byte[] payload, CancellationToken ct)
    {
        if (_vapid is null) return new PushResult(PushOutcome.Rejected);
        Uri endpoint;
        byte[] body;
        try
        {
            if (!Uri.TryCreate(sub.Endpoint, UriKind.Absolute, out var u) || (u.Scheme != Uri.UriSchemeHttps && !(_opts.AllowLocalEndpoints && u.Scheme == Uri.UriSchemeHttp)))
                return new PushResult(PushOutcome.Rejected);
            endpoint = u;
            body = WebPushCrypto.Encrypt(payload, WebPushCrypto.FromBase64Url(sub.P256dh ?? ""), WebPushCrypto.FromBase64Url(sub.Auth ?? ""));
        }
        catch (Exception ex) when (ex is FormatException or ArgumentException or System.Security.Cryptography.CryptographicException)
        {
            return new PushResult(PushOutcome.Rejected);   // trasiga nycklar i prenumerationen: den går aldrig att skicka till
        }

        using var req = new HttpRequestMessage(HttpMethod.Post, endpoint) { Content = new ByteArrayContent(body) };
        req.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        req.Content.Headers.ContentEncoding.Add("aes128gcm");
        req.Headers.TryAddWithoutValidation("Authorization", _vapid.AuthorizationHeader(endpoint, _clock.GetUtcNow()));
        req.Headers.TryAddWithoutValidation("TTL", TtlSeconds.ToString());
        req.Headers.TryAddWithoutValidation("Urgency", "low");      // ingen väckning av en enhet som sparar batteri
        req.Headers.TryAddWithoutValidation("Topic", "hueco-daily"); // en ny påminnelse ersätter en som väntar på en sovande enhet

        try
        {
            using var client = _http.CreateClient(ClientName);   // tidsgränsen sätts på klienten (Push:TimeoutSeconds)
            using var resp = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            return Classify(resp.StatusCode, resp.Headers.RetryAfter, _clock.GetUtcNow());
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (OperationCanceledException) { return new PushResult(PushOutcome.Transient); }   // tidsgränsen
        catch (HttpRequestException ex) when (ex.GetBaseException() is PushEndpointBlockedException) { return new PushResult(PushOutcome.Rejected); }
        catch (HttpRequestException) { return new PushResult(PushOutcome.Transient); }
    }

    public static PushResult Classify(HttpStatusCode status, RetryConditionHeaderValue? retryAfter, DateTimeOffset now)
    {
        var code = (int)status;
        if (code is >= 200 and < 300) return new PushResult(PushOutcome.Delivered, null, code);
        if (code is 404 or 410) return new PushResult(PushOutcome.Gone, null, code);
        if (code == 429 || code >= 500) return new PushResult(PushOutcome.Transient, ParseRetryAfter(retryAfter, now), code);
        return new PushResult(PushOutcome.Rejected, null, code);
    }

    private static TimeSpan? ParseRetryAfter(RetryConditionHeaderValue? h, DateTimeOffset now)
    {
        if (h is null) return null;
        var d = h.Delta ?? (h.Date is { } at ? at - now : null);
        return d is { } t && t > TimeSpan.Zero ? t : null;
    }

    // ---------- skydd mot att servern används för anrop mot interna adresser ----------

    /// <summary>Handler för push-klienten: inga omdirigeringar och (utom för tester) bara publika adresser, kontrollerat vid själva anslutningen så att DNS-trick inte hjälper.</summary>
    public static SocketsHttpHandler CreateHandler(PushOptions o)
    {
        var h = new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false, UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(Math.Max(1, o.TimeoutSeconds)) };
        if (!o.AllowLocalEndpoints)
        {
            h.ConnectCallback = async (ctx, ct) =>
            {
                var all = await Dns.GetHostAddressesAsync(ctx.DnsEndPoint.Host, ct);
                var ok = all.Where(IsPublic).ToArray();
                if (ok.Length == 0) throw new PushEndpointBlockedException();
                var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                try
                {
                    await socket.ConnectAsync(ok, ctx.DnsEndPoint.Port, ct);
                    return new NetworkStream(socket, ownsSocket: true);
                }
                catch { socket.Dispose(); throw; }
            };
        }
        return h;
    }

    /// <summary>
    /// Är adressen en vanlig publik adress? Loopback, privata nät, länklokala, delad CGNAT-adress, dokumentationsnät, multicast och oangivna nekas.
    /// IPv6-adresser som bär en IPv4-adress (IPv4-mappade, IPv4-kompatibla, NAT64, 6to4 och Teredo) bedöms efter den inbäddade adressen eller nekas,
    /// så att <c>64:ff9b::a9fe:a9fe</c> inte tar sig förbi nekandet av 169.254.169.254 på ett nät med NAT64.
    /// </summary>
    public static bool IsPublic(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip) || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any) || ip.Equals(IPAddress.None)) return false;
        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            var b = ip.GetAddressBytes();
            return !(b[0] == 0 || b[0] == 10 || b[0] >= 224 || (b[0] == 100 && b[1] is >= 64 and <= 127) || (b[0] == 169 && b[1] == 254) ||
                     (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168) || (b[0] == 192 && b[1] == 0 && b[2] is 0 or 2) || (b[0] == 192 && b[1] == 88 && b[2] == 99) ||
                     (b[0] == 198 && b[1] is 18 or 19) || (b[0] == 198 && b[1] == 51 && b[2] == 100) || (b[0] == 203 && b[1] == 0 && b[2] == 113));
        }
        if (ip.AddressFamily == AddressFamily.InterNetworkV6)
        {
            var b = ip.GetAddressBytes();
            if (ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.IsIPv6Multicast || (b[0] & 0xFE) == 0xFC) return false;   // fe80::/10, fec0::/10, ff00::/8, fc00::/7 (privata)
            if (b[..12].All(x => x == 0)) return false;                                                               // ::/96, IPv4-kompatibla (::127.0.0.1)
            if (b[0] == 0x00 && b[1] == 0x64 && b[2] == 0xFF && b[3] == 0x9B)                                          // 64:ff9b::/96 (NAT64) och 64:ff9b:1::/48 (lokalt bruk)
                return b[4] == 0 && b[5] == 0 && b[6] == 0 && b[7] == 0 && b[8] == 0 && b[9] == 0 && b[10] == 0 && b[11] == 0 && IsPublic(new IPAddress(b[12..]));
            if (b[0] == 0x20 && b[1] == 0x02) return IsPublic(new IPAddress(b[2..6]));                                // 2002::/16 (6to4): den inbäddade IPv4-adressen avgör
            if (b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x00 && b[3] == 0x00) return false;                           // 2001::/32 (Teredo)
            if (b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x0D && b[3] == 0xB8) return false;                           // 2001:db8::/32 (dokumentation)
            if (b[0] == 0x01 && b[1] == 0x00 && b[2..8].All(x => x == 0)) return false;                               // 100::/64 (slängs)
            return true;
        }
        return false;
    }
}

public sealed class PushEndpointBlockedException() : Exception("Push-adressen pekar på ett privat eller internt nät.");
