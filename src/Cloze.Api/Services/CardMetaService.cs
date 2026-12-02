using Cloze.Api.Auth;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>Egna anteckningar, dölj mening, rapportera dålig mening och administratörens genomgång av rapporter.</summary>
public class CardMetaService(ClozeDb db, ICurrentUser currentUser, TimeProvider clock)
{
    public const int MaxNoteLength = 500;
    public const int MaxCommentLength = 300;
    public const int MaxReportsPerDay = 20;

    public abstract record Outcome
    {
        public sealed record Ok : Outcome;
        public sealed record NotFound : Outcome;
        public sealed record Invalid(string Error) : Outcome;
        public sealed record LimitReached : Outcome;
    }

    /// <summary>Meningen måste finnas och höra till en kurs användaren är inskriven i.</summary>
    private async Task<bool> CanAccessAsync(long clozeId, CancellationToken ct)
    {
        var userId = currentUser.Required();
        var courseId = await db.Clozes.AsNoTracking().Where(c => c.Id == clozeId).Select(c => (int?)c.Sentence.CourseId).FirstOrDefaultAsync(ct);
        return courseId is not null && await db.UserCourses.AnyAsync(uc => uc.UserId == userId && uc.CourseId == courseId, ct);
    }

    // ---------- anteckningar ----------

    public async Task<Outcome> SetNoteAsync(long clozeId, string? text, CancellationToken ct)
    {
        var trimmed = (text ?? "").Trim();
        if (trimmed.Length > MaxNoteLength) return new Outcome.Invalid($"Anteckningen får vara högst {MaxNoteLength} tecken.");
        if (!await CanAccessAsync(clozeId, ct)) return new Outcome.NotFound();

        var userId = currentUser.Required();
        var existing = await db.CardNotes.FirstOrDefaultAsync(n => n.ClozeId == clozeId, ct);
        if (trimmed.Length == 0)
        {
            if (existing is not null) db.CardNotes.Remove(existing);   // en tom anteckning raderar den
        }
        else if (existing is null)
        {
            db.CardNotes.Add(new CardNote { UserId = userId, ClozeId = clozeId, Text = trimmed, UpdatedAt = clock.GetUtcNow().UtcDateTime });
        }
        else
        {
            existing.Text = trimmed;
            existing.UpdatedAt = clock.GetUtcNow().UtcDateTime;
        }
        await SaveIgnoringDuplicatesAsync(ct);
        return new Outcome.Ok();
    }

    // ---------- dölj ----------

    public async Task<Outcome> HideAsync(long clozeId, CancellationToken ct)
    {
        if (!await CanAccessAsync(clozeId, ct)) return new Outcome.NotFound();
        if (!await db.HiddenClozes.AnyAsync(h => h.ClozeId == clozeId, ct))
        {
            db.HiddenClozes.Add(new HiddenCloze { UserId = currentUser.Required(), ClozeId = clozeId, HiddenAt = clock.GetUtcNow().UtcDateTime });
            await SaveIgnoringDuplicatesAsync(ct);
        }
        return new Outcome.Ok();
    }

    public async Task<Outcome> UnhideAsync(long clozeId, CancellationToken ct)
    {
        await db.HiddenClozes.Where(h => h.ClozeId == clozeId).ExecuteDeleteAsync(ct);   // filtret begränsar till den inloggade
        return new Outcome.Ok();
    }

    public async Task<List<HiddenClozeDto>> ListHiddenAsync(CancellationToken ct)
    {
        var hidden = await db.HiddenClozes.AsNoTracking().OrderByDescending(h => h.HiddenAt)
            .Select(h => new { h.ClozeId, h.HiddenAt }).ToListAsync(ct);
        if (hidden.Count == 0) return [];

        var ids = hidden.Select(h => h.ClozeId).ToList();
        var clozes = await db.Clozes.AsNoTracking().Where(c => ids.Contains(c.Id))
            .Select(c => new { c.Id, c.Answer, c.CharStart, c.CharLength, c.Sentence.Text })
            .ToDictionaryAsync(c => c.Id, ct);

        return hidden.Where(h => clozes.ContainsKey(h.ClozeId)).Select(h =>
        {
            var c = clozes[h.ClozeId];
            var start = Math.Clamp(c.CharStart, 0, c.Text.Length);
            var length = Math.Clamp(c.CharLength, 0, c.Text.Length - start);
            return new HiddenClozeDto(h.ClozeId, c.Text[..start], c.Answer, c.Text[(start + length)..], Utc.Of(h.HiddenAt));
        }).ToList();
    }

    // ---------- rapportera ----------

    public const int MaxAlternativeLength = 60;

    /// <summary>
    /// Ett förslag på alternativ ("Mitt svar borde ha godkänts") eller ett tillägg av en administratör ska vara ett enda ord, normaliserat som
    /// i rättningen, och får inte vara målordet självt eller målordet utan accent (det är redan rätt, eller verdict accent).
    /// Returnerar felmeddelande eller null; <paramref name="form"/> är det normaliserade ordet.
    /// </summary>
    public static string? ValidateAlternative(string? answer, string target, out string form)
    {
        form = "";
        if (string.IsNullOrWhiteSpace(answer)) return "Svaret saknas.";
        var words = AnswerChecker.Words(answer);
        if (words.Count != 1 || AnswerChecker.Normalize(words[0]) != AnswerChecker.Normalize(answer.Trim().Trim('.', ',', ';', ':', '!', '?', '¿', '¡')))
            return "Ett alternativ ska vara ett enda ord.";
        form = AnswerChecker.Normalize(words[0]);
        if (form.Length > MaxAlternativeLength) return $"Ordet får vara högst {MaxAlternativeLength} tecken.";
        if (AnswerChecker.StripAccents(form) == AnswerChecker.StripAccents(AnswerChecker.Normalize(target)))
            return "Det är redan målordet (eller målordet med fel accent).";
        return null;
    }

    /// <summary>
    /// Rapporten döljer också meningen för den som rapporterade, utom för <see cref="SentenceReport.AlternativeAnswer"/>:
    /// där är meningen bra och det är rättningen som kan behöva mer. Kommentaren är då svaret (normaliserat), och samma användare kan
    /// bara föreslå samma svar en gång per lucka.
    /// </summary>
    public async Task<Outcome> ReportAsync(long clozeId, string? reason, string? comment, CancellationToken ct)
    {
        if (reason is null || !SentenceReport.Reasons.Contains(reason))
            return new Outcome.Invalid($"reason måste vara någon av: {string.Join(", ", SentenceReport.Reasons)}.");
        var note = string.IsNullOrWhiteSpace(comment) ? null : comment.Trim();
        if (note is { Length: > MaxCommentLength }) return new Outcome.Invalid($"Kommentaren får vara högst {MaxCommentLength} tecken.");
        if (!await CanAccessAsync(clozeId, ct)) return new Outcome.NotFound();

        var isAlternative = reason == SentenceReport.AlternativeAnswer;
        if (isAlternative)
        {
            var target = await db.Clozes.AsNoTracking().Where(c => c.Id == clozeId).Select(c => c.Answer).FirstAsync(ct);
            if (ValidateAlternative(note, target, out var form) is { } problem) return new Outcome.Invalid(problem);
            note = form;
            // Redan godkänt, eller redan föreslaget av den här användaren: tyst OK (användaren får sitt "Tack" ändå).
            if (await db.ClozeAlternatives.AnyAsync(a => a.ClozeId == clozeId && a.Form == form, ct)
                || await db.SentenceReports.AnyAsync(r => r.UserId == currentUser.Required() && r.ClozeId == clozeId && r.Reason == reason && r.Comment == form, ct))
                return new Outcome.Ok();
        }

        var userId = currentUser.Required();
        var now = clock.GetUtcNow().UtcDateTime;
        // Skydd mot att fylla adminlistan: högst 20 rapporter per användare och dygn.
        if (await db.SentenceReports.CountAsync(r => r.UserId == userId && r.CreatedAt > now.AddDays(-1), ct) >= MaxReportsPerDay)
            return new Outcome.LimitReached();

        db.SentenceReports.Add(new SentenceReport { UserId = userId, ClozeId = clozeId, Reason = reason, Comment = note, CreatedAt = now });
        if (!isAlternative && reason != SentenceReport.UnknownWord && !await db.HiddenClozes.AnyAsync(h => h.ClozeId == clozeId, ct))
            db.HiddenClozes.Add(new HiddenCloze { UserId = userId, ClozeId = clozeId, HiddenAt = now });
        await SaveIgnoringDuplicatesAsync(ct);
        return new Outcome.Ok();
    }

    // ---------- administratör ----------

    public async Task<List<AdminReportDto>> ListReportsAsync(bool resolved, CancellationToken ct)
    {
        var groups = await db.SentenceReports.AsNoTracking().Where(r => r.Resolved == resolved)
            .GroupBy(r => r.ClozeId)
            .Select(g => new { ClozeId = g.Key, Count = g.Count(), Latest = g.Max(r => r.CreatedAt) })
            .OrderByDescending(g => g.Count).ThenByDescending(g => g.Latest)
            .Take(100).ToListAsync(ct);
        if (groups.Count == 0) return [];

        var ids = groups.Select(g => g.ClozeId).ToList();
        var reports = await db.SentenceReports.AsNoTracking().Where(r => ids.Contains(r.ClozeId) && r.Resolved == resolved).ToListAsync(ct);
        var clozes = await db.Clozes.AsNoTracking().Where(c => ids.Contains(c.Id))
            .Select(c => new { c.Id, c.Answer, c.Disabled, c.Sentence.Text, c.Sentence.Translation, c.CharStart, c.CharLength }).ToDictionaryAsync(c => c.Id, ct);
        var alternatives = (await db.ClozeAlternatives.AsNoTracking().Where(a => ids.Contains(a.ClozeId)).OrderBy(a => a.Form)
            .Select(a => new { a.ClozeId, a.Form }).ToListAsync(ct)).ToLookup(a => a.ClozeId, a => a.Form);

        return groups.Select(g =>
        {
            var c = clozes[g.ClozeId];
            var s = Math.Clamp(c.CharStart, 0, c.Text.Length);
            var l = Math.Clamp(c.CharLength, 0, c.Text.Length - s);
            var mine = reports.Where(r => r.ClozeId == g.ClozeId).ToList();
            return new AdminReportDto(
                g.ClozeId, c.Text[..s] + "____" + c.Text[(s + l)..], c.Answer, c.Translation, c.Disabled, g.Count,
                mine.GroupBy(r => r.Reason).ToDictionary(x => x.Key, x => x.Count()),
                mine.Where(r => r.Comment is not null && r.Reason != SentenceReport.AlternativeAnswer).OrderByDescending(r => r.CreatedAt).Take(3).Select(r => r.Comment!).ToList(),
                Utc.Of(g.Latest),
                mine.Where(r => r.Reason == SentenceReport.AlternativeAnswer && r.Comment is not null).GroupBy(r => r.Comment!)
                    .OrderByDescending(x => x.Count()).ThenBy(x => x.Key, StringComparer.Ordinal).Take(10)
                    .Select(x => new AlternativeSuggestionDto(x.Key, x.Count())).ToList(),
                alternatives[g.ClozeId].ToList());
        }).ToList();
    }

    public async Task<int> ResolveReportsAsync(long clozeId, CancellationToken ct) =>
        await db.SentenceReports.Where(r => r.ClozeId == clozeId && !r.Resolved).ExecuteUpdateAsync(s => s.SetProperty(r => r.Resolved, true), ct);

    /// <summary>
    /// Godkänner ett ord som alternativ för luckan ("Godkänn som alternativ"). Samma validering och normalisering som rapporten.
    /// Är ordet en distraktor för samma lucka tas det bort därifrån: ett alternativ får aldrig visas som felaktigt val i Flerval.
    /// Rapporterna om just det svaret markeras som hanterade.
    /// </summary>
    public async Task<Outcome> AddAlternativeAsync(long clozeId, string? answer, CancellationToken ct)
    {
        var cloze = await db.Clozes.FirstOrDefaultAsync(c => c.Id == clozeId, ct);
        if (cloze is null) return new Outcome.NotFound();
        if (ValidateAlternative(answer, cloze.Answer, out var form) is { } problem) return new Outcome.Invalid(problem);

        if (!await db.ClozeAlternatives.AnyAsync(a => a.ClozeId == clozeId && a.Form == form, ct))
            db.ClozeAlternatives.Add(new ClozeAlternative { ClozeId = clozeId, Form = form, Source = ClozeAlternative.AdminSource, CreatedAt = clock.GetUtcNow().UtcDateTime });
        if (cloze.Distractors.Any(d => AnswerChecker.Normalize(d) == form))
            cloze.Distractors = cloze.Distractors.Where(d => AnswerChecker.Normalize(d) != form).ToList();
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); }   // samtidigt dubbeltryck: raden finns redan

        await db.SentenceReports.Where(r => r.ClozeId == clozeId && r.Reason == SentenceReport.AlternativeAnswer && r.Comment == form && !r.Resolved)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.Resolved, true), ct);
        return new Outcome.Ok();
    }

    public async Task<bool> RemoveAlternativeAsync(long clozeId, string form, CancellationToken ct) =>
        await db.ClozeAlternatives.Where(a => a.ClozeId == clozeId && a.Form == AnswerChecker.Normalize(form)).ExecuteDeleteAsync(ct) > 0;

    /// <summary>Stänger av (eller slår på) en mening för alla. Rapporterna om den markeras som hanterade när den stängs av.</summary>
    public async Task<bool> SetDisabledAsync(long clozeId, bool disabled, CancellationToken ct)
    {
        var changed = await db.Clozes.Where(c => c.Id == clozeId).ExecuteUpdateAsync(s => s.SetProperty(c => c.Disabled, disabled), ct);
        if (changed == 0) return false;
        if (disabled) await ResolveReportsAsync(clozeId, ct);
        return true;
    }

    /// <summary>En samtidig identisk skrivning (dubbeltryck) är inget fel: raden finns redan.</summary>
    private async Task SaveIgnoringDuplicatesAsync(CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); }
    }
}
