using Cloze.Api.Auth;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public class ReviewService(ClozeDb db, SettingsService settingsService, WordLists wordLists, ICurrentUser currentUser, TimeProvider clock)
{
    /// <summary>Samtidiga skrivningar till samma kort löses genom att försöka om. Varje varv låter minst en av dem lyckas.</summary>
    private const int MaxAttempts = 12;

    private async Task BackOffAsync(CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        await Task.Delay(Random.Shared.Next(3, 25), ct);   // jitter så att de inte kolliderar i takt igen
    }

    public abstract record Outcome
    {
        public sealed record Ok(ReviewResponse Response) : Outcome;
        public sealed record Invalid(string Error) : Outcome;
        public sealed record NotFound : Outcome;
    }

    /// <summary>
    /// Två samtidiga första repetitioner av samma kort (dubbeltryck, eller offline-kön som skickas medan användaren spelar)
    /// kolliderar på <c>PK_Cards</c>. Den som förlorar försöker om och lägger då sin repetition ovanpå den andras kort,
    /// vilket är samma resultat som om de hade kommit efter varandra.
    /// </summary>
    public async Task<Outcome> SubmitAsync(ReviewRequest req, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            try { return await SubmitOnceAsync(req, ct); }
            catch (DbUpdateException) when (attempt < MaxAttempts) { await BackOffAsync(ct); }
        }
    }

    private async Task<Outcome> SubmitOnceAsync(ReviewRequest req, CancellationToken ct)
    {
        if (!PlayModeExtensions.TryParse(req.Mode, out var mode))
            return new Outcome.Invalid("mode måste vara choice, type, listen, translate eller dictate.");
        if (req.ElapsedMs < 0) return new Outcome.Invalid("elapsedMs får inte vara negativ.");
        if (req.ClientId is { Length: > 64 }) return new Outcome.Invalid("clientId är för långt.");
        if (req.Answer is { Length: > 200 }) return new Outcome.Invalid("answer är för långt.");

        var userId = currentUser.Required();
        var cloze = await db.Clozes.AsNoTracking().Where(c => c.Id == req.ClozeId)
            .Select(c => new { c.Id, c.Answer, c.CharStart, c.CharLength, Reference = c.Sentence.Text, CourseId = c.Sentence.CourseId, c.GrammarTag }).FirstOrDefaultAsync(ct);
        // En användare kan bara repetera kurser hen är inskriven i.
        if (cloze is null || !await db.UserCourses.AnyAsync(uc => uc.UserId == userId && uc.CourseId == cloze.CourseId, ct))
            return new Outcome.NotFound();

        var card = await db.Cards.FirstOrDefaultAsync(c => c.ClozeId == req.ClozeId, ct);

        // Idempotens: samma clientId en gång till (offline-kön skickade om) ger samma svar utan ny skrivning.
        if (!string.IsNullOrEmpty(req.ClientId))
        {
            var previous = await db.ReviewLogs.AsNoTracking().FirstOrDefaultAsync(l => l.ClientId == req.ClientId, ct);
            if (previous is not null && card is not null)
            {
                return new Outcome.Ok(new ReviewResponse(
                    previous.Verdict, RatingName((Rating)previous.Rating), cloze.Answer,
                    Utc.Of(card.Due), (int)Math.Round((card.Due - (card.LastReview ?? card.Due)).TotalDays),
                    Mastery.Percent(card.State, card.Stability), previous.Points));
            }
        }

        var now = clock.GetUtcNow().UtcDateTime;
        var answeredAt = now;
        if (req.AnsweredAt is { } claimed)
        {
            var c = claimed.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(claimed, DateTimeKind.Utc) : claimed.ToUniversalTime();
            // Offline-svar får vara upp till en vecka gamla; framtida tider avvisas tyst.
            if (c <= now.AddMinutes(5) && c >= now.AddDays(-7)) answeredAt = c > now ? now : c;
        }

        var settings = await settingsService.GetAsync(ct);
        var scheduler = new FsrsScheduler(new FsrsParameters { RequestRetention = settings.TargetRetention });

        AccentModeExtensions.TryParse(settings.Accents, out var accents);
        Verdict verdict;
        Rating rating;
        string? alternative = null;
        if (mode == PlayMode.Dictate)
        {
            // Diktamen (E14-05): hela meningen rättas ordvis, men betyget gäller målordet (luckan). Bara accentläget påverkar; se GradeDictation.
            var (dictation, grading) = AnswerChecker.GradeDictation(req.Answer, cloze.Reference, new GradingContext(accents), cloze.CharStart, cloze.CharLength);
            verdict = dictation.Verdict;
            rating = RatingDeriver.DeriveDictation(dictation, req.ElapsedMs, req.HintUsed, grading.Lenient);
        }
        else
        {
            // Flerval släpper bara igenom exakt träff: ordlista och alternativ behövs inte (och kostar inget).
            // Grammatikluckor: en saknad accent är ofta en annan person eller ett annat tempus (entro/entró) och förlåts aldrig.
            var context = new GradingContext(accents, AccentsMatter: cloze.GrammarTag is not null);
            if (mode != PlayMode.Choice)
            {
                var alternatives = await db.ClozeAlternatives.AsNoTracking().Where(a => a.ClozeId == cloze.Id).Select(a => a.Form).ToListAsync(ct);
                context = new GradingContext(accents, await wordLists.GetAsync(cloze.CourseId, ct), alternatives, cloze.GrammarTag is not null);
            }
            var grading = AnswerChecker.Grade(mode, req.Answer, cloze.Answer, cloze.Reference, context);
            verdict = grading.Verdict;
            alternative = grading.Alternative;
            rating = RatingDeriver.Derive(grading, mode, req.ElapsedMs, req.HintUsed, Math.Max(1, AnswerChecker.Words(req.Answer).Count));
        }

        var wasNew = card is null;
        if (card is null)
        {
            card = new Card { UserId = userId, ClozeId = cloze.Id, State = CardState.New, Due = answeredAt };
            db.Cards.Add(card);
        }

        // För tidig repetition (kortet förfaller först om mer än 12 timmar) ger halva poängen.
        var early = !wasNew && card.Due - answeredAt > Scoring.EarlyThreshold;
        var before = wasNew ? null : CardSnapshot.Of(card).ToJson();
        var result = scheduler.Review(card.ToMemory(), rating, answeredAt);
        card.Apply(result);
        var masteryAfter = Mastery.Percent(result.Memory);
        var points = Scoring.Points(verdict, mode, masteryAfter, req.HintUsed, early);

        db.ReviewLogs.Add(new ReviewLog
        {
            UserId = userId,
            CourseId = cloze.CourseId,
            ClozeId = cloze.Id,
            Mode = mode.ToWire(),
            Rating = (int)rating,
            Verdict = VerdictName(verdict),
            Points = points,
            Answer = req.Answer,
            ElapsedMs = req.ElapsedMs,
            HintUsed = req.HintUsed,
            WasNew = wasNew,
            ReviewedAt = answeredAt,
            ClientId = string.IsNullOrEmpty(req.ClientId) ? null : req.ClientId,
            BeforeJson = before,
        });

        await db.SaveChangesAsync(ct);

        return new Outcome.Ok(new ReviewResponse(VerdictName(verdict), RatingName(rating), cloze.Answer, Utc.Of(result.Due), result.IntervalDays, masteryAfter, points, alternative));
    }

    /// <summary>Hur länge efter svaret det går att ångra. Gränssnittet erbjuder det bara i några sekunder; servern är generösare.</summary>
    public static readonly TimeSpan UndoWindow = TimeSpan.FromMinutes(2);

    public enum UndoOutcome { Done, NotFound, TooLate, NotLatest, Unsupported }

    /// <summary>
    /// Ångrar ett svar: kortet återställs till tillståndet före svaret och loggraden tas bort (poäng och statistik följer med).
    /// Bara det senaste svaret på kortet kan ångras, och bara om kortet inte ändrats sedan (till exempel via "kan redan").
    /// </summary>
    public async Task<UndoOutcome> UndoAsync(string clientId, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            try { return await UndoOnceAsync(clientId, ct); }
            catch (DbUpdateException) when (attempt < MaxAttempts) { await BackOffAsync(ct); }
        }
    }

    private async Task<UndoOutcome> UndoOnceAsync(string clientId, CancellationToken ct)
    {
        var log = await db.ReviewLogs.FirstOrDefaultAsync(l => l.ClientId == clientId, ct);
        if (log is null) return UndoOutcome.NotFound;
        if (clock.GetUtcNow().UtcDateTime - log.ReviewedAt > UndoWindow) return UndoOutcome.TooLate;

        var newer = await db.ReviewLogs.AnyAsync(l => l.ClozeId == log.ClozeId
            && (l.ReviewedAt > log.ReviewedAt || (l.ReviewedAt == log.ReviewedAt && l.Id > log.Id)), ct);
        var card = await db.Cards.FirstOrDefaultAsync(c => c.ClozeId == log.ClozeId, ct);
        // LastReview måste fortfarande vara det här svarets tid; annars har kortet ändrats på annat sätt efteråt.
        if (newer || card is null || card.LastReview != log.ReviewedAt) return UndoOutcome.NotLatest;

        if (log.WasNew) db.Cards.Remove(card);
        else
        {
            var snapshot = CardSnapshot.FromJson(log.BeforeJson);
            if (snapshot is null) return UndoOutcome.Unsupported;
            snapshot.RestoreTo(card);
        }
        db.ReviewLogs.Remove(log);
        await db.SaveChangesAsync(ct);
        return UndoOutcome.Done;
    }

    public async Task<KnownResponse?> MarkKnownAsync(long clozeId, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            try { return await MarkKnownOnceAsync(clozeId, ct); }
            catch (DbUpdateException) when (attempt < MaxAttempts) { await BackOffAsync(ct); }
        }
    }

    private async Task<KnownResponse?> MarkKnownOnceAsync(long clozeId, CancellationToken ct)
    {
        var userId = currentUser.Required();
        var courseId = await db.Clozes.AsNoTracking().Where(c => c.Id == clozeId)
            .Select(c => (int?)c.Sentence.CourseId).FirstOrDefaultAsync(ct);
        if (courseId is null || !await db.UserCourses.AnyAsync(uc => uc.UserId == userId && uc.CourseId == courseId, ct)) return null;

        var now = clock.GetUtcNow().UtcDateTime;
        var settings = await settingsService.GetAsync(ct);
        var scheduler = new FsrsScheduler(new FsrsParameters { RequestRetention = settings.TargetRetention });

        var card = await db.Cards.FirstOrDefaultAsync(c => c.ClozeId == clozeId, ct);
        if (card is null)
        {
            card = new Card { UserId = userId, ClozeId = clozeId, State = CardState.New, Due = now };
            db.Cards.Add(card);
        }

        var result = scheduler.MarkKnown(card.ToMemory(), now);
        card.Apply(result);
        await db.SaveChangesAsync(ct);
        return new KnownResponse(Utc.Of(result.Due), result.IntervalDays, Mastery.Percent(result.Memory));
    }

    public static string VerdictName(Verdict v) => v.ToString().ToLowerInvariant();
    public static string RatingName(Rating r) => r.ToString().ToLowerInvariant();
}
