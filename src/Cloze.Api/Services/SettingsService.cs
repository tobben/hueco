using Cloze.Api.Auth;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public class SettingsService(ClozeDb db, ICurrentUser currentUser)
{
    public async Task<AppSettings> GetAsync(CancellationToken ct = default)
    {
        // Query-filtret ger bara den inloggade användarens rad.
        var s = await db.Settings.FirstOrDefaultAsync(ct);
        if (s is not null) return s;
        s = new AppSettings { UserId = currentUser.Required() };
        db.Settings.Add(s);
        try
        {
            await db.SaveChangesAsync(ct);
            return s;
        }
        catch (DbUpdateException)
        {
            // En samtidig förfrågan hann skapa raden (klienten hämtar stats, samlingar och session på en gång vid första
            // laddningen). Släpp vårt försök och läs den andras rad.
            db.Entry(s).State = EntityState.Detached;
            return await db.Settings.FirstAsync(ct);
        }
    }

    public static SettingsDto ToDto(AppSettings s) =>
        new(s.NewPerDay, s.MaxReviewsPerDay, s.TargetRetention, s.PreferredVoice, s.TimeZone, s.RoundSize, s.MaxReviewsPerRound, s.DailyGoalPoints, s.Accents, s.WeeklyDays, s.GoalTheme, s.DailyMinutes, s.Dialect);

    /// <summary>Returnerar felmeddelande, eller null om allt är giltigt.</summary>
    public static string? Validate(SettingsDto d)
    {
        if (d.NewPerDay is < 0 or > 200) return "newPerDay måste vara 0–200.";
        if (d.MaxReviewsPerDay is < 0 or > 2000) return "maxReviewsPerDay måste vara 0–2000.";
        if (d.RoundSize is < 5 or > 50) return "roundSize måste vara 5–50.";
        if (d.MaxReviewsPerRound is < 0 or > 50) return "maxReviewsPerRound måste vara 0–50.";
        if (d.DailyGoalPoints is < 0 or > 10_000) return "dailyGoalPoints måste vara 0–10 000.";
        if (d.WeeklyDays is < 1 or > 7) return "weeklyDays måste vara 1–7.";
        if (d.GoalTheme is { Length: > 0 } gt && !Cloze.Core.Game.GoalThemes.IsValid(gt)) return "goalTheme måste vara resa, jobb, vanner eller skoj.";
        if (d.Dialect is { Length: > 0 } dl && !Cloze.Core.Game.Dialects.IsValid(dl)) return "dialect måste vara es-ES, es-MX eller es-AR.";
        if (d.DailyMinutes is not (null or 0 or 5 or 10 or 20)) return "dailyMinutes måste vara 5, 10 eller 20.";
        if (d.TargetRetention is < 0.7 or > 0.97) return "targetRetention måste vara 0,70–0,97.";
        if (string.IsNullOrWhiteSpace(d.PreferredVoice) || d.PreferredVoice.Length > 80) return "preferredVoice saknas.";
        if (d.Accents is not null && !Cloze.Core.Grading.AccentModeExtensions.TryParse(d.Accents, out _)) return "accents måste vara forgiving eller strict.";
        if (!DayWindow.IsValidZone(d.TimeZone)) return "timeZone är inte en känd tidszon.";
        return null;
    }
}
