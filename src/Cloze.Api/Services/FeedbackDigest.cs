using Cloze.Api.Auth;
using Cloze.Api.Email;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Services;

/// <summary>
/// Valfri mejlnotis till administratören (<c>Email__AdminNotify</c>, av som standard): högst en sammanfattning per timme när ny feedback
/// kommit in. Mejlet har bara antal per sort och en länk till appen. Aldrig någons text, namn eller e-postadress, varken i ämnet eller i texten.
/// Tjänsten gör ingenting alls när adressen är tom.
/// </summary>
public sealed class FeedbackDigest(IServiceScopeFactory scopes, IEmailSender mail, IOptions<EmailOptions> email, IOptions<AuthOptions> auth, TimeProvider clock, ILogger<FeedbackDigest> log) : BackgroundService
{
    public static readonly TimeSpan MinGap = TimeSpan.FromHours(1);
    private static readonly TimeSpan Poll = TimeSpan.FromMinutes(5);
    private DateTime? _lastSent;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(email.Value.AdminNotify)) return;
        try
        {
            using var timer = new PeriodicTimer(Poll, clock);
            do
            {
                try { await RunOnceAsync(stoppingToken); }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception ex) { log.LogError("Feedbacksammanfattningen misslyckades ({Error}).", ex.GetType().Name); }
            } while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) { }
    }

    /// <summary>En omgång: skickar en sammanfattning om adressen är satt, det finns nya meddelanden och det gått minst en timme sedan förra. Sant om något skickades.</summary>
    public async Task<bool> RunOnceAsync(CancellationToken ct)
    {
        var to = email.Value.AdminNotify.Trim();
        if (to.Length == 0) return false;
        var now = clock.GetUtcNow().UtcDateTime;
        if (_lastSent is { } last && now - last < MinGap) return false;

        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
        var fresh = await db.Feedbacks.Where(f => f.NotifiedAt == null).ToListAsync(ct);
        if (fresh.Count == 0) return false;

        var counts = string.Join("\n", fresh.GroupBy(f => f.Kind).OrderBy(g => g.Key).Select(g => $"  {KindLabel(g.Key)}: {g.Count()}"));
        var subject = fresh.Count == 1 ? "Hueco: 1 ny feedback" : $"Hueco: {fresh.Count} ny feedback";
        var body = $"Hej!\n\nDet har kommit in ny feedback i Hueco sedan sist:\n{counts}\n\nLäs den i appen: {auth.Value.PublicUrl.TrimEnd('/')}/admin/feedback\n\nDu får högst ett sådant här mejl i timmen. Stäng av det genom att tömma Email__AdminNotify.";
        await mail.SendAsync(new EmailMessage(to, subject, body), ct);
        _lastSent = now;
        foreach (var f in fresh) f.NotifiedAt = now;
        await db.SaveChangesAsync(ct);
        return true;
    }

    private static string KindLabel(string kind) => kind switch { "bug" => "fel", "idea" => "idéer", "content" => "innehåll", "praise" => "beröm", _ => kind };
}
