namespace Cloze.Api;

public class SecurityOptions
{
    public const string Section = "Security";

    /// <summary>
    /// Lita på X-Forwarded-For/-Proto från en reverse proxy (Traefik, nginx, Azure Container Apps). Slå ENDAST på när API:t bara
    /// nås via en sådan proxy, annars kan vem som helst förfalska sin IP-adress och kringgå hastighetsgränsen.
    /// </summary>
    public bool TrustForwardedHeaders { get; set; }

    /// <summary>
    /// Högst så många skrivande anrop per minut och inloggad användare (/reviews, /cards/*/note|hide|report|known, ångra). Generös:
    /// offlinekön kan skicka många svar i följd. Klienten väntar på Retry-After vid 429 och kastar inte bort något.
    /// </summary>
    public int UserRateLimitPerMinute { get; set; } = 120;

    /// <summary>Högst så många ordslagningar (GET /lookup) per minut och användare.</summary>
    public int LookupRateLimitPerMinute { get; set; } = 60;

    /// <summary>
    /// Högst så många läsande anrop per minut och inloggad användare (/session, /stats*, /me/words, /me/achievements, /collections).
    /// Mycket generös: en skärmöppning gör bara en handfull läsningar, så bara en skript-loop når taket. 0 = av.
    /// </summary>
    public int ReadRateLimitPerMinute { get; set; } = 240;

    /// <summary>Högst så många feedbackmeddelanden (POST /feedback) per timme och användare.</summary>
    public int FeedbackRateLimitPerHour { get; set; } = 10;

    /// <summary>Högst så många dataexporter (GET /me/export) per minut och användare.</summary>
    public int ExportRateLimitPerMinute { get; set; } = 1;

    /// <summary>Högst så många rader i en Anki-export (GET /me/export/anki). Fler ger 422: välj ett snävare omfång.</summary>
    public int AnkiExportMaxRows { get; set; } = 20_000;

    /// <summary>Extra källor för <c>connect-src</c> i CSP, till exempel en annan API-adress. Standard: bara samma ursprung.</summary>
    public string[] ConnectSources { get; set; } = [];

    /// <summary>Källor för ljud (<c>media-src</c>), till exempel en CDN för förgenererat ljud.</summary>
    public string[] MediaSources { get; set; } = [];
}

/// <summary>Namn på hastighetsgränserna (utöver "auth", som gäller /auth/* per IP).</summary>
public static class Policies
{
    public const string UserWrites = "user-writes";
    public const string Export = "export";
    public const string Feedback = "feedback";
    public const string Lookup = "lookup";
    public const string UserReads = "user-reads";
}

/// <summary>Säkerhetsrubriker på alla svar, och en strikt Content-Security-Policy på HTML-sidor (PWA:n).</summary>
public sealed class SecurityHeadersMiddleware(RequestDelegate next, Microsoft.Extensions.Options.IOptions<SecurityOptions> options)
{
    public async Task InvokeAsync(HttpContext ctx)
    {
        var o = options.Value;
        ctx.Response.OnStarting(() =>
        {
            var h = ctx.Response.Headers;
            h["X-Content-Type-Options"] = "nosniff";
            h["Referrer-Policy"] = "no-referrer";
            h["X-Frame-Options"] = "DENY";
            h["Permissions-Policy"] = "camera=(), geolocation=(), payment=(), usb=()";
            h["Cross-Origin-Opener-Policy"] = "same-origin";

            // Inloggningssvar och personuppgifter ska aldrig cachas av webbläsare eller mellanlager.
            if (ctx.Request.Path.StartsWithSegments("/api"))
                h["Cache-Control"] = "no-store";

            if (ctx.Response.ContentType?.StartsWith("text/html", StringComparison.OrdinalIgnoreCase) == true)
                h["Content-Security-Policy"] = Csp(o);
            return Task.CompletedTask;
        });
        await next(ctx);
    }

    public static string Csp(SecurityOptions o)
    {
        var connect = string.Join(' ', new[] { "'self'" }.Concat(o.ConnectSources));
        // data: behövs för den tysta ljudfilen som låser upp ljud på iOS vid första trycket (web/src/platform/audioGate.ts). Medier kan inte köra kod.
        var media = string.Join(' ', new[] { "'self'", "data:" }.Concat(o.MediaSources));
        return string.Join("; ",
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self' 'unsafe-inline'",     // React skriver style-attribut
            "img-src 'self' data:",
            "font-src 'self' data:",
            $"connect-src {connect}",
            $"media-src {media}",
            "worker-src 'self'",
            "manifest-src 'self'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'");
    }
}

/// <summary>
/// Text med ett NUL-tecken (<c>\0</c>) i en fråga, en rutt eller en JSON-kropp kan Postgres inte lagra eller jämföra mot (22021). Utan det här blev det ett
/// anonymt 500 (och ett stackspår i loggen per anrop), och för en köad repetition i klienten ett 5xx som stoppar hela offline-kön. Nu ett vanligt 400.
/// </summary>
public sealed class InvalidTextMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext ctx)
    {
        try { await next(ctx); }
        catch (Exception ex) when (!ctx.Response.HasStarted && IsInvalidText(ex))
        {
            ctx.Response.Clear();
            await Results.Json(new ErrorDto("Texten innehåller ett tecken som inte går att hantera."), statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(ctx);
        }
    }

    private static bool IsInvalidText(Exception ex)
    {
        for (var e = ex; e is not null; e = e.InnerException)
            if (e is Npgsql.PostgresException { SqlState: "22021" }) return true;   // invalid byte sequence for encoding UTF8: 0x00
        return false;
    }
}

/// <summary>
/// Bakom en reverse proxy ser servern annars alla anrop komma från proxyns adress, och hastighetsgränsen mot /auth skulle då
/// gälla alla användare gemensamt. Med <see cref="SecurityOptions.TrustForwardedHeaders"/> används klientadressen och
/// protokollet som <b>närmaste proxy</b> lagt till (sista värdet i X-Forwarded-*). Läses vid varje anrop, så det går att
/// styra via konfiguration. Slå bara på när API:t uteslutande nås via en proxy du kontrollerar.
/// </summary>
public sealed class TrustedProxyMiddleware(RequestDelegate next, Microsoft.Extensions.Options.IOptions<SecurityOptions> options)
{
    public Task InvokeAsync(HttpContext ctx)
    {
        if (options.Value.TrustForwardedHeaders)
        {
            var xff = ctx.Request.Headers["X-Forwarded-For"].ToString();
            if (xff.Length > 0
                && System.Net.IPAddress.TryParse(xff.Split(',')[^1].Trim(), out var ip))
                ctx.Connection.RemoteIpAddress = ip;

            var proto = ctx.Request.Headers["X-Forwarded-Proto"].ToString().Split(',')[^1].Trim();
            if (proto is "http" or "https") ctx.Request.Scheme = proto;
        }
        return next(ctx);
    }
}
