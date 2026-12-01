using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Cloze.Core.Conjugation;

/// <summary>Tempus och modus som "Böj verbet" tränar (ADR 0017). Slugsen är samma som grammatikspårens, utom <see cref="Presens"/> som inte har något spår.</summary>
public static class Tenses
{
    public const string Presens = "presens";
    public const string Preteritum = "preteritum";
    public const string Imperfekt = "imperfekt";
    public const string Futurum = "futurum";
    public const string Konditionalis = "konditionalis";
    public const string PresensKonjunktiv = "presens-konjunktiv";
    public const string Participio = "participio";
    public const string Gerundio = "gerundio";

    /// <summary>Standardordningen (enklast och vanligast först). Rundor utan val och listan i klienten följer den.</summary>
    public static readonly string[] Order =
        [Presens, Preteritum, Imperfekt, Futurum, Konditionalis, PresensKonjunktiv, Participio, Gerundio];

    public static int OrderOf(string tense) => Array.IndexOf(Order, tense);

    public static bool IsValid(string? tense) => tense is not null && Order.Contains(tense);

    /// <summary>Personer i den ordning de visas. Participio och gerundio har ingen person (null).</summary>
    public static readonly string[] Persons = ["1s", "2s", "3s", "1p", "2p", "3p"];

    public static int PersonOrder(string? person) => person is null ? -1 : Array.IndexOf(Persons, person);

    public static bool IsValidPerson(string? person) => person is null || Persons.Contains(person);

    public static bool HasPerson(string tense) => tense is not (Participio or Gerundio);

    /// <summary>
    /// Tempus och personer ur en <c>Cloze.Morph</c>-sträng (<c>Mood=Ind|Tense=Past|Person=1/3|Number=Sing</c>), eller null om formen inte hör till något
    /// tempus här (infinitiv, imperativ, okänd) eller om person och tal saknas där de behövs. <c>Person=1/3</c> (samma form för jag och han/hon) ger båda personerna.
    /// </summary>
    public static (string Tense, IReadOnlyList<string?> Persons)? FromMorph(string? morph)
    {
        if (string.IsNullOrEmpty(morph)) return null;
        var m = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var part in morph.Split('|', StringSplitOptions.RemoveEmptyEntries))
        {
            var eq = part.IndexOf('=');
            if (eq > 0) m[part[..eq]] = part[(eq + 1)..];
        }
        m.TryGetValue("VerbForm", out var vf);
        m.TryGetValue("Mood", out var mood);
        m.TryGetValue("Tense", out var tense);
        string? slug = vf switch
        {
            "Part" => Participio,
            "Ger" => Gerundio,
            "Inf" => null,
            _ => (mood, tense) switch
            {
                ("Ind", "Pres") => Presens,
                ("Ind", "Past") => Preteritum,
                ("Ind", "Imp") => Imperfekt,
                ("Ind", "Fut") => Futurum,
                ("Cnd", _) => Konditionalis,
                ("Sub", "Pres") => PresensKonjunktiv,
                _ => null,
            },
        };
        if (slug is null) return null;
        if (!HasPerson(slug)) return (slug, [null]);

        if (!m.TryGetValue("Person", out var p) || !m.TryGetValue("Number", out var n)) return null;
        var suffix = n switch { "Sing" => "s", "Plur" => "p", _ => null };
        if (suffix is null) return null;
        var persons = new List<string?>();
        foreach (var one in p.Split('/'))
        {
            if (one is not ("1" or "2" or "3")) return null;
            if (p.Contains('/') && suffix != "s") return null;   // 1/3 finns bara i singular
            persons.Add(one + suffix);
        }
        return persons.Count > 0 ? (slug, persons) : null;
    }
}

/// <summary>En form som en <c>Cloze</c>-rad visar: lemma, böjning (Morph), formen i meningen och meningens id.</summary>
public sealed record ObservedForm(string Lemma, string? Morph, string Answer, long SentenceId, int Rank);

/// <summary>En verbform som finns bekräftad i datat: <paramref name="Sentences"/> olika meningar visar just den här formen för lemmat, tempuset och personen.</summary>
public sealed record ConfirmedForm(string Lemma, string Tense, string? Person, string Form, int Sentences, int Rank)
{
    /// <summary>Stabilt id som klienten kan komma ihåg (<c>hablar|preteritum|3s</c>, <c>hablar|participio|-</c>).</summary>
    public string Id => MakeId(Lemma, Tense, Person);

    public static string MakeId(string lemma, string tense, string? person) => $"{lemma}|{tense}|{person ?? "-"}";
}

/// <summary>
/// Bygger verbtabellen "Böj verbet" tränar på ur befintliga luckor, utan extern källa (ADR 0017). En kombination (lemma, tempus, person) är <i>bekräftad</i> när
/// <list type="bullet">
/// <item>lemmat är en infinitiv (-ar, -er, -ir, -ír),</item>
/// <item>en eller flera meningar visar formen med den Morph som importen satt (spaCy och ändelsekontrollen i <c>GrammarTagger</c> måste gå ihop),</item>
/// <item>alla meningar är överens om formen (två olika former för samma kombination, som <i>hablas</i> och <i>hablás</i>, släpps hellre än gissas),</item>
/// <item>och, för presens där ändelsekontrollen är svagare, minst <see cref="MinSentencesPresens"/> olika meningar visar den.</item>
/// </list>
/// Det som inte finns i datat finns inte här: 1:a person plural i pretéritum (hablamos är samma form som presens, taggas inte), imperativ och sällsynta verb ger inga kombinationer.
/// </summary>
public static partial class FormBank
{
    public const int MinSentencesPresens = 2;
    public const int MinSentencesOther = 1;

    [GeneratedRegex(@"^[a-zñáéíóúü]*(?:ar|er|ir|ír)$")]
    private static partial Regex InfinitiveShape();

    public static int MinSentences(string tense) => tense == Tenses.Presens ? MinSentencesPresens : MinSentencesOther;

    public static string Norm(string s) => s.Trim().Normalize(NormalizationForm.FormC).ToLower(CultureInfo.GetCultureInfo("es-ES"));

    public static bool IsInfinitive(string lemma) => lemma.Length >= 2 && InfinitiveShape().IsMatch(lemma);

    public static IReadOnlyList<ConfirmedForm> Build(IEnumerable<ObservedForm> observed)
    {
        // (lemma, tempus, person) -> form -> meningar som visar den; plus lemmats bästa (lägsta) rang.
        var groups = new Dictionary<(string Lemma, string Tense, string? Person), Dictionary<string, HashSet<long>>>();
        var ranks = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var o in observed)
        {
            var lemma = Norm(o.Lemma);
            var form = Norm(o.Answer);
            if (!IsInfinitive(lemma) || form.Length == 0 || !form.All(char.IsLetter)) continue;
            if (Tenses.FromMorph(o.Morph) is not { } t) continue;
            ranks[lemma] = ranks.TryGetValue(lemma, out var r) ? Math.Min(r, o.Rank) : o.Rank;
            foreach (var person in t.Persons)
            {
                var key = (lemma, t.Tense, person);
                if (!groups.TryGetValue(key, out var forms)) groups[key] = forms = new Dictionary<string, HashSet<long>>(StringComparer.Ordinal);
                if (!forms.TryGetValue(form, out var sentences)) forms[form] = sentences = [];
                sentences.Add(o.SentenceId);
            }
        }

        var result = new List<ConfirmedForm>();
        foreach (var ((lemma, tense, person), forms) in groups)
        {
            if (forms.Count != 1) continue;   // oenighet: släpps
            var (form, sentences) = forms.First();
            if (sentences.Count < MinSentences(tense)) continue;
            result.Add(new ConfirmedForm(lemma, tense, person, form, sentences.Count, ranks[lemma]));
        }
        return result
            .OrderBy(f => f.Rank).ThenBy(f => f.Lemma, StringComparer.Ordinal)
            .ThenBy(f => Tenses.OrderOf(f.Tense)).ThenBy(f => Tenses.PersonOrder(f.Person))
            .ToList();
    }
}
