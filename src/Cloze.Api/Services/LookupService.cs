using System.Text;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Ordslagning (E3): ett ord ur en mening till grundform, ordklass, översättningar och frekvens, ur den inbyggda ordboken (<c>WordGlosses</c>).
/// Ordet normaliseras (NFC, gemener); ordformen slås upp som den är, och en böjd form pekar på sin grundform (<c>vive</c> -> <c>vivir</c>).
/// Tjänsten vet inte i vilken fas av en runda anropet görs: att bara orden i en besvarad mening går att trycka på är klientens ansvar
/// (och facit finns redan i kortet som klienten fått, för rättning offline), se ADR 0012.
/// </summary>
public class LookupService(ClozeDb db)
{
    public const int MaxWordLength = 64;

    public static readonly LookupSourceDto Source = new(
        "Wiktionary via doozan/spanish_data", "CC BY-SA 3.0", "https://github.com/doozan/spanish_data", "https://creativecommons.org/licenses/by-sa/3.0/");

    public abstract record Outcome
    {
        public sealed record Found(LookupDto Result) : Outcome;
        public sealed record Unknown : Outcome;
        public sealed record Invalid : Outcome;
    }

    /// <summary>Gemener och NFC. Null om ordet är tomt eller längre än <see cref="MaxWordLength"/> tecken (före normaliseringen).</summary>
    public static string? Normalize(string? raw)
    {
        var trimmed = (raw ?? "").Trim();
        if (trimmed.Length is 0 or > MaxWordLength) return null;
        return trimmed.Normalize(NormalizationForm.FormC).ToLowerInvariant();
    }

    public async Task<Outcome> LookupAsync(int courseId, string? raw, CancellationToken ct)
    {
        if (Normalize(raw) is not { } word) return new Outcome.Invalid();

        var own = await db.WordGlosses.AsNoTracking().Where(g => g.CourseId == courseId && g.Form == word).OrderBy(g => g.Sense).ToListAsync(ct);
        if (own.Count == 0) return new Outcome.Unknown();

        List<WordGloss> senses;
        string? inflectedFrom = null;
        string? relation = null;
        if (own[0].Glosses.Count > 0) senses = own;
        else
        {
            // Pekare: visa grundformens poster, med ordklassen som formen oftast har i korpusen först.
            var lemmaKey = own[0].Lemma.Normalize(NormalizationForm.FormC).ToLowerInvariant();
            var preferred = own[0].PartOfSpeech;
            senses = (await db.WordGlosses.AsNoTracking().Where(g => g.CourseId == courseId && g.Form == lemmaKey).ToListAsync(ct))
                .Where(g => g.Glosses.Count > 0)
                .OrderBy(g => g.PartOfSpeech == preferred ? 0 : 1).ThenBy(g => g.Sense).ToList();
            if (senses.Count == 0) return new Outcome.Unknown();
            inflectedFrom = senses[0].Lemma;
            relation = own[0].Relation;
        }

        var lemma = senses[0].Lemma;
        var lemmaLower = lemma.Normalize(NormalizationForm.FormC).ToLowerInvariant();
        // Raden bär ordets rang (det bästa av grundformens, lemmatiseringens och formens egen), annars grundformens ur frekvenslistan.
        var rank = own[0].Rank ?? await db.LemmaFrequencies.AsNoTracking().Where(f => f.CourseId == courseId && f.Lemma == lemmaLower)
            .Select(f => (int?)f.Rank).FirstOrDefaultAsync(ct);

        var first = senses[0];
        return new Outcome.Found(new LookupDto(
            word, lemma, first.PartOfSpeech, first.Glosses, first.Gender, rank, inflectedFrom, relation,
            senses.Skip(1).Select(s => new LookupSenseDto(s.PartOfSpeech, s.Gender, s.Glosses)).ToList(),
            Source));
    }
}
