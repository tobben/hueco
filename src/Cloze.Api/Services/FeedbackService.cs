using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Cloze.Api.Auth;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// "Ge feedback": användaren skriver en rad till administratören, administratören läser och markerar som hanterad. Texten är fritext och
/// skickas aldrig vidare till någon tredje part. Det som följer med är skärmen (rutten utan söksträng), appversionen och enhetens
/// webbläsarfamilj (ur User-Agent, till exempel "iOS Safari"): inget fingeravtryck, ingen IP-adress.
/// </summary>
public partial class FeedbackService(ClozeDb db, ICurrentUser currentUser, TimeProvider clock)
{
    public const int MaxPageSize = 50;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    public abstract record Outcome
    {
        public sealed record Ok : Outcome;
        public sealed record Invalid(string Error, string Code) : Outcome;
    }

    [GeneratedRegex(@"<\s*/?\s*[a-zA-Z!?]")]
    private static partial Regex HtmlTag();
    [GeneratedRegex(@"^/[A-Za-z0-9/_\-.:]{0,119}$")]
    private static partial Regex SafeRoute();
    [GeneratedRegex(@"^[A-Za-z0-9._\-]{1,40}$")]
    private static partial Regex SafeBuild();

    private static bool HasControlChars(string s) => s.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t'));

    public async Task<Outcome> SubmitAsync(FeedbackRequest r, string? userAgent, CancellationToken ct)
    {
        if (r.Kind is null || !Feedback.Kinds.Contains(r.Kind))
            return new Outcome.Invalid($"kind måste vara någon av: {string.Join(", ", Feedback.Kinds)}.", "invalid_kind");
        var message = (r.Message ?? "").Trim();
        if (message.Length == 0) return new Outcome.Invalid("Skriv något först.", "empty");
        if (message.Length > Feedback.MaxMessageLength) return new Outcome.Invalid($"Meddelandet får vara högst {Feedback.MaxMessageLength} tecken.", "too_long");
        if (HasControlChars(message)) return new Outcome.Invalid("Texten innehåller ett tecken som inte går att hantera.", "invalid_text");
        if (HtmlTag().IsMatch(message)) return new Outcome.Invalid("Skriv vanlig text, utan HTML-taggar.", "no_html");

        // Sammanhanget byggs av servern ur rensade delar: klienten kan inte lägga in egen JSON eller godtycklig text.
        var route = r.Route is { } rt && SafeRoute().IsMatch(PathOnly(rt)) ? PathOnly(rt) : null;
        var build = r.Build is { } b && SafeBuild().IsMatch(b) ? b : null;
        var word = r.Word?.Trim();
        if (word is { Length: 0 } or { Length: > 60 } || word is not null && (HasControlChars(word) || HtmlTag().IsMatch(word))) word = null;
        long? clozeId = r.ClozeId is { } cid && await db.Clozes.AsNoTracking().AnyAsync(c => c.Id == cid, ct) ? cid : null;

        var ctx = new FeedbackContextDto(route, build, DeviceFamily(userAgent), clozeId, word);
        db.Feedbacks.Add(new Feedback
        {
            UserId = currentUser.Required(),
            CreatedAt = clock.GetUtcNow().UtcDateTime,
            Kind = r.Kind,
            Message = message,
            Context = JsonSerializer.Serialize(ctx, Json),
        });
        await db.SaveChangesAsync(ct);
        return new Outcome.Ok();
    }

    private static string PathOnly(string route)
    {
        var cut = route.IndexOfAny(['?', '#']);
        return cut >= 0 ? route[..cut] : route;
    }

    /// <summary>Grov familj ur User-Agent: operativsystem och webbläsare, till exempel "iOS Safari". Aldrig versioner eller hela strängen.</summary>
    public static string DeviceFamily(string? ua)
    {
        ua ??= "";
        var os = ua.Contains("iPhone") || ua.Contains("iPad") || ua.Contains("iPod") ? "iOS"
            : ua.Contains("Android") ? "Android"
            : ua.Contains("Windows") ? "Windows"
            : ua.Contains("Macintosh") || ua.Contains("Mac OS X") ? "macOS"
            : ua.Contains("Linux") || ua.Contains("X11") ? "Linux" : "okänd enhet";
        var browser = ua.Contains("Edg/") || ua.Contains("EdgA/") || ua.Contains("EdgiOS/") ? "Edge"
            : ua.Contains("Firefox/") || ua.Contains("FxiOS/") ? "Firefox"
            : ua.Contains("Chrome/") || ua.Contains("CriOS/") ? "Chrome"
            : ua.Contains("Safari/") || ua.Contains("AppleWebKit") ? "Safari" : "okänd webbläsare";
        return $"{os} {browser}";
    }

    // ---------- administratör ----------

    public async Task<AdminFeedbackPageDto> ListAsync(string? kind, bool handled, int page, int pageSize, CancellationToken ct)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, MaxPageSize);
        var q = db.Feedbacks.AsNoTracking().Where(f => f.Handled == handled);
        if (kind is not null) q = q.Where(f => f.Kind == kind);
        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(f => f.CreatedAt).ThenByDescending(f => f.Id).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(f => new { f.Id, f.CreatedAt, f.Kind, f.Message, f.Context, f.Handled, f.HandledAt, From = db.Users.Where(u => u.Id == f.UserId).Select(u => u.DisplayName).FirstOrDefault() })
            .ToListAsync(ct);
        var unhandled = await db.Feedbacks.CountAsync(f => !f.Handled, ct);
        var items = rows.Select(r => new AdminFeedbackDto(r.Id, r.CreatedAt, r.Kind, r.Message, ParseContext(r.Context), r.From, r.Handled, r.HandledAt)).ToList();
        return new AdminFeedbackPageDto(items, total, page, pageSize, unhandled);
    }

    private static FeedbackContextDto ParseContext(string? json)
    {
        var none = new FeedbackContextDto(null, null, null, null, null);
        try { return json is null ? none : JsonSerializer.Deserialize<FeedbackContextDto>(json, Json) ?? none; }
        catch (JsonException) { return none; }
    }

    public async Task<bool> MarkHandledAsync(long id, CancellationToken ct)
    {
        var f = await db.Feedbacks.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (f is null) return false;
        if (!f.Handled) { f.Handled = true; f.HandledAt = clock.GetUtcNow().UtcDateTime; await db.SaveChangesAsync(ct); }
        return true;
    }
}
