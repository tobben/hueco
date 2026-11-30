using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Cloze.Importer.Steps;

/// <summary>
/// En rad i <c>glosses.jsonl</c> (och tabellen <c>WordGlosses</c>). Egen post: <see cref="Glosses"/> har innehåll och <see cref="Lemma"/>
/// är ordet självt. Pekare: <see cref="Glosses"/> är tom och <see cref="Lemma"/> är grundformen vars poster ska visas.
/// <see cref="Pos"/> är på en pekare den ordklass ordformen oftast har i korpusen (så att rätt ordklass visas först), annars tom.
/// <see cref="Rank"/> (bara på sense 0) är ordets plats bland de vanligaste orden: det bästa av grundformens, lemmatiseringens och formens
/// egen rang, högst 20 000; null om ordet inte är med. Utan det skulle <c>un</c> (lemma <c>uno</c>) och <c>tan</c> (<c>tanto</c>) visas som ovanliga.
/// </summary>
public sealed record GlossRecord(string Form, int Sense, string Lemma, string Pos, string? Gender, List<string> Glosses, string? Relation, int? Rank = null);

/// <summary>Vad importen vet om en ordform som behövs: lemmat enligt lemmatiseringen och hur ofta formen har varje ordklass (Wiktionarys koder).</summary>
/// <param name="Lemma">Lemmat enligt lemmatiseringen (null = okänt).</param>
/// <param name="PosVotes">Hur många förekomster i luckornas meningar som har varje ordklass (Wiktionarys koder; en förekomst kan ge flera).</param>
/// <param name="Tokens">Antal förekomster i luckornas meningar (0 = formen förekommer inte där, bara i frekvenslistan).</param>
public sealed record NeededForm(string? Lemma, IReadOnlyDictionary<string, int> PosVotes, int Tokens = 0);

public sealed record GlossStats(int NeededForms, int Direct, int Pointers, int WithoutEntry, int Rows, int Lemmas)
{
    public override string ToString() =>
        $"{NeededForms} ordformer behövs: {Direct} har egen post, {Pointers} pekar på en grundform, {WithoutEntry} saknas i ordboken; {Rows} rader ({Lemmas} grundformer)";
}

/// <summary>
/// Steg "gloss": bygger ordboken för ordslagning (E3) ur <c>es-en.data</c>, begränsad till ord som behövs. Behövs gör ordformer ur
/// frekvenslistans 50 000 vanligaste ord och alla ord i de meningar som blivit luckor (det är dem man kan trycka på), samt de
/// grundformer de pekar på. Lemmat tas ur lemmatiseringen av meningarna (annars ur <c>form_lemmas.json</c>).
/// <para>
/// Wiktionary har bara egna poster för grundformer och ett urval böjda former. Därför är hanteringen av böjningar central:
/// </para>
/// <list type="bullet">
/// <item>En ordform med egen post som <b>bara</b> säger "plural av casa", "femininum singular av alguno", "uttalsstavning av estamos"
/// och liknande blir en pekare på grundformen (med relationen på svenska) och visar grundformens översättningar.</item>
/// <item>En post som blandar sådana rader med riktiga översättningar ("sammandragning av el" + "upon") behåller raderna som text.</item>
/// <item>Härledda ord (diminutiv, superlativ, synonym, kortform …) behåller sin text ("diminutive of perro"): där är översättningen av
/// grundformen en annan sak.</item>
/// <item>En ordform utan post (<c>vive</c>, <c>casas</c>, <c>fue</c>) pekar på sitt lemma enligt lemmatiseringen (<c>vivir</c>, <c>casa</c>, <c>ser</c>).</item>
/// </list>
/// </summary>
public static class GlossStep
{
    public const int FrequencyTop = 50_000;
    /// <summary>Rangerna som sparas på raderna: bara topp 20 000, som täckningens nämnare.</summary>
    public const int RankLimit = Cloze.Data.LemmaFrequency.MaxRank;
    public const int MaxGlossesPerSense = 3;
    public const int MaxSenses = 4;
    public const int MaxHops = 3;
    public const int MaxFormLength = 40;
    public const string Url = "https://raw.githubusercontent.com/doozan/spanish_data/master/es-en.data";
    public static readonly string[] AllowedHosts = ["raw.githubusercontent.com"];
    /// <summary>Filen är ca 18 MB; gränsen stoppar en felaktig eller utbytt källa.</summary>
    public const long MaxDictionaryBytes = 30L * 1024 * 1024;

    // ---------- hämtning ----------

    public static async Task FetchAsync(WorkDir work, bool force, HttpClient? http = null, string? url = null, CancellationToken ct = default)
    {
        Directory.CreateDirectory(work.Raw);
        if (File.Exists(work.Dictionary) && !force) { Console.WriteLine($"Finns redan: {work.Dictionary}"); return; }
        var owned = http is null;
        http ??= SafeDownload.CreateClient();
        try
        {
            Console.WriteLine($"Hämtar {url ?? Url}");
            var bytes = await SafeDownload.DownloadAsync(http, url ?? Url, work.Dictionary, MaxDictionaryBytes, AllowedHosts, ct);
            Console.WriteLine($"  {bytes / 1024} kB");
        }
        finally { if (owned) http.Dispose(); }
    }

    // ---------- ordklasser ----------

    /// <summary>Wiktionarys <c>pos:</c>-kod till vår nyckel. Null = ordklassen ska inte med (ändelser, bokstäver, tecken, ordspråk).</summary>
    public static string? PosKey(string pos) => pos.Trim().ToLowerInvariant() switch
    {
        "n" => "noun",
        "v" => "verb",
        "adj" => "adj",
        "adv" => "adv",
        "prep" => "prep",
        "pron" => "pron",
        "conj" => "conj",
        "determiner" => "det",
        "art" => "art",
        "num" => "num",
        "interj" => "interj",
        "contraction" => "contraction",
        "part" => "part",
        "particle" => "particle",
        "prop" => "prop",
        "phrase" => "phrase",
        _ => null,
    };

    /// <summary>Vilka av våra ordklasser en spaCy-ordklass (UPOS) motsvarar, för att välja ordklass efter hur ordet används i korpusen.</summary>
    public static string[] PosKeysFromSpacy(string upos) => upos.ToUpperInvariant() switch
    {
        "VERB" or "AUX" => ["verb", "part"],
        "NOUN" => ["noun"],
        "PROPN" => ["prop", "noun"],
        "ADJ" => ["adj", "part"],
        "ADV" => ["adv"],
        "ADP" => ["prep", "contraction"],
        "DET" => ["det", "art"],
        "PRON" => ["pron"],
        "CCONJ" or "SCONJ" => ["conj"],
        "NUM" => ["num"],
        "INTJ" => ["interj"],
        "PART" => ["particle", "adv"],
        _ => [],
    };

    /// <summary>m, f, mf eller n ur Wiktionarys genusfält ("m", "f", "mf", "mfbysense", "m-p", "m; f", "f<q:…>", "gneut").</summary>
    public static string? NormalizeGender(string? g)
    {
        if (string.IsNullOrWhiteSpace(g)) return null;
        var cleaned = Regex.Replace(g, "<[^>]*>", "").ToLowerInvariant();
        var kinds = cleaned.Split(';', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
            .Select(p => p.StartsWith("mf", StringComparison.Ordinal) ? "mf" : p.StartsWith('m') ? "m" : p.StartsWith('f') ? "f" : p.StartsWith('n') || p.StartsWith("gn", StringComparison.Ordinal) ? "n" : "")
            .Where(k => k.Length > 0).Distinct().ToList();
        if (kinds.Count == 0) return null;
        return kinds.Count == 1 ? kinds[0] : kinds.Contains("mf") || (kinds.Contains("m") && kinds.Contains("f")) ? "mf" : kinds[0];
    }

    // ---------- relationer ----------

    /// <summary>Relation som Wiktionary skriver ("plural of") till svenska. <c>Inflection</c>: formen pekar på grundformen i stället för att få egen text.</summary>
    private static readonly Dictionary<string, (string Sv, bool Inflection)> Relations = new(StringComparer.OrdinalIgnoreCase)
    {
        ["plural"] = ("plural av", true),
        ["masculine plural"] = ("maskulinum plural av", true),
        ["feminine plural"] = ("femininum plural av", true),
        ["feminine singular"] = ("femininum singular av", true),
        ["masculine singular"] = ("maskulinum singular av", true),
        ["neuter singular"] = ("neutrum singular av", true),
        ["feminine"] = ("femininum av", true),
        ["singular"] = ("singular av", true),
        ["inflection"] = ("böjning av", true),
        ["past participle"] = ("perfekt particip av", true),
        ["alternative form"] = ("alternativ form av", true),
        ["alternative spelling"] = ("alternativ stavning av", true),
        ["alternative case form"] = ("alternativ form av", true),
        ["obsolete form"] = ("föråldrad form av", true),
        ["obsolete spelling"] = ("föråldrad stavning av", true),
        ["archaic form"] = ("ålderdomlig form av", true),
        ["archaic spelling"] = ("ålderdomlig stavning av", true),
        ["superseded spelling"] = ("föråldrad stavning av", true),
        ["dated form"] = ("gammaldags form av", true),
        ["nonstandard form"] = ("icke-standardform av", true),
        ["nonstandard spelling"] = ("icke-standardstavning av", true),
        ["uncommon form"] = ("ovanlig form av", true),
        ["rare form"] = ("ovanlig form av", true),
        ["rare spelling"] = ("ovanlig stavning av", true),
        ["misspelling"] = ("felstavning av", true),
        ["pronunciation spelling"] = ("uttalsstavning av", true),
        ["smart inflection"] = ("böjning av", true),
        ["apocopic form"] = ("avkortad form av", true),
        ["syncopic form"] = ("avkortad form av", true),
        ["eye dialect"] = ("dialektstavning av", true),
        ["censored spelling"] = ("censurerad stavning av", true),
        ["filter-avoidance spelling"] = ("censurerad stavning av", true),
        ["euphemistic form"] = ("eufemistisk form av", true),
        ["informal form"] = ("informell form av", true),
        // Härledda ord: behåller sin text.
        ["diminutive"] = ("diminutiv av", false),
        ["augmentative"] = ("augmentativ av", false),
        ["superlative"] = ("superlativ av", false),
        ["comparative"] = ("komparativ av", false),
        ["synonym"] = ("synonym till", false),
        ["female equivalent"] = ("feminin motsvarighet till", false),
        ["initialism"] = ("förkortning av", false),
        ["abbreviation"] = ("förkortning av", false),
        ["acronym"] = ("förkortning av", false),
        ["clipping"] = ("kortform av", false),
        ["ellipsis"] = ("kortform av", false),
        ["pejorative"] = ("nedsättande form av", false),
        ["contraction"] = ("sammandragning av", false),
    };

    private static readonly Regex FormOf = new(
        @"^(?:\((?<pre>[^)]*)\)\s*)?(?<rel>[A-Za-z][A-Za-z\- ]*?) of ""(?<target>[^""]+)""(?<rest>.*)$",
        RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private static bool IsWordKey(string s) => s.Length is > 0 and <= MaxFormLength && s.All(char.IsLetter);

    /// <summary>Tolkar "plural of "casa"" osv. Null om raden inte är en känd relation med ett enda ord som mål.</summary>
    public static (string Relation, bool Inflection, string Target, string Tail)? ParseFormOf(string gloss)
    {
        var m = FormOf.Match(gloss);
        if (!m.Success || !Relations.TryGetValue(m.Groups["rel"].Value.Trim(), out var rel)) return null;
        var target = m.Groups["target"].Value.Split(',')[0].Split('#')[0].Trim().Normalize(NormalizationForm.FormC);
        if (!IsWordKey(target.ToLowerInvariant())) return null;
        return (rel.Sv, rel.Inflection, target, m.Groups["rest"].Value.Trim());
    }

    // ---------- analys av en post ----------

    private sealed record Sense(string Pos, string? Gender, List<string> Glosses);
    private sealed record Pointer(string Target, string Relation);
    /// <summary>En rad i en post som säger "böjning/variant av X" (inte härledda ord): ordklassen den står under, målet och relationen på svenska.</summary>
    private sealed record Inflection(string Pos, string Target, string Relation);
    private sealed record Block(Sense Literal, Pointer? Pointer, List<Inflection> Inflections);

    private sealed class Analysis
    {
        public string Headword = "";
        public List<Sense> Senses = [];
        public Pointer? Pointer;
        public List<Inflection> Inflections = [];
        /// <summary>Alla poster har versal i början (Casas, Madrid): ett egennamn, inte ordet i vanlig text.</summary>
        public bool ProperOnly;
    }

    /// <summary>
    /// Gör en ordklass-block till en text-sense och, om alla dess rader bara är böjningar eller varianter, också en pekare.
    /// En rad där relationen följs av en egen översättning ("inflection of "él": him, it" eller "apocopic form of "mío", my") är en
    /// riktig översättning: det är den som visas.
    /// </summary>
    private static Block? Analyze(DictBlock block)
    {
        if (GlossStep.PosKey(block.Pos) is not { } pos) return null;
        var lines = new List<(string Text, (string Relation, bool Inflection, string Target, string Tail)? Rel)>();
        foreach (var g in block.Glosses)
        {
            var clean = GlossText.Clean(g.Text);
            if (clean is null) continue;
            var rel = ParseFormOf(clean);
            var text = clean;
            if (rel is { } r)
            {
                var translation = TranslationIn(r.Tail);
                if (translation is not null) { text = translation; rel = null; }   // texten är nu en riktig översättning, inte en relation
            }
            text = Regex.Replace(text, @" of ""([^""]+)""", " of $1");   // citattecken kring mål i härledda ord ("diminutive of "perro"")
            if (g.Qualifier is { Length: > 0 and <= 24 } q && !text.StartsWith('(')) text = $"({q}) {text}";
            lines.Add((text, rel));
        }
        if (lines.Count == 0) return null;
        // Vulgära och kränkande betydelser kommer sist (och därmed bort om det finns tre andra): en inlärare ska inte mötas av dem först.
        lines = lines.Select((l, i) => (l, i)).OrderBy(x => Regex.IsMatch(x.l.Text, @"^\([^)]*\b(vulgar|offensive|slur)\b") ? 1 : 0).ThenBy(x => x.i).Select(x => x.l).ToList();

        var glosses = new List<string>();
        foreach (var (text, _) in lines)
        {
            var s = GlossText.Shorten(text);
            if (!glosses.Contains(s, StringComparer.OrdinalIgnoreCase)) glosses.Add(s);
            if (glosses.Count == MaxGlossesPerSense) break;
        }
        var inflections = lines.Where(l => l.Rel is { Inflection: true }).Select(l => new Inflection(pos, l.Rel!.Value.Target, $"{l.Rel!.Value.Relation} {l.Rel!.Value.Target}")).ToList();
        Pointer? pointer = null;
        if (lines.All(l => l.Rel is { Inflection: true })) pointer = new Pointer(inflections[0].Target, inflections[0].Relation);
        return new Block(new Sense(pos, NormalizeGender(block.Gender), glosses), pointer, inflections);
    }

    /// <summary>
    /// Översättningen som följer efter en relation ("…": X ; "…", X ; "… ; X"), eller null om svansen bara är en parentes eller tom.
    /// </summary>
    private static string? TranslationIn(string tail)
    {
        var t = tail.Trim();
        if (t.Length == 0) return null;
        string? candidate = null;
        if (t.StartsWith(':') || t.StartsWith(',')) candidate = t[1..];
        else
        {
            // "… and usted (when referring to a man); him, you": efter första ";" utanför parentes.
            var depth = 0;
            for (var i = 0; i < t.Length; i++)
            {
                if (t[i] == '(') depth++;
                else if (t[i] == ')') depth = Math.Max(0, depth - 1);
                else if (t[i] == ';' && depth == 0) { candidate = t[(i + 1)..]; break; }
            }
        }
        candidate = candidate?.Trim();
        return string.IsNullOrEmpty(candidate) ? null : candidate;
    }

    // ---------- tillägg ----------

    /// <summary>
    /// Ord som saknas i källan trots att de är bland de vanligaste (uppmätt: <c>a</c>, nr 8 i frekvenslistan och ca 2,5 % av alla ord i luckornas
    /// meningar, finns inte som gemen post i es-en.data, bara som schackpjäsen "A"). Texten är vår egen, inte Wiktionarys. Ett tillägg används
    /// bara om källan inte har en gemen post för ordet, så källan går alltid före.
    /// </summary>
    public static readonly IReadOnlyList<DictEntry> Supplement =
    [
        new DictEntry("a", [new DictBlock("prep", null,
        [
            new DictGloss("to; at; in the direction of", null),
            new DictGloss("marks a direct object that is a person or a pet (personal a); not translated", null),
            new DictGloss("a + infinitive: to", null),
        ])]),
    ];

    // ---------- bygg ----------

    /// <summary>
    /// Bygger raderna för <paramref name="needed"/> (ordform -> vad importen vet om den). Formerna är gemener, NFC. Raderna är sorterade
    /// på form och sense så att utdata blir identisk mellan körningar. <paramref name="lemmaRanks"/> (lemma -> rang) ger raderna ett
    /// frekvensläge: det bästa av ordets visade grundform, lemmat enligt lemmatiseringen och ordformen själv.
    /// </summary>
    public static (List<GlossRecord> Rows, GlossStats Stats) Build(
        IEnumerable<DictEntry> entries, IReadOnlyDictionary<string, NeededForm> needed, IReadOnlyDictionary<string, int>? lemmaRanks = null,
        IEnumerable<DictEntry>? supplement = null)
    {
        // Poster med samma ord i gemener (Madrid/madrid) slås ihop; den första stavningen blir visningsformen.
        var byKey = new Dictionary<string, List<DictEntry>>(StringComparer.Ordinal);
        foreach (var e in entries)
        {
            var key = e.Headword.Normalize(NormalizationForm.FormC).ToLowerInvariant();
            if (IsWordKey(key)) (byKey.TryGetValue(key, out var l) ? l : byKey[key] = []).Add(e);
        }
        foreach (var extra in supplement ?? Supplement)
        {
            var key = extra.Headword.Normalize(NormalizationForm.FormC).ToLowerInvariant();
            if (!byKey.TryGetValue(key, out var existing)) byKey[key] = [extra];
            else if (!existing.Any(e => e.Headword.Normalize(NormalizationForm.FormC) == key)) existing.Add(extra);   // källan har ingen gemen post: tillägget gäller
        }
        var index = new Dictionary<string, Analysis>(StringComparer.Ordinal);
        foreach (var (key, group) in byKey)
        {
            // Finns en gemen post gäller bara den: versalposter med samma bokstäver ("AL", "Casas", "A") är förkortningar och namn som inte hör till ordet.
            var lowercase = group.Where(e => e.Headword.Normalize(NormalizationForm.FormC) == key).ToList();
            var ordered = lowercase.Count > 0 ? lowercase : group;
            var a = new Analysis { Headword = ordered[0].Headword.Normalize(NormalizationForm.FormC), ProperOnly = lowercase.Count == 0 };
            var blocks = ordered.SelectMany(e => e.Blocks).Select(Analyze).Where(b => b is not null).Select(b => b!).ToList();
            a.Inflections = blocks.SelectMany(b => b.Inflections).ToList();
            if (blocks.Any(b => b.Pointer is null)) a.Senses = blocks.Select(b => b.Literal).ToList();   // blandad post: böjningsraderna blir text
            else if (blocks.Count > 0) a.Pointer = blocks[0].Pointer;
            index[key] = a;
        }

        var rows = new Dictionary<(string Form, int Sense), GlossRecord>();
        int direct = 0, pointers = 0, missing = 0;
        var lemmaKeys = new HashSet<string>(StringComparer.Ordinal);

        string? Resolve(string key)
        {
            for (var hop = 0; hop <= MaxHops; hop++)
            {
                if (!index.TryGetValue(key, out var a)) return null;
                // En versalpost som inte är ett egennamn ("A", schackpjäsen) är inte ordet: den får aldrig bli mål för en pekare.
                if (a.ProperOnly && a.Senses.Any(s => s.Pos != "prop")) return null;
                if (a.Senses.Count > 0) return key;
                if (a.Pointer is null) return null;
                key = a.Pointer.Target.ToLowerInvariant();
            }
            return null;
        }

        int? RankOf(params string?[] words)
        {
            if (lemmaRanks is null) return null;
            int? best = null;
            foreach (var w in words)
                if (w is { Length: > 0 } && lemmaRanks.TryGetValue(w.Normalize(NormalizationForm.FormC).ToLowerInvariant(), out var r) && r is >= 1 and <= RankLimit && (best is null || r < best)) best = r;
            return best;
        }

        void EmitSenses(string key, NeededForm? info)
        {
            if (!lemmaKeys.Add(key) && rows.ContainsKey((key, 0))) return;
            var a = index[key];
            var votes = info?.PosVotes;
            var ordered = a.Senses
                .Select((s, i) => (s, i))
                .OrderByDescending(x => votes is not null && votes.TryGetValue(x.s.Pos, out var v) ? v : 0)
                .ThenBy(x => x.i)
                .Select(x => x.s)
                .Take(MaxSenses)
                .ToList();
            var rank = RankOf(a.Headword, info?.Lemma, key);
            for (var i = 0; i < ordered.Count; i++)
                rows[(key, i)] = new GlossRecord(key, i, a.Headword, ordered[i].Pos, ordered[i].Gender, ordered[i].Glosses, null, i == 0 ? rank : null);
        }

        string BestPos(IReadOnlyDictionary<string, int> votes, string target)
        {
            var senses = index[target].Senses;
            return senses.OrderByDescending(s => votes.TryGetValue(s.Pos, out var v) ? v : 0).ThenBy(s => senses.IndexOf(s))
                .Where(s => votes.TryGetValue(s.Pos, out var v) && v > 0).Select(s => s.Pos).FirstOrDefault() ?? "";
        }

        int Votes(NeededForm info, string pos) => info.PosVotes.TryGetValue(pos, out var v) ? v : 0;

        foreach (var (form, info) in needed.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            if (!IsWordKey(form)) continue;
            index.TryGetValue(form, out var own);
            var lemmaKey = info.Lemma is { Length: > 0 } l0 && !string.Equals(l0, form, StringComparison.OrdinalIgnoreCase)
                ? l0.Normalize(NormalizationForm.FormC).ToLowerInvariant() : null;
            if (lemmaKey is not null && !IsWordKey(lemmaKey)) lemmaKey = null;

            // Ett egennamn (Casas, Paris) gäller bara om korpusen oftast använder ordet som egennamn (en enstaka felmärkning räcker inte), och bara om
            // posten verkligen är ett egennamn (versalposten "A" är en schackpjäs, inte ordet "a"). Annars går lemmatiseringen före, och sist ingenting.
            var usedAsName = Votes(info, "prop") > 0 && (info.Tokens == 0 || Votes(info, "prop") * 2 >= info.Tokens);
            var properOnly = own is { ProperOnly: true, Senses.Count: > 0 } && !usedAsName;
            if (properOnly && !own!.Senses.All(s => s.Pos == "prop")) { own = null; properOnly = false; }   // inte ordets post: gå via lemmat
            if (own is { Senses.Count: > 0 } && !properOnly)
            {
                // Posten finns, men ordet används i korpusen på ett sätt posten inte beskriver och lemmatiseringen går att slå upp:
                //  (a) posten säger själv "böjning av <lemmat>" under en ordklass korpusen använder (había -> haber, sé -> saber), eller
                //  (b) korpusen använder ordet minst tre gånger så ofta som en ordklass lemmat har som någon av postens (era som verb, inte som substantiv).
                string? viaKey = null; string? viaRelation = null;
                if (lemmaKey is not null && Resolve(lemmaKey) is { } viaLemma)
                {
                    var infl = own.Inflections.FirstOrDefault(i => string.Equals(i.Target, lemmaKey, StringComparison.OrdinalIgnoreCase)
                                                                   && (info.PosVotes.Count == 0 || Votes(info, i.Pos) > 0));
                    if (infl is not null) { viaKey = viaLemma; viaRelation = infl.Relation; }
                    else
                    {
                        var ownVotes = own.Senses.Max(s => Votes(info, s.Pos));
                        var lemmaVotes = index[viaLemma].Senses.Max(s => Votes(info, s.Pos));
                        if (lemmaVotes > 0 && lemmaVotes >= 3 * ownVotes) viaKey = viaLemma;
                    }
                }
                if (viaKey is null)
                {
                    EmitSenses(form, info);
                    direct++;
                    continue;
                }
                lemmaKeys.Add(viaKey);
                EmitSenses(viaKey, needed.GetValueOrDefault(viaKey));
                rows[(form, 0)] = new GlossRecord(form, 0, index[viaKey].Headword, BestPos(info.PosVotes, viaKey), null, [], viaRelation, RankOf(index[viaKey].Headword, info.Lemma, form));
                pointers++;
                continue;
            }

            string? relation = null;
            string? target = null;
            if (!properOnly && own?.Pointer is { } p)
            {
                // Postens egen pekare, men säger posten flera mål (inflection av både saber och ser) gäller det lemmatiseringen valde.
                var chosen = lemmaKey is not null ? own.Inflections.FirstOrDefault(i => string.Equals(i.Target, lemmaKey, StringComparison.OrdinalIgnoreCase)) : null;
                target = (chosen?.Target ?? p.Target).ToLowerInvariant();
                relation = chosen?.Relation ?? p.Relation;
            }
            else target = lemmaKey;

            var resolved = target is null ? null : Resolve(target);
            // Pekade grundformen på en post utan text (kedja som tog slut), men lemmat ur lemmatiseringen går att slå upp: prova det.
            if (resolved is null && relation is not null && lemmaKey is not null)
            {
                relation = null;
                resolved = Resolve(lemmaKey);
            }
            if ((resolved is null || resolved == form) && properOnly)
            {
                // Lemmatiseringen ledde ingenstans: egennamnet är ändå bättre än ingenting.
                EmitSenses(form, info);
                direct++;
                continue;
            }
            if (resolved is null || resolved == form) { missing++; continue; }

            lemmaKeys.Add(resolved);
            EmitSenses(resolved, needed.GetValueOrDefault(resolved));
            rows[(form, 0)] = new GlossRecord(form, 0, index[resolved].Headword, BestPos(info.PosVotes, resolved), null, [], relation, RankOf(index[resolved].Headword, info.Lemma, form));
            pointers++;
        }

        var list = rows.Values.OrderBy(r => r.Form, StringComparer.Ordinal).ThenBy(r => r.Sense).ToList();
        return (list, new GlossStats(needed.Count, direct, pointers, missing, list.Count, lemmaKeys.Count));
    }

    // ---------- körning ----------

    /// <summary>Ordformerna som behövs: frekvenslistans toppord och orden i luckornas meningar, med lemma och ordklassröster.</summary>
    public static Dictionary<string, NeededForm> CollectNeeded(
        IEnumerable<string> frequencyLines,
        IReadOnlyDictionary<string, string> formLemmas,
        IEnumerable<SentenceTokens> sentenceTokens,
        int frequencyTop = FrequencyTop)
    {
        var lemmaVotes = new Dictionary<string, Dictionary<string, int>>(StringComparer.Ordinal);
        var posVotes = new Dictionary<string, Dictionary<string, int>>(StringComparer.Ordinal);
        var tokenCounts = new Dictionary<string, int>(StringComparer.Ordinal);
        var forms = new HashSet<string>(StringComparer.Ordinal);

        var taken = 0;
        foreach (var line in frequencyLines)
        {
            if (taken >= frequencyTop) break;
            var word = line.Split(' ', 2, StringSplitOptions.TrimEntries)[0].Normalize(NormalizationForm.FormC).ToLowerInvariant();
            if (word.Length == 0) continue;
            taken++;
            if (IsWordKey(word)) forms.Add(word);
        }

        foreach (var s in sentenceTokens)
            foreach (var t in s.Tokens)
            {
                if (!t.IsAlpha) continue;
                var form = t.Text.Normalize(NormalizationForm.FormC).ToLowerInvariant();
                if (!IsWordKey(form)) continue;
                forms.Add(form);
                tokenCounts[form] = tokenCounts.GetValueOrDefault(form) + 1;
                var lemma = t.Lemma.Normalize(NormalizationForm.FormC).ToLowerInvariant();
                if (lemma.Length > 0) Vote(lemmaVotes, form, lemma);
                foreach (var key in PosKeysFromSpacy(t.Pos)) Vote(posVotes, form, key);
            }

        var result = new Dictionary<string, NeededForm>(StringComparer.Ordinal);
        foreach (var form in forms)
        {
            string? lemma = null;
            if (lemmaVotes.TryGetValue(form, out var lv)) lemma = lv.OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key, StringComparer.Ordinal).First().Key;
            else if (formLemmas.TryGetValue(form, out var fl)) lemma = fl;
            result[form] = new NeededForm(lemma, posVotes.TryGetValue(form, out var pv) ? pv : new Dictionary<string, int>(), tokenCounts.GetValueOrDefault(form));
        }
        return result;
    }

    private static void Vote(Dictionary<string, Dictionary<string, int>> votes, string form, string key)
    {
        if (!votes.TryGetValue(form, out var d)) votes[form] = d = new Dictionary<string, int>(StringComparer.Ordinal);
        d[key] = d.GetValueOrDefault(key) + 1;
    }

    public static GlossStats Run(WorkDir work)
    {
        if (!File.Exists(work.Dictionary))
            throw new FileNotFoundException($"Hittar inte {work.Dictionary}. Kör: fetch --source wiktionary", work.Dictionary);
        if (!File.Exists(work.FrequencyList))
            throw new FileNotFoundException($"Hittar inte frekvenslistan {work.FrequencyList}. Kör fetch först.", work.FrequencyList);

        var formLemmas = File.Exists(work.FormLemmas)
            ? JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(work.FormLemmas)) ?? []
            : [];

        IEnumerable<SentenceTokens> tokens = [];
        if (File.Exists(work.Tokens) && File.Exists(work.Clozes))
        {
            var ids = Jsonl.Read<ClozeRecord>(work.Clozes).Select(c => c.SentenceId).ToHashSet();
            tokens = Jsonl.Read<SentenceTokens>(work.Tokens).Where(s => ids.Contains(s.Id));
        }
        else Console.WriteLine("Varning: tokens.jsonl eller clozes.jsonl saknas; bara frekvenslistans ord slås upp, och ordklassen väljs efter ordboken.");

        var lemmaRanks = File.Exists(work.LemmaRanks) ? JsonSerializer.Deserialize<Dictionary<string, int>>(File.ReadAllText(work.LemmaRanks)) : null;
        if (lemmaRanks is null) Console.WriteLine("Varning: lemma_ranks.json saknas; raderna får ingen frekvens (kör rank först).");
        var needed = CollectNeeded(File.ReadLines(work.FrequencyList), formLemmas, tokens);
        var entries = DictionaryParser.Parse(File.ReadLines(work.Dictionary)).ToList();
        var (rows, stats) = Build(entries, needed, lemmaRanks);
        Jsonl.Write(work.Glosses, rows);
        Console.WriteLine($"Gloss: {entries.Count} poster i ordboken; {stats} -> {work.Glosses}");
        return stats;
    }
}
