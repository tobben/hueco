using Cloze.Api.Demo;
using Cloze.Api.Email;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Auth;

public abstract record AccountOutcome
{
    public sealed record Ok : AccountOutcome;
    /// <summary>Token saknas, är använd eller har gått ut.</summary>
    public sealed record InvalidToken : AccountOutcome;
    public sealed record Invalid(string Error) : AccountOutcome;
    public sealed record Forbidden(string Error) : AccountOutcome;
    public sealed record Conflict(string Error) : AccountOutcome;
}

/// <summary>E-postflöden: verifiera adress, glömt lösenord, byte av lösenord och e-post.</summary>
public class AccountService(
    ClozeDb db,
    AuthService auth,
    IEmailSender mail,
    BackgroundJobs jobs,
    IOptions<AuthOptions> options,
    IOptions<DemoOptions> demoOptions,
    TimeProvider clock,
    ILogger<AccountService> log)
{
    private readonly AuthOptions _o = options.Value;

    private string Link(string path, string token) => $"{_o.PublicUrl.TrimEnd('/')}{path}?token={Uri.EscapeDataString(token)}";

    // ---------- e-postverifiering ----------

    public async Task SendVerificationAsync(Guid userId, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId, ct);
        if (user is null || user.EmailVerifiedAt is not null || user.Email == User.LegacyEmail) return;

        var token = await NewTokenAsync(userId, EmailToken.VerifyEmail, TimeSpan.FromHours(_o.VerifyEmailHours), null, ct);
        if (token is null) return;   // nyss skickat
        QueueMail(EmailTemplates.VerifyEmail(user.Email, user.DisplayName, Link("/verifiera-epost", token)));
    }

    public async Task<AccountOutcome> VerifyEmailAsync(string? token, CancellationToken ct)
    {
        var t = await ConsumeAsync(token, EmailToken.VerifyEmail, ct);
        if (t is null) return new AccountOutcome.InvalidToken();
        var now = clock.GetUtcNow().UtcDateTime;
        await db.Users.Where(u => u.Id == t.UserId && u.EmailVerifiedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.EmailVerifiedAt, now), ct);
        return new AccountOutcome.Ok();
    }

    // ---------- glömt lösenord ----------

    /// <summary>Svarar alltid likadant, oavsett om adressen finns, så att man inte kan lista konton.</summary>
    public async Task ForgotPasswordAsync(string? email, CancellationToken ct)
    {
        var normalized = (email ?? "").Trim().ToLowerInvariant();
        if (normalized.Length == 0) return;
        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Email == normalized && u.PasswordHash != null, ct);
        if (user is null || DemoPolicy.IsDemo(demoOptions.Value, user.Email)) return;   // demokontots lösenord kan inte bytas

        var token = await NewTokenAsync(user.Id, EmailToken.ResetPassword, TimeSpan.FromMinutes(_o.ResetPasswordMinutes), null, ct);
        if (token is null) return;
        QueueMail(EmailTemplates.ResetPassword(user.Email, user.DisplayName, Link("/aterstall-losenord", token)));
    }

    public async Task<AccountOutcome> ResetPasswordAsync(string? token, string? newPassword, CancellationToken ct)
    {
        // Lösenordet kontrolleras FÖRE token förbrukas: ett för svagt lösenord ska inte bränna länken.
        // Lösenordet kontrolleras FÖRE token förbrukas. E-postadressen vet vi först efter att token lästs, så regeln mot
        // "lösenordet är e-postadressen" tillämpas därefter (utan att bränna länken vid ett för svagt lösenord, se nedan).
        if (Passwords.Validate(newPassword, _o.MinPasswordLength) is { } error) return new AccountOutcome.Invalid(error);

        var t = await ConsumeAsync(token, EmailToken.ResetPassword, ct);
        if (t is null) return new AccountOutcome.InvalidToken();

        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == t.UserId, ct);
        if (user is null) return new AccountOutcome.InvalidToken();

        var now = clock.GetUtcNow().UtcDateTime;
        user.PasswordHash = Passwords.Hash(user, newPassword!);
        user.EmailVerifiedAt ??= now;            // den som tog emot mejlet har visat att adressen är deras
        await db.SaveChangesAsync(ct);
        await RevokeAllSessionsAsync(user.Id, now, ct);   // någon annan kan ha haft kontot: logga ut överallt
        return new AccountOutcome.Ok();
    }

    // ---------- inloggat: byta lösenord och e-post ----------

    public async Task<(AccountOutcome Outcome, AuthResponse? Session)> ChangePasswordAsync(
        Guid userId, string? currentPassword, string? newPassword, CancellationToken ct)
    {
        var user = await db.Users.FirstAsync(u => u.Id == userId, ct);
        if (!Passwords.IsCorrect(user, currentPassword)) return (new AccountOutcome.Forbidden("Fel lösenord."), null);
        if (Passwords.Validate(newPassword, _o.MinPasswordLength, user.Email) is { } error) return (new AccountOutcome.Invalid(error), null);

        user.PasswordHash = Passwords.Hash(user, newPassword!);
        await db.SaveChangesAsync(ct);
        await RevokeAllSessionsAsync(userId, clock.GetUtcNow().UtcDateTime, ct);
        // Alla andra enheter loggas ut. Den här får en ny session så att användaren inte kastas ut.
        return (new AccountOutcome.Ok(), await auth.IssueSessionAsync(user, ct));
    }

    public async Task<AccountOutcome> ChangeEmailAsync(Guid userId, string? newEmail, string? password, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().FirstAsync(u => u.Id == userId, ct);
        if (!Passwords.IsCorrect(user, password)) return new AccountOutcome.Forbidden("Fel lösenord.");
        if (AuthService.ValidateEmail(newEmail) is { } error) return new AccountOutcome.Invalid(error);

        var normalized = newEmail!.Trim().ToLowerInvariant();
        if (normalized == user.Email) return new AccountOutcome.Invalid("Det är redan din e-postadress.");
        if (await db.Users.AnyAsync(u => u.Email == normalized, ct)) return new AccountOutcome.Conflict("E-postadressen används redan.");

        var token = await NewTokenAsync(userId, EmailToken.ChangeEmail, TimeSpan.FromMinutes(_o.ChangeEmailMinutes), normalized, ct);
        if (token is not null)
            QueueMail(EmailTemplates.ConfirmNewEmail(normalized, user.DisplayName, Link("/bekrafta-epost", token)));
        return new AccountOutcome.Ok();
    }

    public async Task<AccountOutcome> ConfirmEmailChangeAsync(string? token, CancellationToken ct)
    {
        var t = await ConsumeAsync(token, EmailToken.ChangeEmail, ct);
        if (t?.NewEmail is null) return new AccountOutcome.InvalidToken();

        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == t.UserId, ct);
        if (user is null) return new AccountOutcome.InvalidToken();
        user.Email = t.NewEmail;
        user.EmailVerifiedAt = clock.GetUtcNow().UtcDateTime;
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            return new AccountOutcome.Conflict("E-postadressen används redan.");   // någon hann före
        }
        return new AccountOutcome.Ok();
    }

    // ---------- gemensamt ----------

    /// <summary>
    /// Skapar en ny token. Tidigare oanvända av samma sort ogiltigförklaras, så bara den senaste länken fungerar.
    /// Returnerar null om ett mejl av samma sort nyss skickades.
    /// </summary>
    private async Task<string?> NewTokenAsync(Guid userId, string purpose, TimeSpan ttl, string? newEmail, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var throttleFrom = now.AddSeconds(-_o.EmailThrottleSeconds);
        if (await db.EmailTokens.AnyAsync(t => t.UserId == userId && t.Purpose == purpose && t.UsedAt == null && t.CreatedAt > throttleFrom, ct))
            return null;

        await db.EmailTokens.Where(t => t.UserId == userId && t.Purpose == purpose && t.UsedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedAt, now), ct);

        var (token, hash) = (Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_'), "");
        hash = TokenService.Hash(token);
        db.EmailTokens.Add(new EmailToken
        {
            Id = Guid.NewGuid(), UserId = userId, Purpose = purpose, TokenHash = hash, NewEmail = newEmail,
            CreatedAt = now, ExpiresAt = now.Add(ttl),
        });
        await db.SaveChangesAsync(ct);
        return token;
    }

    /// <summary>Förbrukar en token atomärt: bara ett anrop kan lyckas, även om flera kommer samtidigt.</summary>
    private async Task<EmailToken?> ConsumeAsync(string? token, string purpose, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > 200) return null;
        var now = clock.GetUtcNow().UtcDateTime;
        var hash = TokenService.Hash(token);

        var claimed = await db.EmailTokens
            .Where(t => t.TokenHash == hash && t.Purpose == purpose && t.UsedAt == null && t.ExpiresAt > now)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedAt, now), ct);
        if (claimed != 1) return null;
        return await db.EmailTokens.AsNoTracking().FirstAsync(t => t.TokenHash == hash, ct);
    }

    /// <summary>Återkallar alla refresh-tokens OCH ogiltigförklarar utfärdade access-tokens (annars lever de kvar tills de går ut).</summary>
    private async Task RevokeAllSessionsAsync(Guid userId, DateTime now, CancellationToken ct)
    {
        await db.RefreshTokens.Where(t => t.UserId == userId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
        await auth.InvalidateAccessTokensAsync(userId, now, ct);
    }

    /// <summary>
    /// Mejlet skickas i bakgrunden: anropet ska inte vänta på SMTP (svarstiden avslöjar annars om ett konto finns), och ett misslyckat mejl får aldrig
    /// förstöra åtgärden. Felet loggas utan adress och utan länk (undantagets text kan innehålla adressen, så bara typen loggas).
    /// </summary>
    private void QueueMail(EmailMessage message)
    {
        var sender = mail;
        var logger = log;
        jobs.TryEnqueue("e-post", async (_, ct) =>
        {
            try { await sender.SendAsync(message, ct); }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError("Kunde inte skicka e-post ({Subject}): {Error}.", message.Subject, ex.GetType().Name);
            }
        });
    }
}
