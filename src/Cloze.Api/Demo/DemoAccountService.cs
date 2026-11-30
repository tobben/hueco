using Cloze.Api.Auth;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Demo;

/// <summary>
/// Skapar, återställer och avaktiverar demokontot. Rör ALDRIG någon annan användare: varje borttagning och skrivning avgränsas till demoanvändarens
/// id. Lösenordet finns bara i konfigurationen och i en hash i databasen; det loggas aldrig.
/// </summary>
public class DemoAccountService(ClozeDb db, IOptions<DemoOptions> options, TimeProvider clock, ILogger<DemoAccountService> log)
{
    private readonly DemoOptions _o = options.Value;

    /// <summary>
    /// Ser till att demokontot finns med rätt lösenord, verifierad e-post, rollen user och inskrivning i alla kurser.
    /// Med <paramref name="reset"/> (eller om kontot just skapades) raderas kontots data och demodatan sås om. Annars bevaras övrig data.
    /// Idempotent: att köra den flera gånger ger samma resultat.
    /// </summary>
    public async Task<DemoSeedSummary?> EnsureAsync(bool reset, CancellationToken ct)
    {
        if (!_o.Enabled) return null;
        var email = _o.NormalizedEmail;
        var now = clock.GetUtcNow().UtcDateTime;

        await using var tx = await db.Database.BeginTransactionAsync(ct);

        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
        var created = user is null;
        if (user is null)
        {
            user = new User { Id = Guid.NewGuid(), Email = email, DisplayName = DemoPolicy.DisplayName, CreatedAt = now, ActiveCourseId = Course.SpanishFromEnglishId };
            user.PasswordHash = Passwords.Hash(user, _o.Password);
            db.Users.Add(user);
        }
        else if (!Passwords.IsCorrect(user, _o.Password))
        {
            // Lösenordet ändrades i konfigurationen: nytt hash, och gamla sessioner slutar gälla.
            user.PasswordHash = Passwords.Hash(user, _o.Password);
            user.SessionsValidFrom = now;
            await db.RefreshTokens.Where(t => t.UserId == user.Id && t.RevokedAt == null).ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
        }

        // Demokontot är aldrig admin, även om adressen skulle stå i Auth__AdminEmails (den tas dessutom bort därifrån vid uppstart).
        user.Role = Roles.User;
        user.EmailVerifiedAt ??= now;
        await db.SaveChangesAsync(ct);

        var enrolled = await db.UserCourses.Where(uc => uc.UserId == user.Id).Select(uc => uc.CourseId).ToListAsync(ct);
        foreach (var courseId in await db.Courses.Select(c => c.Id).ToListAsync(ct))
            if (!enrolled.Contains(courseId)) db.UserCourses.Add(new UserCourse { UserId = user.Id, CourseId = courseId, EnrolledAt = now });
        if (!await db.Settings.IgnoreQueryFilters().AnyAsync(s => s.UserId == user.Id, ct)) db.Settings.Add(new AppSettings { UserId = user.Id });
        await db.SaveChangesAsync(ct);

        DemoSeedSummary? summary = null;
        if (created || reset)
        {
            await ClearDataAsync(user, ct);
            summary = await DemoData.SeedAsync(db, user.Id, Course.SpanishFromEnglishId, new AppSettings().TimeZone, now, ct);
            if (summary is null) log.LogInformation("Demokontot: inga luckor i databasen, demodatan hoppades över.");
            else log.LogInformation("Demokontot återställt: {Cards} kort, {Reviews} repetitioner.", summary.Cards, summary.Reviews);
        }

        await tx.CommitAsync(ct);
        return summary;
    }

    /// <summary>Raderar demokontots data och sår om den. Används av den dagliga återställningen.</summary>
    public Task<DemoSeedSummary?> ResetAsync(CancellationToken ct) => EnsureAsync(reset: true, ct);

    /// <summary>
    /// Demot är avstängt men adressen finns kvar i konfigurationen: gör ett tidigare demokonto obrukbart (lösenordet tas bort, sessioner återkallas),
    /// så att ett stängt demo inte lämnar en inloggning med ett känt lösenord efter sig. Gäller bara en användare med demokontots visningsnamn.
    /// </summary>
    public async Task<bool> DeactivateAsync(CancellationToken ct)
    {
        var email = _o.NormalizedEmail;
        if (email.Length == 0) return false;
        var now = clock.GetUtcNow().UtcDateTime;
        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email && u.DisplayName == DemoPolicy.DisplayName && u.PasswordHash != null, ct);
        if (user is null) return false;
        user.PasswordHash = null;
        user.SessionsValidFrom = now;
        await db.SaveChangesAsync(ct);
        await db.RefreshTokens.Where(t => t.UserId == user.Id && t.RevokedAt == null).ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
        log.LogInformation("Demokontot är avstängt: det tidigare demokontot har gjorts obrukbart.");
        return true;
    }

    /// <summary>
    /// Tar bort allt användaren har gjort och sätter profilen till utgångsläget. LlmUsage lämnas medvetet kvar: förklaringar som demokontot beställt
    /// ska fortsätta räknas mot den globala gränsen (kostnadsskydd) även efter en återställning.
    /// </summary>
    private async Task ClearDataAsync(User user, CancellationToken ct)
    {
        var id = user.Id;
        await db.Cards.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.ReviewLogs.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.CardNotes.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.HiddenClozes.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.PlacementResults.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.SentenceReports.Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.EmailTokens.Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.Settings.IgnoreQueryFilters().Where(x => x.UserId == id).ExecuteDeleteAsync(ct);
        await db.UserCourses.Where(x => x.UserId == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.StartRank, 0), ct);

        db.ChangeTracker.Clear();
        db.Settings.Add(new AppSettings { UserId = id });
        await db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s
            .SetProperty(u => u.DisplayName, DemoPolicy.DisplayName)
            .SetProperty(u => u.ActiveCourseId, (int?)Course.SpanishFromEnglishId), ct);
        await db.SaveChangesAsync(ct);
    }
}
