using Cloze.Api.Auth;
using Cloze.Api.Explain;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Services;

public class ExplainService(
    ClozeDb db,
    IExplainer explainer,
    IOptions<ExplainOptions> options,
    ICurrentUser currentUser,
    SettingsService settingsService,
    TimeProvider clock,
    ILogger<ExplainService> log)
{
    public const string UsageKind = "explain";

    public abstract record Outcome
    {
        public sealed record Ok(ExplanationDto Result) : Outcome;
        public sealed record Invalid(string Error) : Outcome;
        public sealed record NotFound : Outcome;
        public sealed record Disabled : Outcome;
        public sealed record LimitReached(int Limit) : Outcome;
        public sealed record Failed : Outcome;
    }

    public async Task<ExplainStatusDto> StatusAsync(CancellationToken ct) =>
        new(explainer.Enabled, options.Value.DailyLimitPerUser, await RemainingAsync(ct), options.Value.Languages);

    public async Task<Outcome> ExplainAsync(ExplainRequest req, CancellationToken ct)
    {
        var o = options.Value;
        var language = (req.Language ?? "sv").Trim().ToLowerInvariant();
        if (!o.Languages.Contains(language)) return new Outcome.Invalid($"language måste vara någon av: {string.Join(", ", o.Languages)}.");

        var userId = currentUser.Required();
        var cloze = await db.Clozes.AsNoTracking().Where(z => z.Id == req.ClozeId)
            .Select(z => new
            {
                z.Id, z.Answer, z.CharStart, z.CharLength, z.Sentence.Text, z.Sentence.Translation, z.Sentence.CourseId,
                z.Word.Lemma, z.Word.PartOfSpeech,
            }).FirstOrDefaultAsync(ct);
        // Samma regel som för repetitioner: bara kurser användaren är inskriven i.
        if (cloze is null || !await db.UserCourses.AnyAsync(uc => uc.UserId == userId && uc.CourseId == cloze.CourseId, ct))
            return new Outcome.NotFound();

        // Cachad förklaring: gratis, räknas inte mot gränsen och fungerar även om funktionen skulle stängas av.
        var cached = await db.Explanations.AsNoTracking().FirstOrDefaultAsync(e => e.ClozeId == cloze.Id && e.Language == language, ct);
        if (cached is not null) return new Outcome.Ok(new ExplanationDto(cached.Text, language, true, true, await RemainingAsync(ct)));

        if (!explainer.Enabled) return new Outcome.Disabled();

        var remaining = await RemainingAsync(ct);
        if (remaining <= 0) return new Outcome.LimitReached(o.DailyLimitPerUser);

        var start = Math.Clamp(cloze.CharStart, 0, cloze.Text.Length);
        var length = Math.Clamp(cloze.CharLength, 0, cloze.Text.Length - start);
        var withGap = cloze.Text[..start] + "____" + cloze.Text[(start + length)..];

        ExplainOutput output;
        try
        {
            output = await explainer.ExplainAsync(new ExplainInput(withGap, cloze.Answer, cloze.Translation, cloze.Lemma, cloze.PartOfSpeech, language), ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or InvalidOperationException or TaskCanceledException or System.Text.Json.JsonException)
        {
            // Misslyckade anrop räknas inte mot gränsen. Detaljerna loggas, men visas inte för användaren.
            log.LogError(ex, "Förklaring misslyckades för cloze {ClozeId}", cloze.Id);
            return new Outcome.Failed();
        }

        var now = clock.GetUtcNow().UtcDateTime;
        db.Explanations.Add(new Explanation { ClozeId = cloze.Id, Language = language, Text = output.Text, Model = output.Model, CreatedAt = now });
        db.LlmUsages.Add(new LlmUsage { UserId = userId, Kind = UsageKind, At = now, InputTokens = output.InputTokens, OutputTokens = output.OutputTokens });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Någon annan hann generera samma förklaring. Behåll bara användningsraden (anropet kostade ändå) och läs den andras.
            db.ChangeTracker.Clear();
            db.LlmUsages.Add(new LlmUsage { UserId = userId, Kind = UsageKind, At = now, InputTokens = output.InputTokens, OutputTokens = output.OutputTokens });
            await db.SaveChangesAsync(ct);
            var existing = await db.Explanations.AsNoTracking().FirstAsync(e => e.ClozeId == cloze.Id && e.Language == language, ct);
            return new Outcome.Ok(new ExplanationDto(existing.Text, language, true, true, await RemainingAsync(ct)));
        }

        return new Outcome.Ok(new ExplanationDto(output.Text, language, false, true, await RemainingAsync(ct)));
    }

    private async Task<int> RemainingAsync(CancellationToken ct)
    {
        var settings = await settingsService.GetAsync(ct);
        var window = DayWindow.For(settings.TimeZone, clock.GetUtcNow().UtcDateTime);
        var used = await db.LlmUsages.CountAsync(u => u.Kind == UsageKind && u.At >= window.TodayStartUtc, ct);
        return Math.Max(0, options.Value.DailyLimitPerUser - used);
    }
}
