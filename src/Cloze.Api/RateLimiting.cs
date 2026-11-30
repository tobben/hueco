using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using Cloze.Api.Auth;
using Microsoft.Extensions.Options;

namespace Cloze.Api;

public static class RateLimitKeys
{
    /// <summary>
    /// Nyckel för hastighetsgränsen per klient. IPv6-adresser räknas per /64 (en abonnent får normalt hela prefixet, så annars har en angripare
    /// miljarder adresser att växla mellan), och IPv4-mappade IPv6-adresser räknas som sin IPv4-adress.
    /// </summary>
    public static string Ip(IPAddress? ip)
    {
        if (ip is null) return "ingen";
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (ip.AddressFamily != AddressFamily.InterNetworkV6) return ip.ToString();
        var bytes = ip.GetAddressBytes();
        Array.Clear(bytes, 8, 8);
        return new IPAddress(bytes).ToString();
    }

    /// <summary>Gemener, utan omgivande blanksteg och högst 254 tecken. Så att "A@x.se" och " a@X.se " delar budget.</summary>
    public static string Email(string? email)
    {
        var e = (email ?? "").Trim().ToLowerInvariant();
        return e.Length > 254 ? e[..254] : e;
    }
}

/// <summary>
/// Hastighetsgräns per e-postadress, utöver IP-gränsen: en angripare med många adresser (eller ett helt IPv6-prefix) kan annars
/// gissa lösenord mot ett konto obegränsat, och översvämma någons inkorg med återställningsmejl. Fast fönster i minnet (en instans).
/// Varje <c>scope</c> (login, forgot-password) har egen budget. Räknar alla försök, även lyckade, så att svaret inte avslöjar något.
/// Minnet begränsas av IP-gränsen framför och av att utgångna fönster rensas.
/// </summary>
public sealed class EmailThrottle(IOptions<AuthOptions> options, TimeProvider clock)
{
    private sealed class Window { public DateTime Start; public int Count; }
    private readonly ConcurrentDictionary<string, Window> _windows = new();
    private DateTime _lastSweep = DateTime.MinValue;

    public bool TryAcquire(string scope, string? email, out TimeSpan retryAfter)
    {
        var o = options.Value;
        var limit = Math.Max(1, o.RateLimitPerEmail);
        var length = TimeSpan.FromMinutes(Math.Max(1, o.RateLimitEmailWindowMinutes));
        var now = clock.GetUtcNow().UtcDateTime;
        Sweep(now, length);

        var w = _windows.GetOrAdd(scope + ":" + RateLimitKeys.Email(email), _ => new Window { Start = now });
        lock (w)
        {
            if (now - w.Start >= length || now < w.Start) { w.Start = now; w.Count = 0; }
            if (w.Count >= limit)
            {
                retryAfter = w.Start + length - now;
                return false;
            }
            w.Count++;
            retryAfter = TimeSpan.Zero;
            return true;
        }
    }

    private void Sweep(DateTime now, TimeSpan length)
    {
        if (_windows.Count < 1000 || now - _lastSweep < TimeSpan.FromMinutes(1)) return;
        _lastSweep = now;
        foreach (var (key, w) in _windows)
            lock (w)
                if (now - w.Start >= length) _windows.TryRemove(key, out _);
    }
}
