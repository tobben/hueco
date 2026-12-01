using System.Text.Json;
using Cloze.Api.Auth;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public class PlacementService(ClozeDb db, ICurrentUser currentUser, TimeProvider clock)
{
    public const int MaxStartRank = 50_000;
    private const int MaxAnswers = 60;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public abstract record Outcome
    {
        public sealed record Ok(PlacementResultDto Result) : Outcome;
        public sealed record Invalid(string Error) : Outcome;
    }

    /// <summary>Fyra meningar per frekvensband som användaren inte redan övat på. Svaren skickas aldrig till klienten.</summary>
    public async Task<PlacementStartDto> StartAsync(int courseId, CancellationToken ct)
    {
        var items = new List<PlacementItemDto>();
        for (var band = 0; band < Placement.Bands.Length; band++)
        {
            var (from, to) = Placement.Bands[band];
            var rows = await db.Clozes.AsNoTracking()
                .Where(z => z.Sentence.CourseId == courseId && z.GrammarTag == null && z.Rank >= from && z.Rank <= to)
                .Where(z => !z.Disabled && z.RetiredAt == null && !db.HiddenClozes.Any(h => h.ClozeId == z.Id) && !db.Cards.Any(c => c.ClozeId == z.Id))
                .OrderBy(_ => EF.Functions.Random())
                .Take(Placement.ItemsPerBand)
                .Select(z => new { z.Id, z.Answer, z.Distractors, z.Sentence.Text, z.CharStart, z.CharLength, z.Sentence.Translation })
                .ToListAsync(ct);

            foreach (var r in rows)
            {
                var start = Math.Clamp(r.CharStart, 0, r.Text.Length);
                var length = Math.Clamp(r.CharLength, 0, r.Text.Length - start);
                var options = r.Distractors
                    .Where(d => !string.Equals(d, r.Answer, StringComparison.OrdinalIgnoreCase))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Take(3).Append(r.Answer)
                    .OrderBy(_ => Random.Shared.Next()).ToList();
                items.Add(new PlacementItemDto(r.Id, r.Text[..start], r.Text[(start + length)..], r.Translation, options, band));
            }
        }
        return new PlacementStartDto(items, Placement.Bands.Select(b => new PlacementBandDto(b.From, b.To)).ToList());
    }

    /// <summary>Rättas på servern. Ett tomt svar ("vet inte") räknas som fel.</summary>
    public async Task<Outcome> SubmitAsync(int courseId, PlacementSubmitRequest req, CancellationToken ct)
    {
        var answers = req.Answers ?? [];
        if (answers.Count == 0) return new Outcome.Invalid("Inga svar.");
        if (answers.Count > MaxAnswers) return new Outcome.Invalid($"Högst {MaxAnswers} svar.");
        if (answers.Select(a => a.ClozeId).Distinct().Count() != answers.Count) return new Outcome.Invalid("Samma mening besvarad flera gånger.");

        var ids = answers.Select(a => a.ClozeId).ToList();
        var clozes = await db.Clozes.AsNoTracking()
            .Where(z => ids.Contains(z.Id) && z.Sentence.CourseId == courseId)
            .Select(z => new { z.Id, z.Rank, z.Answer })
            .ToDictionaryAsync(z => z.Id, ct);
        if (clozes.Count != answers.Count) return new Outcome.Invalid("Okänd mening i svaren.");

        var items = new int[Placement.Bands.Length];
        var correct = new int[Placement.Bands.Length];
        foreach (var a in answers)
        {
            var c = clozes[a.ClozeId];
            var band = Placement.BandIndex(c.Rank);
            if (band < 0) return new Outcome.Invalid("Meningen hör inte till placeringstestet.");
            items[band]++;
            if (AnswerChecker.Check(PlayMode.Choice, a.Answer, c.Answer) == Verdict.Correct) correct[band]++;
        }

        var bands = Placement.Bands.Select((b, i) => new BandResult(b.From, b.To, items[i], correct[i])).ToList();
        var estimate = Placement.Estimate(bands);

        var row = new PlacementResult
        {
            UserId = currentUser.Required(),
            CourseId = courseId,
            TakenAt = clock.GetUtcNow().UtcDateTime,
            Vocabulary = estimate.Vocabulary,
            Cefr = estimate.Cefr,
            Partial = estimate.Partial,
            SuggestedStartRank = estimate.SuggestedStartRank,
            Items = answers.Count,
            Correct = correct.Sum(),
            BandsJson = JsonSerializer.Serialize(bands.Select(b => new { b.FromRank, b.ToRank, b.Items, b.Correct }), Json),
        };
        db.PlacementResults.Add(row);
        await db.SaveChangesAsync(ct);
        return new Outcome.Ok(ToDto(row));
    }

    public async Task<List<PlacementResultDto>> ListAsync(int courseId, CancellationToken ct)
    {
        var rows = await db.PlacementResults.AsNoTracking().Where(p => p.CourseId == courseId)
            .OrderByDescending(p => p.TakenAt).ThenByDescending(p => p.Id).ToListAsync(ct);
        return rows.Select(ToDto).ToList();
    }

    /// <summary>Alla resultat för alla kurser (för dataexport).</summary>
    public async Task<List<PlacementResultDto>> ListAllAsync(CancellationToken ct) =>
        (await db.PlacementResults.AsNoTracking().OrderBy(p => p.TakenAt).ToListAsync(ct)).Select(ToDto).ToList();

    /// <summary>Returnerar false om användaren inte är inskriven i kursen.</summary>
    public async Task<bool> SetStartRankAsync(int courseId, int startRank, CancellationToken ct)
    {
        var userId = currentUser.Required();
        var uc = await db.UserCourses.FirstOrDefaultAsync(x => x.UserId == userId && x.CourseId == courseId, ct);
        if (uc is null) return false;
        uc.StartRank = startRank;
        await db.SaveChangesAsync(ct);
        return true;
    }

    private static PlacementResultDto ToDto(PlacementResult p)
    {
        var raw = JsonSerializer.Deserialize<List<BandRaw>>(p.BandsJson, Json) ?? [];
        var bands = raw.Select(b => new PlacementBandResultDto(b.FromRank, b.ToRank, b.Items, b.Correct,
            Math.Round(Placement.KnownShare(b.Correct, b.Items), 3))).ToList();
        return new PlacementResultDto(p.Id, Utc.Of(p.TakenAt), p.Vocabulary, p.Cefr, p.Partial, p.SuggestedStartRank, p.Items, p.Correct, bands);
    }

    private sealed record BandRaw(int FromRank, int ToRank, int Items, int Correct);
}
