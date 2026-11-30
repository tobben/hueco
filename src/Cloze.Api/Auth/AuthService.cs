using System.Net.Mail;
using Cloze.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Auth;

public record AuthResponse(string AccessToken, DateTime ExpiresAt, string RefreshToken, UserDto User);

public record UserDto(Guid Id, string Email, string DisplayName, string Role);

public abstract record AuthOutcome
{
    public sealed record Ok(AuthResponse Response) : AuthOutcome;
    public sealed record Invalid(string Error) : AuthOutcome;
    public sealed record Conflict(string Error) : AuthOutcome;
    public sealed record Unauthorized : AuthOutcome;
    /// <summary>Registreringen nekades (inbjudningskod saknas eller är fel, eller registreringen är stängd).</summary>
    public sealed record RegistrationDenied(RegistrationDenial Reason) : AuthOutcome;
}

public class AuthService(
    ClozeDb db,
    TokenService tokens,
    IOptions<AuthOptions> options,
    TimeProvider clock,
    RegistrationGate registration)
{
    private readonly AuthOptions _o = options.Value;
    public static string? ValidateEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email) || email.Length > 254) return "Ogiltig e-postadress.";
        if (!MailAddress.TryCreate(email.Trim(), out var addr) || addr.Address != email.Trim()
            || !addr.Host.Contains('.')) return "Ogiltig e-postadress.";
        return null;
    }

    public async Task<AuthOutcome> RegisterAsync(string? email, string? password, string? displayName, string? inviteCode, CancellationToken ct)
    {
        // FÖRST av allt: kontrollen av kod och läge sker före all validering och före uppslaget av adressen. Annars kunde den som saknar kod
        // ta reda på vilka adresser som är registrerade (409 mot 403), och svarstiden skiljer sig inte åt mellan känd och okänd adress.
        if (registration.Check(email, inviteCode) is { } denied) return new AuthOutcome.RegistrationDenied(denied);

        var (shownName, nameError) = DisplayNames.Normalize(displayName);
        if (nameError is not null) return new AuthOutcome.Invalid(nameError);
        displayName = shownName;
        if (ValidateEmail(email) is { } emailError) return new AuthOutcome.Invalid(emailError);
        if (Passwords.Validate(password, _o.MinPasswordLength, email) is { } passwordError) return new AuthOutcome.Invalid(passwordError);

        var normalized = email!.Trim().ToLowerInvariant();
        var name = (displayName ?? "").Trim();
        if (name.Length > 80) return new AuthOutcome.Invalid("Namnet är för långt.");

        if (await db.Users.AnyAsync(u => u.Email == normalized, ct))
            return new AuthOutcome.Conflict("E-postadressen används redan.");

        var now = clock.GetUtcNow().UtcDateTime;
        // Admin delas aldrig ut vid registrering: rollen räknas ut vid varje anrop och kräver verifierad e-post (se RoleResolver).
        const string role = Roles.User;

        // Första registreringen övertar data från tiden före konton (den oövertagna legacy-användaren). Övertagandet
        // är ATOMÄRT: ett villkorat UPDATE där bara ett anrop kan få "1 rad påverkad". Annars skulle samtidiga
        // registreringar alla "ta över" samma rad och dela ett konto, där den sista skrivningen vinner.
        if (_o.AdoptLegacyData)
        {
            var legacyHash = Passwords.Hash(new User { Id = User.LegacyId, Email = normalized }, password!);
            int adopted;
            try
            {
                adopted = await db.Users.Where(u => u.Id == User.LegacyId && u.PasswordHash == null)
                    .ExecuteUpdateAsync(set => set
                        .SetProperty(u => u.Email, normalized)
                        .SetProperty(u => u.DisplayName, name)
                        .SetProperty(u => u.Role, role)
                        .SetProperty(u => u.PasswordHash, legacyHash), ct);
            }
            catch (DbUpdateException)
            {
                return new AuthOutcome.Conflict("E-postadressen används redan.");
            }

            if (adopted == 1)
            {
                var legacy = await db.Users.AsNoTracking().FirstAsync(u => u.Id == User.LegacyId, ct);
                return new AuthOutcome.Ok(await IssueAsync(legacy, Guid.NewGuid(), ct));
            }
        }

        var user = new User { Id = Guid.NewGuid(), Email = normalized, DisplayName = name, Role = role, CreatedAt = now, ActiveCourseId = Course.SpanishFromEnglishId };
        user.PasswordHash = Passwords.Hash(user, password!);
        db.Users.Add(user);
        foreach (var courseId in await db.Courses.Select(c => c.Id).ToListAsync(ct))
            db.UserCourses.Add(new UserCourse { UserId = user.Id, CourseId = courseId, EnrolledAt = now });
        db.Settings.Add(new AppSettings { UserId = user.Id });   // skapas direkt så att första laddningen inte kapplöper om den

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Två registreringar med samma e-post samtidigt: den andra fastnar på det unika indexet.
            return new AuthOutcome.Conflict("E-postadressen används redan.");
        }

        return new AuthOutcome.Ok(await IssueAsync(user, Guid.NewGuid(), ct));
    }

    public async Task<AuthOutcome> LoginAsync(string? email, string? password, CancellationToken ct)
    {
        var normalized = (email ?? "").Trim().ToLowerInvariant();
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == normalized, ct);

        var result = Passwords.Verify(user, password);
        if (user?.PasswordHash is null || result == PasswordVerificationResult.Failed) return new AuthOutcome.Unauthorized();

        if (result == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = Passwords.Hash(user, password!);
            await db.SaveChangesAsync(ct);
        }
        return new AuthOutcome.Ok(await IssueAsync(user, Guid.NewGuid(), ct));
    }

    public async Task<AuthOutcome> RefreshAsync(string? refreshToken, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(refreshToken)) return new AuthOutcome.Unauthorized();
        var now = clock.GetUtcNow().UtcDateTime;
        var hash = TokenService.Hash(refreshToken);
        var stored = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
        if (stored is null) return new AuthOutcome.Unauthorized();

        // Återkallad: aldrig giltig igen.
        if (stored.RevokedAt is not null)
        {
            await RevokeFamilyAsync(stored.FamilyId, now, ct);
            return new AuthOutcome.Unauthorized();
        }

        // En redan använd token som dyker upp igen är ett tecken på stöld: återkalla hela familjen. Undantag: inom en kort marginal
        // (flera flikar förnyar samtidigt). Då får även den som kom sist en ny token i samma familj i stället för att loggas ut.
        var withinGrace = _o.RefreshReuseGraceSeconds > 0 && stored.UsedAt is { } used && now - used <= TimeSpan.FromSeconds(_o.RefreshReuseGraceSeconds);
        if (stored.UsedAt is not null && !withinGrace)
        {
            await RevokeFamilyAsync(stored.FamilyId, now, ct);
            return new AuthOutcome.Unauthorized();
        }
        if (stored.ExpiresAt <= now) return new AuthOutcome.Unauthorized();

        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == stored.UserId, ct);
        if (user is null) return new AuthOutcome.Unauthorized();

        stored.UsedAt ??= now;
        return new AuthOutcome.Ok(await IssueAsync(user, stored.FamilyId, ct));
    }

    public async Task LogoutAsync(string? refreshToken, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(refreshToken)) return;
        var hash = TokenService.Hash(refreshToken);
        var stored = await db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
        if (stored is not null) await RevokeFamilyAsync(stored.FamilyId, clock.GetUtcNow().UtcDateTime, ct);
    }

    public async Task LogoutAllAsync(Guid userId, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        await db.RefreshTokens.Where(t => t.UserId == userId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
        await InvalidateAccessTokensAsync(userId, now, ct);
    }

    /// <summary>Access-tokens utfärdade före <paramref name="now"/> slutar gälla direkt (se User.SessionsValidFrom).</summary>
    public Task InvalidateAccessTokensAsync(Guid userId, DateTime now, CancellationToken ct) =>
        db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(s => s.SetProperty(u => u.SessionsValidFrom, now), ct);

    public bool VerifyPassword(User user, string? password) => Passwords.IsCorrect(user, password);

    private Task RevokeFamilyAsync(Guid familyId, DateTime now, CancellationToken ct) =>
        db.RefreshTokens.Where(t => t.FamilyId == familyId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);

    /// <summary>Ger en ny session (access + refresh) i en ny familj. Används efter lösenordsbyte.</summary>
    public Task<AuthResponse> IssueSessionAsync(User user, CancellationToken ct) => IssueAsync(user, Guid.NewGuid(), ct);

    private async Task<AuthResponse> IssueAsync(User user, Guid familyId, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var (access, expires) = tokens.CreateAccessToken(user);
        var (refresh, hash) = tokens.NewRefreshToken();

        db.RefreshTokens.Add(new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            FamilyId = familyId,
            TokenHash = hash,
            CreatedAt = now,
            ExpiresAt = now.AddDays(_o.RefreshTokenDays),
        });
        await db.SaveChangesAsync(ct);

        return new AuthResponse(access, DateTime.SpecifyKind(expires, DateTimeKind.Utc), refresh,
            new UserDto(user.Id, user.Email, user.DisplayName, RoleResolver.For(user, _o)));
    }
}
