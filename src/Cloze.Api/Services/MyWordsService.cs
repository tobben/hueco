using System.Text;
using Cloze.Api.Auth;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// "Mina ord" (ADR 0014): ord användaren sparat ur ordboken, och samlingen <see cref="Slug"/> som tränar meningar med just de orden.
/// Samlingen är virtuell: den har inga egna <c>Cloze</c>-rader utan väljer befintliga luckor (frekvensluckor, inte grammatikspår) vars
/// <c>Word.Lemma</c> är ett sparat lemma. Ett sparat ord är alltså ett lemma, och alla dess former räknas.
/// </summary>
public class MyWordsService(ClozeDb db, ICurrentUser currentUser, LookupService lookup, TimeProvider clock)
{
    /// <summary>Samlingens id i <c>/collections</c>, <c>/session?collection=</c> och Anki-exporten.</summary>
    public const string Slug = "mina-ord";
    public const string DisplayName = "Mina ord";
    /// <summary>Högst så många sparade ord per användare och kurs. Fler ger 409 <c>words_limit</c>.</summary>
    public const int MaxWords = 500;

    /// <summary>Luckor i frekvenssamlingarna vars lemma användaren sparat (tomt om inga ord sparats). Användarfiltret på <c>UserWords</c> gör att det aldrig läcker mellan konton.</summary>
    public static IQueryable<Cloze.Data.Cloze> OfMyWords(IQueryable<Cloze.Data.Cloze> q, ClozeDb db, int courseId) =>
        q.Where(z => z.GrammarTag == null && db.UserWords.Any(w => w.CourseId == courseId && w.Lemma == z.Word.Lemma));

    public abstract record SaveOutcome
    {
        public sealed record Saved(UserWordDto Word) : SaveOutcome;
        public sealed record Invalid : SaveOutcome;
        public sealed record Unknown : SaveOutcome;
        public sealed record LimitReached : SaveOutcome;
    }

    public async Task<UserWordsDto> ListAsync(int courseId, CancellationToken ct)
    {
        var rows = await db.UserWords.AsNoTracking().Where(w => w.CourseId == courseId).OrderByDescending(w => w.SavedAt).ThenBy(w => w.Lemma).ToListAsync(ct);
        return new UserWordsDto(await ToDtosAsync(rows, courseId, ct), MaxWords);
    }

    public async Task<SaveOutcome> SaveAsync(int courseId, string? raw, long? sourceClozeId, CancellationToken ct)
    {
        if (LookupService.Normalize(raw) is not { } form) return new SaveOutcome.Invalid();
        // Ordet måste finnas i ordboken: det är det som ger ett grundform att matcha mot, och hindrar att samlingen fylls med skräp.
        if (await lookup.LookupAsync(courseId, form, ct) is not LookupService.Outcome.Found found) return new SaveOutcome.Unknown();
        var lemma = found.Result.Lemma.Normalize(NormalizationForm.FormC);

        var existing = await db.UserWords.FirstOrDefaultAsync(w => w.CourseId == courseId && w.Lemma == lemma, ct);
        if (existing is null)
        {
            if (await db.UserWords.CountAsync(w => w.CourseId == courseId, ct) >= MaxWords) return new SaveOutcome.LimitReached();
            // Källan är bara en ledtråd: en okänd lucka sparas som ingen källa.
            long? source = sourceClozeId is { } id && await db.Clozes.AnyAsync(z => z.Id == id && z.Sentence.CourseId == courseId, ct) ? id : null;
            existing = new UserWord { UserId = currentUser.Required(), CourseId = courseId, Lemma = lemma, Form = form, SavedAt = clock.GetUtcNow().UtcDateTime, SourceClozeId = source };
            db.UserWords.Add(existing);
            try { await db.SaveChangesAsync(ct); }
            catch (DbUpdateException)
            {
                // Två samtidiga PUT för samma ord: den andra vann, och resultatet är detsamma (idempotent).
                db.Entry(existing).State = EntityState.Detached;
                existing = await db.UserWords.AsNoTracking().FirstAsync(w => w.CourseId == courseId && w.Lemma == lemma, ct);
            }
        }
        return new SaveOutcome.Saved((await ToDtosAsync([existing], courseId, ct))[0]);
    }

    /// <summary>Tar bort ordet (lemmat). Idempotent: ett ord som inte är sparat är redan borta.</summary>
    public async Task RemoveAsync(int courseId, string? raw, CancellationToken ct)
    {
        var trimmed = (raw ?? "").Trim().Normalize(NormalizationForm.FormC);
        if (trimmed.Length is 0 or > LookupService.MaxWordLength) return;
        var lower = trimmed.ToLowerInvariant();
        await db.UserWords.Where(w => w.CourseId == courseId && (w.Lemma == trimmed || w.Lemma == lower)).ExecuteDeleteAsync(ct);
    }

    public async Task<IReadOnlyList<ExportWordDto>> ExportAsync(CancellationToken ct) =>
        await db.UserWords.AsNoTracking().OrderBy(w => w.SavedAt).ThenBy(w => w.Lemma)
            .Select(w => new ExportWordDto(w.CourseId, w.Lemma, w.Form, w.SavedAt, w.SourceClozeId)).ToListAsync(ct);

    /// <summary>Antal meningar, sedda och inlärda för samlingen. Null om användaren inte sparat några ord (då visas ingen samling).</summary>
    public async Task<CollectionDto?> CollectionAsync(int courseId, CancellationToken ct)
    {
        var count = await db.UserWords.CountAsync(w => w.CourseId == courseId, ct);
        if (count == 0) return null;
        // Samma mening kan ligga i flera samlingar (topp 1 000 och topp 5 000): räkna den en gång per ord.
        var clozes = OfMyWords(db.Clozes.AsNoTracking().Where(z => z.Sentence.CourseId == courseId && !z.Disabled && z.RetiredAt == null), db, courseId);
        var total = await clozes.Select(z => new { z.SentenceId, z.WordId }).Distinct().CountAsync(ct);
        var seen = await db.Cards.AsNoTracking().Where(c => clozes.Any(z => z.Id == c.ClozeId)).Select(c => new { c.Cloze.SentenceId, c.Cloze.WordId }).Distinct().CountAsync(ct);
        var learned = await db.Cards.AsNoTracking().Where(c => c.State == CardState.Review && c.Stability >= Mastery.LearnedStabilityDays && clozes.Any(z => z.Id == c.ClozeId))
            .Select(c => new { c.Cloze.SentenceId, c.Cloze.WordId }).Distinct().CountAsync(ct);
        return new CollectionDto(Slug, DisplayName, total, seen, learned, "personal", $"{count} sparade ord. Tränar meningar där just de orden är luckan.");
    }

    private async Task<List<UserWordDto>> ToDtosAsync(IReadOnlyList<UserWord> rows, int courseId, CancellationToken ct)
    {
        if (rows.Count == 0) return [];
        var lemmas = rows.Select(r => r.Lemma).ToList();
        var lowers = lemmas.Select(l => l.ToLowerInvariant()).Distinct().ToList();
        var glosses = (await db.WordGlosses.AsNoTracking().Where(g => g.CourseId == courseId && lowers.Contains(g.Form)).ToListAsync(ct))
            .Where(g => g.Glosses.Count > 0).GroupBy(g => g.Form).ToDictionary(g => g.Key, g => g.OrderBy(x => x.Sense).First());
        var sentences = (await OfMyWords(db.Clozes.AsNoTracking().Where(z => z.Sentence.CourseId == courseId && !z.Disabled && z.RetiredAt == null && !db.HiddenClozes.Any(h => h.ClozeId == z.Id)), db, courseId)
                .Where(z => lemmas.Contains(z.Word.Lemma))
                .Select(z => new { z.Word.Lemma, z.SentenceId }).Distinct().ToListAsync(ct))
            .GroupBy(x => x.Lemma).ToDictionary(g => g.Key, g => g.Count());
        return rows.Select(r =>
        {
            glosses.TryGetValue(r.Lemma.ToLowerInvariant(), out var g);
            return new UserWordDto(r.Lemma, r.Form, g?.PartOfSpeech ?? "", g?.Glosses ?? [], r.SavedAt, sentences.GetValueOrDefault(r.Lemma), r.SourceClozeId);
        }).ToList();
    }
}
