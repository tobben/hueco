using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Cloze.Core.Grading;

namespace Cloze.Importer;

/// <summary>Grammatikspåren (ADR 0011). Slug i <c>Cloze.GrammarTag</c>; samlingen heter <c>gram-&lt;slug&gt;</c>.</summary>
public static class GrammarTags
{
    public const string Preteritum = "preteritum";
    public const string Imperfekt = "imperfekt";
    public const string PresensKonjunktiv = "presens-konjunktiv";
    public const string Futurum = "futurum";
    public const string Konditionalis = "konditionalis";
    public const string Imperativ = "imperativ";
    public const string Participio = "participio";
    public const string Gerundio = "gerundio";
    public const string SerEstar = "ser-estar";
    public const string PorPara = "por-para";
    /// <summary>Imperfecto de subjuntivo (hablara/hablase, tuviera, fuera). ADR 0026.</summary>
    public const string ImperfektKonjunktiv = "imperfekt-konjunktiv";
    /// <summary>Pretérito mot imperfecto: meningar som har båda tempusen, så att valet är ett val av aspekt. ADR 0026.</summary>
    public const string PreteritumImperfekt = "preteritum-imperfekt";

    /// <summary>Spåren som tränar en verbform (distraktorerna är andra former av samma verb).</summary>
    public static readonly string[] Verbal =
        [Preteritum, Imperfekt, PresensKonjunktiv, Futurum, Konditionalis, Imperativ, Participio, Gerundio, ImperfektKonjunktiv, PreteritumImperfekt];

    public static readonly string[] All = [.. Verbal, SerEstar, PorPara];

    public const string CollectionPrefix = "gram-";
    public static string Collection(string tag) => CollectionPrefix + tag;
    public static bool IsGrammarCollection(string collection) => collection.StartsWith(CollectionPrefix, StringComparison.Ordinal);
}

/// <summary>Vad en verbform är, härlett ur spaCys morfologi OCH en regelbaserad kontroll av ändelsen (spaCy har fel ganska ofta).</summary>
/// <param name="Kind">pret, imp, pres, subj, subjimp (imperfecto de subjuntivo), fut, cnd, imper, part, ger eller inf.</param>
/// <param name="Person">"1", "2", "3", "1/3" (formen är densamma för 1:a och 3:e person) eller "" (okänd/ej tillämplig).</param>
/// <param name="Number">Sing, Plur eller "".</param>
public sealed record FormInfo(string Kind, string Person, string Number, string Lemma)
{
    /// <summary>Den lilla Morph-strängen som sparas på luckan och förklaras på feedbackkortet.</summary>
    public string Morph => Kind switch
    {
        "pret" => Join("Mood=Ind", "Tense=Past", P, N),
        "imp" => Join("Mood=Ind", "Tense=Imp", P, N),
        "pres" => Join("Mood=Ind", "Tense=Pres", P, N),
        "subj" => Join("Mood=Sub", "Tense=Pres", P, N),
        "subjimp" => Join("Mood=Sub", "Tense=Imp", P, N),
        "fut" => Join("Mood=Ind", "Tense=Fut", P, N),
        "cnd" => Join("Mood=Cnd", P, N),
        "imper" => "Mood=Imp",
        "part" => "VerbForm=Part|Tense=Past",
        "ger" => "VerbForm=Ger",
        "inf" => "VerbForm=Inf",
        _ => "",
    };

    private string? P => Person.Length > 0 ? "Person=" + Person : null;
    private string? N => Number.Length > 0 ? "Number=" + Number : null;
    private static string Join(params string?[] parts) => string.Join('|', parts.Where(p => p is not null));

    /// <summary>Samma person och tal (med "1/3" förenligt med både 1 och 3)?</summary>
    public bool SamePerson(FormInfo other) =>
        Number == other.Number && PersonSet(Person).Overlaps(PersonSet(other.Person));

    internal static HashSet<string> PersonSet(string p) => p.Split('/', StringSplitOptions.RemoveEmptyEntries).ToHashSet();
}

/// <summary>
/// Morfologi och grammatikspår ur spaCy-tokens. Principen är att <b>både</b> spaCy och en ändelsekontroll mot lemmat måste gå med på
/// en tag: spaCy ger tex <c>Haga</c> Ind/Fut och <c>aran</c> Sub/Imp, men en futurumform slutar alltid på -r + ändelse och en
/// imperfektform är lemmats stam + -aba/-ía. Det som inte går att avgöra utan sammanhang (1:a person plural -amos/-imos är både presens och
/// pretéritum) tas inte med i något spår. Personen tas ur ändelsen, inte ur spaCy, när ändelsen avgör den.
/// </summary>
public static partial class GrammarTagger
{
    private static string Norm(string s) => s.Normalize(NormalizationForm.FormC).ToLower(CultureInfo.GetCultureInfo("es-ES"));
    private static string Plain(string s) => AnswerChecker.StripAccents(Norm(s));

    public static Dictionary<string, string> ParseMorph(string morph)
    {
        var d = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var part in morph.Split('|', StringSplitOptions.RemoveEmptyEntries))
        {
            var eq = part.IndexOf('=');
            if (eq > 0) d[part[..eq]] = part[(eq + 1)..];
        }
        return d;
    }

    // ---------------------------------------------------------------------------------------------------------------- ändelser

    private static readonly (string Suffix, string Person, string Number)[] PretSuffixes =
    [
        ("asteis", "2", "Plur"), ("isteis", "2", "Plur"),
        ("aron", "3", "Plur"), ("ieron", "3", "Plur"), ("yeron", "3", "Plur"),
        ("aste", "2", "Sing"), ("iste", "2", "Sing"),
        ("ió", "3", "Sing"), ("yó", "3", "Sing"), ("ó", "3", "Sing"),
        ("é", "1", "Sing"), ("í", "1", "Sing"),
    ];

    private static readonly string[] PretArEndings = ["asteis", "aron", "aste", "ó", "é"];

    [GeneratedRegex(@"(?:tuv|estuv|anduv|cup|sup|pud|pus|quis|hic|hub|vin|duj|dij|traj)e$")]
    private static partial Regex StrongPret1();
    [GeneratedRegex(@"(?:tuv|estuv|anduv|cup|sup|pud|pus|quis|hiz|hub|vin|duj|dij|traj)o$")]
    private static partial Regex StrongPret3();
    [GeneratedRegex(@"(?:duj|dij|traj|fu)eron$")]
    private static partial Regex StrongPret3Plur();

    /// <summary>Pretérito indefinido: person och tal ur ändelsen, eller null om formen inte kan vara ett pretéritum (eller är tvetydig).</summary>
    public static (string Person, string Number)? PreteriteShape(string form, string lemma)
    {
        form = Norm(form);
        lemma = Plain(lemma);
        // 1:a person plural (hablamos, vivimos) är samma form som presens: den kan bara avgöras av sammanhanget och tas inte med.
        if (form.EndsWith("amos") || form.EndsWith("imos")) return null;
        switch (form)
        {
            case "fui": return ("1", "Sing");
            case "fue": return ("3", "Sing");
            case "fuiste": return ("2", "Sing");
            case "fuisteis": return ("2", "Plur");
            case "dio": case "vio": return ("3", "Sing");
        }
        if (StrongPret1().IsMatch(form)) return ("1", "Sing");
        if (StrongPret3().IsMatch(form)) return ("3", "Sing");
        if (StrongPret3Plur().IsMatch(form)) return ("3", "Plur");
        foreach (var (suffix, person, number) in PretSuffixes)
        {
            if (!form.EndsWith(suffix, StringComparison.Ordinal)) continue;
            // Regelbundna ändelser måste passa lemmats konjugation (hablé hör till -ar, viví till -er/-ir): det fångar sé, allí, ...
            var ar = PretArEndings.Contains(suffix);
            var lemmaAr = lemma.EndsWith("ar");
            var lemmaErIr = lemma.EndsWith("er") || lemma.EndsWith("ir");
            if (ar ? !lemmaAr : !lemmaErIr) return null;
            return (person, number);
        }
        return null;
    }

    private static readonly (string Suffix, string Person, string Number)[] ImpSuffixes =
    [
        ("ábamos", "1", "Plur"), ("abais", "2", "Plur"), ("aban", "3", "Plur"), ("abas", "2", "Sing"), ("aba", "1/3", "Sing"),
        ("íamos", "1", "Plur"), ("íais", "2", "Plur"), ("ían", "3", "Plur"), ("ías", "2", "Sing"), ("ía", "1/3", "Sing"),
    ];

    private static readonly Dictionary<string, (string Person, string Number)> IrregularImperfect = new()
    {
        ["era"] = ("1/3", "Sing"), ["eras"] = ("2", "Sing"), ["éramos"] = ("1", "Plur"), ["erais"] = ("2", "Plur"), ["eran"] = ("3", "Plur"),
        ["iba"] = ("1/3", "Sing"), ["ibas"] = ("2", "Sing"), ["íbamos"] = ("1", "Plur"), ["ibais"] = ("2", "Plur"), ["iban"] = ("3", "Plur"),
    };

    /// <summary>Imperfekt: formen måste vara lemmats stam + -aba/-ía (så att <c>tendría</c> inte räknas som imperfekt av <c>tener</c>).</summary>
    public static (string Person, string Number)? ImperfectShape(string form, string lemma)
    {
        form = Norm(form);
        if (IrregularImperfect.TryGetValue(form, out var irregular)) return lemma is "ser" or "ir" ? irregular : null;
        lemma = Plain(lemma);
        if (lemma.Length < 3) return null;
        foreach (var (suffix, person, number) in ImpSuffixes)
        {
            if (!form.EndsWith(suffix, StringComparison.Ordinal)) continue;
            var stem = Plain(form[..^suffix.Length]);
            var isAr = suffix.StartsWith('a') || suffix.StartsWith('á');
            if (isAr != lemma.EndsWith("ar")) return null;
            if (!isAr && !lemma.EndsWith("er") && !lemma.EndsWith("ir")) return null;
            return stem == lemma[..^2] ? (person, number) : null;
        }
        return null;
    }

    private static readonly (string Suffix, string Person, string Number)[] SubjE =
    [
        ("emos", "1", "Plur"), ("éis", "2", "Plur"), ("en", "3", "Plur"), ("én", "3", "Plur"), ("es", "2", "Sing"), ("és", "2", "Sing"),
        ("e", "1/3", "Sing"), ("é", "1/3", "Sing"),
    ];

    private static readonly (string Suffix, string Person, string Number)[] SubjA =
    [
        ("amos", "1", "Plur"), ("áis", "2", "Plur"), ("an", "3", "Plur"), ("as", "2", "Sing"), ("a", "1/3", "Sing"),
    ];

    /// <summary>
    /// Presens konjunktiv: -ar-verb har e-ändelser, -er/-ir-verb a-ändelser, och de blandas aldrig med presens indikativ (tengo/tenga, habla/hable).
    /// Imperativformerna för usted och ustedes är samma form; den skillnaden gör anropande kod med ett utlösande ord (se <see cref="SubjunctiveTriggers"/>).
    /// </summary>
    public static (string Person, string Number)? SubjunctiveShape(string form, string lemma)
    {
        form = Norm(form);
        lemma = Plain(lemma);
        if (lemma.Length < 2) return null;
        var table = lemma.EndsWith("ar") ? SubjE : lemma.EndsWith("er") || lemma.EndsWith("ir") ? SubjA : null;
        if (table is null) return null;
        foreach (var (suffix, person, number) in table)
        {
            if (!form.EndsWith(suffix, StringComparison.Ordinal)) continue;
            // Accentändelserna (é, és, én) finns bara hos dar och estar (dé, esté).
            if (suffix is "é" or "és" or "én" && !(lemma is "dar" or "estar")) continue;
            // Stamverb som växlar vokal (pensar/piense) och oregelbundna (ir/vaya, saber/sepa) gör stammen oförutsägbar: bara ändelsen kontrolleras.
            if (form.Length < 3) return null;
            return (person, number);
        }
        return null;
    }


    // ---------------------------------------------------------------------------------------------------------------- imperfecto de subjuntivo (ADR 0026)

    private static readonly (string Suffix, string Person, string Number)[] SubjImpSuffixes =
    [
        ("ramos", "1", "Plur"), ("semos", "1", "Plur"), ("rais", "2", "Plur"), ("seis", "2", "Plur"),
        ("ras", "2", "Sing"), ("ses", "2", "Sing"), ("ran", "3", "Plur"), ("sen", "3", "Plur"),
        ("ra", "1/3", "Sing"), ("se", "1/3", "Sing"),
    ];

    /// <summary>Verb med oregelbunden pretéritumstam (3:e person plural: tuvieron, dijeron, fueron). Lemma som slutar på nyckeln (mantener, proponer) får samma stam efter sitt prefix.</summary>
    private static readonly (string Key, string Root, bool ExactOnly)[] StrongSubjImpRoots =
    [
        ("tener", "tuvie", false), ("estar", "estuvie", true), ("andar", "anduvie", true), ("haber", "hubie", true), ("poder", "pudie", true),
        ("poner", "pusie", false), ("querer", "quisie", true), ("saber", "supie", true), ("caber", "cupie", true), ("venir", "vinie", false),
        ("hacer", "hicie", false), ("decir", "dije", false), ("traer", "traje", false), ("ser", "fue", true), ("ir", "fue", true),
        ("dar", "die", true), ("ver", "vie", true), ("reir", "rie", false), ("sonreir", "sonrie", true), ("freir", "frie", true),
    ];

    /// <summary>
    /// Imperfecto de subjuntivo: stammen är lemmats pretéritumstam i 3:e person plural (hablaron → habla-, comieron → comie-, tuvieron → tuvie-)
    /// följd av -ra eller -se (hablara/hablase). Formen måste alltså vara just den stammen plus ändelsen: <c>hablarían</c> (condicional) och
    /// <c>habláramos</c> av ett annat verb avvisas. Vokalväxlande -ir-verb (pidiera, durmiera) kontrolleras mot lemmats konsonantskelett.
    /// </summary>
    public static (string Person, string Number)? SubjunctiveImperfectShape(string form, string lemma)
    {
        form = Plain(form);
        lemma = Plain(lemma);
        if (lemma.Length < 2) return null;
        foreach (var (suffix, person, number) in SubjImpSuffixes)
        {
            if (!form.EndsWith(suffix, StringComparison.Ordinal)) continue;
            var root = form[..^suffix.Length];
            return RootFitsLemma(root, lemma) ? (person, number) : null;
        }
        return null;
    }

    private static bool RootFitsLemma(string root, string lemma)
    {
        foreach (var (key, strong, exact) in StrongSubjImpRoots)
        {
            if (exact ? lemma != key : !lemma.EndsWith(key, StringComparison.Ordinal)) continue;
            return root == lemma[..^key.Length] + strong;
        }
        if (lemma.EndsWith("ducir", StringComparison.Ordinal)) return root == lemma[..^3] + "je";
        if (lemma.Length < 3) return false;
        var stem = lemma[..^2];
        if (lemma.EndsWith("ar", StringComparison.Ordinal)) return root == stem + "a";
        if (!lemma.EndsWith("er", StringComparison.Ordinal) && !lemma.EndsWith("ir", StringComparison.Ordinal)) return false;
        // Tematisk vokal: -ie- (comiera), -ye- efter en vokal (leyera, construyera; inte -guir/-quir), bara -e- efter ñ och ll (riñera, bullera).
        string thematic;
        if (stem.EndsWith('ñ') || stem.EndsWith("ll", StringComparison.Ordinal)) thematic = "e";
        else if (stem.Length > 0 && "aeiou".Contains(stem[^1]) && !stem.EndsWith("gu", StringComparison.Ordinal) && !stem.EndsWith("qu", StringComparison.Ordinal)) thematic = "ye";
        else thematic = "ie";
        if (!root.EndsWith(thematic, StringComparison.Ordinal)) return false;
        return root[..^thematic.Length] == stem || (lemma.EndsWith("ir", StringComparison.Ordinal) && Skeleton(root[..^thematic.Length]) == Skeleton(stem) && root[..^thematic.Length].Length == stem.Length);
    }

    /// <summary>Den andra formen av samma imperfecto de subjuntivo (hablara ↔ hablase, hubieran ↔ hubiesen): lika rätt, alltså ett alternativ och aldrig en distraktor.</summary>
    public static string? SubjunctiveImperfectCounterpart(string form)
    {
        var f = Norm(form);
        foreach (var (a, b) in new[] { ("ramos", "semos"), ("semos", "ramos"), ("rais", "seis"), ("seis", "rais"), ("ras", "ses"), ("ses", "ras"), ("ran", "sen"), ("sen", "ran"), ("ra", "se"), ("se", "ra") })
            if (f.EndsWith(a, StringComparison.Ordinal)) return f[..^a.Length] + b;
        return null;
    }

    private static readonly string[] IrregularFutureStems = ["tendr", "vendr", "saldr", "pondr", "valdr", "podr", "sabr", "cabr", "habr", "querr", "har", "dir"];

    private static bool RegularOrIrregularFutureStem(string stem, string lemma) =>
        Plain(stem) == lemma || IrregularFutureStems.Any(s => Plain(stem).EndsWith(s, StringComparison.Ordinal));

    private static readonly (string Suffix, string Person, string Number)[] FutSuffixes =
    [
        ("emos", "1", "Plur"), ("éis", "2", "Plur"), ("án", "3", "Plur"), ("ás", "2", "Sing"), ("é", "1", "Sing"), ("á", "3", "Sing"),
    ];

    public static (string Person, string Number)? FutureShape(string form, string lemma)
    {
        form = Norm(form);
        lemma = Plain(lemma);
        foreach (var (suffix, person, number) in FutSuffixes)
        {
            if (!form.EndsWith(suffix, StringComparison.Ordinal)) continue;
            var stem = form[..^suffix.Length];
            if (!stem.EndsWith('r')) return null;
            return RegularOrIrregularFutureStem(stem, lemma) ? (person, number) : null;
        }
        return null;
    }

    private static readonly (string Suffix, string Person, string Number)[] CndSuffixes =
    [
        ("íamos", "1", "Plur"), ("íais", "2", "Plur"), ("ían", "3", "Plur"), ("ías", "2", "Sing"), ("ía", "1/3", "Sing"),
    ];

    public static (string Person, string Number)? ConditionalShape(string form, string lemma)
    {
        form = Norm(form);
        lemma = Plain(lemma);
        foreach (var (suffix, person, number) in CndSuffixes)
        {
            if (!form.EndsWith(suffix, StringComparison.Ordinal)) continue;
            var stem = form[..^suffix.Length];
            if (!stem.EndsWith('r')) return null;
            return RegularOrIrregularFutureStem(stem, lemma) ? (person, number) : null;
        }
        return null;
    }

    private static readonly HashSet<string> PresEndings = new(StringComparer.Ordinal)
    {
        "o", "as", "a", "amos", "áis", "an", "es", "e", "emos", "éis", "en", "imos", "ís",
    };

    private static readonly HashSet<string> IrregularPresent = new(StringComparer.Ordinal)
    {
        "soy", "eres", "es", "somos", "sois", "son", "voy", "vas", "va", "vamos", "vais", "van", "doy", "das", "da", "damos", "dais", "dan",
        "estoy", "estás", "está", "estamos", "estáis", "están", "he", "has", "ha", "hemos", "habéis", "han", "hay", "sé", "sabe",
    };

    private static bool PresentShape(string form) =>
        IrregularPresent.Contains(form) || (form.Length >= 3 && PresEndings.Any(e => form.EndsWith(e, StringComparison.Ordinal)));

    [GeneratedRegex(@"(?:ado|ido|hecho|dicho|visto|puesto|escrito|abierto|vuelto|roto|muerto|cubierto|resuelto|frito|impreso|satisfecho)$")]
    private static partial Regex ParticipleShape();

    [GeneratedRegex(@"^(?:ar|er|ir)$")]
    private static partial Regex InfEnding();

    // ---------------------------------------------------------------------------------------------------------------- analys

    /// <summary>
    /// Vad token <paramref name="i"/> är som verbform, eller null om den inte är ett verb eller om spaCy och ändelsen inte är överens.
    /// Hjälpverb i sammansatta former (<c>había comido</c>) och perifrastiskt <c>ir a</c> + infinitiv (<c>iba a comer</c>) är inte
    /// pretéritum/imperfekt/futurum: de ger null för de tempusen (men participen räknas, se <see cref="Classify"/>).
    /// </summary>
    public static FormInfo? Analyze(IReadOnlyList<TokenRecord> toks, int i)
    {
        var t = toks[i];
        if (!t.IsAlpha || !string.IsNullOrEmpty(t.Ent) || t.Pos is not ("VERB" or "AUX")) return null;
        var m = ParseMorph(t.Morph);
        var form = Norm(t.Text);
        var lemma = Norm(t.Lemma);
        m.TryGetValue("VerbForm", out var vf);
        m.TryGetValue("Mood", out var mood);
        m.TryGetValue("Tense", out var tense);

        switch (vf)
        {
            case "Inf":
                return InfEnding().IsMatch(Plain(form).Length >= 2 ? Plain(form)[^2..] : "") && form.Length >= 3 ? new FormInfo("inf", "", "", lemma) : null;
            case "Ger":
                return form.EndsWith("ando") || form.EndsWith("iendo") || form.EndsWith("yendo") ? new FormInfo("ger", "", "", lemma) : null;
            case "Part":
                return tense == "Past" && ParticipleShape().IsMatch(form) && !form.EndsWith("ada") ? new FormInfo("part", "", "", lemma) : null;
            case "Fin":
                break;
            default:
                return null;
        }

        // Tempus som inte får vara hjälpverb i en sammansatt eller perifrastisk form.
        var compoundAux = IsHaberAuxiliary(toks, i) || IsPeriphrasticIr(toks, i, lemma);
        FormInfo? Make(string kind, (string Person, string Number)? pn) =>
            pn is { } p && Compatible(m, p.Person, p.Number) ? new FormInfo(kind, p.Person, p.Number, lemma) : null;

        switch (mood, tense)
        {
            case ("Ind", "Past"): return compoundAux ? null : Make("pret", PreteriteShape(form, lemma));
            case ("Ind", "Imp"): return compoundAux ? null : Make("imp", ImperfectShape(form, lemma));
            case ("Ind", "Fut"): return compoundAux ? null : Make("fut", FutureShape(form, lemma));
            case ("Cnd", _): return compoundAux ? null : Make("cnd", ConditionalShape(form, lemma));
            case ("Sub", "Imp"): return compoundAux || !IsVerbalFuera(toks, i, form) ? null : Make("subjimp", SubjunctiveImperfectShape(form, lemma));
            case ("Sub", "Pres"):
                // Först i satsen utan utlösande ord är en konjunktivform (haga, espere, vayamos) en imperativ för usted/ustedes/nosotros.
                if (ImperativeContext(toks, i) && ImperativeLemma(form, lemma) is { } impLemma) return new FormInfo("imper", "", "", impLemma);
                return Make("subj", SubjunctiveShape(form, lemma));
            case ("Ind", "Pres"):
                if (!PresentShape(form)) return null;
                m.TryGetValue("Person", out var pp);
                m.TryGetValue("Number", out var pn2);
                return new FormInfo("pres", pp ?? "", pn2 ?? "", lemma);
            case ("Imp", _):
                if (!ImperativeContext(toks, i)) return null;
                return ImperativeLemma(form, lemma) is { } fixedLemma ? new FormInfo("imper", "", "", fixedLemma) : null;
            default: return null;
        }
    }

    private static readonly HashSet<string> FueraTriggers = new(StringComparer.Ordinal)
    {
        "si", "que", "como", "aunque", "ojalá", "cuando", "quien", "quienes", "donde", "mientras", "cual", "cualquiera",
    };

    private static readonly HashSet<string> BeforeFueraAdverb = new(StringComparer.Ordinal)
    {
        "está", "estaba", "estoy", "están", "estás", "estamos", "estar", "salió", "salir", "salgo", "sal", "salimos", "salen", "ahí", "allá", "allí", "aquí", "de", "hacia", "por",
        "desde", "a", "ahí", "vive", "viven", "dormir", "duerme", "comer", "comemos", "come", "jugar", "juegan", "juega", "quedó", "quedar", "queda", "mira", "echar", "echó",
    };

    /// <summary>
    /// <c>fuera</c> (och <c>fuese</c>) är också adverbet "utanför" (<i>está fuera</i>, <i>fuera de</i>), och spaCy ger det ofta Mood=Sub. Som verb kräver vi ett utlösande
    /// ord (si, que, como, aunque …) någonstans före, och att det inte är en plats: förra ordet är ingen platsangivelse och nästa är inte <i>de</i>.
    /// </summary>
    private static bool IsVerbalFuera(IReadOnlyList<TokenRecord> toks, int i, string form)
    {
        if (form is not "fuera") return true;
        if (WordAt(toks, i + 1) is "de") return false;
        if (WordAt(toks, i - 1) is { } prev && (BeforeFueraAdverb.Contains(prev) || prev.StartsWith("estab", StringComparison.Ordinal) || prev.StartsWith("estuv", StringComparison.Ordinal)
                || prev.StartsWith("estar", StringComparison.Ordinal))) return false;
        for (var j = 0; j < i; j++)
            if (WordAt(toks, j) is { } w && FueraTriggers.Contains(w)) return true;
        return false;
    }

    private static bool Compatible(Dictionary<string, string> m, string person, string number)
    {
        if (m.TryGetValue("Number", out var n) && n != number) return false;
        if (m.TryGetValue("Person", out var p) && !FormInfo.PersonSet(person).Contains(p)) return false;
        return true;
    }

    private static readonly HashSet<string> HaberForms = new(StringComparer.Ordinal)
    {
        "he", "has", "ha", "hemos", "habéis", "han", "había", "habías", "habíamos", "habíais", "habían", "hube", "hubiste", "hubo", "hubimos",
        "hubisteis", "hubieron", "habré", "habrás", "habrá", "habremos", "habréis", "habrán", "habría", "habrías", "habríamos", "habríais",
        "habrían", "haya", "hayas", "hayamos", "hayáis", "hayan", "hubiera", "hubieras", "hubiéramos", "hubierais", "hubieran", "hubiese",
        "hubieses", "hubiésemos", "hubieseis", "hubiesen", "habiendo",
    };

    private static readonly HashSet<string> LightAdverbs = new(StringComparer.Ordinal)
    {
        "ya", "nunca", "siempre", "todavía", "aún", "jamás", "también", "casi", "apenas", "bien", "mal", "tan", "ni", "aun",
    };

    private static string? WordAt(IReadOnlyList<TokenRecord> toks, int i) =>
        i >= 0 && i < toks.Count && toks[i].IsAlpha ? Norm(toks[i].Text) : null;

    /// <summary>Står token <paramref name="i"/> (ett participium) efter en form av haber, eventuellt med ett litet adverb emellan? (he comido, ha ya comido).</summary>
    public static bool FollowsHaber(IReadOnlyList<TokenRecord> toks, int i)
    {
        if (WordAt(toks, i - 1) is { } p1 && HaberForms.Contains(p1)) return true;
        return WordAt(toks, i - 2) is { } p2 && HaberForms.Contains(p2) && WordAt(toks, i - 1) is { } p1b && LightAdverbs.Contains(p1b);
    }

    /// <summary>Är token <paramref name="i"/> en form av haber som hjälpverb (had comido, habrá llegado)? Då är det ett sammansatt tempus, inte imperfekt/futurum.</summary>
    public static bool IsHaberAuxiliary(IReadOnlyList<TokenRecord> toks, int i)
    {
        if (!HaberForms.Contains(Norm(toks[i].Text))) return false;
        return IsParticipleAt(toks, i + 1) || (WordAt(toks, i + 1) is { } adv && LightAdverbs.Contains(adv) && IsParticipleAt(toks, i + 2));
    }

    private static bool IsParticipleAt(IReadOnlyList<TokenRecord> toks, int i) =>
        i < toks.Count && toks[i].IsAlpha && ParseMorph(toks[i].Morph).GetValueOrDefault("VerbForm") == "Part";

    private static readonly HashSet<string> IrForms = new(StringComparer.Ordinal)
    {
        "voy", "vas", "va", "vamos", "vais", "van", "iba", "ibas", "íbamos", "ibais", "iban", "iré", "irás", "irá", "iremos", "iréis", "irán",
        "vaya", "vayas", "vayamos", "vayáis", "vayan", "iría", "irías", "iríamos", "iríais", "irían",
    };

    /// <summary>Perifras med ir a + infinitiv (va a comer, iba a llamar): ett uttryck för framtid, inte en form av tempuset som ir böjts i.</summary>
    public static bool IsPeriphrasticIr(IReadOnlyList<TokenRecord> toks, int i, string lemma)
    {
        if (!(IrForms.Contains(Norm(toks[i].Text)) || (lemma == "ir" && Norm(toks[i].Text) is not ("fue" or "fui" or "fuiste" or "fueron" or "fuisteis")))) return false;
        return WordAt(toks, i + 1) == "a" && i + 2 < toks.Count && ParseMorph(toks[i + 2].Morph).GetValueOrDefault("VerbForm") == "Inf";
    }

    private static readonly HashSet<string> BeforeImperative = new(StringComparer.Ordinal)
    {
        "no", "y", "pero", "por", "favor", "entonces", "así", "bueno", "bien", "venga", "oye", "o", "e",
    };

    /// <summary>
    /// Imperativ: spaCy säger Mood=Imp, och verbet inleder satsen: bara ¡/¿ och ett par små ord (no, y, pero, por favor) får stå före.
    /// Mitt i en mening ("lo que dice", "que no mire") är en imperativtagg nästan alltid spaCys misstag.
    /// </summary>
    private static bool ImperativeContext(IReadOnlyList<TokenRecord> toks, int i)
    {
        var words = 0;
        for (var j = 0; j < i; j++)
        {
            if (!toks[j].IsAlpha) continue;
            if (!BeforeImperative.Contains(Norm(toks[j].Text)) || ++words > 3) return false;
        }
        return true;
    }

    private static readonly string[] Clitics = ["nos", "les", "los", "las", "me", "te", "se", "lo", "la", "le", "os"];

    private static readonly Dictionary<string, string> IrregularImperative = new(StringComparer.Ordinal)
    {
        ["da"] = "dar", ["di"] = "decir", ["haz"] = "hacer", ["pon"] = "poner", ["ten"] = "tener", ["ven"] = "venir",
        ["sal"] = "salir", ["ve"] = "ir", ["oye"] = "oir",
    };

    private static string Skeleton(string s) => new(s.Where(c => "aeiou".IndexOf(c) < 0).ToArray());

    /// <summary>
    /// Är formen en imperativ av ett verb? Klitiska pronomen (quítate, dímelo) tas bort först. Godtas: tú-formerna (stam + a/e, och de oregelbundna di/haz/pon/ten/ven/sal/ve),
    /// usted/ustedes/nosotros (konjunktivformerna) och vosotros (-ad/-ed/-id). Stammen jämförs som konsonantskelett så att vokalväxling (duerme/dormir) går igenom.
    /// Returnerar verbets lemma (spaCys, eller det rättade för de oregelbundna där spaCy ger "dame" som lemma), annars null.
    /// </summary>
    public static string? ImperativeLemma(string form, string lemma)
    {
        // Prova formen som den är först (duerme slutar på -me men är ingen klitik) och därefter utan ett och två klitiska pronomen.
        var candidates = new List<string> { Plain(form) };
        var b = candidates[0];
        for (var round = 0; round < 2; round++)
            foreach (var c in Clitics)
                if (b.Length - c.Length >= 2 && b.EndsWith(c, StringComparison.Ordinal)) { b = b[..^c.Length]; candidates.Add(b); break; }

        var l = Plain(lemma);
        var infinitive = l.Length >= 3 && (l.EndsWith("ar") || l.EndsWith("er") || l.EndsWith("ir"));
        foreach (var cand in candidates)
        {
            // Utan klitik får formen inte ha accent som skiljer den från en imperativ: visité (pretéritum) är inte visite.
            if (cand == candidates[0] && Norm(form) != cand) continue;
            if (IrregularImperative.TryGetValue(cand, out var irregular) && (cand != candidates[0] || !infinitive)) return irregular;
            if (!infinitive) continue;
            var stem = Skeleton(l[..^2]);
            string[] endings = l.EndsWith("ar") ? ["a", "e", "en", "emos", "ad"] : ["e", "a", "an", "amos", l.EndsWith("er") ? "ed" : "id"];
            foreach (var e in endings)
                if (cand.EndsWith(e, StringComparison.Ordinal) && cand.Length > e.Length && Skeleton(cand[..^e.Length]) == stem) return Norm(lemma);
        }
        return null;
    }

    [GeneratedRegex(@"^[a-záéíóúüñ]+$")]
    private static partial Regex WordShape();

    /// <summary>Ord som utlöser konjunktiv (och därmed skiljer en konjunktivform från en imperativ med samma form: hable/hable).</summary>
    public static readonly HashSet<string> SubjunctiveTriggers = new(StringComparer.Ordinal)
    {
        "que", "ojalá", "quizá", "quizás", "aunque", "cuando", "hasta", "mientras", "donde", "tal", "cualquier", "antes", "después", "sin", "para",
        "cuanto", "como",
    };

    /// <summary>Vilket grammatikspår (om något) token <paramref name="i"/> hör till som verbform, med Morph. Null om den inte är en ren form för något spår.</summary>
    public static GrammarMatch? Classify(IReadOnlyList<TokenRecord> toks, int i)
    {
        var info = Analyze(toks, i);
        if (info is null) return null;
        switch (info.Kind)
        {
            case "pret": return new GrammarMatch(GrammarTags.Preteritum, info.Morph);
            case "imp": return new GrammarMatch(GrammarTags.Imperfekt, info.Morph);
            case "fut": return new GrammarMatch(GrammarTags.Futurum, info.Morph);
            case "cnd": return new GrammarMatch(GrammarTags.Konditionalis, info.Morph);
            case "subjimp": return new GrammarMatch(GrammarTags.ImperfektKonjunktiv, info.Morph);
            case "imper": return new GrammarMatch(GrammarTags.Imperativ, info.Morph);
            case "ger": return new GrammarMatch(GrammarTags.Gerundio, info.Morph);
            case "part": return FollowsHaber(toks, i) ? new GrammarMatch(GrammarTags.Participio, info.Morph) : null;
            case "subj":
                for (var j = 0; j < i; j++)
                    if (WordAt(toks, j) is { } w && SubjunctiveTriggers.Contains(w)) return new GrammarMatch(GrammarTags.PresensKonjunktiv, info.Morph);
                return null;
            default: return null;
        }
    }

    /// <summary>Morph för en verbform som inte hör till något spår (och null för allt annat än verb), för luckor i frekvenssamlingarna.</summary>
    public static string? MorphOf(IReadOnlyList<TokenRecord> toks, int i) =>
        Analyze(toks, i) is { Morph.Length: > 0 } info ? info.Morph : null;

    // ---------------------------------------------------------------------------------------------------------------- ser / estar

    /// <summary>Presens och imperfekt av ser och estar. Pretéritum utelämnas: <c>fue</c> är lika ofta ir, och <c>fue</c>/<c>estuvo</c> passar ofta båda.</summary>
    public static readonly (string Form, string Lemma, string Tense, string Person, string Number)[] SerEstarTable =
    [
        ("soy", "ser", "Pres", "1", "Sing"), ("eres", "ser", "Pres", "2", "Sing"), ("es", "ser", "Pres", "3", "Sing"),
        ("somos", "ser", "Pres", "1", "Plur"), ("sois", "ser", "Pres", "2", "Plur"), ("son", "ser", "Pres", "3", "Plur"),
        ("estoy", "estar", "Pres", "1", "Sing"), ("estás", "estar", "Pres", "2", "Sing"), ("está", "estar", "Pres", "3", "Sing"),
        ("estamos", "estar", "Pres", "1", "Plur"), ("estáis", "estar", "Pres", "2", "Plur"), ("están", "estar", "Pres", "3", "Plur"),
        ("era", "ser", "Imp", "1/3", "Sing"), ("eras", "ser", "Imp", "2", "Sing"), ("éramos", "ser", "Imp", "1", "Plur"),
        ("erais", "ser", "Imp", "2", "Plur"), ("eran", "ser", "Imp", "3", "Plur"),
        ("estaba", "estar", "Imp", "1/3", "Sing"), ("estabas", "estar", "Imp", "2", "Sing"), ("estábamos", "estar", "Imp", "1", "Plur"),
        ("estabais", "estar", "Imp", "2", "Plur"), ("estaban", "estar", "Imp", "3", "Plur"),
    ];

    private static readonly Dictionary<string, (string Form, string Lemma, string Tense, string Person, string Number)> SerEstarByForm =
        SerEstarTable.ToDictionary(r => r.Form, StringComparer.Ordinal);

    /// <summary>Luckan är en form av ser eller estar (presens/imperfekt). Hjälpverbet i progressiv (está comiendo) och es decir/es que är inte ett val mellan ser och estar.</summary>
    public static GrammarMatch? SerEstar(IReadOnlyList<TokenRecord> toks, int i)
    {
        var t = toks[i];
        if (!t.IsAlpha || !string.IsNullOrEmpty(t.Ent) || t.Pos is not ("VERB" or "AUX")) return null;
        var form = Norm(t.Text);
        if (!SerEstarByForm.TryGetValue(form, out var row)) return null;
        var m = ParseMorph(t.Morph);
        if (m.GetValueOrDefault("VerbForm") != "Fin" || Norm(t.Lemma) != row.Lemma) return null;
        var next = WordAt(toks, i + 1);
        if (next is "decir" or "que") return null;
        if (i + 1 < toks.Count && ParseMorph(toks[i + 1].Morph).GetValueOrDefault("VerbForm") == "Ger") return null;
        if (IsParticipleAt(toks, i + 1) && row.Lemma == "ser") return null;   // passiv (fue/es construido): ett annat ämne
        var morph = $"Mood=Ind|Tense={row.Tense}|Person={row.Person}|Number={row.Number}";
        return new GrammarMatch(GrammarTags.SerEstar, morph);
    }

    // ---------------------------------------------------------------------------------------------------------------- por / para

    private static readonly HashSet<string> FixedAfterPor = new(StringComparer.Ordinal)
    {
        "qué", "que", "favor", "ejemplo", "eso", "cierto", "fin", "supuesto", "lo", "si", "ciento", "cuanto", "ahora", "aquí", "allí", "tanto",
        "cada", "casualidad", "suerte", "desgracia", "fortuna", "otro", "ende", "doquier", "poco", "mucho", "más", "menos", "lo", "así", "dentro", "fuera",
    };

    private static readonly HashSet<string> FixedAfterPara = new(StringComparer.Ordinal)
    {
        "que", "qué", "siempre", "nada", "con", "ser", "colmo", "variar", "colmo", "entonces",
    };

    /// <summary>Luckan är <c>por</c> eller <c>para</c> som preposition, utom i stelnade uttryck (por favor, por qué, para que, para siempre) där valet inte är fritt.</summary>
    public static GrammarMatch? PorPara(IReadOnlyList<TokenRecord> toks, int i)
    {
        var t = toks[i];
        if (!t.IsAlpha || t.Pos != "ADP") return null;
        var form = Norm(t.Text);
        if (form is not ("por" or "para")) return null;
        var next = WordAt(toks, i + 1);
        if (next is null) return null;
        if (form == "por" ? FixedAfterPor.Contains(next) : FixedAfterPara.Contains(next)) return null;
        if (form == "para" && WordAt(toks, i - 1) is "como" or "ir") return null;   // "como para no saberlo": uttryck; "ir para" är inte ett val
        // "estar por" och "no ... por" som svarar på varför: lämnas till ordningen i övrigt; endast preposition + något följande ord.
        return new GrammarMatch(GrammarTags.PorPara, "");
    }

    public static bool IsWord(string s) => WordShape().IsMatch(Norm(s));
}

/// <summary>Resultatet av klassificeringen: spårets slug och Morph-strängen.</summary>
public sealed record GrammarMatch(string Tag, string Morph);
