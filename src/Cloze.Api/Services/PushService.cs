using System.Globalization;
using Cloze.Api.Auth;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Services;

/// <summary>Inställningar för push (ADR 0013). Avstängt som standard. Se <see cref="Push.PushPolicy"/> för kraven vid uppstart.</summary>
public class PushOptions
{
    public const string Section = "Push";

    /// <summary>Slår på prenumerationer och påminnelser. Av = klienten döljer valet.</summary>
    public bool Enabled { get; set; }
    /// <summary>Publik VAPID-nyckel (base64url, okomprimerad P-256-punkt). Klienten behöver den för att prenumerera.</summary>
    public string VapidPublicKey { get; set; } = "";
    /// <summary>Privat VAPID-nyckel (base64url, 32 byte). Används bara av utskicket; lämnas aldrig ut av API:t.</summary>
    public string VapidPrivateKey { get; set; } = "";
    /// <summary>VAPID-subject (mailto: eller https-adress) som push-tjänsterna kan kontakta.</summary>
    public string Subject { get; set; } = "";
    /// <summary>Högst så här många push-anrop samtidigt.</summary>
    public int MaxConcurrency { get; set; } = 8;
    /// <summary>Tidsgräns för ett anrop till push-tjänsten (sekunder).</summary>
    public int TimeoutSeconds { get; set; } = 10;
    /// <summary>Bara för tester: tillåt http och privata adresser som push-adress (en lokal låtsasserver). Nekas i Production.</summary>
    public bool AllowLocalEndpoints { get; set; }
    /// <summary>Kör schemaläggaren (en vaktpost per minut). Tester stänger av den och anropar utskicket själva.</summary>
    public bool RunScheduler { get; set; } = true;
}

/// <summary>Push-prenumerationer och användarens val av daglig påminnelse. Utskicket sköts av <see cref="Push.ReminderDispatcher"/> (ADR 0013).</summary>
public class PushService(ClozeDb db, ICurrentUser currentUser, TimeProvider clock, IOptions<PushOptions> options)
{
    public const int MaxDevicesPerUser = 10;
    public const int MaxEndpointLength = 2000;
    public const int MaxPausedDays = 365;
    public static readonly string[] Kinds = [PushSubscription.WebPush, PushSubscription.Apns, PushSubscription.Fcm];

    public abstract record Outcome
    {
        public sealed record Ok : Outcome;
        public sealed record Invalid(string Error) : Outcome;
        public sealed record Unavailable : Outcome;
    }

    public bool Available => options.Value.Enabled && !string.IsNullOrWhiteSpace(options.Value.VapidPublicKey);

    // ---------- prenumerationer ----------

    /// <summary>Skapar eller förnyar en enhets prenumeration. Samma endpoint på en annan användare flyttas hit (delad enhet, ny inloggning).</summary>
    public async Task<Outcome> SubscribeAsync(string? kind, string? endpoint, string? p256dh, string? auth, string? userAgent, CancellationToken ct)
    {
        if (!Available) return new Outcome.Unavailable();
        kind = string.IsNullOrWhiteSpace(kind) ? PushSubscription.WebPush : kind.Trim().ToLowerInvariant();
        if (!Kinds.Contains(kind)) return new Outcome.Invalid("kind måste vara webpush, apns eller fcm.");
        endpoint = endpoint?.Trim();
        if (string.IsNullOrEmpty(endpoint) || endpoint.Length > MaxEndpointLength) return new Outcome.Invalid("endpoint saknas eller är för lång.");
        if (kind == PushSubscription.WebPush)
        {
            // Webbpush-adressen är push-tjänstens: alltid https. Nycklarna krävs för att kunna kryptera meddelandet.
            if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps) return new Outcome.Invalid("endpoint måste vara en https-adress.");
            if (string.IsNullOrWhiteSpace(p256dh) || p256dh.Length > 200 || string.IsNullOrWhiteSpace(auth) || auth.Length > 100)
                return new Outcome.Invalid("p256dh och auth krävs för webbpush.");
        }
        else { p256dh = null; auth = null; }   // apns/fcm: endpoint är enhetens token

        var userId = currentUser.Required();
        var now = clock.GetUtcNow().UtcDateTime;
        var ua = string.IsNullOrWhiteSpace(userAgent) ? null : userAgent.Length > 200 ? userAgent[..200] : userAgent;

        // Endpointen är unik över alla användare, så sökningen ignorerar användarfiltret.
        var sub = await db.PushSubscriptions.IgnoreQueryFilters().FirstOrDefaultAsync(s => s.Endpoint == endpoint, ct);
        if (sub is null)
        {
            // Högst MaxDevicesPerUser: den som inte setts på längst tid får lämna plats.
            var mine = await db.PushSubscriptions.OrderBy(s => s.LastSeenAt).ToListAsync(ct);
            if (mine.Count >= MaxDevicesPerUser) db.PushSubscriptions.RemoveRange(mine.Take(mine.Count - MaxDevicesPerUser + 1));
            db.PushSubscriptions.Add(new PushSubscription
            {
                Id = Guid.NewGuid(), UserId = userId, Kind = kind, Endpoint = endpoint, P256dh = p256dh, Auth = auth, UserAgent = ua, CreatedAt = now, LastSeenAt = now,
            });
        }
        else
        {
            sub.UserId = userId; sub.Kind = kind; sub.P256dh = p256dh; sub.Auth = auth; sub.UserAgent = ua; sub.LastSeenAt = now; sub.FailureCount = 0;
        }
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); }   // samtidigt dubbeltryck med samma endpoint: den andra vann
        return new Outcome.Ok();
    }

    /// <summary>Tar bort användarens prenumeration för en endpoint. Okänd endpoint är inget fel (avanmälan ska alltid lyckas).</summary>
    public async Task UnsubscribeAsync(string? endpoint, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(endpoint)) return;
        await db.PushSubscriptions.Where(s => s.Endpoint == endpoint).ExecuteDeleteAsync(ct);   // användarfiltret begränsar till egna
    }

    // ---------- påminnelse ----------

    public async Task<ReminderDto> GetReminderAsync(CancellationToken ct)
    {
        var pref = await db.ReminderPreferences.FirstOrDefaultAsync(ct);
        var zone = (await db.Settings.Select(s => s.TimeZone).FirstOrDefaultAsync(ct)) ?? "Europe/Stockholm";
        var devices = await db.PushSubscriptions.CountAsync(ct);
        return ToDto(pref, zone, devices);
    }

    private ReminderDto ToDto(ReminderPreference? p, string zone, int devices) => new(
        p?.Enabled ?? false,
        Format(p?.LocalMinute ?? ReminderPreference.DefaultMinute),
        zone,
        p?.PausedUntil?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        Available,
        Available ? options.Value.VapidPublicKey : null,
        devices);

    public static string Format(int minute) => $"{minute / 60:00}:{minute % 60:00}";

    public static bool TryParseTime(string? s, out int minute)
    {
        minute = 0;
        if (string.IsNullOrEmpty(s) || s.Length != 5 || s[2] != ':') return false;
        if (!int.TryParse(s.AsSpan(0, 2), NumberStyles.None, CultureInfo.InvariantCulture, out var h) || h > 23) return false;
        if (!int.TryParse(s.AsSpan(3, 2), NumberStyles.None, CultureInfo.InvariantCulture, out var m) || m > 59) return false;
        minute = h * 60 + m;
        return true;
    }

    public async Task<(Outcome Outcome, ReminderDto? Dto)> SetReminderAsync(bool enabled, string? time, string? pausedUntil, CancellationToken ct)
    {
        if (!Available) return (new Outcome.Unavailable(), null);
        if (!TryParseTime(time, out var minute)) return (new Outcome.Invalid("time måste anges som HH:mm."), null);
        var now = clock.GetUtcNow().UtcDateTime;
        var zone = (await db.Settings.Select(s => s.TimeZone).FirstOrDefaultAsync(ct)) ?? "Europe/Stockholm";
        var today = DayWindow.For(zone, now).Today;

        DateOnly? paused = null;
        if (!string.IsNullOrEmpty(pausedUntil))
        {
            if (!DateOnly.TryParseExact(pausedUntil, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)) return (new Outcome.Invalid("pausedUntil måste vara ÅÅÅÅ-MM-DD."), null);
            if (d > today.AddDays(MaxPausedDays)) return (new Outcome.Invalid($"pausedUntil får vara högst {MaxPausedDays} dagar framåt."), null);
            if (d >= today) paused = d;   // ett passerat datum betyder ingen paus
        }

        var pref = await db.ReminderPreferences.FirstOrDefaultAsync(ct);
        if (pref is null)
        {
            pref = new ReminderPreference { UserId = currentUser.Required() };
            db.ReminderPreferences.Add(pref);
        }
        pref.Enabled = enabled; pref.LocalMinute = minute; pref.PausedUntil = paused; pref.UpdatedAt = now;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            // Samtidig första sparning: raden finns nu, uppdatera den.
            db.ChangeTracker.Clear();
            pref = await db.ReminderPreferences.FirstAsync(ct);
            pref.Enabled = enabled; pref.LocalMinute = minute; pref.PausedUntil = paused; pref.UpdatedAt = now;
            await db.SaveChangesAsync(ct);
        }
        return (new Outcome.Ok(), ToDto(pref, zone, await db.PushSubscriptions.CountAsync(ct)));
    }
}
