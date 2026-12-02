namespace Cloze.Core.Lexicon;

/// <summary>Vad ordboksposten för en kandidat måste vara för att regeln ska gälla.</summary>
public enum Need
{
    /// <summary>Vad som helst.</summary>
    Any,
    /// <summary>Inte bara verb: pluralis, femininum, diminutiv och -mente hör till substantiv, adjektiv och liknande (annars blir <c>comes</c> ett "plural" av <c>come</c>).</summary>
    NonVerb,
    /// <summary>Ett verb (en infinitiv, ett particip eller en imperativ som ordet byggts av).</summary>
    Verb
}

/// <summary>
/// En form att slå upp i stället för ordet självt, och hur den hänger ihop med ordet. <paramref name="Relation"/> har <c>{0}</c> där grundformens lemma ska stå.
/// <paramref name="Clitics"/> är de enklitiska pronomen som sitter efter verbet (i skriven ordning), annars null.
/// </summary>
public sealed record Candidate(string Form, string Rule, string? Relation, Need Need, IReadOnlyList<string>? Clitics = null, string? Via = null);

/// <summary>
/// De regelbaserade avstavningarna (ADR 0023), i den ordning de prövas: accent, förlängd stavning, -mente, pluralis och femininum, enklitiska pronomen,
/// diminutiv och superlativ, particip och gerundium. Rent och deterministiskt: samma ord ger alltid samma kandidater i samma ordning, utan databas.
/// Kandidaterna är bara förslag; <see cref="LookupResolver"/> godtar den första som har en ordbokspost av rätt slag.
/// </summary>
public static class WordRules
{
    /// <summary>De enklitiska pronomenen och deras ordning: en följd måste ha stigande rang (se se, te/os, me/nos, lo/la/le).</summary>
    public static readonly IReadOnlyDictionary<string, int> CliticRank = new Dictionary<string, int>
    {
        ["se"] = 0, ["te"] = 1, ["os"] = 1, ["me"] = 2, ["nos"] = 2, ["lo"] = 3, ["la"] = 3, ["los"] = 3, ["las"] = 3, ["le"] = 3, ["les"] = 3
    };

    private static readonly string[] CliticsLongFirst = ["nos", "los", "las", "les", "me", "te", "se", "lo", "la", "le", "os"];

    public const int MaxClitics = 3;

    public static IReadOnlyList<Candidate> Generate(string word)
    {
        var all = new List<Candidate>();
        var seen = new HashSet<(string, Need)>();
        void Add(Candidate c)
        {
            if (c.Form.Length > 0 && c.Form != word && seen.Add((c.Form, c.Need))) all.Add(c);
        }
        void AddVariants(string baseForm, string rule, string? relation, Need need)
        {
            foreach (var v in SpanishText.AccentVariants(baseForm)) Add(new Candidate(v, rule, relation, need));
        }

        // 1. Accent: dijo/dijó, nacion/nación.
        foreach (var v in SpanishText.AccentVariants(word).Skip(1)) Add(new Candidate(v, "accent", null, Need.Any));

        // 2. Förlängd stavning: holaaa, noooo, siii.
        foreach (var s in Stretch(word)) AddVariants(s, "stretch", "förlängd stavning av {0}", Need.Any);

        // 3. -mente: rápidamente -> rápida -> rápido.
        if (word.Length > 7 && word.EndsWith("mente", StringComparison.Ordinal))
        {
            var adj = word[..^5];
            AddVariants(adj, "mente", "-mente-adverb av {0}", Need.NonVerb);
            if (adj.EndsWith('a')) AddVariants(adj[..^1] + "o", "mente", "-mente-adverb av {0}", Need.NonVerb);
        }

        // 4. Pluralis och femininum (och båda): peros, niñas, españolas, ciudades, luces.
        var bases = new List<(string Form, bool Plural)> { (word, false) };
        bases.AddRange(Singulars(word).Select(s => (s, true)));
        foreach (var (b, plural) in bases)
        {
            if (plural) AddVariants(b, "plural", "plural av {0}", Need.NonVerb);
            foreach (var f in Feminines(b)) AddVariants(f, plural ? "plural+feminine" : "feminine", plural ? "femininum plural av {0}" : "femininum av {0}", Need.NonVerb);
        }

        // 5. Enklitiska pronomen: dímelo, dárselo, hablándole, dile.
        foreach (var c in Enclitics(word)) Add(c);

        // 6. Diminutiv och superlativ (casitas, perrito, buenísimo), också av pluralformer.
        foreach (var (b, plural) in bases)
        {
            foreach (var d in Diminutives(b)) AddVariants(d, plural ? "plural+diminutive" : "diminutive", plural ? "diminutiv plural av {0}" : "diminutiv av {0}", Need.NonVerb);
            foreach (var s in Superlatives(b)) AddVariants(s, plural ? "plural+superlative" : "superlative", plural ? "superlativ plural av {0}" : "superlativ av {0}", Need.NonVerb);
        }

        // 7. Particip och gerundium av en infinitiv.
        foreach (var (infinitive, relation, rule) in Participles(word)) AddVariants(infinitive, rule, relation, Need.Verb);

        // 8. Böjd verbform som ordboken saknar pekare för: crees -> creer, estabas -> estar, dijiste -> decir, terminaremos -> terminar.
        foreach (var inf in VerbForms.Infinitives(word)) Add(new Candidate(inf, "verb-form", "böjd form av {0}", Need.Verb));

        return all;
    }

    /// <summary>Samma bokstav tre eller fler gånger i rad blir två; varje dubblering blir en (holaaa -> holaa -> hola).</summary>
    private static IEnumerable<string> Stretch(string w)
    {
        static string Collapse(string s, int min, int keep)
        {
            var sb = new System.Text.StringBuilder();
            for (var i = 0; i < s.Length;)
            {
                var j = i;
                while (j < s.Length && s[j] == s[i]) j++;
                sb.Append(s[i], j - i >= min ? keep : j - i);
                i = j;
            }
            return sb.ToString();
        }
        var a = Collapse(w, 3, 2);
        var b = Collapse(w, 2, 1);
        if (a != w) yield return a;
        if (b != w && b != a) yield return b;
    }

    /// <summary>Möjliga singularformer av en pluralform, mest sannolika först: -s (partes), -es (ciudades), -ces -> -z (luces).</summary>
    public static IEnumerable<string> Singulars(string w)
    {
        if (w.Length < 4) yield break;
        if (w.EndsWith("ces", StringComparison.Ordinal)) yield return w[..^3] + "z";
        if (w.EndsWith('s')) yield return w[..^1];
        if (w.EndsWith("es", StringComparison.Ordinal) && w.Length >= 5 && !SpanishText.IsVowel(w[^3])) yield return w[..^2];
        if (w.EndsWith("es", StringComparison.Ordinal) && w.Length >= 5 && SpanishText.IsVowel(w[^3]) && w[^3] != 'e') yield return w[..^2];   // reyes -> rey, jerseis
    }

    /// <summary>Maskulina och grundformer av en femininform: buena -> bueno, española -> español, alcaldesa -> alcalde.</summary>
    public static IEnumerable<string> Feminines(string w)
    {
        if (w.Length < 4 || !w.EndsWith('a')) yield break;
        yield return w[..^1] + "o";
        yield return w[..^1];
        if (w.EndsWith("esa", StringComparison.Ordinal)) yield return w[..^3] + "e";
        if (w.EndsWith("isa", StringComparison.Ordinal)) yield return w[..^3] + "a";
    }

    private static readonly string[] DiminutiveSuffixes =
    [
        "ecitos", "ecitas", "ecito", "ecita", "citos", "citas", "cito", "cita", "itos", "itas", "ito", "ita",
        "illos", "illas", "illo", "illa", "icos", "icas", "ico", "ica"
    ];

    /// <summary>Grundord av diminutiv: casita -> casa, perrito -> perro, cochecito -> coche, florecita -> flor, poquito -> poco, amiguito -> amigo, lucecita -> luz.</summary>
    public static IEnumerable<string> Diminutives(string w)
    {
        foreach (var suffix in DiminutiveSuffixes)
        {
            if (!w.EndsWith(suffix, StringComparison.Ordinal) || w.Length - suffix.Length < 3) continue;
            foreach (var b in Stems(w[..^suffix.Length])) yield return b;
        }
    }

    private static readonly string[] SuperlativeSuffixes = ["ísimos", "ísimas", "ísimo", "ísima"];

    /// <summary>Grundord av superlativ på -ísimo: buenísimo -> bueno, grandísimo -> grande, riquísimo -> rico, facilísimo -> fácil.</summary>
    public static IEnumerable<string> Superlatives(string w)
    {
        foreach (var suffix in SuperlativeSuffixes)
        {
            if (!w.EndsWith(suffix, StringComparison.Ordinal) || w.Length - suffix.Length < 2) continue;
            foreach (var b in Stems(w[..^suffix.Length])) yield return b;
        }
    }

    /// <summary>Ordstammen med en tänkbar ändelse och stavningsväxlingen qu->c, gu->g, c->z (efter en ändelse som kräver det).</summary>
    private static IEnumerable<string> Stems(string stem)
    {
        var spelled = new List<string> { stem };
        if (stem.EndsWith("qu", StringComparison.Ordinal)) spelled.Add(stem[..^2] + "c");
        if (stem.EndsWith("gu", StringComparison.Ordinal)) spelled.Add(stem[..^1]);
        foreach (var s in spelled)
        {
            yield return s + "o";
            yield return s + "a";
            yield return s + "e";
            yield return s;
            if (s.EndsWith('c')) yield return s[..^1] + "z";
        }
    }

    /// <summary>Infinitiv av ett particip eller gerundium: hablado -> hablar, comido -> comer/comir, leído -> leer, hablando -> hablar, leyendo -> leer.</summary>
    public static IEnumerable<(string Infinitive, string Relation, string Rule)> Participles(string w)
    {
        (string suffix, string[] endings, string relation, string rule)[] table =
        [
            ("ados", ["ar"], "particip av {0}", "participle"), ("adas", ["ar"], "particip av {0}", "participle"),
            ("ado", ["ar"], "particip av {0}", "participle"), ("ada", ["ar"], "particip av {0}", "participle"),
            ("idos", ["er", "ir"], "particip av {0}", "participle"), ("idas", ["er", "ir"], "particip av {0}", "participle"),
            ("ido", ["er", "ir"], "particip av {0}", "participle"), ("ida", ["er", "ir"], "particip av {0}", "participle"),
            ("ídos", ["er", "ir"], "particip av {0}", "participle"), ("ídas", ["er", "ir"], "particip av {0}", "participle"),
            ("ído", ["er", "ir"], "particip av {0}", "participle"), ("ída", ["er", "ir"], "particip av {0}", "participle"),
            ("ando", ["ar"], "gerundium av {0}", "gerund"),
            ("iendo", ["er", "ir"], "gerundium av {0}", "gerund"), ("yendo", ["er", "ir"], "gerundium av {0}", "gerund")
        ];
        foreach (var inf in VerbForms.IrregularParticiples(w)) yield return (inf, "particip av {0}", "participle");
        foreach (var (suffix, endings, relation, rule) in table)
        {
            if (!w.EndsWith(suffix, StringComparison.Ordinal) || w.Length - suffix.Length < 2) continue;
            var stem = w[..^suffix.Length];
            foreach (var e in endings) yield return (stem + e, relation, rule);
        }
    }

    /// <summary>
    /// Verbformer med pronomen på slutet: skalar av upp till <see cref="MaxClitics"/> enklitiska pronomen från höger och ger verbstammen utan den
    /// accent som pronomenen gav (dímelo -> di + me + lo, dárselo -> dar + se + lo, hablándole -> hablando + le). Ordningen på pronomenen måste vara
    /// giltig (se, te/os, me/nos, lo/la/le). -nos efter imperativ 1 pl tappar -s (vámonos -> vamos), -os efter imperativ 2 pl tappar -d (sentaos -> sentad).
    /// </summary>
    public static IEnumerable<Candidate> Enclitics(string w)
    {
        var level = new List<(string, List<string>)> { (w, []) };
        for (var depth = 1; depth <= MaxClitics; depth++)
        {
            var next = new List<(string, List<string>)>();
            foreach (var (rest, done) in level)
            {
                foreach (var c in CliticsLongFirst)
                {
                    if (!rest.EndsWith(c, StringComparison.Ordinal) || rest.Length - c.Length < 2) continue;
                    if (done.Count > 0 && CliticRank[c] >= CliticRank[done[0]]) continue;
                    var clitics = new List<string> { c };
                    clitics.AddRange(done);
                    var stem = rest[..^c.Length];
                    next.Add((stem, clitics));
                    var plain = SpanishText.StripAccents(stem);
                    foreach (var form in StemForms(stem, plain, clitics))
                    {
                        yield return new Candidate(form, "clitic", null, Need.Verb, clitics, form);
                        foreach (var inf in VerbForms.Infinitives(form)) yield return new Candidate(inf, "clitic", null, Need.Verb, clitics, form);
                    }
                }
            }
            level = next;
        }
    }

    private static IEnumerable<string> StemForms(string stem, string plain, List<string> clitics)
    {
        yield return plain;
        if (stem != plain) yield return stem;
        var first = clitics[0];
        if (first == "nos" && plain.EndsWith("mo", StringComparison.Ordinal)) yield return plain + "s";
        if (first == "os" && plain.Length > 1 && "aei".IndexOf(plain[^1]) >= 0) yield return plain + "d";
    }

    /// <summary>De spanska ord som är sammandragningar av en preposition och artikeln <c>el</c>.</summary>
    public static readonly IReadOnlyDictionary<string, (string Preposition, string Article)> Contractions =
        new Dictionary<string, (string, string)> { ["del"] = ("de", "el"), ["al"] = ("a", "el") };

    /// <summary>Förklaring på engelska (som resten av ordbokens översättningar) av ett enklitiskt pronomen.</summary>
    public static readonly IReadOnlyDictionary<string, string> CliticGlosses = new Dictionary<string, string>
    {
        ["me"] = "me; to me; myself", ["te"] = "you; to you; yourself (informal)", ["se"] = "himself, herself, themselves, yourself (formal); to him, to her, to them (before lo/la)",
        ["lo"] = "it; him; you (formal, masculine)", ["la"] = "it; her; you (formal, feminine)", ["los"] = "them (masculine); you all (formal)", ["las"] = "them (feminine); you all (formal)",
        ["le"] = "to him, to her, to you (formal); to it", ["les"] = "to them; to you all (formal)", ["nos"] = "us; to us; ourselves", ["os"] = "you all; to you all; yourselves (Spain)"
    };
}
