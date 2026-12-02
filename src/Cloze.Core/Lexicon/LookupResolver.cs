using System.Text.RegularExpressions;

namespace Cloze.Core.Lexicon;

/// <summary>En rad i ordboken (en ordform och en ordklass), som <c>WordGlosses</c> i databasen. Tom <see cref="Glosses"/> = pekare till <see cref="Lemma"/>.</summary>
public sealed record GlossRow(string Form, int Sense, string Lemma, string PartOfSpeech, string? Gender, IReadOnlyList<string> Glosses, string? Relation, int? Rank);

/// <summary>Ordboken och listan över kända former som uppslaget läser. Databasen (<c>EfLexicon</c>) och minnet (<see cref="InMemoryLexicon"/>, för mätningen) implementerar den.</summary>
public interface ILexicon
{
    /// <summary>Alla rader (alla ordklasser) för de givna formerna.</summary>
    Task<IReadOnlyList<GlossRow>> GlossesAsync(IReadOnlyCollection<string> forms, CancellationToken ct);

    /// <summary>De av formerna som är kända ordformer (korpusen och frekvenslistan).</summary>
    Task<IReadOnlySet<string>> KnownAsync(IReadOnlyCollection<string> forms, CancellationToken ct);

    /// <summary>Kända former vars längd ligger mellan <paramref name="min"/> och <paramref name="max"/> (underlag för stavningsförslag).</summary>
    Task<IReadOnlyList<string>> KnownByLengthAsync(int min, int max, CancellationToken ct);

    /// <summary>Grundformens plats i frekvenslistan (1 = vanligast), null om den inte är med.</summary>
    Task<int?> LemmaRankAsync(string lemma, CancellationToken ct);
}

public enum ResultKind { Entry, Contraction, Number, Name, Unknown }

public sealed record SenseView(string PartOfSpeech, string? Gender, IReadOnlyList<string> Glosses);

public sealed record EntryView(string Lemma, string PartOfSpeech, string? Gender, IReadOnlyList<string> Glosses, int? Rank, string? InflectedFrom, string? Relation, IReadOnlyList<SenseView> Others);

/// <summary>En del av ett sammansatt ord: verbet i <c>dímelo</c>, pronomenen, eller prepositionen och artikeln i <c>del</c>.</summary>
public sealed record PartView(string Form, string Role, string? Lemma, string? PartOfSpeech, IReadOnlyList<string> Glosses);

/// <summary>
/// Utfallet av ett uppslag. <see cref="Entry"/> finns för <see cref="ResultKind.Entry"/> och <see cref="ResultKind.Contraction"/>. <see cref="Rule"/> är regeln som
/// hittade posten (null = ordets egen form). <see cref="Hint"/> och <see cref="Suggestions"/> hör till <see cref="ResultKind.Unknown"/>.
/// </summary>
public sealed record Resolution(
    ResultKind Kind, string Word, EntryView? Entry = null, string? Rule = null, string? Note = null,
    IReadOnlyList<PartView>? Parts = null, string? Hint = null, IReadOnlyList<string>? Suggestions = null, string? Display = null);

/// <summary>
/// Uppslagets fallback-kedja (ADR 0023). Ordet normaliseras (NFC, gemener, utan skiljetecken i kanterna), siffror blir "tal", och sedan:
/// exakt form (och dess pekare) → sammandragning → egennamn (stor bokstav mitt i meningen) → regelbaserade avstavningar (<see cref="WordRules"/>:
/// accent, förlängd stavning, -mente, pluralis, femininum, enklitiska pronomen, diminutiv, superlativ, particip, gerundium) → "okänt ord" med förslag
/// (grundformen och de tre närmaste kända orden enligt Damerau-Levenshtein). Ett uppslag blir aldrig en återvändsgränd. Med <c>rules: false</c> görs bara det
/// första steget, så som uppslaget fungerade före ADR 0023 (för före/efter-mätningen).
/// </summary>
public sealed class LookupResolver(ILexicon lexicon, bool rules = true)
{
    public const int MaxSuggestions = 3;

    private sealed class FormEntry(IReadOnlyList<GlossRow> senses, string? inflectedFrom, string? relation, int? ownRank)
    {
        public IReadOnlyList<GlossRow> Senses { get; } = senses;
        public string? InflectedFrom { get; } = inflectedFrom;
        public string? Relation { get; } = relation;
        public int? OwnRank { get; } = ownRank;
    }

    public async Task<Resolution> ResolveAsync(string? raw, CancellationToken ct) => await ResolveAsync(raw, false, ct);

    /// <param name="sentenceStart">Ordet står först i sin mening: en stor bokstav säger då ingenting om att det är ett namn.</param>
    public async Task<Resolution> ResolveAsync(string? raw, bool sentenceStart, CancellationToken ct)
    {
        var edged = SpanishText.StripEdges(raw);
        var word = edged.ToLowerInvariant();
        if (word.Length == 0) return new Resolution(ResultKind.Unknown, "", Hint: "Det där ser inte ut som ett ord. Skriv eller tryck på ett ord.", Suggestions: []);

        var exact = (await EntriesAsync([word], ct)).GetValueOrDefault(word);
        if (exact is null && rules && NumberLike.IsMatch(word)) return Number(word);
        var capital = char.IsUpper(edged[0]);
        if (exact is not null)
        {
            var parts = rules ? await ContractionPartsAsync(word, ct) : null;
            var note = parts is not null ? ContractionNote(word)
                : rules && capital && !sentenceStart && exact.Senses[0].PartOfSpeech != "prop" && edged.Any(char.IsLower)
                    ? "Skrivs med stor bokstav här, så det kan vara ett namn eller en titel." : null;
            return new Resolution(parts is null ? ResultKind.Entry : ResultKind.Contraction, word, await ViewAsync(exact, null, ct), null, note, parts);
        }
        if (!rules) return new Resolution(ResultKind.Unknown, word, Suggestions: []);

        if (WordRules.Contractions.ContainsKey(word))
        {
            var parts = await ContractionPartsAsync(word, ct);
            var (prep, _) = WordRules.Contractions[word];
            return new Resolution(ResultKind.Contraction, word,
                new EntryView(word, "contraction", null, [prep == "de" ? "of the; from the" : "to the; at the"], null, null, null, []), null, ContractionNote(word), parts);
        }

        // Stor bokstav mitt i meningen (klienten skickar versalen med då): ett namn, om ordboken inte känner ordet.
        var onlyLetters = edged.All(c => char.IsLetter(c) || c is '\'' or '’' or '-' or '.');
        var allCaps = edged.Length > 1 && edged.All(c => !char.IsLetter(c) || char.IsUpper(c));
        if (capital && onlyLetters && (!sentenceStart || allCaps)) return Name(edged, word, false);

        var candidates = WordRules.Generate(word);
        var entries = await EntriesAsync(candidates.Select(c => c.Form).Distinct().ToList(), ct);
        foreach (var c in candidates)
        {
            if (!entries.TryGetValue(c.Form, out var fe) || !Accepts(c.Need, fe)) continue;
            return await FromRuleAsync(word, c, fe, ct);
        }

        // Först i meningen med stor bokstav och ingen annan förklaring: finns formen ändå i korpusen (minst två meningar) är det nästan alltid ett namn (Tom, Mary).
        if (capital && onlyLetters && sentenceStart && (await lexicon.KnownAsync([word], ct)).Contains(word)) return Name(edged, word, true);

        return await UnknownAsync(word, candidates, ct);
    }

    /// <summary>Siffror, eventuellt med skiljetecken (1.000, 3,5, 12/05/2020, 10:30, 20%, 5€), ordningstecken (1º) eller några bokstäver (1980s, mp3, 2do). Inte ord med blanksteg eller kod.</summary>
    private static readonly Regex NumberLike = new(@"^\p{L}{0,6}\d[\d.,:/%º°ª€$\-]*[\p{L}º°ª]{0,3}$", RegexOptions.Compiled);

    private static Resolution Number(string word)
    {
        var note = word switch
        {
            _ when Regex.IsMatch(word, @"^\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}$") => "Ett datum (dag, månad och år i siffror).",
            _ when Regex.IsMatch(word, @"^\d{1,2}:\d{2}(:\d{2})?$") => "Ett klockslag.",
            _ when Regex.IsMatch(word, @"^\d+[º°ª]$|^\d+\.?(º|ª|°|er|ro|ra|do|da|to|ta|vo|va|mo|ma|no|na)$") => "Ett ordningstal (1:a, 2:a …).",
            _ when Regex.IsMatch(word, @"^\d+([.,]\d+)*[%€$]?$") && word.Any(c => c is '%') => "Ett tal i procent.",
            _ when Regex.IsMatch(word, @"^\d{4}$") => "Ett tal. Fyra siffror kan vara ett årtal.",
            _ when Regex.IsMatch(word, @"^\d+([.,]\d+)*[€$]?$") => "Ett tal.",
            _ => "Innehåller siffror: ett tal, en kod eller ett datum."
        };
        return new Resolution(ResultKind.Number, word, Note: note, Display: word);
    }

    private static Resolution Name(string edged, string word, bool probably)
    {
        var acronym = edged.Length > 1 && edged.All(c => !char.IsLetter(c) || char.IsUpper(c));
        if (probably) return new Resolution(ResultKind.Name, word, Note: "Troligen ett namn: ordet börjar meningen och finns inte i ordboken. Namn behöver inte slås upp.", Display: edged);
        return new Resolution(ResultKind.Name, word, Note: acronym
            ? "En förkortning eller ett namn. Ordboken har inget uppslag, men det är inget fel."
            : "Ett namn (en person, en plats eller en titel). Namn finns inte i ordboken och behöver inte slås upp.", Display: edged);
    }

    private static string ContractionNote(string word)
    {
        var (prep, art) = WordRules.Contractions[word];
        return $"Sammandragning av {prep} + {art}: {word} = {prep} + {art}.";
    }

    private async Task<IReadOnlyList<PartView>?> ContractionPartsAsync(string word, CancellationToken ct)
    {
        if (!WordRules.Contractions.TryGetValue(word, out var pair)) return null;
        var entries = await EntriesAsync([pair.Preposition, pair.Article], ct);
        PartView Part(string form, string role)
        {
            var fe = entries.GetValueOrDefault(form);
            var first = fe?.Senses[0];
            return new PartView(form, role, first?.Lemma ?? form, first?.PartOfSpeech, first?.Glosses ?? []);
        }
        return [Part(pair.Preposition, "preposition"), Part(pair.Article, "article")];
    }

    private static bool Accepts(Need need, FormEntry fe) => need switch
    {
        Need.Verb => fe.Senses.Any(s => s.PartOfSpeech == "verb"),
        Need.NonVerb => fe.Senses.Any(s => s.PartOfSpeech != "verb"),
        _ => true
    };

    private async Task<Resolution> FromRuleAsync(string word, Candidate c, FormEntry fe, CancellationToken ct)
    {
        var senses = c.Need == Need.Verb ? fe.Senses.OrderBy(s => s.PartOfSpeech == "verb" ? 0 : 1).ToList()
            : c.Need == Need.NonVerb ? fe.Senses.OrderBy(s => s.PartOfSpeech != "verb" ? 0 : 1).ToList() : fe.Senses;
        var lemma = senses[0].Lemma;
        var reordered = new FormEntry(senses, fe.InflectedFrom, fe.Relation, fe.OwnRank);

        if (c.Rule == "accent")
        {
            var note = SpanishText.StripAccents(c.Form) == c.Form
                ? $"Ordet stavas vanligen ”{c.Form}” (utan accent)."
                : $"Ordet stavas vanligen ”{c.Form}” (med accent).";
            return new Resolution(ResultKind.Entry, word, await ViewAsync(reordered, null, ct), c.Rule, note);
        }

        if (c.Rule == "clitic")
        {
            var clitics = c.Clitics!;
            var verbSense = senses[0];
            var parts = new List<PartView> { new(c.Form, "verb", lemma, "verb", verbSense.Glosses) };
            parts.AddRange(clitics.Select(k => new PartView(k, "pronoun", k, "pron", [WordRules.CliticGlosses[k]])));
            var via = c.Via ?? c.Form;
            var plus = string.Join(" + ", clitics.Prepend(via));
            var sv = string.Join(" + ", clitics.Select(k => $"{k} ({CliticSwedish[k]})").Prepend(via));
            var note = $"Verbform med pronomen efter verbet: {word} = {sv}.";
            var entry = await ViewAsync(reordered, plus, ct, inflectedFrom: lemma);
            return new Resolution(ResultKind.Entry, word, entry, c.Rule, note, parts);
        }

        var relation = (c.Relation ?? "böjd form av {0}").Replace("{0}", c.Form);
        return new Resolution(ResultKind.Entry, word, await ViewAsync(reordered, relation, ct, inflectedFrom: lemma), c.Rule, c.Rule == "mente" ? MenteNote(c.Form, senses[0]) : null);
    }

    private static string MenteNote(string adjective, GlossRow sense) =>
        $"Adverb på -mente, bildat av adjektivet ”{adjective}”: ungefär ”på ett {adjective}-aktigt sätt” (engelska: {string.Join("; ", sense.Glosses.Take(2))} + -ly).";

    private static readonly IReadOnlyDictionary<string, string> CliticSwedish = new Dictionary<string, string>
    {
        ["me"] = "mig", ["te"] = "dig", ["se"] = "sig", ["lo"] = "den/det/honom", ["la"] = "den/henne", ["los"] = "dem", ["las"] = "dem",
        ["le"] = "honom/henne", ["les"] = "dem", ["nos"] = "oss", ["os"] = "er"
    };

    /// <summary>Ordboksraderna för formerna. En pekare (tom översättningslista) ersätts av grundformens rader, med den ordklass formen oftast har först.</summary>
    private async Task<Dictionary<string, FormEntry>> EntriesAsync(IReadOnlyCollection<string> forms, CancellationToken ct)
    {
        var result = new Dictionary<string, FormEntry>(StringComparer.Ordinal);
        var rows = (await lexicon.GlossesAsync(forms, ct)).GroupBy(r => r.Form).ToDictionary(g => g.Key, g => g.OrderBy(r => r.Sense).ToList(), StringComparer.Ordinal);

        var lemmaKeys = rows.Values.Where(own => own[0].Glosses.Count == 0).Select(own => Key(own[0].Lemma)).Where(k => !rows.ContainsKey(k)).Distinct().ToList();
        var lemmaRows = lemmaKeys.Count == 0 ? [] : (await lexicon.GlossesAsync(lemmaKeys, ct)).GroupBy(r => r.Form).ToDictionary(g => g.Key, g => g.OrderBy(r => r.Sense).ToList(), StringComparer.Ordinal);

        foreach (var (form, own) in rows)
        {
            if (own[0].Glosses.Count > 0) { result[form] = new FormEntry(own, null, null, own[0].Rank); continue; }

            var lemmaKey = Key(own[0].Lemma);
            var target = lemmaRows.GetValueOrDefault(lemmaKey) ?? rows.GetValueOrDefault(lemmaKey);
            var preferred = own[0].PartOfSpeech;
            var senses = (target ?? []).Where(g => g.Glosses.Count > 0).OrderBy(g => g.PartOfSpeech == preferred ? 0 : 1).ThenBy(g => g.Sense).ToList();
            if (senses.Count == 0) continue;
            result[form] = new FormEntry(senses, senses[0].Lemma, own[0].Relation, own[0].Rank);
        }
        return result;
    }

    private static string Key(string lemma) => lemma.Normalize(System.Text.NormalizationForm.FormC).ToLowerInvariant();

    private async Task<EntryView> ViewAsync(FormEntry fe, string? relationOverride, CancellationToken ct, string? inflectedFrom = null)
    {
        var first = fe.Senses[0];
        var lemmaLower = Key(first.Lemma);
        var rank = fe.OwnRank ?? await lexicon.LemmaRankAsync(lemmaLower, ct);
        var from = inflectedFrom ?? fe.InflectedFrom;
        return new EntryView(first.Lemma, first.PartOfSpeech, first.Gender, first.Glosses, rank, from,
            relationOverride ?? (from is null ? null : fe.Relation), fe.Senses.Skip(1).Select(s => new SenseView(s.PartOfSpeech, s.Gender, s.Glosses)).ToList());
    }

    private async Task<Resolution> UnknownAsync(string word, IReadOnlyList<Candidate> candidates, CancellationToken ct)
    {
        var known = await lexicon.KnownAsync(candidates.Where(c => c.Rule != "clitic").Select(c => c.Form).Distinct().ToList(), ct);
        var guess = candidates.FirstOrDefault(c => c.Rule != "clitic" && known.Contains(c.Form))?.Form;

        var plain = SpanishText.StripAccents(word);
        var max = word.Length <= 4 ? 1 : word.Length <= 8 ? 2 : 3;
        var nearest = (await lexicon.KnownByLengthAsync(Math.Max(1, word.Length - max), word.Length + max, ct))
            .Where(f => f != word && f != guess)
            .Select(f => (Form: f, Dist: SpanishText.EditDistance(SpanishText.StripAccents(f), plain, max)))
            .Where(x => x.Dist <= max)
            .OrderBy(x => x.Dist).ThenBy(x => Math.Abs(x.Form.Length - word.Length)).ThenBy(x => x.Form[0] == word[0] ? 0 : 1).ThenBy(x => x.Form, StringComparer.Ordinal)
            .Take(MaxSuggestions).Select(x => x.Form).ToList();

        var suggestions = new List<string>();
        if (guess is not null) suggestions.Add(guess);
        suggestions.AddRange(nearest);
        var hint = guess is not null
            ? $"Prova grundformen ”{guess}”."
            : nearest.Count > 0 ? "Kontrollera stavningen, eller prova ordets grundform (infinitiv för verb, singular för substantiv)."
            : "Kontrollera stavningen, eller prova ordets grundform (infinitiv för verb, singular för substantiv). Det kan vara ett namn eller ett ovanligt ord.";
        return new Resolution(ResultKind.Unknown, word, Hint: hint, Suggestions: suggestions);
    }
}

/// <summary>Ordboken och kända former i minnet: för mätverktyget och enhetstester.</summary>
public sealed class InMemoryLexicon(IEnumerable<GlossRow> rows, IEnumerable<string> known, IReadOnlyDictionary<string, int>? lemmaRanks = null) : ILexicon
{
    private readonly ILookup<string, GlossRow> byForm = rows.ToLookup(r => r.Form, StringComparer.Ordinal);
    private readonly HashSet<string> knownSet = known.ToHashSet(StringComparer.Ordinal);
    private readonly IReadOnlyDictionary<string, int> ranks = lemmaRanks ?? new Dictionary<string, int>();

    public Task<IReadOnlyList<GlossRow>> GlossesAsync(IReadOnlyCollection<string> forms, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<GlossRow>>(forms.Distinct().SelectMany(f => byForm[f]).ToList());

    public Task<IReadOnlySet<string>> KnownAsync(IReadOnlyCollection<string> forms, CancellationToken ct) =>
        Task.FromResult<IReadOnlySet<string>>(forms.Where(knownSet.Contains).ToHashSet(StringComparer.Ordinal));

    public Task<IReadOnlyList<string>> KnownByLengthAsync(int min, int max, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<string>>(knownSet.Where(f => f.Length >= min && f.Length <= max).ToList());

    public Task<int?> LemmaRankAsync(string lemma, CancellationToken ct) => Task.FromResult(ranks.TryGetValue(lemma, out var r) ? r : (int?)null);
}
