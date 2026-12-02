using Cloze.Core.Lexicon;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>Fallback-kedjan för ordslagning (ADR 0023): varje regel med flera exempel, mot en liten ordbok i minnet.</summary>
public class LookupRulesTests
{
    private static GlossRow Own(string form, string pos, string gloss, string? gender = null) => new(form, 0, form, pos, gender, [gloss], null, null);
    private static GlossRow Pointer(string form, string lemma, string pos = "verb", string? relation = null) => new(form, 0, lemma, pos, null, [], relation, null);

    private static readonly InMemoryLexicon Dictionary = new(
    [
        Own("decir", "verb", "to say; to tell"), Own("dar", "verb", "to give"), Own("hablar", "verb", "to speak"), Own("comer", "verb", "to eat"), Own("creer", "verb", "to believe"),
        Own("estar", "verb", "to be"), Own("tener", "verb", "to have"), Own("leer", "verb", "to read"), Own("volver", "verb", "to return"), Own("hacer", "verb", "to do; to make"),
        Own("poner", "verb", "to put"), Own("pedir", "verb", "to ask for"), Own("dormir", "verb", "to sleep"), Own("jugar", "verb", "to play"), Own("buscar", "verb", "to look for"),
        Own("conocer", "verb", "to know (a person)"), Own("construir", "verb", "to build"), Own("ir", "verb", "to go"), Own("terminar", "verb", "to finish"),
        Pointer("dijó", "decir"), Pointer("di", "decir"), Pointer("hablando", "hablar"), Pointer("da", "dar"), Pointer("ponlo", "poner"),
        Own("pero", "noun", "fault; objection", "m"), Own("pero", "conj", "but"),
        Own("casa", "noun", "house", "f"), Own("perro", "noun", "dog", "m"), Own("coche", "noun", "car", "m"), Own("flor", "noun", "flower", "f"), Own("poco", "adj", "little"),
        Own("amigo", "noun", "friend", "m"), Own("luz", "noun", "light", "f"), Own("ciudad", "noun", "city", "f"), Own("nación", "noun", "nation", "f"), Own("niño", "noun", "boy", "m"),
        Own("rápido", "adj", "fast; quick"), Own("bueno", "adj", "good"), Own("grande", "adj", "big"), Own("español", "adj", "Spanish"), Own("feliz", "adj", "happy"),
        Own("joven", "adj", "young"), Own("ahora", "adv", "now"), Own("hola", "interj", "hello"), Own("no", "adv", "no"), Own("fácil", "adj", "easy"),
        Own("de", "prep", "of; from"), Own("a", "prep", "to; at"), Own("el", "art", "the", "m"), Own("come", "verb", "he eats"),
        Pointer("comes", "comer"), Pointer("casas", "casa", "noun", "plural av casa")
    ],
    ["pero", "perro", "casa", "perros", "casas", "hablar", "rápido", "cosa", "dijo", "dijeron"]);

    private static Task<Resolution> Look(string word, bool start = false) => new LookupResolver(Dictionary).ResolveAsync(word, start, CancellationToken.None);

    [Theory]
    [InlineData("dijo", "dijó", "accent")]
    [InlineData("nacion", "nación", "accent")]
    [InlineData("Dijo", "dijó", "accent")]
    public async Task A_word_with_the_wrong_accent_finds_the_accented_or_plain_entry(string word, string entry, string rule)
    {
        var r = await Look(word, start: true);
        Assert.Equal(ResultKind.Entry, r.Kind);
        Assert.Equal(rule, r.Rule);
        Assert.Contains(entry, r.Note);
        Assert.NotNull(r.Entry);
    }

    [Fact]
    public async Task Dijo_resolves_to_decir_via_dijo_with_accent()
    {
        var r = await Look("dijo");
        Assert.Equal("decir", r.Entry!.Lemma);
        Assert.Equal("decir", r.Entry.InflectedFrom);
    }

    [Theory]
    [InlineData("dímelo", "di", "me", "lo")]
    [InlineData("dimelo", "di", "me", "lo")]
    [InlineData("dárselo", "dar", "se", "lo")]
    [InlineData("darselo", "dar", "se", "lo")]
    [InlineData("hablándole", "hablando", "le")]
    [InlineData("dile", "di", "le")]
    [InlineData("dame", "da", "me")]
    [InlineData("dámelas", "da", "me", "las")]
    [InlineData("hablarte", "hablar", "te")]
    [InlineData("comerlo", "comer", "lo")]
    [InlineData("ponerlos", "poner", "los")]
    public async Task A_verb_with_enclitic_pronouns_is_split_into_the_verb_and_the_pronouns(string word, string verb, params string[] pronouns)
    {
        var r = await Look(word);
        Assert.Equal(ResultKind.Entry, r.Kind);
        Assert.Equal("clitic", r.Rule);
        Assert.Equal(verb, r.Parts![0].Form);
        Assert.Equal("verb", r.Parts[0].Role);
        Assert.Equal(pronouns, r.Parts.Skip(1).Select(p => p.Form).ToArray());
        Assert.All(r.Parts.Skip(1), p => Assert.Equal("pronoun", p.Role));
        Assert.Equal("verb", r.Entry!.PartOfSpeech);
        Assert.Contains(string.Join(" + ", pronouns.Select(p => p)), r.Relation());
    }

    [Theory]
    [InlineData("peros", "pero", "plural")]
    [InlineData("perros", "perro", "plural")]
    [InlineData("coches", "coche", "plural")]
    [InlineData("ciudades", "ciudad", "plural")]
    [InlineData("luces", "luz", "plural")]
    [InlineData("flores", "flor", "plural")]
    [InlineData("naciones", "nación", "plural")]
    [InlineData("jóvenes", "joven", "plural")]
    [InlineData("amigas", "amigo", "plural+feminine")]
    [InlineData("niñas", "niño", "plural+feminine")]
    [InlineData("españolas", "español", "plural+feminine")]
    [InlineData("buenas", "bueno", "plural+feminine")]
    [InlineData("buena", "bueno", "feminine")]
    [InlineData("española", "español", "feminine")]
    public async Task Plural_and_feminine_forms_point_to_the_base_word(string word, string baseWord, string rule)
    {
        var r = await Look(word);
        Assert.Equal(ResultKind.Entry, r.Kind);
        Assert.Equal(rule, r.Rule);
        Assert.Contains(baseWord, r.Entry!.Relation);
        Assert.Equal(baseWord, r.Entry.Lemma.ToLowerInvariant());
    }

    [Fact]
    public async Task Peros_is_the_plural_of_pero_and_shows_its_senses()
    {
        var r = await Look("peros");
        Assert.Equal("plural av pero", r.Entry!.Relation);
        Assert.Equal("noun", r.Entry.PartOfSpeech);   // inte konjunktionen: ett plural-s hör till substantivet
    }

    [Theory]
    [InlineData("rápidamente", "rápido")]
    [InlineData("rapidamente", "rápido")]
    [InlineData("felizmente", "feliz")]
    [InlineData("fácilmente", "fácil")]
    [InlineData("buenamente", "bueno")]
    [InlineData("grandemente", "grande")]
    public async Task A_mente_adverb_points_to_its_adjective(string word, string adjective)
    {
        var r = await Look(word);
        Assert.Equal("mente", r.Rule);
        Assert.Equal(adjective, r.Entry!.Lemma);
        Assert.Contains("-mente", r.Entry.Relation);
        Assert.NotNull(r.Note);
    }

    [Theory]
    [InlineData("casita", "casa")]
    [InlineData("casitas", "casa")]
    [InlineData("perrito", "perro")]
    [InlineData("perrillo", "perro")]
    [InlineData("cochecito", "coche")]
    [InlineData("florecita", "flor")]
    [InlineData("poquito", "poco")]
    [InlineData("amiguito", "amigo")]
    [InlineData("lucecita", "luz")]
    [InlineData("buenísimo", "bueno")]
    [InlineData("grandísimo", "grande")]
    [InlineData("facilísimo", "fácil")]
    public async Task Diminutives_and_superlatives_point_to_the_base_word(string word, string baseWord)
    {
        var r = await Look(word);
        Assert.Equal(ResultKind.Entry, r.Kind);
        Assert.Contains(r.Rule, new[] { "diminutive", "plural+diminutive", "superlative" });
        Assert.Equal(baseWord, r.Entry!.Lemma);
    }

    [Theory]
    [InlineData("hablado", "hablar", "participle")]
    [InlineData("habladas", "hablar", "participle")]
    [InlineData("comido", "comer", "participle")]
    [InlineData("leído", "leer", "participle")]
    [InlineData("vuelto", "volver", "participle")]
    [InlineData("hecho", "hacer", "participle")]
    [InlineData("puesto", "poner", "participle")]
    [InlineData("construido", "construir", "participle")]
    [InlineData("terminando", "terminar", "gerund")]
    [InlineData("leyendo", "leer", "gerund")]
    [InlineData("comiendo", "comer", "gerund")]
    public async Task Participles_and_gerunds_point_to_the_infinitive(string word, string infinitive, string rule)
    {
        var r = await Look(word);
        Assert.Equal(rule, r.Rule);
        Assert.Equal(infinitive, r.Entry!.Lemma);
        Assert.Equal("verb", r.Entry.PartOfSpeech);
    }

    [Theory]
    [InlineData("crees", "creer")]
    [InlineData("estabas", "estar")]
    [InlineData("estaremos", "estar")]
    [InlineData("tendrás", "tener")]
    [InlineData("dijiste", "decir")]
    [InlineData("dijeron", "decir")]
    [InlineData("tuvieron", "tener")]
    [InlineData("pido", "pedir")]
    [InlineData("durmió", "dormir")]
    [InlineData("juego", "jugar")]
    [InlineData("busqué", "buscar")]
    [InlineData("conozco", "conocer")]
    [InlineData("construyo", "construir")]
    [InlineData("terminaremos", "terminar")]
    [InlineData("ibas", "ir")]
    [InlineData("deberíamos", "deber")]
    public async Task Conjugated_forms_without_a_pointer_are_traced_to_the_infinitive(string word, string infinitive)
    {
        var lex = new InMemoryLexicon(
            Dictionary_Rows().Append(Own("deber", "verb", "to owe; must")).ToList(), ["x"]);
        var r = await new LookupResolver(lex).ResolveAsync(word, CancellationToken.None);
        Assert.Equal(ResultKind.Entry, r.Kind);
        Assert.Equal(infinitive, r.Entry!.Lemma);
        Assert.Equal("verb", r.Entry.PartOfSpeech);
    }

    private static IEnumerable<GlossRow> Dictionary_Rows()
    {
        // samma ordbok som ovan, men bara de egna verben
        var verbs = new[] { "decir", "estar", "tener", "creer", "pedir", "dormir", "jugar", "buscar", "conocer", "construir", "ir", "terminar" };
        return verbs.Select(v => Own(v, "verb", "to " + v));
    }

    [Theory]
    [InlineData("del", "de", "el")]
    [InlineData("Del", "de", "el")]
    [InlineData("al", "a", "el")]
    public async Task A_contraction_shows_both_its_parts(string word, string prep, string article)
    {
        var r = await Look(word);
        Assert.Equal(ResultKind.Contraction, r.Kind);
        Assert.Equal([prep, article], r.Parts!.Select(p => p.Form).ToArray());
        Assert.Equal(["preposition", "article"], r.Parts!.Select(p => p.Role).ToArray());
        Assert.All(r.Parts, p => Assert.NotEmpty(p.Glosses));
        Assert.Contains($"{prep} + {article}", r.Note);
        Assert.NotNull(r.Entry);
    }

    [Theory]
    [InlineData("1984", "årtal")]
    [InlineData("2024", "årtal")]
    [InlineData("3,5", "tal")]
    [InlineData("1.000", "tal")]
    [InlineData("20%", "procent")]
    [InlineData("12/05/2020", "datum")]
    [InlineData("10:30", "klockslag")]
    [InlineData("1º", "ordningstal")]
    [InlineData("5€", "tal")]
    [InlineData("mp3", "siffror")]
    public async Task Numbers_dates_and_amounts_are_just_numbers(string word, string noteContains)
    {
        var r = await Look(word);
        Assert.Equal(ResultKind.Number, r.Kind);
        Assert.Contains(noteContains, r.Note, StringComparison.OrdinalIgnoreCase);
        Assert.Null(r.Hint);
    }

    [Theory]
    [InlineData("María")]
    [InlineData("Madrid")]
    [InlineData("Tomás")]
    [InlineData("Dostoyevski")]
    public async Task A_capital_in_the_middle_of_a_sentence_is_a_name_without_an_error(string word)
    {
        var r = await Look(word, start: false);
        Assert.Equal(ResultKind.Name, r.Kind);
        Assert.Equal(word, r.Display);
        Assert.Null(r.Hint);
        Assert.Contains("namn", r.Note, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task A_capital_at_the_start_of_a_sentence_is_not_taken_for_a_name_when_the_word_has_an_entry()
    {
        var r = await Look("Hola", start: true);
        Assert.Equal(ResultKind.Entry, r.Kind);
        Assert.Equal("hola", r.Entry!.Lemma);
        Assert.Null(r.Note);
        var mid = await Look("Hola", start: false);   // mitt i meningen får samma post men med en anmärkning
        Assert.Equal(ResultKind.Entry, mid.Kind);
        Assert.Contains("namn", mid.Note);
    }

    [Fact]
    public async Task A_known_unlisted_form_at_the_start_of_a_sentence_is_probably_a_name()
    {
        var lex = new InMemoryLexicon([Own("hola", "interj", "hello")], ["tom", "hola"]);
        var r = await new LookupResolver(lex).ResolveAsync("Tom", true, CancellationToken.None);
        Assert.Equal(ResultKind.Name, r.Kind);
        Assert.Contains("Troligen", r.Note);
        var unknown = await new LookupResolver(lex).ResolveAsync("Xyzzy", true, CancellationToken.None);
        Assert.Equal(ResultKind.Unknown, unknown.Kind);
    }

    [Theory]
    [InlineData("holaaa", "hola")]
    [InlineData("noooo", "no")]
    public async Task Stretched_spellings_are_collapsed(string word, string baseWord)
    {
        var r = await Look(word);
        Assert.Equal("stretch", r.Rule);
        Assert.Equal(baseWord, r.Entry!.Lemma);
    }

    [Theory]
    [InlineData("¿Cómo")]
    [InlineData("hola,")]
    [InlineData("«hola»")]
    [InlineData("  HOLA!  ")]
    public async Task Punctuation_around_the_word_and_case_are_ignored(string raw)
    {
        var r = await Look(raw, start: true);
        Assert.NotEqual(ResultKind.Number, r.Kind);
        if (raw.Contains("hola", StringComparison.OrdinalIgnoreCase)) Assert.Equal("hola", r.Word);
    }

    [Theory]
    [InlineData("¿¡")]
    [InlineData("   ")]
    [InlineData("...")]
    public async Task Only_punctuation_is_a_friendly_unknown(string raw)
    {
        var r = await Look(raw);
        Assert.Equal(ResultKind.Unknown, r.Kind);
        Assert.NotNull(r.Hint);
    }

    [Fact]
    public async Task An_unknown_word_gets_a_hint_the_base_form_and_the_three_nearest_known_words()
    {
        var r = await Look("casaz");
        Assert.Equal(ResultKind.Unknown, r.Kind);
        Assert.Equal("casaz", r.Word);
        Assert.NotNull(r.Hint);
        Assert.Contains("casa", r.Suggestions!);
        Assert.Contains("casas", r.Suggestions);
        Assert.True(r.Suggestions.Count <= LookupResolver.MaxSuggestions + 1);
    }

    [Fact]
    public async Task Known_but_unlisted_base_forms_are_suggested_as_the_base_form()
    {
        var lex = new InMemoryLexicon([Own("hola", "interj", "hello")], ["hablar", "rápido", "pero"]);
        var r = await new LookupResolver(lex).ResolveAsync("rapidamente", CancellationToken.None);
        Assert.Equal(ResultKind.Unknown, r.Kind);
        Assert.Equal("rápido", r.Suggestions![0]);
        Assert.Contains("grundformen", r.Hint);
    }

    [Fact]
    public async Task Suggestions_are_the_nearest_known_words_by_damerau_levenshtein()
    {
        var lex = new InMemoryLexicon([Own("hola", "interj", "hello")], ["perro", "pelro", "pero", "gato", "perra", "pedro", "perros"]);
        var r = await new LookupResolver(lex).ResolveAsync("preor", CancellationToken.None);   // preor -> pero (en radering), perro? (byte + infogning)
        Assert.Equal(ResultKind.Unknown, r.Kind);
        Assert.NotEmpty(r.Suggestions!);
        Assert.True(r.Suggestions.Count <= LookupResolver.MaxSuggestions + 1);
        Assert.DoesNotContain("gato", r.Suggestions);
    }

    [Fact]
    public async Task Plural_and_diminutive_never_turn_a_verb_form_into_a_noun_of_a_verb()
    {
        // comes finns som pekare till comer; "come" är ett verb: ingen regel får göra comes till "plural av come".
        var r = await Look("comes");
        Assert.Null(r.Rule);
        Assert.Equal("comer", r.Entry!.Lemma);
    }

    [Fact]
    public async Task Rules_off_gives_only_the_exact_lookup_for_the_before_measurement()
    {
        var plain = new LookupResolver(Dictionary, rules: false);
        Assert.Equal(ResultKind.Entry, (await plain.ResolveAsync("casas", CancellationToken.None)).Kind);
        Assert.Equal(ResultKind.Unknown, (await plain.ResolveAsync("casitas", CancellationToken.None)).Kind);
        Assert.Equal(ResultKind.Unknown, (await plain.ResolveAsync("1984", CancellationToken.None)).Kind);
    }

    [Fact]
    public void Candidates_are_deterministic_and_start_with_accent_variants()
    {
        var a = WordRules.Generate("dimelo").Select(c => c.Form + "/" + c.Rule).ToList();
        var b = WordRules.Generate("dimelo").Select(c => c.Form + "/" + c.Rule).ToList();
        Assert.Equal(a, b);
        Assert.Equal("accent", a[0].Split('/')[1]);
        Assert.Contains("dímelo/accent", a);
        Assert.Contains("di/clitic", a);
    }

    [Fact]
    public void Clitic_order_must_be_valid()
    {
        // "lome" (lo + me) är inte en giltig följd: me måste komma före lo.
        Assert.DoesNotContain(WordRules.Enclitics("dalome"), c => c.Clitics!.SequenceEqual(["lo", "me"]));
        Assert.Contains(WordRules.Enclitics("dameelo".Replace("meelo", "melo")), c => c.Clitics!.SequenceEqual(["me", "lo"]));
    }

    [Theory]
    [InlineData("casa", "casa", 0)]
    [InlineData("casa", "caza", 1)]
    [InlineData("casa", "acsa", 1)]   // två intilliggande tecken byter plats
    [InlineData("perro", "pero", 1)]
    [InlineData("abc", "xyz", 3)]
    public void Damerau_levenshtein_counts_a_swap_as_one_edit(string a, string b, int distance) =>
        Assert.Equal(distance, SpanishText.EditDistance(a, b));

    [Fact]
    public void Sentences_are_split_like_the_client_and_names_keep_their_capital()
    {
        var words = SpanishText.SentenceLookupWords("Tom vio a María. ¿Dónde está Pedro? Hola, Mary.").ToList();
        Assert.Equal([("Tom", true), ("vio", false), ("a", false), ("María", false), ("Dónde", true), ("está", false), ("Pedro", false), ("Hola", true), ("Mary", false)], words);
    }
}

internal static class ResolutionTestExtensions
{
    public static string Relation(this Resolution r) => r.Entry!.Relation ?? "";
}
