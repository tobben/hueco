using Microsoft.EntityFrameworkCore;
using Cloze.Importer;
using Cloze.Importer.Steps;
using Xunit;

namespace Cloze.Tests.Importer;

/// <summary>Innehållsreglerna i importen (E16, docs/CONTENT-QUALITY.md): rena regler, urval med reglerna på och urvalet som är oförändrat utan dem.</summary>
public class ContentRulesTests
{
    // ---------------------------------------------------------------------------------------------------------- olämpligt och tecken

    [Theory]
    [InlineData("Esa puta me fastidia.", "She annoys me.", Offense.Blocked)]
    [InlineData("Me comí una manzana.", "I ate an apple, fuck it.", Offense.Blocked)]
    [InlineData("Ella se quedó desnuda.", "She was left alone.", Offense.Sensitive)]
    [InlineData("Quiero hablar de sexo.", "I want to talk.", Offense.Sensitive)]
    [InlineData("Se suicidó ayer.", "He died yesterday.", Offense.Sensitive)]
    [InlineData("Es ridículo penetrar en el jardín.", "It is ridiculous to enter the garden.", Offense.None)]   // hela ord: "culo" i ridículo, "pene" i penetrar
    [InlineData("Tom es médico.", "Tom is a doctor.", Offense.None)]
    public void Offense_is_judged_on_whole_words_in_both_languages(string es, string en, Offense expected) =>
        Assert.Equal(expected, ContentRules.Assess(es, en));

    [Theory]
    [InlineData("Hola, ¿cómo estás?", false)]
    [InlineData("Año nuevo, vida nueva.", false)]
    [InlineData("Hola mundo.", true)]            // hårt blanksteg
    [InlineData("Hola  mundo.", true)]                // dubbla blanksteg
    [InlineData(" Hola mundo.", true)]
    [InlineData("Hola ​mundo.", true)]           // nollbreddstecken
    [InlineData("Hola mundo �", true)]           // ersättningstecken
    [InlineData("Ã©l dijo eso.", true)]               // trasig kodning
    [InlineData("Esto es 日本語.", true)]              // annat skriftsystem
    [InlineData("Hola 😀", true)]
    public void Odd_characters_are_found(string text, bool odd) => Assert.Equal(odd, ContentRules.HasOddCharacters(text));

    // ---------------------------------------------------------------------------------------------------------- luckord

    [Theory]
    [InlineData("hola", true)]
    [InlineData("Perdone", true)]
    [InlineData("felicitaciones", true)]
    [InlineData("casa", false)]
    public void Interjections_are_recognised(string word, bool expected) => Assert.Equal(expected, ContentRules.IsInterjection(word));

    [Theory]
    [InlineData("ahí", true)]
    [InlineData("encima", true)]
    [InlineData("nunca", false)]
    [InlineData("rápidamente", false)]
    public void Function_adverbs_are_a_closed_list(string word, bool expected) => Assert.Equal(expected, ContentRules.IsFunctionAdverb(word));

    [Theory]
    [InlineData("Lo dijo a toda costa", 4, true)]      // costa i "a toda costa"
    [InlineData("Vive en la costa", 3, false)]
    [InlineData("Hazlo ahora mismo", 2, true)]
    [InlineData("Me lo encontré de casualidad", 4, true)]
    public void Fixed_phrases_keep_a_word_out_of_the_gap(string sentence, int index, bool expected) =>
        Assert.Equal(expected, ContentRules.InFixedPhrase(ContentRules.PlainWords(sentence), index));

    [Fact]
    public void A_misspelled_form_is_never_an_answer_or_a_distractor() =>
        Assert.True(ContentRules.IsKnownMisspelling("fué") && !ContentRules.IsKnownMisspelling("fue"));

    [Fact]
    public void Discourse_markers_at_the_start_are_not_exercises()
    {
        var toks = new List<TokenRecord> { Tok("Perdone", "perdonar", "VERB", 0), Tok(",", ",", "PUNCT", 7, alpha: false), Tok("hola", "hola", "INTJ", 9) };
        Assert.True(ContentRules.IsDiscourseMarker(toks, 0));
        var mid = new List<TokenRecord> { Tok("No", "no", "ADV", 0), Tok("perdone", "perdonar", "VERB", 3), Tok("nada", "nada", "PRON", 11) };
        Assert.False(ContentRules.IsDiscourseMarker(mid, 1));
    }

    // ---------------------------------------------------------------------------------------------------------- slutna mängder och synonymer

    [Theory]
    [InlineData("sexto", "quinto", true)]
    [InlineData("último", "primero", true)]
    [InlineData("rojo", "azul", true)]
    [InlineData("lunes", "domingo", true)]
    [InlineData("rojo", "lunes", false)]
    [InlineData("perro", "gato", false)]
    public void Members_of_a_closed_set_are_equally_good_answers(string a, string b, bool expected) =>
        Assert.Equal(expected, ContentRules.SameClosedSet(a, b));

    [Fact]
    public void Synonym_forms_follow_the_form_of_the_answer()
    {
        Assert.Equal(["auto", "carro", "automóvil"], ContentRules.SynonymForms(Tok("coche", "coche", "NOUN", 0, "Gender=Masc|Number=Sing")).OrderBy(x => x == "automóvil").ThenBy(x => x).ToList());
        Assert.Contains("autos", ContentRules.SynonymForms(Tok("coches", "coche", "NOUN", 0, "Gender=Masc|Number=Plur")));
        Assert.Contains("comenzar", ContentRules.SynonymForms(Tok("empezar", "empezar", "VERB", 0, "VerbForm=Inf")));
        Assert.Contains("evidente", ContentRules.SynonymForms(Tok("obvio", "obvio", "ADJ", 0, "Gender=Masc|Number=Sing")));
        Assert.Contains("evidentes", ContentRules.SynonymForms(Tok("obvios", "obvio", "ADJ", 0, "Gender=Masc|Number=Plur")));
        Assert.Contains("lindas", ContentRules.SynonymForms(Tok("bonitas", "bonito", "ADJ", 0, "Gender=Fem|Number=Plur")));
        Assert.Contains("jamás", ContentRules.SynonymForms(Tok("nunca", "nunca", "ADV", 0)));
    }

    [Fact]
    public void An_inflected_verb_gets_no_synonym_because_it_cannot_be_inflected_safely() =>
        Assert.Empty(ContentRules.SynonymForms(Tok("empezó", "empezar", "VERB", 0, "Mood=Ind|Tense=Past|Person=3|Number=Sing|VerbForm=Fin")));

    [Theory]
    [InlineData("ahogase", "ahogar", "ahogara")]
    [InlineData("ahogara", "ahogar", "ahogase")]
    [InlineData("fueran", "ser", "fuesen")]
    [InlineData("tuviéramos", "tener", "tuviésemos")]
    public void Subjunctive_imperfect_has_both_ra_and_se_forms(string form, string lemma, string expected) =>
        Assert.Equal(expected, ContentRules.RaSeVariant(Tok(form, lemma, "VERB", 0, "Mood=Sub|Tense=Imp|VerbForm=Fin")));

    [Fact]
    public void Polite_modal_ra_forms_and_other_tenses_have_no_variant()
    {
        Assert.Null(ContentRules.RaSeVariant(Tok("quisiera", "querer", "VERB", 0, "Mood=Sub|Tense=Imp|VerbForm=Fin")));
        Assert.Null(ContentRules.RaSeVariant(Tok("cantara", "cantar", "VERB", 0, "Mood=Ind|Tense=Pres|VerbForm=Fin")));
    }

    // ---------------------------------------------------------------------------------------------------------- imperativ och tempusledtrådar

    [Fact]
    public void An_imperative_without_an_addressee_has_tu_usted_and_ustedes_forms()
    {
        Assert.Equal(["mire", "miren"], ContentRules.ImperativeAlternatives("Mira", "mirar", negative: false));
        Assert.Equal(["abre", "abran"], ContentRules.ImperativeAlternatives("abra", "abrir", negative: false));
        Assert.Equal(["subas", "suban"], ContentRules.ImperativeAlternatives("suba", "subir", negative: true));
        Assert.Equal(["hables", "hablen"], ContentRules.ImperativeAlternatives("hable", "hablar", negative: true));
        Assert.Equal(["cierra", "cierren"], ContentRules.ImperativeAlternatives("cierre", "cerrar", negative: false));
    }

    [Theory]
    [InlineData("Pon", "poner")]            // oregelbunden
    [InlineData("Dame", "dar")]             // klitik
    [InlineData("lanza", "lanzar")]         // lanza/lance: stavningsväxling
    [InlineData("Dejemos", "dejar")]        // 1:a person plural
    public void Irregular_clitic_and_spelling_changing_imperatives_get_no_alternatives(string form, string lemma) =>
        Assert.Empty(ContentRules.ImperativeAlternatives(form, lemma, negative: false));

    [Theory]
    [InlineData("Ayer llovió mucho.", true)]
    [InlineData("Siempre llegaba tarde.", true)]
    [InlineData("Hace dos años vivía aquí.", true)]
    [InlineData("Ella habló.", false)]
    public void Aspect_cues_decide_between_preterite_and_imperfect(string text, bool expected) => Assert.Equal(expected, ContentRules.HasAspectCue(text));

    [Theory]
    [InlineData("Mañana te llamaré.", true)]
    [InlineData("Ella llegará dentro de una hora.", true)]
    [InlineData("Ella llegará.", false)]
    public void Future_markers_make_the_present_a_good_answer_too(string text, bool expected) => Assert.Equal(expected, ContentRules.HasFutureMarker(text));

    [Theory]
    [InlineData("Mira a tu hermano.", true)]
    [InlineData("Por favor, abra la puerta.", false)]
    [InlineData("Ustedes miren esto.", true)]
    public void Addressee_cues_settle_who_is_spoken_to(string text, bool expected) => Assert.Equal(expected, ContentRules.HasAddresseeCue(text));

    [Fact]
    public void Excluded_tenses_per_track_follow_the_cues()
    {
        var pairs = new[]
        {
            new PairRecord(1, "Ella habló rápido.", 1, "She spoke fast.", "a", "b"),
            new PairRecord(2, "Ayer ella habló rápido.", 2, "Yesterday she spoke fast.", "a", "b"),
            new PairRecord(3, "Mañana ella hablará.", 3, "Tomorrow she will speak.", "a", "b"),
            new PairRecord(4, "Si pudiera, hablaría.", 4, "If I could, I would.", "a", "b"),
            new PairRecord(5, "Ella dijo que hablaría.", 5, "She said she would speak.", "a", "b"),
        };
        var filters = ContentFilters.Build(pairs, []);
        Assert.Equal(["imp"], GrammarStep.ExcludedKinds(filters, GrammarTags.Preteritum, 1)!);
        Assert.Null(GrammarStep.ExcludedKinds(filters, GrammarTags.Preteritum, 2));
        Assert.Equal(["pret"], GrammarStep.ExcludedKinds(filters, GrammarTags.Imperfekt, 1)!);
        Assert.Equal(["pres"], GrammarStep.ExcludedKinds(filters, GrammarTags.Futurum, 3)!);
        Assert.Null(GrammarStep.ExcludedKinds(filters, GrammarTags.Futurum, 1));
        Assert.Null(GrammarStep.ExcludedKinds(filters, GrammarTags.Konditionalis, 4));
        Assert.Equivalent(new[] { "imp", "fut", "pres" }, GrammarStep.ExcludedKinds(filters, GrammarTags.Konditionalis, 5)!);
        Assert.Null(GrammarStep.ExcludedKinds(null, GrammarTags.Preteritum, 1));
    }

    // ---------------------------------------------------------------------------------------------------------- dubbletter och kvalitetspoäng

    [Fact]
    public void Near_duplicates_share_most_content_words()
    {
        var index = new ContentRules.DuplicateIndex();
        Assert.True(index.TryAdd("Tom vive en una casa grande en Boston."));
        Assert.False(index.TryAdd("Tom vive en una casa grande en Boston ahora."));    // nästan samma
        Assert.False(index.TryAdd("Mary vive en una casa grande en Madrid."));          // bara namnen skiljer
        Assert.True(index.TryAdd("El perro duerme en el jardín."));
        Assert.False(index.TryAdd("Vive en una casa."));                                 // helt inneslutet i den första
        Assert.True(index.TryAdd("Vive en París."));                                      // för få gemensamma ord
    }

    [Fact]
    public void Quality_penalty_prefers_ideal_length_few_names_no_digits_and_a_translation_that_follows()
    {
        PairRecord P(string es, string en) => new(1, es, 2, en, "a", "b");
        var clean = ContentRules.QualityPenalty(P("Ella quiere comprar una casa nueva hoy.", "She wants to buy a new house today."));
        Assert.True(clean < ContentRules.QualityPenalty(P("Ella quiere comprar una casa nueva en Madrid con Tom y Mary.", "She wants to buy a new house in Madrid with Tom and Mary.")));
        Assert.True(clean < ContentRules.QualityPenalty(P("Ella quiere comprar 3 casas nuevas hoy.", "She wants to buy 3 new houses today.")));
        Assert.True(clean < ContentRules.QualityPenalty(P("Ella quiere comprar una casa nueva hoy.", "No.")));
        Assert.True(clean < ContentRules.QualityPenalty(P("Casa.", "House.")));
    }

    // ---------------------------------------------------------------------------------------------------------- urvalet med reglerna på

    private static TokenRecord Tok(string text, string lemma, string pos, int start, string morph = "", bool alpha = true) =>
        new(text, lemma, pos, morph, start, start + text.Length, alpha, "");

    private static SentenceTokens Sent(long id, params (string Text, string Lemma, string Pos, string Morph)[] words)
    {
        var tokens = new List<TokenRecord>();
        var pos = 0;
        foreach (var w in words)
        {
            tokens.Add(Tok(w.Text, w.Lemma, w.Pos, pos, w.Morph, w.Text.All(char.IsLetter)));
            pos += w.Text.Length + 1;
        }
        return new SentenceTokens(id, tokens);
    }

    private static PairRecord PairOf(SentenceTokens s, string? translation = null) =>
        new(s.Id, string.Join(' ', s.Tokens.Select(t => t.Text)), s.Id + 1000, translation ?? "translation", "a", "b");

    private static (List<SentenceTokens> Sentences, List<PairRecord> Pairs) Corpus(params SentenceTokens[] sentences) =>
        ([.. sentences], sentences.Select(s => PairOf(s)).ToList());

    private const string Sing = "Gender=Masc|Number=Sing";

    /// <summary>Substantiv som vardera förekommer i två meningar (distraktorer måste vara kända) och har närliggande rang.</summary>
    private static List<SentenceTokens> Nouns(params string[] words)
    {
        var list = new List<SentenceTokens>();
        var id = 500;
        foreach (var w in words)
            for (var k = 0; k < 2; k++) list.Add(Sent(id++, ("Veo", "ver", "VERB", "Mood=Ind|Number=Sing|Person=1|Tense=Pres|VerbForm=Fin"), (w, w, "NOUN", Sing)));
        return list;
    }

    private static Dictionary<string, int> RanksFor(params (string, int)[] items)
    {
        var d = new Dictionary<string, int> { ["ver"] = 10 };
        foreach (var (k, v) in items) d[k] = v;
        return d;
    }

    [Fact]
    public void A_blocked_sentence_gets_no_cloze_with_the_rules_on_but_does_in_legacy_mode()
    {
        var bad = Sent(1, ("Esa", "ese", "DET", ""), ("puta", "puta", "NOUN", Sing), ("llegó", "llegar", "VERB", ""));
        var corpus = Nouns("mesa", "libro", "gato", "perro");
        corpus.Insert(0, bad);
        var ranks = RanksFor(("mesa", 700), ("libro", 701), ("gato", 702), ("perro", 703), ("puta", 704), ("llegar", 20));
        var pairs = corpus.Select(s => PairOf(s)).ToList();

        Assert.Contains(ClozeStep.Select(corpus, ranks), c => c.SentenceId == 1);
        var filters = ContentFilters.Build(pairs, corpus);
        Assert.DoesNotContain(ClozeStep.Select(corpus, ranks, content: filters), c => c.SentenceId == 1);
        Assert.Equal(1, filters.ExcludedBlocked);
    }

    [Fact]
    public void A_capitalised_word_in_the_middle_and_a_function_adverb_are_never_the_gap()
    {
        var s = Sent(1, ("Veo", "ver", "VERB", ""), ("a", "a", "ADP", ""), ("Trump", "trump", "NOUN", Sing), ("aquí", "aquí", "ADV", ""), ("casa", "casa", "NOUN", Sing));
        var corpus = Nouns("mesa", "libro", "gato", "perro", "casa");
        corpus.Insert(0, s);
        var ranks = RanksFor(("trump", 5000), ("aquí", 4000), ("casa", 300), ("mesa", 310), ("libro", 311), ("gato", 312), ("perro", 313));
        var filters = ContentFilters.Build(corpus.Select(x => PairOf(x)).ToList(), corpus);

        Assert.Equal("Trump", ClozeStep.Select(corpus, ranks).Single(c => c.SentenceId == 1).Answer);          // utan reglerna: det sällsynta namnet
        Assert.Equal("casa", ClozeStep.Select(corpus, ranks, content: filters).Single(c => c.SentenceId == 1).Answer);
    }

    [Fact]
    public void Synonyms_are_alternatives_never_distractors()
    {
        var target = Sent(1, ("Veo", "ver", "VERB", ""), ("el", "el", "DET", ""), ("coche", "coche", "NOUN", Sing));
        var corpus = Nouns("auto", "carro", "mesa", "libro", "gato", "perro");
        corpus.Insert(0, target);
        var ranks = RanksFor(("coche", 700), ("auto", 701), ("carro", 702), ("mesa", 710), ("libro", 711), ("gato", 712), ("perro", 713));
        var filters = ContentFilters.Build(corpus.Select(x => PairOf(x)).ToList(), corpus);

        var plain = ClozeStep.Select(corpus, ranks).Single(c => c.SentenceId == 1);
        Assert.Contains("auto", plain.Distractors);                  // utan reglerna är synonymen den närmaste distraktorn

        var c = ClozeStep.Select(corpus, ranks, content: filters).Single(x => x.SentenceId == 1);
        Assert.DoesNotContain("auto", c.Distractors);
        Assert.DoesNotContain("carro", c.Distractors);
        Assert.Equal(["auto", "automóvil", "carro"], c.Alternatives);
    }

    [Fact]
    public void A_colour_never_gets_another_colour_as_a_distractor()
    {
        var target = Sent(1, ("Veo", "ver", "VERB", ""), ("el", "el", "DET", ""), ("rojo", "rojo", "ADJ", Sing));
        var corpus = new List<SentenceTokens> { target };
        var ranks = RanksFor(("rojo", 700));
        var id = 600;
        foreach (var (w, r) in new[] { ("azul", 701), ("verde", 702), ("alto", 710), ("bajo", 711), ("viejo", 712) })
        {
            ranks[w] = r;
            for (var k = 0; k < 2; k++) corpus.Add(Sent(id++, ("Veo", "ver", "VERB", ""), (w, w, "ADJ", Sing)));
        }
        var filters = ContentFilters.Build(corpus.Select(x => PairOf(x)).ToList(), corpus);

        Assert.Contains("azul", ClozeStep.Select(corpus, ranks).Single(c => c.SentenceId == 1).Distractors);
        Assert.Equal(["alto", "bajo", "viejo"], ClozeStep.Select(corpus, ranks, content: filters).Single(c => c.SentenceId == 1).Distractors.OrderBy(x => x));
    }

    [Fact]
    public void A_distractor_whose_form_is_mostly_another_part_of_speech_is_dropped()
    {
        var target = Sent(1, ("Veo", "ver", "VERB", ""), ("la", "el", "DET", ""), ("casa", "casa", "NOUN", Sing));
        var corpus = Nouns("mesa", "libro", "gato", "perro");
        corpus.Insert(0, target);
        // "llover" är ett verb i tre av fyra förekomster men taggas en gång som substantiv med närmast rang.
        for (var k = 0; k < 3; k++) corpus.Add(Sent(700 + k, ("Va", "ir", "VERB", ""), ("a", "a", "ADP", ""), ("llover", "llover", "VERB", "VerbForm=Inf")));
        corpus.Add(Sent(710, ("Veo", "ver", "VERB", ""), ("llover", "llover", "NOUN", Sing)));
        corpus.Add(Sent(711, ("Veo", "ver", "VERB", ""), ("llover", "llover", "NOUN", Sing)));
        var ranks = RanksFor(("casa", 700), ("llover", 701), ("mesa", 710), ("libro", 711), ("gato", 712), ("perro", 713), ("ir", 5));
        var filters = ContentFilters.Build(corpus.Select(x => PairOf(x)).ToList(), corpus);

        Assert.Contains("llover", ClozeStep.Select(corpus, ranks).Single(c => c.SentenceId == 1).Distractors);
        Assert.DoesNotContain("llover", ClozeStep.Select(corpus, ranks, content: filters).Single(c => c.SentenceId == 1).Distractors);
    }

    [Fact]
    public void A_verb_never_gets_an_infinitive_as_a_fallback_distractor_with_the_rules_on()
    {
        const string pres = "Mood=Ind|Number=Sing|Person=1|Tense=Pres|VerbForm=Fin";
        var target = Sent(1, ("hablo", "hablar", "VERB", pres));
        var corpus = new List<SentenceTokens> { target };
        var ranks = RanksFor(("hablar", 500));
        var id = 800;
        foreach (var (w, r) in new[] { ("comer", 501), ("beber", 502), ("correr", 503) })
        {
            ranks[w] = r;
            for (var k = 0; k < 2; k++) corpus.Add(Sent(id++, (w, w, "VERB", "VerbForm=Inf")));
        }
        var filters = ContentFilters.Build(corpus.Select(x => PairOf(x)).ToList(), corpus);

        Assert.Contains(ClozeStep.Select(corpus, ranks), c => c.SentenceId == 1);                       // gamla regler: tre infinitiver
        Assert.DoesNotContain(ClozeStep.Select(corpus, ranks, content: filters), c => c.SentenceId == 1);   // nya: ingen lucka alls
    }

    [Fact]
    public void Subjunctive_imperfect_gets_the_other_form_as_an_alternative()
    {
        const string morph = "Mood=Sub|Number=Sing|Person=3|Tense=Imp|VerbForm=Fin";
        var target = Sent(1, ("Evitó", "evitar", "VERB", "Mood=Ind|Tense=Past|VerbForm=Fin"), ("que", "que", "SCONJ", ""), ("se", "se", "PRON", ""), ("ahogase", "ahogar", "VERB", morph));
        var corpus = new List<SentenceTokens> { target };
        var ranks = RanksFor(("ahogar", 4000), ("evitar", 900));
        var id = 900;
        foreach (var (w, r) in new[] { ("redujera", 4001), ("mordiera", 4002), ("conectara", 4003) })
        {
            ranks[w] = r;
            for (var k = 0; k < 2; k++) corpus.Add(Sent(id++, ("Evitó", "evitar", "VERB", ""), (w, w, "VERB", morph)));
        }
        var pairs = corpus.Select(x => PairOf(x)).ToList();
        var c = ClozeStep.Select(corpus, ranks, content: ContentFilters.Build(pairs, corpus)).Single(x => x.SentenceId == 1);
        Assert.Equal("ahogase", c.Answer);
        Assert.Equal(["ahogara"], c.Alternatives);
        Assert.DoesNotContain("ahogara", c.Distractors);
    }

    // ---------------------------------------------------------------------------------------------------------- grammatikspåren

    private const string Past3 = "Mood=Ind|Number=Sing|Person=3|Tense=Past|VerbForm=Fin";
    private const string Imp3 = "Mood=Ind|Number=Sing|Person=3|Tense=Imp|VerbForm=Fin";
    private const string Pres3 = "Mood=Ind|Number=Sing|Person=3|Tense=Pres|VerbForm=Fin";
    private const string Fut3 = "Mood=Ind|Number=Sing|Person=3|Tense=Fut|VerbForm=Fin";

    private static List<SentenceTokens> HablarCorpus()
    {
        var list = new List<SentenceTokens>
        {
            Sent(1, ("Ella", "ella", "PRON", ""), ("habló", "hablar", "VERB", Past3), ("rápido", "rápido", "ADV", "")),
            Sent(2, ("Ayer", "ayer", "ADV", ""), ("ella", "ella", "PRON", ""), ("habló", "hablar", "VERB", Past3), ("rápido", "rápido", "ADV", "")),
            Sent(3, ("Ella", "ella", "PRON", ""), ("hablaba", "hablar", "VERB", Imp3), ("rápido", "rápido", "ADV", "")),
            Sent(4, ("Ella", "ella", "PRON", ""), ("habla", "hablar", "VERB", Pres3), ("rápido", "rápido", "ADV", "")),
            Sent(5, ("Ella", "ella", "PRON", ""), ("hablará", "hablar", "VERB", Fut3), ("rápido", "rápido", "ADV", "")),
            Sent(6, ("Ella", "ella", "PRON", ""), ("hablaría", "hablar", "VERB", "Mood=Cnd|Number=Sing|Person=3|VerbForm=Fin"), ("rápido", "rápido", "ADV", "")),
        };
        return list;
    }

    private static readonly Dictionary<string, int> VerbRanks = new() { ["hablar"] = 100, ["ella"] = 5, ["rápido"] = 400, ["mirar"] = 120 };

    [Fact]
    public void Preterite_without_an_aspect_cue_does_not_get_the_imperfect_as_a_distractor_but_with_one_it_does()
    {
        var corpus = HablarCorpus();
        var filters = ContentFilters.Build(corpus.Select(x => PairOf(x)).ToList(), corpus);

        var (oldAll, _, _) = GrammarStep.Select(corpus, VerbRanks);
        Assert.Contains("hablaba", oldAll.Single(c => c.SentenceId == 1 && c.GrammarTag == GrammarTags.Preteritum).Distractors);

        var (all, _, _) = GrammarStep.Select(corpus, VerbRanks, content: filters);
        Assert.DoesNotContain("hablaba", all.Single(c => c.SentenceId == 1 && c.GrammarTag == GrammarTags.Preteritum).Distractors);
        Assert.Contains("hablaba", all.Single(c => c.SentenceId == 2 && c.GrammarTag == GrammarTags.Preteritum).Distractors);   // "Ayer": nu avgör tidsangivelsen
    }

    [Fact]
    public void An_imperative_with_no_addressee_registers_the_other_persons_as_alternatives_and_never_as_distractors()
    {
        var corpus = new List<SentenceTokens>
        {
            Sent(1, ("Mira", "mirar", "VERB", "Mood=Imp|Number=Sing|Person=2|VerbForm=Fin"), ("rápido", "rápido", "ADV", "")),
            Sent(2, ("Ella", "ella", "PRON", ""), ("miró", "mirar", "VERB", Past3), ("rápido", "rápido", "ADV", "")),
            Sent(3, ("Ella", "ella", "PRON", ""), ("miraba", "mirar", "VERB", Imp3), ("rápido", "rápido", "ADV", "")),
            Sent(4, ("Ella", "ella", "PRON", ""), ("mira", "mirar", "VERB", Pres3), ("rápido", "rápido", "ADV", "")),
            Sent(5, ("Quiero", "querer", "VERB", ""), ("mirar", "mirar", "VERB", "VerbForm=Inf"), ("rápido", "rápido", "ADV", "")),
            Sent(6, ("Mira", "mirar", "VERB", "Mood=Imp|Number=Sing|Person=2|VerbForm=Fin"), ("a", "a", "ADP", ""), ("tu", "tu", "DET", ""), ("hermano", "hermano", "NOUN", Sing)),
        };
        var filters = ContentFilters.Build(corpus.Select(x => PairOf(x)).ToList(), corpus);
        var (all, _, _) = GrammarStep.Select(corpus, VerbRanks, content: filters);

        var c = all.Single(x => x.SentenceId == 1 && x.GrammarTag == GrammarTags.Imperativ);
        Assert.Equal(["mire", "miren"], c.Alternatives);
        Assert.DoesNotContain(c.Distractors, d => d is "mire" or "miren");

        // "Mira a tu hermano": tu avgör tilltalet, så det finns inga alternativ.
        var withCue = all.Single(x => x.SentenceId == 6 && x.GrammarTag == GrammarTags.Imperativ);
        Assert.True(withCue.Alternatives is null or { Count: 0 });
    }

    // ---------------------------------------------------------------------------------------------------------- urvalet (Curate)

    private static ClozeRecord C(long sid, string lemma, int rank) =>
        new(sid, lemma, lemma, "NOUN", 1, 0, 3, lemma, ["a", "b", "c"], rank, "top-1000");

    [Fact]
    public void Curate_with_the_rules_on_drops_blocked_sentences_and_near_duplicates_and_prefers_the_clean_sentence()
    {
        var pairs = new Dictionary<long, PairRecord>
        {
            [1] = new(1, "Tom vive en una casa grande en Boston.", 11, "Tom lives in a big house in Boston.", "a", "b"),
            [2] = new(2, "Tom vive en una casa grande en Boston ahora.", 12, "Tom lives in a big house in Boston now.", "a", "b"),
            [3] = new(3, "Esa puta vive en una casa grande.", 13, "That bitch lives in a big house.", "a", "b"),
            [4] = new(4, "El gato duerme en el sofá nuevo hoy.", 14, "The cat sleeps on the new sofa today.", "a", "b"),
            [5] = new(5, "El gato come 3 peces en el jardín nuevo.", 15, "The cat eats 3 fish in the new garden.", "a", "b"),
        };
        var clozes = new[] { C(1, "casa", 100), C(2, "casa", 100), C(3, "casa", 100), C(4, "gato", 200), C(5, "gato", 200) };

        var legacy = ClozeStep.Curate(clozes, pairs, 10, 3);
        Assert.Contains(legacy, c => c.SentenceId == 3);

        var clean = ClozeStep.Curate(clozes, pairs, 10, 2, new ContentOptions());
        Assert.DoesNotContain(clean, c => c.SentenceId == 3);                       // svordom
        Assert.Equal(1, clean.Count(c => c.Lemma == "casa"));                        // 1 och 2 är nästan samma mening
        Assert.Equal([4, 5], clean.Where(c => c.Lemma == "gato").Select(c => c.SentenceId).OrderBy(x => x).Select(x => (int)x));
        Assert.Equal(4, clean.First(c => c.Lemma == "gato").SentenceId);             // utan siffra före den med
    }

    [Fact]
    public void Curate_with_the_rules_on_is_deterministic_and_respects_max()
    {
        var pairs = Enumerable.Range(1, 20).ToDictionary(i => (long)i, i => new PairRecord(i, $"Palabra{i} diferente{i} otra{i} cosa{i} aquí.", i + 100, "en", "a", "b"));
        var clozes = Enumerable.Range(1, 20).Select(i => C(i, $"lema{i}", i)).ToList();
        var a = ClozeStep.Curate(clozes, pairs, 5, 2, new ContentOptions());
        var b = ClozeStep.Curate(Enumerable.Reverse(clozes), pairs, 5, 2, new ContentOptions());
        Assert.Equal(5, a.Count);
        Assert.Equal(a.Select(c => c.SentenceId), b.Select(c => c.SentenceId));
    }

    [Fact]
    public void Wilson_interval_is_sane_and_report_counts_codes()
    {
        var (lo, hi) = ContentAudit.Wilson(0, 100);
        Assert.Equal(0, lo, 3);
        Assert.InRange(hi, 0.03, 0.04);
        var verdicts = ContentAudit.ParseVerdicts(["# kommentar", "1|top-1000\tMULTI,D_ALSO", "2|top-1000\tok", "3|top-1000\t"]);
        Assert.Equal(["D_ALSO", "MULTI"], verdicts["1|top-1000"].OrderBy(x => x));
        Assert.Empty(verdicts["2|top-1000"]);
        Assert.Throws<InvalidDataException>(() => ContentAudit.ParseVerdicts(["4|top-1000\tNONSENSE"]));
    }

    [Fact]
    public void The_audit_sample_is_reproducible_and_a_larger_sample_contains_the_smaller()
    {
        var clozes = Enumerable.Range(1, 200).Select(i => C(i, $"l{i}", i)).ToList();
        var pairs = clozes.ToDictionary(c => c.SentenceId, c => new PairRecord(c.SentenceId, "Hola mundo.", 1, "Hi.", "a", "b"));
        var small = ContentAudit.Sample(clozes, pairs, 10, 5, "seed");
        var again = ContentAudit.Sample(Enumerable.Reverse(clozes), pairs, 10, 5, "seed");
        var large = ContentAudit.Sample(clozes, pairs, 30, 5, "seed");
        Assert.Equal(small.Select(i => i.Key), again.Select(i => i.Key));
        Assert.All(small, i => Assert.Contains(i.Key, large.Select(x => x.Key)));
        Assert.NotEqual(small.Select(i => i.Key), ContentAudit.Sample(clozes, pairs, 10, 5, "other").Select(i => i.Key));
    }
}

/// <summary>En ny import med strängare regler tar inte bort luckor som redan är inlästa (kort kan ha historik), men räknar dem så att det syns.</summary>
public sealed class LoadStaleTests : IDisposable
{
    private readonly Microsoft.Data.Sqlite.SqliteConnection _conn = new("DataSource=:memory:");
    private readonly Cloze.Data.ClozeDb _db;

    public LoadStaleTests()
    {
        _conn.Open();
        _db = new Cloze.Data.ClozeDb(new DbContextOptionsBuilder<Cloze.Data.ClozeDb>().UseSqlite(_conn).Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose() { _db.Dispose(); _conn.Dispose(); }

    private static PairRecord P(long id) => new(id, "Dos vasos de zumo de naranja", id + 5000, "Two glasses of orange juice", "ana", "bob");
    private static ClozeRecord C(long sid, string collection = "top-1000") =>
        new(sid, "zumo", "zumo", "NOUN", 3, 13, 4, "zumo", ["vino", "agua", "licor"], 300, collection);

    private Task<LoadSummary> Load(params ClozeRecord[] clozes) =>
        LoadStep.LoadAsync(_db, clozes.ToDictionary(c => c.SentenceId, c => P(c.SentenceId)), clozes, clozes.ToDictionary(c => c.SentenceId, c => new QualityRecord(c.SentenceId, 2, null)),
            new Dictionary<long, AudioRecord>());

    [Fact]
    public async Task Clozes_missing_from_the_new_selection_are_kept_and_counted_per_loaded_collection()
    {
        await Load(C(1), C(2), C(3, "gram-futurum"));
        var second = await Load(C(1));                       // 2 och 3 finns inte med: bara samlingen top-1000 är med i filen
        Assert.Equal(1, second.StaleClozes);                 // 2; gram-futurum ingår inte i den här körningen
        Assert.Equal(3, _db.Clozes.Count());                 // inget togs bort
        Assert.Equal(0, (await Load(C(1), C(2), C(3, "gram-futurum"))).StaleClozes);
    }
}
