namespace Cloze.Core.Grading;

/// <summary>
/// Felklasserna (ADR 0015). Texten på tråden är sluggen; <c>ReviewLog.ErrorKind</c> lagrar den. Ordningen i <see cref="All"/> är visningsordningen vid lika antal.
/// </summary>
public static class ErrorKinds
{
    public const string Accent = "accent";
    public const string Typo = "typo";
    public const string Tense = "tense";
    public const string Person = "person";
    public const string Inflection = "inflection";
    public const string SerEstar = "ser-estar";
    public const string PorPara = "por-para";
    public const string OtherWord = "other-word";
    public const string Wrong = "wrong";

    /// <summary>Slug, svenskt namn och en mening som förklarar klassen (visas under namnet i Statistik).</summary>
    public static readonly IReadOnlyList<(string Kind, string Name, string Description)> All =
    [
        (Accent, "Accent", "Rätt ord, men accenten saknas eller är fel (está/esta, habló/hablo)."),
        (Typo, "Stavfel", "Nästan rätt ord: en bokstav för mycket, för lite eller ombytt."),
        (Tense, "Fel tempus eller modus", "Rätt verb men en annan tid eller sätt (hablaba i stället för habló)."),
        (Person, "Fel person eller tal", "Rätt verb och tempus men en annan person (hablo i stället för habla)."),
        (Inflection, "Fel böjning av rätt ord", "Samma ord i en annan form, till exempel singular för plural eller en annan genus."),
        (SerEstar, "Ser eller estar", "Ser i stället för estar, eller tvärtom."),
        (PorPara, "Por eller para", "Por i stället för para, eller tvärtom."),
        (OtherWord, "Ett annat ord", "Ett riktigt spanskt ord, men ett annat än det som passar."),
        (Wrong, "Helt fel", "Svaret liknar inte något ord som passar."),
    ];

    public static bool IsValid(string? kind) => kind is not null && All.Any(k => k.Kind == kind);
    public static string Name(string kind) => All.First(k => k.Kind == kind).Name;
}

/// <summary>En form som svaret är, enligt ordtabellen: lemmat och (om någon lucka med formen finns) böjningen.</summary>
public sealed record GivenForm(string Lemma, string? Morph);

/// <summary>Det klassificeringen behöver utöver svaret och facit. Allt hämtas av servern; kärnan gör inga uppslag.</summary>
/// <param name="ExpectedLemma">Lemmat för luckans ord (<c>Word.Lemma</c>).</param>
/// <param name="ExpectedMorph">Luckans böjning (<c>Cloze.Morph</c>) eller null.</param>
/// <param name="GrammarTag">Luckans grammatikspår (<c>por-para</c>, <c>ser-estar</c> …) eller null.</param>
/// <param name="GivenIsKnownWord">Är svaret ett känt spanskt ord (ordlistan; i Flerval alltid sant, alternativen är riktiga ord)?</param>
/// <param name="GivenForms">Vad svaret är i ordtabellen, för lemmat (och för ser/estar båda verben). Tom = okänt.</param>
public sealed record ErrorFacts(string? ExpectedLemma = null, string? ExpectedMorph = null, string? GrammarTag = null, bool GivenIsKnownWord = false, IReadOnlyList<GivenForm>? GivenForms = null);

/// <summary>
/// Klassificerar ett felaktigt eller nästan rätt svar i en felklass (ADR 0015). Ren funktion av verdict, svar, facit och <see cref="ErrorFacts"/>:
/// inget slumpmässigt, ingen språkmodell, och den ändrar aldrig verdict, betyg eller poäng (den körs efter rättningen och läser bara).
/// Bara Flerval, Skriv och Lyssna klassificeras: Översätt och Diktamen rättar hela meningar där "felet" inte är ett ord.
/// </summary>
public static class ErrorClassifier
{
    public static string? Classify(PlayMode mode, Verdict verdict, string? given, string expected, ErrorFacts? facts = null)
    {
        if (mode is PlayMode.Translate or PlayMode.Dictate) return null;
        switch (verdict)
        {
            case Verdict.Accent: return ErrorKinds.Accent;   // också när accenten förlåts: det är fortfarande något att träna
            case Verdict.Almost: return ErrorKinds.Typo;
            case Verdict.Wrong: break;
            default: return null;   // rätt, alternativ och "visa svaret" är inga fel
        }
        if (string.IsNullOrWhiteSpace(given)) return null;
        facts ??= new ErrorFacts();
        var g = AnswerChecker.Normalize(given);
        var gPlain = AnswerChecker.StripAccents(g);

        // Por/para: svaret är den andra prepositionen. (Samma sak för ser/estar nedan, där svaret är en form av det andra verbet.)
        if (facts.GrammarTag == "por-para" && gPlain is ("por" or "para") && gPlain != AnswerChecker.StripAccents(AnswerChecker.Normalize(expected)))
            return ErrorKinds.PorPara;

        var forms = facts.GivenForms ?? [];
        if (facts.ExpectedLemma is { } lemma && forms.Count > 0)
        {
            // Samma form kan tillhöra flera lemman (fue: ser, ir); samma lemma vinner, annars ser/estar-förväxlingen.
            var same = forms.Where(f => f.Lemma == lemma).ToList();
            if (same.Count > 0)
            {
                var morphKind = same.Select(f => CompareMorph(facts.ExpectedMorph, f.Morph)).FirstOrDefault(k => k is not null);
                return morphKind ?? ErrorKinds.Inflection;
            }
            if (facts.GrammarTag == "ser-estar" && forms.Any(f => f.Lemma is "ser" or "estar")) return ErrorKinds.SerEstar;
        }
        return facts.GivenIsKnownWord || forms.Count > 0 ? ErrorKinds.OtherWord : ErrorKinds.Wrong;
    }

    /// <summary>
    /// Jämför böjningen. Annan modus, tempus eller verbform = <c>tense</c>; annars annan person eller annat tal = <c>person</c>; annars (eller om någon
    /// böjning saknas) null. Person kan vara <c>1/3</c> när formen är densamma: räknas som lika om mängderna överlappar.
    /// </summary>
    public static string? CompareMorph(string? expected, string? given)
    {
        if (string.IsNullOrEmpty(expected) || string.IsNullOrEmpty(given)) return null;
        var e = Parse(expected);
        var g = Parse(given);
        foreach (var key in new[] { "VerbForm", "Mood", "Tense" })
            if (e.GetValueOrDefault(key, "") != g.GetValueOrDefault(key, "")) return ErrorKinds.Tense;
        var ep = e.GetValueOrDefault("Person", "");
        var gp = g.GetValueOrDefault("Person", "");
        if (ep != "" && gp != "" && !ep.Split('/').Intersect(gp.Split('/')).Any()) return ErrorKinds.Person;
        var en = e.GetValueOrDefault("Number", "");
        var gn = g.GetValueOrDefault("Number", "");
        if (en != "" && gn != "" && en != gn) return ErrorKinds.Person;
        return null;
    }

    private static Dictionary<string, string> Parse(string morph)
    {
        var d = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var part in morph.Split('|'))
        {
            var eq = part.IndexOf('=');
            if (eq > 0) d[part[..eq]] = part[(eq + 1)..];
        }
        return d;
    }
}
