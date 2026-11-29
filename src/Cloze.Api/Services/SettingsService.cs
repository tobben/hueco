using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public class SettingsService(ClozeDb db)
{
    public async Task<AppSettings> GetAsync(CancellationToken ct = default)
    {
        var s = await db.Settings.FirstOrDefaultAsync(x => x.Id == 1, ct);
        if (s is not null) return s;
        s = new AppSettings();
        db.Settings.Add(s);
        await db.SaveChangesAsync(ct);
        return s;
    }

    public static SettingsDto ToDto(AppSettings s) =>
        new(s.NewPerDay, s.MaxReviewsPerDay, s.TargetRetention, s.PreferredVoice, s.TimeZone);

    /// <summary>Returnerar felmeddelande, eller null om allt är giltigt.</summary>
    public static string? Validate(SettingsDto d)
    {
        if (d.NewPerDay is < 0 or > 200) return "newPerDay måste vara 0–200.";
        if (d.MaxReviewsPerDay is < 0 or > 2000) return "maxReviewsPerDay måste vara 0–2000.";
        if (d.TargetRetention is < 0.7 or > 0.97) return "targetRetention måste vara 0,70–0,97.";
        if (string.IsNullOrWhiteSpace(d.PreferredVoice) || d.PreferredVoice.Length > 80) return "preferredVoice saknas.";
        if (!DayWindow.IsValidZone(d.TimeZone)) return "timeZone är inte en känd tidszon.";
        return null;
    }
}
