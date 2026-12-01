using System.Text;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Services;

/// <summary>Omfånget för en Anki-export (se docs/API.md).</summary>
public enum AnkiScope { Learned, Seen, Hard, Collection }

/// <summary>
/// Bygger frågan bakom <c>GET /me/export/anki</c> och skriver filen rad för rad. Användarens kort filtreras av de globala frågefiltren
/// (<see cref="Card"/>, <see cref="HiddenCloze"/>, <see cref="CardNote"/>), så en annan användares data syns aldrig. Dolda och avstängda meningar tas aldrig med.
/// </summary>
public class AnkiExportService(ClozeDb db, IOptions<SecurityOptions> security)
{
    /// <summary>Hur många av de svåraste korten "hard" tar med (samma idé som fokus=hard i rundan, fast större än en runda).</summary>
    public const int HardLimit = 200;

    public int MaxRows => Math.Max(1, security.Value.AnkiExportMaxRows);

    public static bool TryParseScope(string? s, out AnkiScope scope)
    {
        scope = default;
        switch (s)
        {
            case "learned": scope = AnkiScope.Learned; return true;
            case "seen": scope = AnkiScope.Seen; return true;
            case "hard": scope = AnkiScope.Hard; return true;
            case "collection": scope = AnkiScope.Collection; return true;
            default: return false;
        }
    }

    private IQueryable<Cloze.Data.Cloze> Query(AnkiScope scope, string? collection, int courseId)
    {
        var q = db.Clozes.AsNoTracking()
            .Where(z => z.Sentence.CourseId == courseId && !z.Disabled && !db.HiddenClozes.Any(h => h.ClozeId == z.Id));
        switch (scope)
        {
            case AnkiScope.Learned:
                q = q.Where(z => db.Cards.Any(c => c.ClozeId == z.Id && c.State == CardState.Review && c.Stability >= Mastery.LearnedStabilityDays));
                break;
            case AnkiScope.Seen:
                q = q.Where(z => db.Cards.Any(c => c.ClozeId == z.Id));
                break;
            case AnkiScope.Hard:
                q = q.Where(z => db.Cards.Any(c => c.ClozeId == z.Id && c.Reps >= 2));
                break;
            case AnkiScope.Collection:
                // En hel samling är nytt innehåll (inte kort man redan har): indragna luckor (ADR 0021) tas inte med. Övriga omfång bygger på användarens egna kort
                // och behåller indragna luckor: det man redan övat är ens egen historik och ska inte försvinna ur exporten.
                q = q.Where(z => z.RetiredAt == null);
                q = collection == MyWordsService.Slug ? MyWordsService.OfMyWords(q, db, courseId) : q.Where(z => z.Collection == collection);
                break;
        }
        return scope == AnkiScope.Hard
            ? q.OrderByDescending(z => db.Cards.Where(c => c.ClozeId == z.Id).Select(c => c.Difficulty).FirstOrDefault())
                .ThenByDescending(z => db.Cards.Where(c => c.ClozeId == z.Id).Select(c => c.Lapses).FirstOrDefault())
                .ThenBy(z => z.Id).Take(HardLimit)
            : q.OrderBy(z => z.Rank).ThenBy(z => z.Id);
    }

    /// <summary>Antal rader, men aldrig mer än <c>MaxRows + 1</c>: det räcker för att veta om taket överskrids utan att räkna hela biblioteket.</summary>
    public Task<int> CountAsync(AnkiScope scope, string? collection, int courseId, CancellationToken ct) =>
        Query(scope, collection, courseId).Take(MaxRows + 1).CountAsync(ct);

    /// <summary>Skriver filhuvudet och sedan en rad per kort, direkt till <paramref name="output"/>. Inget bygger hela filen i minnet.</summary>
    public async Task WriteAsync(Stream output, AnkiScope scope, string? collection, int courseId, bool withTags, CancellationToken ct)
    {
        // Egna anteckningar hör till användarens egna kort; en samling är allas meningar, så den får inga anteckningar.
        var withNote = scope != AnkiScope.Collection;
        var rows = Query(scope, collection, courseId).Select(z => new
        {
            z.Id, z.SentenceId, z.Sentence.Text, z.CharStart, z.CharLength, z.Answer, z.Sentence.Translation,
            z.Sentence.AuthorEs, z.Sentence.AuthorEn, z.Sentence.License, z.Word.Lemma, z.Word.PartOfSpeech, z.Collection,
            State = db.Cards.Where(c => c.ClozeId == z.Id).Select(c => (CardState?)c.State).FirstOrDefault(),
            Stability = db.Cards.Where(c => c.ClozeId == z.Id).Select(c => (double?)c.Stability).FirstOrDefault(),
            Note = withNote ? db.CardNotes.Where(n => n.ClozeId == z.Id).Select(n => n.Text).FirstOrDefault() : null,
        }).AsAsyncEnumerable();

        await using var w = new StreamWriter(output, new UTF8Encoding(false), 16 * 1024, leaveOpen: true) { NewLine = "\n" };
        await w.WriteAsync(AnkiFormat.Header(withTags));
        var n = 0;
        await foreach (var r in rows.WithCancellation(ct))
        {
            int? mastery = r.State is { } st && r.Stability is { } stab ? Mastery.Percent(st, stab) : null;
            var line = AnkiFormat.Row(new AnkiFormat.Card(r.Id, r.SentenceId, r.Text, r.CharStart, r.CharLength, r.Answer, r.Translation,
                r.AuthorEs, r.AuthorEn, r.License, r.Lemma, r.PartOfSpeech, r.Collection, mastery, r.Note), withTags, withNote);
            if (line is null) continue;
            await w.WriteAsync(line);
            await w.WriteAsync('\n');
            if (++n % 256 == 0) await w.FlushAsync(ct);
        }
        await w.FlushAsync(ct);
    }
}
