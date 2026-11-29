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
}

public class AuthService(
    ClozeDb db,
    TokenService tokens,
    IOptions<AuthOptions> options,
    TimeProvider clock)
{
    private readonly AuthOptions _o = options.Value;
    private static readonly PasswordHasher<User> Hasher = new();

    // Används när e-posten inte finns, så att svarstiden inte avslöjar vilka konton som finns.
    private static readonly string DummyHash = Hasher.HashPassword(new User(), "dummy-password-for-timing");

    public static string? ValidateEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email) || email.Length > 254) return "Ogiltig e-postadress.";
        if (!MailAddress.TryCreate(email.Trim(), out var addr) || addr.Address != email.Trim()
            || !addr.Host.Contains('.')) return "Ogiltig e-postadress.";
        return null;
    }

    public async Task<AuthOutcome> RegisterAsync(string? email, string? password, string? displayName, CancellationToken ct)
    {
        if (ValidateEmail(email) is { } emailError) return new AuthOutcome.Invalid(emailError);
        if (password is null || password.Length < _o.MinPasswordLength)
            return new AuthOutcome.Invalid($"Lösenordet måste vara minst {_o.MinPasswordLength} tecken.");
        if (password.Length > 200) return new AuthOutcome.Invalid("Lösenordet är för långt.");

        var normalized = email!.Trim().ToLowerInvariant();
        var name = (displayName ?? "").Trim();
        if (name.Length > 80) return new AuthOutcome.Invalid("Namnet är för långt.");

        if (await db.Users.AnyAsync(u => u.Email == normalized, ct))
            return new AuthOutcome.Conflict("E-postadressen används redan.");

        var now = clock.GetUtcNow().UtcDateTime;
        var role = _o.AdminEmails.Contains(normalized, StringComparer.OrdinalIgnoreCase) ? Roles.Admin : Roles.User;

        // Första registreringen övertar data från tiden före konton (den oövertagna legacy-användaren). Övertagandet
        // är ATOMÄRT: ett villkorat UPDATE där bara ett anrop kan få "1 rad påverkad". Annars skulle samtidiga
        // registreringar alla "ta över" samma rad och dela ett konto, där den sista skrivningen vinner.
        if (_o.AdoptLegacyData)
        {
            var legacyHash = Hasher.HashPassword(new User { Id = User.LegacyId, Email = normalized }, password);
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
        user.PasswordHash = Hasher.HashPassword(user, password);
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

        var hash = user?.PasswordHash ?? DummyHash;
        var result = Hasher.VerifyHashedPassword(user ?? new User(), hash, password ?? "");
        if (user?.PasswordHash is null || result == PasswordVerificationResult.Failed) return new AuthOutcome.Unauthorized();

        if (result == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = Hasher.HashPassword(user, password!);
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

        // En redan använd (eller återkallad) token som dyker upp igen är ett tecken på stöld: återkalla hela familjen.
        if (stored.UsedAt is not null || stored.RevokedAt is not null)
        {
            await RevokeFamilyAsync(stored.FamilyId, now, ct);
            return new AuthOutcome.Unauthorized();
        }
        if (stored.ExpiresAt <= now) return new AuthOutcome.Unauthorized();

        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == stored.UserId, ct);
        if (user is null) return new AuthOutcome.Unauthorized();

        stored.UsedAt = now;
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
    }

    public bool VerifyPassword(User user, string? password) =>
        user.PasswordHash is not null
        && Hasher.VerifyHashedPassword(user, user.PasswordHash, password ?? "") != PasswordVerificationResult.Failed;

    private Task RevokeFamilyAsync(Guid familyId, DateTime now, CancellationToken ct) =>
        db.RefreshTokens.Where(t => t.FamilyId == familyId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);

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
            new UserDto(user.Id, user.Email, user.DisplayName, user.Role));
    }
}
