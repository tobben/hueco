using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public class ReviewService(ClozeDb db, SettingsService settingsService, TimeProvider clock)
{
    public abstract record Outcome
    {
        public sealed record Ok(ReviewResponse Response) : Outcome;
        public sealed record Invalid(string Error) : Outcome;
        public sealed record NotFound : Outcome;
    }

    public async Task<Outcome> SubmitAsync(ReviewRequest req, CancellationToken ct)
    {
        if (!PlayModeExtensions.TryParse(req.Mode, out var mode))
            return new Outcome.Invalid("mode måste vara choice, type eller listen.");
        if (req.ElapsedMs < 0) return new Outcome.Invalid("elapsedMs får inte vara negativ.");
        if (req.ClientId is { Length: > 64 }) return new Outcome.Invalid("clientId är för långt.");
        if (req.Answer is { Length: > 200 }) return new Outcome.Invalid("answer är för långt.");

        var cloze = await db.Clozes.AsNoTracking().FirstOrDefaultAsync(c => c.Id == req.ClozeId, ct);
        if (cloze is null) return new Outcome.NotFound();

        var card = await db.Cards.FirstOrDefaultAsync(c => c.ClozeId == req.ClozeId, ct);

        // Idempotens: samma clientId en gång till (offline-kön skickade om) ger samma svar utan ny skrivning.
        if (!string.IsNullOrEmpty(req.ClientId))
        {
            var previous = await db.ReviewLogs.AsNoTracking().FirstOrDefaultAsync(l => l.ClientId == req.ClientId, ct);
            if (previous is not null && card is not null)
            {
                return new Outcome.Ok(new ReviewResponse(
                    previous.Verdict, RatingName((Rating)previous.Rating), cloze.Answer,
                    Utc.Of(card.Due), (int)Math.Round((card.Due - (card.LastReview ?? card.Due)).TotalDays)));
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

        var verdict = AnswerChecker.Check(mode, req.Answer, cloze.Answer);
        var rating = RatingDeriver.Derive(verdict, mode, req.ElapsedMs, req.HintUsed);

        var wasNew = card is null;
        if (card is null)
        {
            card = new Card { ClozeId = cloze.Id, State = CardState.New, Due = answeredAt };
            db.Cards.Add(card);
        }

        var result = scheduler.Review(card.ToMemory(), rating, answeredAt);
        card.Apply(result);

        db.ReviewLogs.Add(new ReviewLog
        {
            ClozeId = cloze.Id,
            Mode = mode.ToWire(),
            Rating = (int)rating,
            Verdict = VerdictName(verdict),
            Answer = req.Answer,
            ElapsedMs = req.ElapsedMs,
            HintUsed = req.HintUsed,
            WasNew = wasNew,
            ReviewedAt = answeredAt,
            ClientId = string.IsNullOrEmpty(req.ClientId) ? null : req.ClientId,
        });

        await db.SaveChangesAsync(ct);

        return new Outcome.Ok(new ReviewResponse(VerdictName(verdict), RatingName(rating), cloze.Answer, Utc.Of(result.Due), result.IntervalDays));
    }

    public async Task<KnownResponse?> MarkKnownAsync(long clozeId, CancellationToken ct)
    {
        if (!await db.Clozes.AnyAsync(c => c.Id == clozeId, ct)) return null;

        var now = clock.GetUtcNow().UtcDateTime;
        var settings = await settingsService.GetAsync(ct);
        var scheduler = new FsrsScheduler(new FsrsParameters { RequestRetention = settings.TargetRetention });

        var card = await db.Cards.FirstOrDefaultAsync(c => c.ClozeId == clozeId, ct);
        if (card is null)
        {
            card = new Card { ClozeId = clozeId, State = CardState.New, Due = now };
            db.Cards.Add(card);
        }

        var result = scheduler.MarkKnown(card.ToMemory(), now);
        card.Apply(result);
        await db.SaveChangesAsync(ct);
        return new KnownResponse(Utc.Of(result.Due), result.IntervalDays);
    }

    public static string VerdictName(Verdict v) => v.ToString().ToLowerInvariant();
    public static string RatingName(Rating r) => r.ToString().ToLowerInvariant();
}
