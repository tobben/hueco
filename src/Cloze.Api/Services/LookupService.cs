using System.Text;
using Cloze.Core.Lexicon;
using Cloze.Data;

namespace Cloze.Api.Services;

/// <summary>
/// Ordslagning (E3): ett ord ur en mening till grundform, ordklass, översättningar och frekvens, ur den inbyggda ordboken (<c>WordGlosses</c>).
/// Ordet normaliseras (NFC, gemener, utan skiljetecken i kanterna); ordformen slås upp som den är, och en böjd form pekar på sin grundform (<c>vive</c> -> <c>vivir</c>).
/// Ett ord som ordboken inte har får en deterministisk fallback-kedja (accent, böjning, enklitiska pronomen, diminutiv, sammandragning, namn, tal) och till sist ett
/// vänligt svar med förslag, aldrig en återvändsgränd: se <see cref="LookupResolver"/> och ADR 0023.
/// Tjänsten vet inte i vilken fas av en runda anropet görs: att bara orden i en besvarad mening går att trycka på är klientens ansvar
/// (och facit finns redan i kortet som klienten fått, för rättning offline), se ADR 0012.
/// </summary>
public class LookupService(ClozeDb db)
{
    public const int MaxWordLength = SpanishText.MaxWordLength;

    public static readonly LookupSourceDto Source = new(
        "Wiktionary via doozan/spanish_data", "CC BY-SA 3.0", "https://github.com/doozan/spanish_data", "https://creativecommons.org/licenses/by-sa/3.0/");

    public abstract record Outcome
    {
        /// <summary>Ordet har en ordbokspost (egen, via pekare eller via en regel). Bara det här kan sparas i Mina ord.</summary>
        public sealed record Found(LookupDto Result) : Outcome;
        /// <summary>Ett tal, ett namn eller ett okänt ord: svaret är ändå 200 med en förklaring (och förslag).</summary>
        public sealed record Info(LookupDto Result) : Outcome;
        public sealed record Invalid : Outcome;
    }

    /// <summary>Gemener och NFC. Null om ordet är tomt eller längre än <see cref="MaxWordLength"/> tecken (före normaliseringen).</summary>
    public static string? Normalize(string? raw)
    {
        var trimmed = (raw ?? "").Trim();
        if (trimmed.Length is 0 or > MaxWordLength) return null;
        return trimmed.Normalize(NormalizationForm.FormC).ToLowerInvariant();
    }

    /// <param name="sentenceStart">Ordet står först i sin mening (klienten vet det): en stor bokstav är då inget tecken på ett namn.</param>
    public async Task<Outcome> LookupAsync(int courseId, string? raw, CancellationToken ct, bool sentenceStart = false)
    {
        if (Normalize(raw) is null) return new Outcome.Invalid();
        var r = await new LookupResolver(new EfLexicon(db, courseId)).ResolveAsync(raw, sentenceStart, ct);
        var dto = ToDto(r);
        return r.Kind is ResultKind.Entry or ResultKind.Contraction ? new Outcome.Found(dto) : new Outcome.Info(dto);
    }

    public static LookupDto ToDto(Resolution r)
    {
        var parts = r.Parts?.Select(p => new LookupPartDto(p.Form, p.Role, p.Lemma, p.PartOfSpeech, p.Glosses)).ToList();
        var kind = r.Kind.ToString().ToLowerInvariant();
        if (r.Entry is { } e)
            return new LookupDto(r.Word, e.Lemma, e.PartOfSpeech, e.Glosses, e.Gender, e.Rank, e.InflectedFrom, e.Relation,
                e.Others.Select(s => new LookupSenseDto(s.PartOfSpeech, s.Gender, s.Glosses)).ToList(), Source,
                true, kind, r.Rule, r.Note, parts);

        var found = r.Kind is not ResultKind.Unknown;
        var pos = r.Kind switch { ResultKind.Number => "num", ResultKind.Name => "prop", _ => "" };
        return new LookupDto(r.Word, r.Display ?? (found ? r.Word : ""), pos, [], null, null, null, null, [], Source,
            found, kind, r.Rule, r.Note, parts, r.Hint, r.Suggestions ?? (r.Kind == ResultKind.Unknown ? [] : null));
    }
}
