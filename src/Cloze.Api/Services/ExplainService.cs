using Cloze.Api.Auth;
using Cloze.Api.Explain;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Services;

public class ExplainService(
    ClozeDb db,
    IExplainer explainer,
    ExplainGate gate,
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
        public sealed record GlobalLimitReached : Outcome;
        public sealed record Busy : Outcome;
        public sealed record NotVerified : Outcome;
        public sealed record Failed : Outcome;
    }

    public async Task<ExplainStatusDto> StatusAsync(CancellationToken ct) =>
        new(explainer.Enabled, options.Value.DailyLimitPerUser, await RemainingAsync(ct), options.Value.Languages);

    public async Task<Outcome> ExplainAsync(ExplainRequest req, CancellationToken ct)
    {
        var o = options.Value;
        var language = (req.Language ?? "sv").Trim().ToLowerInvariant();
        if (!o.Languages.Contains(language)) return new Outcome.Invalid($"language måste vara någon av: {string.Join(", ", o.Languages)}.");

        // Kostnadsbärande: kräver bekräftad e-post oavsett Auth:RequireVerifiedEmail (annars ger öppen registrering obegränsat många konton).
        var userId = currentUser.Required();
        if (!await db.Users.AsNoTracking().AnyAsync(u => u.Id == userId && u.EmailVerifiedAt != null, ct))
            return new Outcome.NotVerified();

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

        // 1. Samtidighet: ett utrymme per pågående leverantörsanrop (ingen kö, fullt ger 429 "busy").
        using var slot = gate.TryEnter(o.MaxConcurrent);
        if (slot is null) return new Outcome.Busy();

        // 2. Kvoten reserveras ATOMÄRT före anropet (en användningsrad skrivs i förväg). Se ADR 0006.
        var reservation = await ReserveAsync(userId, ct);
        if (reservation is not { } reserved) return await LimitOutcomeAsync(ct);

        var start = Math.Clamp(cloze.CharStart, 0, cloze.Text.Length);
        var length = Math.Clamp(cloze.CharLength, 0, cloze.Text.Length - start);
        var withGap = cloze.Text[..start] + "____" + cloze.Text[(start + length)..];

        ExplainOutput output;
        var kept = false;
        try
        {
            output = await explainer.ExplainAsync(new ExplainInput(withGap, cloze.Answer, cloze.Translation, cloze.Lemma, cloze.PartOfSpeech, language), ct);
            kept = true;   // anropet kostade, oavsett vad som händer med sparandet nedan
        }
        catch (Exception ex) when (ex is HttpRequestException or InvalidOperationException or TaskCanceledException or System.Text.Json.JsonException)
        {
            // Misslyckade anrop räknas inte mot gränsen (reservationen frigörs i finally). Detaljerna loggas, men visas inte.
            log.LogError(ex, "Förklaring misslyckades för cloze {ClozeId}", cloze.Id);
            return new Outcome.Failed();
        }
        finally
        {
            if (!kept) await ReleaseAsync(reserved, log);
        }

        var now = clock.GetUtcNow().UtcDateTime;
        await db.LlmUsages.Where(u => u.Id == reserved)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.InputTokens, output.InputTokens).SetProperty(u => u.OutputTokens, output.OutputTokens), ct);
        db.Explanations.Add(new Explanation { ClozeId = cloze.Id, Language = language, Text = output.Text, Model = output.Model, CreatedAt = now });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Någon annan hann generera samma förklaring. Användningsraden finns kvar (anropet kostade ändå): läs den andras.
            db.ChangeTracker.Clear();
            var existing = await db.Explanations.AsNoTracking().FirstAsync(e => e.ClozeId == cloze.Id && e.Language == language, ct);
            return new Outcome.Ok(new ExplanationDto(existing.Text, language, true, true, await RemainingAsync(ct)));
        }

        return new Outcome.Ok(new ExplanationDto(output.Text, language, false, true, await RemainingAsync(ct)));
    }

    /// <summary>
    /// Reserverar en plats i dagskvoten genom att skriva användningsraden FÖRE leverantörsanropet. Kontroll och skrivning sker
    /// under ett processlokalt lås (så att samtidiga anrop i samma process räknar efter varandra), och efter skrivningen räknas
    /// kvoten om (optimistisk kontroll): hamnar vi över gränsen, till exempel på grund av en annan instans, tas raden bort igen.
    /// Det kan över-neka vid äkta samtidighet mellan instanser men aldrig under-neka. Portabelt (Postgres och SQLite).
    /// Ger radens id, eller null om en gräns är nådd.
    /// </summary>
    private async Task<long?> ReserveAsync(Guid userId, CancellationToken ct)
    {
        var o = options.Value;
        using var _ = await gate.LockReserveAsync(ct);
        if (await UsedTodayAsync(ct) >= o.DailyLimitPerUser || await UsedGloballyAsync(ct) >= o.GlobalDailyLimit) return null;

        var row = new LlmUsage { UserId = userId, Kind = UsageKind, At = clock.GetUtcNow().UtcDateTime };
        db.LlmUsages.Add(row);
        await db.SaveChangesAsync(ct);

        if (await UsedTodayAsync(ct) > o.DailyLimitPerUser || await UsedGloballyAsync(ct) > o.GlobalDailyLimit)
        {
            await db.LlmUsages.Where(u => u.Id == row.Id).ExecuteDeleteAsync(CancellationToken.None);
            return null;
        }
        return row.Id;
    }

    private async Task<Outcome> LimitOutcomeAsync(CancellationToken ct) =>
        await UsedGloballyAsync(ct) >= options.Value.GlobalDailyLimit && await RemainingAsync(ct) > 0
            ? new Outcome.GlobalLimitReached()
            : new Outcome.LimitReached(options.Value.DailyLimitPerUser);

    /// <summary>Frigör en reservation när leverantörsanropet misslyckades. Körs även om anropet avbröts, därför utan <c>ct</c>.</summary>
    private async Task ReleaseAsync(long id, ILogger logger)
    {
        try { await db.LlmUsages.Where(u => u.Id == id).ExecuteDeleteAsync(CancellationToken.None); }
        catch (Exception ex) { logger.LogError(ex, "Kunde inte frigöra reserverad förklaringskvot {UsageId}", id); }
    }

    private async Task<int> UsedTodayAsync(CancellationToken ct)
    {
        var settings = await settingsService.GetAsync(ct);
        var window = DayWindow.For(settings.TimeZone, clock.GetUtcNow().UtcDateTime);
        return await db.LlmUsages.CountAsync(u => u.Kind == UsageKind && u.At >= window.TodayStartUtc, ct);
    }

    /// <summary>Alla användares nya förklaringar de senaste 24 timmarna (rullande, oberoende av tidszon).</summary>
    private async Task<int> UsedGloballyAsync(CancellationToken ct)
    {
        var since = clock.GetUtcNow().UtcDateTime.AddHours(-24);
        return await db.LlmUsages.IgnoreQueryFilters().CountAsync(u => u.Kind == UsageKind && u.At >= since, ct);
    }

    private async Task<int> RemainingAsync(CancellationToken ct) =>
        Math.Max(0, options.Value.DailyLimitPerUser - await UsedTodayAsync(ct));
}
