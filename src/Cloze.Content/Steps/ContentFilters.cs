using System.Text.RegularExpressions;

namespace Cloze.Importer.Steps;

/// <summary>
/// De innehållsregler (<see cref="ContentRules"/>) som behöver korpusen: vilka meningar som är olämpliga eller har trasiga tecken, vilka ordformer
/// som oftast är egennamn eller har en annan ordklass än spaCy gav just den här gången, och texten per mening. Byggs en gång av
/// <c>cloze</c>- och <c>grammar</c>-stegen och lämnas som <c>null</c> i tester som inte prövar reglerna (då gäller de gamla reglerna oförändrat).
/// </summary>
public sealed partial class ContentFilters
{
    private sealed class FormStat
    {
        public int Total;
        public int MidCapital;
        public readonly Dictionary<string, int> Pos = new(StringComparer.Ordinal);
    }

    private readonly Dictionary<string, FormStat> _forms = new(StringComparer.Ordinal);
    private readonly Dictionary<long, string> _text = [];
    private readonly HashSet<long> _excluded = [];

    public ContentOptions Options { get; }

    // Ordklasser enligt ordboken (Wiktionary, raw/es-en.data), per grundform eller ordform. Null = ingen ordbok: kontrollerna hoppas över.
    private Dictionary<string, HashSet<string>>? _dictPos;

    /// <summary>Hur många meningar som hölls utanför och varför (för rapporten).</summary>
    public int ExcludedBlocked { get; private set; }
    public int ExcludedSensitive { get; private set; }
    public int ExcludedOddCharacters { get; private set; }

    private ContentFilters(ContentOptions options) { Options = options; }

    public static ContentFilters Build(IEnumerable<PairRecord> pairs, IEnumerable<SentenceTokens> sentences, ContentOptions? options = null)
    {
        var f = new ContentFilters(options ?? new ContentOptions());
        foreach (var p in pairs)
        {
            f._text[p.Id] = p.Text;
            var offense = ContentRules.Assess(p.Text, p.Translation);
            if (offense == Offense.Blocked) { f._excluded.Add(p.Id); f.ExcludedBlocked++; }
            else if (offense == Offense.Sensitive && !f.Options.AllowSensitive) { f._excluded.Add(p.Id); f.ExcludedSensitive++; }
            else if (ContentRules.HasOddCharacters(p.Text) || ContentRules.HasOddCharacters(p.Translation)) { f._excluded.Add(p.Id); f.ExcludedOddCharacters++; }
        }
        foreach (var s in sentences) f.Count(s);
        return f;
    }

    /// <summary>
    /// Läser ordboken för kontroll av ordklass: en distraktor vars lemma saknas i ordboken (engelska ord, tryckfel, ord som spaCy lemmatiserat fel) eller
    /// bara har en annan ordklass (<c>brandy</c> är bara substantiv, men står som adjektiv-distraktor) kommer inte med. Anropas efter <see cref="Build"/>.
    /// </summary>
    public ContentFilters WithDictionary(IEnumerable<DictEntry> entries)
    {
        var d = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        foreach (var e in entries)
        {
            var key = e.Headword.Normalize(System.Text.NormalizationForm.FormC).ToLowerInvariant();
            if (!d.TryGetValue(key, out var set)) d[key] = set = new HashSet<string>(StringComparer.Ordinal);
            foreach (var b in e.Blocks) set.Add(b.Pos);
        }
        _dictPos = d;
        return this;
    }

    private static string[] DictPos(string pos) => pos switch
    {
        "NOUN" => ["n"],
        "ADJ" => ["adj"],
        "VERB" or "AUX" => ["v"],
        "ADV" => ["adv", "adj"],
        _ => [],
    };

    /// <summary>Ordboksutfall för <paramref name="t"/>: null om ordboken saknas eller ordet inte finns i den, annars om ordklassen stämmer.</summary>
    private bool? DictionaryAgrees(TokenRecord t)
    {
        if (_dictPos is null) return null;
        var wanted = DictPos(t.Pos);
        if (wanted.Length == 0) return null;
        var found = false;
        foreach (var key in new[] { t.Lemma.ToLowerInvariant(), t.Text.ToLowerInvariant() })
            if (_dictPos.TryGetValue(key, out var poses))
            {
                found = true;
                if (wanted.Any(poses.Contains)) return true;
            }
        return found ? false : null;
    }

    /// <summary>Är verbformen en form som spaCy och ändelsekontrollen är överens om (<see cref="GrammarTagger.Analyze"/>)? Mistaggade former ger varken luckor eller distraktorer.</summary>
    public static bool VerbFormValid(IReadOnlyList<TokenRecord> toks, int i) =>
        GrammarTagger.Analyze(toks, i) is not null || ContentRules.RaSeVariant(toks[i]) is not null;   // imperfekt konjunktiv har ingen egen tolkning i GrammarTagger

    /// <summary>Bygger filtren för ett arbetsbibliotek; ordboken (raw/es-en.data) används om den finns, annars hoppas ordklasskontrollen över.</summary>
    public static ContentFilters ForWork(WorkDir work, IReadOnlyList<PairRecord> pairs, IReadOnlyList<SentenceTokens> sentences, ContentOptions? options = null)
    {
        var f = Build(pairs, sentences, options);
        if (File.Exists(work.Dictionary)) f.WithDictionary(DictionaryParser.Parse(File.ReadLines(work.Dictionary)));
        else Console.WriteLine("Ordboken raw/es-en.data saknas: distraktorernas ordklass kontrolleras inte mot den (fetch --source wiktionary).");
        return f;
    }

    private void Count(SentenceTokens s)
    {
        for (var i = 0; i < s.Tokens.Count; i++)
        {
            var t = s.Tokens[i];
            if (!t.IsAlpha) continue;
            var key = t.Text.ToLowerInvariant();
            if (!_forms.TryGetValue(key, out var st)) _forms[key] = st = new FormStat();
            st.Total++;
            st.Pos[t.Pos] = st.Pos.GetValueOrDefault(t.Pos) + 1;
            if (IsCapitalizedMidSentence(s.Tokens, i)) st.MidCapital++;
        }
    }

    /// <summary>Stor bokstav först och inte först i meningen (efter skiljetecken som inleder en mening räknas inte): ett namn, en helg eller Internet.</summary>
    public static bool IsCapitalizedMidSentence(IReadOnlyList<TokenRecord> toks, int i)
    {
        var t = toks[i];
        if (t.Text.Length == 0 || !char.IsUpper(t.Text[0])) return false;
        for (var j = i - 1; j >= 0; j--)
        {
            var prev = toks[j].Text;
            if (prev is "¡" or "¿" or "\"" or "«" or "“" or "'" or "—" or "-" or "(") continue;
            return prev is not ("." or "!" or "?" or ":" or "…");
        }
        return false;
    }

    public bool SentenceOk(long id) => !_excluded.Contains(id);

    public string? TextOf(long id) => _text.GetValueOrDefault(id);

    /// <summary>Andelen av ordformens förekomster som har ordklassen <paramref name="pos"/> (1 om formen inte är sedd, så att okända former inte straffas här).</summary>
    public double PosShare(string form, string pos) =>
        _forms.TryGetValue(form.ToLowerInvariant(), out var st) && st.Total > 0 ? (double)st.Pos.GetValueOrDefault(pos) / st.Total : 1.0;

    public int Occurrences(string form) => _forms.TryGetValue(form.ToLowerInvariant(), out var st) ? st.Total : 0;

    /// <summary>Oftast ett egennamn: ordklassen PROPN i minst hälften av förekomsterna eller stor bokstav mitt i meningen i minst 60 %.</summary>
    public bool IsNameLike(string form)
    {
        if (!_forms.TryGetValue(form.ToLowerInvariant(), out var st) || st.Total == 0) return false;
        return (double)st.Pos.GetValueOrDefault("PROPN") / st.Total >= 0.5 || (st.Total >= 2 && (double)st.MidCapital / st.Total >= 0.6);
    }

    /// <summary>Får ordet på plats <paramref name="i"/> vara luckans svar? Falskt för egennamn, interjektioner, hälsningar, funktionsadverb och stelnade uttryck.</summary>
    public bool GapWordOk(IReadOnlyList<TokenRecord> toks, int i)
    {
        var t = toks[i];
        if (IsCapitalizedMidSentence(toks, i) || IsNameLike(t.Text)) return false;
        if (ContentRules.IsInterjection(t.Text) || ContentRules.IsDiscourseMarker(toks, i)) return false;
        if (ContentRules.IsBlockedWord(t.Text)) return false;
        if (t.Pos == "ADV" && ContentRules.IsFunctionAdverb(t.Text)) return false;
        // spaCy gav ordklassen en av ordformens ovanliga läsningar: lemma och böjning är då opålitliga.
        if (Occurrences(t.Text) >= 5 && PosShare(t.Text, t.Pos) < 0.3) return false;
        if (ContentRules.IsKnownMisspelling(t.Text) || DictionaryAgrees(t) == false) return false;
        if (t.Pos == "VERB" && !VerbFormValid(toks, i)) return false;
        if (t.Pos == "ADJ" || t.Pos == "NOUN")
        {
            // Substantivet "último/primero" i en mening som är en uppräkning av ordningstal tränar inget: slutna mängder hålls utanför luckor.
            if (ContentRules.SameClosedSet(t.Lemma, "primero") || ContentRules.SameClosedSet(t.Lemma, "uno")) return false;
        }
        var words = toks.Select(x => x.IsAlpha ? ContentRules.Plain(x.Text) : "").ToList();
        return !ContentRules.InFixedPhrase(words, i);
    }

    /// <summary>Duger ordformen som distraktor: känd (minst två förekomster), sällan egennamn, med rätt ordklass i minst hälften av fallen, inte olämplig.</summary>
    public bool DistractorTokenOk(TokenRecord t, IReadOnlyList<TokenRecord>? toks = null, int i = -1)
    {
        var form = t.Text.ToLowerInvariant();
        if (Occurrences(form) < 2 || IsNameLike(form)) return false;
        if (PosShare(form, t.Pos) <= 0.5) return false;
        if (ContentRules.IsKnownMisspelling(form)) return false;
        if (_dictPos is not null && DictPos(t.Pos).Length > 0 && DictionaryAgrees(t) != true) return false;
        if (toks is not null && t.Pos is "VERB" or "AUX" && !VerbFormValid(toks, i)) return false;
        if (ContentRules.IsBlockedWord(form) || ContentRules.IsInterjection(form)) return false;
        if (t.Pos == "ADV" && ContentRules.IsFunctionAdverb(form)) return false;
        return true;
    }

    /// <summary>Samma slutna mängd (färger, ordningstal, veckodagar …) eller synonym: då är distraktorn också ett rätt svar.</summary>
    public static bool EquallyGood(string answerLemma, string candidateLemma) =>
        ContentRules.SameClosedSet(answerLemma, candidateLemma) || ContentRules.AreSynonyms(answerLemma, candidateLemma);

    [GeneratedRegex(@"^\p{L}{2,}(ar|er|ir|ár|ér|ír|ando|iendo|yendo|ándo|iéndo)(me|te|se|nos|os|lo|la|los|las|le|les)+$", RegexOptions.IgnoreCase)]
    private static partial Regex EncliticRegex();

    public static bool HasEnclitic(string form) => EncliticRegex().IsMatch(form);

    /// <summary>
    /// Grov böjning för val av reservdistraktorer: verb delas på VerbForm, Mood, Tense (inte person) och klitik, så att ett verb aldrig får en
    /// infinitiv, ett participium eller en form i ett annat tempus som distraktor bara för att ordklassen stämmer; övriga delas på tal.
    /// </summary>
    public static string CoarseMorph(string pos, string morph, string form)
    {
        var m = GrammarTagger.ParseMorph(morph);
        string Get(string k) => m.GetValueOrDefault(k) ?? "";
        return pos is "VERB" or "AUX"
            ? $"{Get("VerbForm")}|{Get("Mood")}|{Get("Tense")}{(HasEnclitic(form) ? "|cl" : "")}"
            : Get("Number");
    }
}
