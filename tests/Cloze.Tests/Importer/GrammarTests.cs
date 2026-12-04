using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Cloze.Importer;
using Cloze.Importer.Steps;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Importer;

/// <summary>
/// Grammatikspåren i importen (ADR 0011): morfologitolkningen (spaCy OCH ändelsekontroll), samlingsurvalet och distraktorerna.
/// Fixturen tests/fixtures/grammar/sentences.jsonl är riktiga spaCy-tokens för 24 Tatoeba-meningar (inklusive spaCys misstag);
/// de syntetiska korpusen längre ned har just de former testet behöver.
/// </summary>
public class GrammarTests
{
    // ------------------------------------------------------------------------------------------------ fixturen

    private sealed record Fixture(long Id, string Text, string Translation, List<TokenRecord> Tokens);

    private static readonly Dictionary<long, Fixture> Real = LoadFixture();

    private static Dictionary<long, Fixture> LoadFixture()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "fixtures", "grammar", "sentences.jsonl");
        var result = new Dictionary<long, Fixture>();
        foreach (var line in File.ReadLines(path))
        {
            var doc = JsonDocument.Parse(line).RootElement;
            var tokens = JsonSerializer.Deserialize<List<TokenRecord>>(doc.GetProperty("tokens").GetRawText(), Jsonl.Options)!;
            var id = doc.GetProperty("id").GetInt64();
            result[id] = new Fixture(id, doc.GetProperty("text").GetString()!, doc.GetProperty("translation").GetString()!, tokens);
        }
        return result;
    }

    private static int Index(long sentence, string word) => Real[sentence].Tokens.FindIndex(t => t.Text == word);

    private static GrammarMatch? Tag(long sentence, string word) => GrammarTagger.Classify(Real[sentence].Tokens, Index(sentence, word));

    // ------------------------------------------------------------------------------------------------ morfologin, riktiga tokens

    [Theory]
    [InlineData(340392, "entró", "preteritum", "Mood=Ind|Tense=Past|Person=3|Number=Sing")]
    [InlineData(2769592, "Dije", "preteritum", "Mood=Ind|Tense=Past|Person=1|Number=Sing")]
    [InlineData(867825, "hablaba", "imperfekt", "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing")]
    [InlineData(451654, "era", "imperfekt", "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing")]
    [InlineData(3353639, "hablaré", "futurum", "Mood=Ind|Tense=Fut|Person=1|Number=Sing")]
    [InlineData(2769592, "hablaría", "konditionalis", "Mood=Cnd|Person=1/3|Number=Sing")]
    [InlineData(5042614, "importe", "presens-konjunktiv", "Mood=Sub|Tense=Pres|Person=1/3|Number=Sing")]
    [InlineData(3521056, "Mira", "imperativ", "Mood=Imp")]
    [InlineData(1411180, "comido", "participio", "VerbForm=Part|Tense=Past")]
    [InlineData(5082981, "comiendo", "gerundio", "VerbForm=Ger")]
    public void Every_track_is_recognised_with_its_morph(long sentence, string word, string tag, string morph)
    {
        var m = Tag(sentence, word);
        Assert.NotNull(m);
        Assert.Equal(tag, m!.Tag);
        Assert.Equal(morph, m.Morph);
    }

    [Fact]
    public void A_participle_after_haber_is_participio_and_never_preteritum_although_spaCy_gives_it_Tense_Past()
    {
        // "Tom no ha comido en todo el día": spaCy ger comido Tense=Past, men VerbForm=Part: det är inte ett pretéritum.
        Assert.Contains("Tense=Past", Real[1411180].Tokens[Index(1411180, "comido")].Morph);
        Assert.Equal(GrammarTags.Participio, Tag(1411180, "comido")!.Tag);
        Assert.Null(Tag(1411180, "ha"));                      // hjälpverbet är varken pretéritum eller något annat spår
        Assert.DoesNotContain(Real[1411180].Tokens.Select((_, i) => GrammarTagger.Classify(Real[1411180].Tokens, i)), m => m?.Tag == GrammarTags.Preteritum);
    }

    [Fact]
    public void A_periphrastic_ir_a_infinitive_is_not_a_tense_form_of_anything()
    {
        // "Tom no va a comer": va + a + comer är en perifras; inget spår, och infinitiven är ingen futurumform.
        var tokens = Real[2592847].Tokens;
        for (var i = 0; i < tokens.Count; i++) Assert.Null(GrammarTagger.Classify(tokens, i));
        Assert.Null(GrammarTagger.SerEstar(tokens, Index(2592847, "va")));
    }

    [Fact]
    public void A_periphrastic_imperfect_iba_a_comer_is_not_an_imperfect_cloze_and_ha_comido_is_not_a_preterite()
    {
        // "Ella iba a comer rápido": iba är imperfekt av ir, men i perifrasen ir a + infinitiv är det ett uttryck för framtid, inget imperfektspår.
        var periphrasis = Sent(1, W("Ella", "ella", "PRON"), V("iba", "ir", "Imp"), W("a", "a", "ADP"), ("comer", "comer", "VERB", "VerbForm=Inf"), W("rápido"));
        for (var i = 0; i < periphrasis.Tokens.Count; i++) Assert.Null(GrammarTagger.Classify(periphrasis.Tokens, i));
        // Utan "a + infinitiv" är iba en vanlig imperfektform.
        var plain = Sent(2, W("Ella", "ella", "PRON"), V("iba", "ir", "Imp"), W("allí", "allí"), W("rápido"));
        Assert.Equal(GrammarTags.Imperfekt, GrammarTagger.Classify(plain.Tokens, 1)!.Tag);

        // "Ella ha comido rápido": participiet har Tense=Past men är participio, och "ha" är inget pretéritum.
        var perfect = Sent(3, W("Ella", "ella", "PRON"), V("ha", "haber", "Pres"), V("comido", "comer", "Past") with { Item4 = "VerbForm=Part|Tense=Past|Gender=Masc|Number=Sing" }, W("rápido"));
        Assert.Equal(GrammarTags.Participio, GrammarTagger.Classify(perfect.Tokens, 2)!.Tag);
        Assert.NotEqual(GrammarTags.Preteritum, GrammarTagger.Classify(perfect.Tokens, 2)!.Tag);
        Assert.Null(GrammarTagger.Classify(perfect.Tokens, 1));
    }

    [Fact]
    public void The_imperfect_of_haber_before_a_participle_is_an_auxiliary_not_an_imperfect_cloze()
    {
        // "Tom aseguró que no había comido": había är hjälpverb i pluscuamperfecto; det går inte att träna imperfekt på.
        Assert.Null(Tag(1313039, "había"));
        Assert.Equal(GrammarTags.Preteritum, Tag(1313039, "aseguró")!.Tag);
        Assert.Equal(GrammarTags.Participio, Tag(1313039, "comido")!.Tag);
    }

    [Fact]
    public void A_subjunctive_form_without_a_trigger_word_is_not_presens_konjunktiv()
    {
        // "Hable más alto, por favor": usted-imperativ med konjunktivform och inget que/ojalá/quizás före: imperativ, inte konjunktiv.
        Assert.Equal(GrammarTags.Imperativ, Tag(1447336, "Hable")!.Tag);
        // imperfekt konjunktiv (hablara) har sedan ADR 0026 ett eget spår, och kräver inget utlösande ord
        Assert.Equal(GrammarTags.ImperfektKonjunktiv, Tag(1328259, "hablara")!.Tag);
    }

    [Fact]
    public void SpaCy_mistakes_are_rejected_by_the_ending_check()
    {
        // spaCy ger Atiendan (imperativ) som Ind/Fut och Haga som Fut; en futurumform har -r- före ändelsen.
        foreach (var (sentence, word) in new[] { (7949368L, "Atiendan"), (7967766L, "Haga") })
        {
            var tokens = Real[sentence].Tokens;
            var morph = tokens[Index(sentence, word)].Morph;
            Assert.True(morph.Contains("Tense=Fut") || morph.Contains("Mood=Sub") || morph.Contains("Mood=Imp"), $"{word}: {morph}");
            Assert.NotEqual(GrammarTags.Futurum, Tag(sentence, word)?.Tag);
        }
    }

    [Fact]
    public void Ser_and_estar_are_found_but_not_the_progressive_auxiliary()
    {
        var se = GrammarTagger.SerEstar(Real[856207].Tokens, Index(856207, "está"));
        Assert.Equal("ser-estar", se!.Tag);
        Assert.Equal("Mood=Ind|Tense=Pres|Person=3|Number=Sing", se.Morph);
        Assert.NotNull(GrammarTagger.SerEstar(Real[797780].Tokens, Index(797780, "son")));
        Assert.Null(GrammarTagger.SerEstar(Real[5082981].Tokens, Index(5082981, "está")));       // está comiendo
        Assert.Null(GrammarTagger.SerEstar(Real[2839085].Tokens, Index(2839085, "está")));
    }

    [Fact]
    public void Por_and_para_are_found_as_prepositions_but_not_in_fixed_expressions()
    {
        Assert.NotNull(GrammarTagger.PorPara(Real[6018734].Tokens, Index(6018734, "por")));       // odio por Ángela
        Assert.NotNull(GrammarTagger.PorPara(Real[2856592].Tokens, Index(2856592, "para")));      // para comprarle
        Assert.Null(GrammarTagger.PorPara(Real[1447336].Tokens, Index(1447336, "por")));          // por favor
    }

    // ------------------------------------------------------------------------------------------------ ändelsekontrollerna

    [Theory]
    [InlineData("hablé", "hablar", "1", "Sing")]
    [InlineData("hablaste", "hablar", "2", "Sing")]
    [InlineData("habló", "hablar", "3", "Sing")]
    [InlineData("hablaron", "hablar", "3", "Plur")]
    [InlineData("comió", "comer", "3", "Sing")]
    [InlineData("viví", "vivir", "1", "Sing")]
    [InlineData("hizo", "hacer", "3", "Sing")]
    [InlineData("dijeron", "decir", "3", "Plur")]
    [InlineData("fue", "ir", "3", "Sing")]
    [InlineData("leyó", "leer", "3", "Sing")]
    public void Preterite_shape_gives_person_from_the_ending(string form, string lemma, string person, string number)
    {
        Assert.Equal((person, number), GrammarTagger.PreteriteShape(form, lemma));
    }

    [Theory]
    [InlineData("hablamos", "hablar")]     // 1:a plural är samma form som presens
    [InlineData("vivimos", "vivir")]
    [InlineData("sé", "saber")]            // slutar på -é men är presens
    [InlineData("habla", "hablar")]
    [InlineData("comí", "hablar")]         // fel konjugation för lemmat
    public void Preterite_shape_rejects_ambiguous_and_non_preterite_forms(string form, string lemma) =>
        Assert.Null(GrammarTagger.PreteriteShape(form, lemma));

    [Theory]
    [InlineData("tenía", "tener")]
    [InlineData("abría", "abrir")]         // abrir i imperfekt, inte villkorsform
    [InlineData("hablaban", "hablar")]
    [InlineData("era", "ser")]
    public void Imperfect_shape_accepts_the_stem_of_the_lemma(string form, string lemma) => Assert.NotNull(GrammarTagger.ImperfectShape(form, lemma));

    [Theory]
    [InlineData("tendría", "tener")]       // villkorsform: stammen är tendr-, inte ten-
    [InlineData("hablaría", "hablar")]
    [InlineData("hablaba", "comer")]       // fel konjugation
    public void Imperfect_shape_rejects_conditionals_and_wrong_lemmas(string form, string lemma) => Assert.Null(GrammarTagger.ImperfectShape(form, lemma));

    [Theory]
    [InlineData("hablaré", "hablar", "1")]
    [InlineData("tendrás", "tener", "2")]
    [InlineData("vendrá", "venir", "3")]
    public void Future_shape_needs_the_infinitive_or_an_irregular_stem(string form, string lemma, string person) =>
        Assert.Equal(person, GrammarTagger.FutureShape(form, lemma)!.Value.Person);

    [Theory]
    [InlineData("Haga", "hacer")]          // imperativ/konjunktiv, inget -r-
    [InlineData("Atiendan", "atender")]
    [InlineData("hablará", "comer")]       // fel lemma
    public void Future_shape_rejects_spaCy_mistakes(string form, string lemma) => Assert.Null(GrammarTagger.FutureShape(form, lemma));

    [Theory]
    [InlineData("hablaría", "hablar")]
    [InlineData("tendría", "tener")]
    public void Conditional_shape_accepts_infinitive_or_irregular_stem(string form, string lemma) => Assert.NotNull(GrammarTagger.ConditionalShape(form, lemma));

    [Fact]
    public void Imperfect_of_abrir_is_not_a_conditional() => Assert.Null(GrammarTagger.ConditionalShape("abría", "abrir"));

    [Theory]
    [InlineData("hable", "hablar", "1/3")]
    [InlineData("hables", "hablar", "2")]
    [InlineData("coma", "comer", "1/3")]
    [InlineData("tengan", "tener", "3")]
    [InlineData("vayamos", "ir", "1")]
    [InlineData("esté", "estar", "1/3")]
    public void Subjunctive_shape_uses_the_opposite_vowel_of_the_infinitive(string form, string lemma, string person) =>
        Assert.Equal(person, GrammarTagger.SubjunctiveShape(form, lemma)!.Value.Person);

    [Theory]
    [InlineData("habla", "hablar")]        // presens indikativ
    [InlineData("come", "comer")]
    [InlineData("coma", "hablar")]
    public void Subjunctive_shape_rejects_indicative_forms(string form, string lemma) => Assert.Null(GrammarTagger.SubjunctiveShape(form, lemma));

    [Theory]
    [InlineData("Quítate", "quitar", "quitar")]
    [InlineData("Dame", "dame", "dar")]                // spaCys lemma är "dame": rättas via de oregelbundna imperativerna
    [InlineData("Escriba", "escribir", "escribir")]
    [InlineData("Hablad", "hablar", "hablar")]
    [InlineData("duerme", "dormir", "dormir")]
    public void Imperative_shape_accepts_forms_with_clitics_and_irregular_stems(string form, string lemma, string expected) =>
        Assert.Equal(expected, GrammarTagger.ImperativeLemma(form, lemma));

    [Theory]
    [InlineData("duermes", "duermes")]
    [InlineData("llamaste", "llamaste")]
    [InlineData("comes", "comer")]
    [InlineData("Visité", "visitar")]          // accenten på sista vokalen: pretéritum, inte visite
    public void Imperative_shape_rejects_non_imperatives_and_nonsense_lemmas(string form, string lemma) => Assert.Null(GrammarTagger.ImperativeLemma(form, lemma));

    // ------------------------------------------------------------------------------------------------ imperfecto de subjuntivo (ADR 0026)

    [Theory]
    [InlineData("hablara", "hablar", "1/3", "Sing")]
    [InlineData("hablase", "hablar", "1/3", "Sing")]
    [InlineData("hablaras", "hablar", "2", "Sing")]
    [InlineData("habláramos", "hablar", "1", "Plur")]
    [InlineData("hablarais", "hablar", "2", "Plur")]
    [InlineData("hablaran", "hablar", "3", "Plur")]
    [InlineData("comiera", "comer", "1/3", "Sing")]
    [InlineData("viviésemos", "vivir", "1", "Plur")]
    [InlineData("tuviera", "tener", "1/3", "Sing")]
    [InlineData("mantuvieran", "mantener", "3", "Plur")]
    [InlineData("fuera", "ser", "1/3", "Sing")]
    [InlineData("fueran", "ir", "3", "Plur")]
    [InlineData("hubiera", "haber", "1/3", "Sing")]
    [InlineData("dijera", "decir", "1/3", "Sing")]
    [InlineData("condujeras", "conducir", "2", "Sing")]
    [InlineData("trajeran", "traer", "3", "Plur")]
    [InlineData("hiciese", "hacer", "1/3", "Sing")]
    [InlineData("quisiera", "querer", "1/3", "Sing")]
    [InlineData("diera", "dar", "1/3", "Sing")]
    [InlineData("viera", "ver", "1/3", "Sing")]
    [InlineData("leyera", "leer", "1/3", "Sing")]
    [InlineData("construyeran", "construir", "3", "Plur")]
    [InlineData("durmiera", "dormir", "1/3", "Sing")]
    [InlineData("pidiéramos", "pedir", "1", "Plur")]
    [InlineData("sintiese", "sentir", "1/3", "Sing")]
    [InlineData("siguiera", "seguir", "1/3", "Sing")]
    [InlineData("riñera", "reñir", "1/3", "Sing")]
    [InlineData("sonriera", "sonreír", "1/3", "Sing")]
    public void Subjunctive_imperfect_shape_accepts_the_stem_of_the_preterite_plus_ra_or_se(string form, string lemma, string person, string number) =>
        Assert.Equal((person, number), GrammarTagger.SubjunctiveImperfectShape(form, lemma));

    [Theory]
    [InlineData("hablaría", "hablar")]        // condicional
    [InlineData("hablaba", "hablar")]         // imperfekt
    [InlineData("hablara", "comer")]          // fel stam för lemmat
    [InlineData("tenera", "tener")]           // regelbunden stam av ett oregelbundet verb
    [InlineData("tendría", "tener")]
    [InlineData("hablé", "hablar")]
    [InlineData("era", "ser")]
    [InlineData("comieran", "hablar")]
    [InlineData("estuviera", "ser")]
    [InlineData("seguyera", "seguir")]        // gu + ye: u är stum, så -ye- ska inte användas
    public void Subjunctive_imperfect_shape_rejects_other_tenses_and_wrong_stems(string form, string lemma) =>
        Assert.Null(GrammarTagger.SubjunctiveImperfectShape(form, lemma));

    [Theory]
    [InlineData("hablara", "hablase")]
    [InlineData("hablase", "hablara")]
    [InlineData("tuvieran", "tuviesen")]
    [InlineData("habláramos", "hablásemos")]
    [InlineData("hablarais", "hablaseis")]
    [InlineData("fueras", "fueses")]
    public void The_ra_and_se_forms_are_each_others_counterpart(string form, string twin) => Assert.Equal(twin, GrammarTagger.SubjunctiveImperfectCounterpart(form));

    [Fact]
    public void Fuera_the_adverb_is_not_a_subjunctive_but_fuera_the_verb_after_si_is()
    {
        const string Morph = "VerbForm=Fin|Mood=Sub|Tense=Imp|Number=Sing|Person=3";
        // "Tom está fuera quitando hierbajos": adverbet "utanför"
        var adverb = Sent(900, W("Tom", "tom", "PROPN"), V("está", "estar", "Pres"), ("fuera", "ser", "VERB", Morph), W("quitando"));
        Assert.Null(GrammarTagger.Classify(adverb.Tokens, 2));
        // "Si yo fuera tú": verbet
        var verb = Sent(901, W("Si", "si", "SCONJ"), W("yo", "yo", "PRON"), ("fuera", "ser", "VERB", Morph), W("tú", "tú", "PRON"));
        Assert.Equal(GrammarTags.ImperfektKonjunktiv, GrammarTagger.Classify(verb.Tokens, 2)!.Tag);
        // "Mientras estabas fuera": adverb efter estar
        var after = Sent(902, W("Mientras", "mientras", "SCONJ"), V("estabas", "estar", "Imp"), ("fuera", "ser", "VERB", Morph));
        Assert.Null(GrammarTagger.Classify(after.Tokens, 2));
    }

    [Fact]
    public void A_subjunctive_imperfect_form_after_haber_is_an_auxiliary_and_not_a_cloze()
    {
        // "Si hubiera comido": hubiera är hjälpverb i pluscuamperfecto de subjuntivo; formen räknas inte som imperfecto de subjuntivo.
        var s = Sent(910, W("Si", "si", "SCONJ"), ("hubiera", "haber", "AUX", "VerbForm=Fin|Mood=Sub|Tense=Imp|Number=Sing|Person=3"), ("comido", "comer", "VERB", "VerbForm=Part|Tense=Past"));
        Assert.Null(GrammarTagger.Classify(s.Tokens, 1));
    }

    [Fact]
    public void Subjunctive_imperfect_clozes_get_ra_and_se_as_each_others_alternatives_and_never_as_distractors()
    {
        var sub = ("tuviera", "tener", "VERB", "VerbForm=Fin|Mood=Sub|Tense=Imp|Number=Sing|Person=3");
        var corpus = new List<SentenceTokens>
        {
            Sent(1, W("Si", "si", "SCONJ"), sub, W("tiempo")),
            Sent(2, W("Ella", "ella", "PRON"), V("tuvo", "tener", "Past"), W("tiempo")),
            Sent(3, W("Ella", "ella", "PRON"), V("tenía", "tener", "Imp"), W("tiempo")),
            Sent(4, W("Ella", "ella", "PRON"), V("tiene", "tener", "Pres"), W("tiempo")),
            Sent(5, W("Ella", "ella", "PRON"), Cnd("tendría", "tener"), W("tiempo")),
            Sent(6, W("Si", "si", "SCONJ"), ("tuviese", "tener", "VERB", "VerbForm=Fin|Mood=Sub|Tense=Imp|Number=Sing|Person=3"), W("tiempo")),
        };
        var ranks = new Dictionary<string, int> { ["tener"] = 30, ["si"] = 2, ["tiempo"] = 60, ["ella"] = 5 };
        var (all, _, _) = GrammarStep.Select(corpus, ranks);
        var c = all.Single(x => x.Answer == "tuviera" && x.GrammarTag == GrammarTags.ImperfektKonjunktiv);
        Assert.Equal("gram-imperfekt-konjunktiv", c.Collection);
        Assert.Equal("Mood=Sub|Tense=Imp|Person=1/3|Number=Sing", c.Morph);
        Assert.Contains("tuviese", c.Alternatives);
        Assert.DoesNotContain("tuviese", c.Distractors);
        Assert.Equal("tendría", c.Distractors[0]);          // villkorsformen är det man oftast förväxlar med
    }

    // ------------------------------------------------------------------------------------------------ pretérito mot imperfecto (ADR 0026)

    [Fact]
    public void Preterite_versus_imperfect_needs_both_tenses_in_the_sentence()
    {
        var corpus = new List<SentenceTokens>
        {
            Sent(1, W("Cuando", "cuando", "SCONJ"), V("llegó", "llegar", "Past"), W("ella", "ella", "PRON"), V("comía", "comer", "Imp")),
            Sent(2, W("Ella", "ella", "PRON"), V("comió", "comer", "Past"), W("rápido")),
            Sent(3, W("Ella", "ella", "PRON"), V("comía", "comer", "Imp"), W("rápido")),
            Sent(4, W("Ella", "ella", "PRON"), V("llegaba", "llegar", "Imp"), W("rápido")),
            Sent(5, W("Ella", "ella", "PRON"), V("llegará", "llegar", "Fut"), W("rápido")),
            Sent(6, W("Ella", "ella", "PRON"), V("come", "comer", "Pres"), W("rápido")),
        };
        var ranks = new Dictionary<string, int> { ["comer"] = 50, ["llegar"] = 70, ["ella"] = 5, ["rápido"] = 400, ["cuando"] = 3 };
        var (all, stats, _) = GrammarStep.Select(corpus, ranks);
        var contrast = all.Where(c => c.GrammarTag == GrammarTags.PreteritumImperfekt).ToList();
        // bara mening 1 har båda tempusen; ett kort per mening, på det sällsyntaste verbet (llegar, rang 70)
        var only = Assert.Single(contrast);
        Assert.Equal((1L, "llegó"), (only.SentenceId, only.Answer));
        Assert.Equal("gram-preteritum-imperfekt", only.Collection);
        Assert.Equal("llegaba", only.Distractors[0]);       // det andra tempuset av samma verb först
        Assert.Equal(1, stats[GrammarTags.PreteritumImperfekt].Candidates);
        // meningen ligger också kvar i de vanliga pretéritum- och imperfekt-spåren
        Assert.Contains(all, c => c.GrammarTag == GrammarTags.Preteritum && c.SentenceId == 1);
        Assert.Contains(all, c => c.GrammarTag == GrammarTags.Imperfekt && c.SentenceId == 1);
    }

    [Fact]
    public void The_new_tracks_are_verb_tracks_in_the_list()
    {
        Assert.Equal(12, GrammarTags.All.Length);
        Assert.Contains(GrammarTags.ImperfektKonjunktiv, GrammarTags.All);
        Assert.Contains(GrammarTags.PreteritumImperfekt, GrammarTags.All);
        Assert.Contains(GrammarTags.ImperfektKonjunktiv, GrammarTags.Verbal);
        Assert.Contains(GrammarTags.PreteritumImperfekt, GrammarTags.Verbal);
    }

    // ------------------------------------------------------------------------------------------------ syntetisk korpus

    private static TokenRecord Tok(string text, string lemma, string pos, string morph, int start) =>
        new(text, lemma, pos, morph, start, start + text.Length, text.All(char.IsLetter), "");

    private const string Fin = "VerbForm=Fin|Mood=Ind|Number=Sing|Person=3";

    private static SentenceTokens Sent(long id, params (string Text, string Lemma, string Pos, string Morph)[] words)
    {
        var tokens = new List<TokenRecord>();
        var pos = 0;
        foreach (var w in words)
        {
            tokens.Add(Tok(w.Text, w.Lemma, w.Pos, w.Morph, pos));
            pos += w.Text.Length + 1;
        }
        return new SentenceTokens(id, tokens);
    }

    private static (string, string, string, string) V(string text, string lemma, string tense) => (text, lemma, "VERB", $"{Fin}|Tense={tense}");
    private static (string, string, string, string) Cnd(string text, string lemma) => (text, lemma, "VERB", "VerbForm=Fin|Mood=Cnd|Number=Sing|Person=3");
    private static (string, string, string, string) Subj(string text, string lemma) => (text, lemma, "VERB", "VerbForm=Fin|Mood=Sub|Number=Sing|Person=3|Tense=Pres");
    private static (string, string, string, string) W(string text, string lemma = "", string pos = "ADV") => (text, lemma == "" ? text.ToLowerInvariant() : lemma, pos, "");

    /// <summary>Ella + en form av hablar/comer/vivir + "rápido": en mening per form, så att varje verb har många belagda former.</summary>
    private static List<SentenceTokens> Verbs()
    {
        var list = new List<SentenceTokens>();
        long id = 1;
        foreach (var (lemma, forms) in new (string, (string Text, string Tense)[])[]
                 {
                     ("hablar", [("habló", "Past"), ("hablaba", "Imp"), ("habla", "Pres"), ("hablará", "Fut")]),
                     ("comer", [("comió", "Past"), ("comía", "Imp"), ("come", "Pres"), ("comerá", "Fut")]),
                     ("vivir", [("vivió", "Past"), ("vivía", "Imp"), ("vive", "Pres"), ("vivirá", "Fut")]),
                 })
            foreach (var (text, tense) in forms)
                list.Add(Sent(id++, W("Ella", "ella", "PRON"), V(text, lemma, tense), W("rápido")));
        // konditionalis och konjunktiv (med "que" före)
        list.Add(Sent(id++, W("Ella", "ella", "PRON"), Cnd("hablaría", "hablar"), W("rápido")));
        list.Add(Sent(id++, W("Quiero", "querer", "VERB"), W("que", "que", "SCONJ"), Subj("hable", "hablar"), W("rápido")));
        return list;
    }

    private static readonly Dictionary<string, int> Ranks = new()
    {
        ["hablar"] = 100, ["comer"] = 50, ["vivir"] = 80, ["querer"] = 20, ["ella"] = 5, ["rápido"] = 400, ["que"] = 2, ["ser"] = 3, ["estar"] = 4,
        ["por"] = 10, ["para"] = 11, ["casa"] = 200,
    };

    private static ClozeRecord For(List<ClozeRecord> all, string answer, string tag) => all.Single(c => c.Answer == answer && c.GrammarTag == tag);

    [Fact]
    public void Verb_track_distractors_are_other_forms_of_the_same_lemma_in_the_order_of_the_track()
    {
        var (all, _, _) = GrammarStep.Select(Verbs(), Ranks);

        var c = For(all, "habló", GrammarTags.Preteritum);
        Assert.Equal("gram-preteritum", c.Collection);
        Assert.Equal("hablar", c.Lemma);
        Assert.Equal("Mood=Ind|Tense=Past|Person=3|Number=Sing", c.Morph);
        Assert.Equal(["hablaba", "habla", "hablará"], c.Distractors);          // imperfekt, presens, futurum av hablar, samma person
    }

    [Fact]
    public void Distractors_are_always_the_same_lemma_never_the_answer_and_never_duplicates()
    {
        var (all, _, _) = GrammarStep.Select(Verbs(), Ranks);
        var byLemma = new Dictionary<string, string[]>
        {
            ["hablar"] = ["habló", "hablaba", "habla", "hablará", "hablaría", "hable"],
            ["comer"] = ["comió", "comía", "come", "comerá"],
            ["vivir"] = ["vivió", "vivía", "vive", "vivirá"],
        };
        Assert.NotEmpty(all);
        foreach (var c in all.Where(c => GrammarTags.Verbal.Contains(c.GrammarTag!)))
        {
            Assert.Equal(3, c.Distractors.Count);
            Assert.Equal(3, c.Distractors.Distinct().Count());
            Assert.DoesNotContain(c.Answer, c.Distractors);
            Assert.All(c.Distractors, d => Assert.Contains(d, byLemma[c.Lemma]));   // samma lemma, inget frekvensgrann-ord från ett annat verb
        }
    }

    [Fact]
    public void A_sentence_may_be_in_several_tracks_but_only_once_per_track()
    {
        var corpus = Verbs();
        // "Ella habló y hablaba rápido": pretérito OCH imperfekto; olika luckor i olika samlingar.
        corpus.Add(Sent(99, W("Ella", "ella", "PRON"), V("comió", "comer", "Past"), W("y", "y", "CCONJ"), V("vivía", "vivir", "Imp"), W("rápido")));
        var (all, _, _) = GrammarStep.Select(corpus, Ranks);
        Assert.Equal(1, all.Count(c => c.SentenceId == 99 && c.GrammarTag == GrammarTags.Preteritum));
        Assert.Equal(1, all.Count(c => c.SentenceId == 99 && c.GrammarTag == GrammarTags.Imperfekt));
        Assert.Equal("comió", all.Single(c => c.SentenceId == 99 && c.GrammarTag == GrammarTags.Preteritum).Answer);
        Assert.Equal("vivía", all.Single(c => c.SentenceId == 99 && c.GrammarTag == GrammarTags.Imperfekt).Answer);
    }

    [Fact]
    public void The_corpus_check_rejects_a_form_that_also_fits_and_the_track_takes_the_next_form()
    {
        var corpus = Verbs();
        // Meningen med luckan (id 1) och en annan mening där hablaba står i samma sammanhang.
        var pairs = new List<PairRecord> { new(1, "Ella habló rápido", 1, "She spoke fast.", "a", "b"), new(1000, "Ella hablaba rápido", 2, "She was speaking fast.", "a", "b") };
        var filter = new DistractorFilter(pairs, new DistractorCheckOptions(DistractorCheckMode.Trigram));
        var (all, _, _) = GrammarStep.Select(corpus, Ranks, filter);

        // Trigrammet "ella hablaba rápido" finns i korpusen: hablaba passar lika bra som svaret och avvisas.
        var c = For(all, "habló", GrammarTags.Preteritum);
        Assert.DoesNotContain("hablaba", c.Distractors);
        Assert.Equal(["habla", "hablará", "hable"], c.Distractors);
        Assert.True(filter.Stats.Rejected > 0);
    }

    [Fact]
    public void Too_few_attested_forms_fall_back_to_frequency_neighbours_with_the_same_morphology()
    {
        // correr finns bara som "corrió"; de tre andra former måste komma från andra verb i pretéritum.
        var corpus = Verbs();
        corpus.Add(Sent(50, W("Ella", "ella", "PRON"), V("corrió", "correr", "Past"), W("rápido")));
        var ranks = new Dictionary<string, int>(Ranks) { ["correr"] = 500 };
        var (all, stats, fallbacks) = GrammarStep.Select(corpus, ranks);
        var c = For(all, "corrió", GrammarTags.Preteritum);
        Assert.Equal(3, c.Distractors.Count);
        Assert.All(c.Distractors, d => Assert.Contains(d, new[] { "habló", "comió", "vivió" }));
        Assert.Contains((50L, "gram-preteritum"), fallbacks);
        Assert.True(stats[GrammarTags.Preteritum].FallbackUsed >= 1);
    }

    [Fact]
    public void Imperfect_cloze_is_not_made_of_a_conditional_or_an_auxiliary()
    {
        var corpus = Verbs();
        const string part = "VerbForm=Part|Tense=Past|Gender=Masc|Number=Sing";
        corpus.Add(Sent(60, W("Ella", "ella", "PRON"), V("había", "haber", "Imp"), V("comido", "comer", "Past") with { Item4 = part }, W("rápido")));
        // fler participier så att participio-luckan har distraktorer att fylla på med
        corpus.Add(Sent(61, W("Ella", "ella", "PRON"), V("ha", "haber", "Pres"), V("hablado", "hablar", "Past") with { Item4 = part }, W("rápido")));
        corpus.Add(Sent(62, W("Ella", "ella", "PRON"), V("ha", "haber", "Pres"), V("vivido", "vivir", "Past") with { Item4 = part }, W("rápido")));
        var (all, _, _) = GrammarStep.Select(corpus, new Dictionary<string, int>(Ranks) { ["haber"] = 6 });
        Assert.DoesNotContain(all, c => c.SentenceId == 60 && c.GrammarTag == GrammarTags.Imperfekt);
        Assert.Contains(all, c => c.SentenceId == 60 && c.GrammarTag == GrammarTags.Participio);
    }

    // ------------------------------------------------------------------------------------------------ ser/estar och por/para

    private static TokenRecord Plain(string text) => Tok(text, text, "X", "", 0);

    [Fact]
    public void Ser_estar_distractors_are_both_verbs_with_the_same_person_first()
    {
        var d = GrammarStep.SerEstarDistractors(Plain("es"), 1, _ => false);
        Assert.Equal(["está", "era", "estaba"], d);       // andra verbet nu, samma verb då, andra verbet då: alla tredje person singular
        var e = GrammarStep.SerEstarDistractors(Plain("estamos"), 1, _ => false);
        Assert.Equal(["somos", "estábamos", "éramos"], e);
    }

    [Fact]
    public void Ser_estar_drops_the_cloze_when_the_key_contrast_also_fits()
    {
        // Rejects("está") = true betyder att korpusen visar att estar också passar i luckan: då är det inte ett rent val mellan ser och estar.
        Assert.Empty(GrammarStep.SerEstarDistractors(Plain("es"), 1, w => w == "está"));
        // Avvisas en av de andra fylls det på med andra personer.
        var d = GrammarStep.SerEstarDistractors(Plain("es"), 1, w => w == "era");
        Assert.Equal(3, d.Count);
        Assert.DoesNotContain("era", d);
        Assert.Equal("está", d[0]);
    }

    [Theory]
    [InlineData("por", 0, new[] { "para", "en", "de" })]
    [InlineData("por", 1, new[] { "para", "de", "con" })]
    [InlineData("para", 2, new[] { "por", "con", "en" })]
    public void Por_para_distractors_are_the_other_preposition_plus_two_of_en_de_con(string answer, long sentenceId, string[] expected) =>
        Assert.Equal(expected, GrammarStep.PorParaDistractors(Plain(answer), sentenceId, _ => false));

    [Fact]
    public void Por_para_replaces_a_rejected_distractor_with_the_next_one()
    {
        var d = GrammarStep.PorParaDistractors(Plain("por"), 0, w => w == "para");
        Assert.Equal(["en", "de", "con"], d);
    }

    [Fact]
    public void Por_para_clozes_come_from_the_function_words_the_frequency_selection_skips()
    {
        var corpus = new List<SentenceTokens>
        {
            Sent(1, W("Gracias", "gracias", "NOUN"), W("por", "por", "ADP"), W("tu", "tu", "DET"), W("ayuda", "ayuda", "NOUN")),
            Sent(2, W("Es", "ser", "AUX"), W("para", "para", "ADP"), W("ti", "ti", "PRON"), W("hoy", "hoy", "ADV")),
        };
        var ranks = new Dictionary<string, int> { ["por"] = 10, ["para"] = 11, ["gracias"] = 100, ["ayuda"] = 200, ["tu"] = 1, ["ti"] = 2, ["hoy"] = 50, ["ser"] = 3 };
        Assert.Empty(ClozeStep.Select(corpus, ranks));                       // frekvensurvalet väljer aldrig por/para

        var (all, _, _) = GrammarStep.Select(corpus, ranks);
        var por = all.Single(c => c.GrammarTag == GrammarTags.PorPara && c.Answer == "por");
        Assert.Equal("gram-por-para", por.Collection);
        Assert.Equal(["para", "de", "con"], por.Distractors);               // id 1 % 3 = 1: en hoppas över
        Assert.Null(por.Morph);
    }

    // ------------------------------------------------------------------------------------------------ urvalet

    private static ClozeRecord Record(long id, string lemma, string form, string tag, int rank) =>
        new(id, lemma, form, "VERB", 1, 0, form.Length, form, ["a", "b", "c"], rank, GrammarTags.Collection(tag), null, tag, null);

    [Fact]
    public void Curation_keeps_at_most_per_lemma_clozes_per_verb_and_the_most_common_verbs_first()
    {
        var clozes = new List<ClozeRecord>();
        for (var i = 0; i < 6; i++) clozes.Add(Record(100 + i, "hablar", "habló", "preteritum", 100));
        for (var i = 0; i < 6; i++) clozes.Add(Record(200 + i, "comer", "comió", "preteritum", 50));
        var picked = GrammarStep.Curate(clozes, new Dictionary<long, PairRecord>(), new GrammarStep.Options(MaxPerCollection: 1500, PerLemma: 3));
        // Underlaget är mindre än MinFill: taket släpps tills allt som finns är taget.
        Assert.Equal(12, picked.Count);
        Assert.Equal("comer", picked[0].Lemma);                               // vanligast först
    }

    [Fact]
    public void Curation_respects_the_per_lemma_cap_when_the_track_is_large_enough()
    {
        var clozes = new List<ClozeRecord>();
        for (var l = 0; l < 200; l++)
            for (var i = 0; i < 5; i++) clozes.Add(Record(l * 10 + i, $"verbo{l}", $"forma{l}", "preteritum", 100 + l));
        var picked = GrammarStep.Curate(clozes, new Dictionary<long, PairRecord>(), new GrammarStep.Options(MaxPerCollection: 1500, PerLemma: 3));
        Assert.Equal(600, picked.Count);                                      // 200 verb x 3
        Assert.All(picked.GroupBy(c => c.Lemma), g => Assert.Equal(3, g.Count()));
    }

    [Fact]
    public void Word_choice_tracks_alternate_between_forms_so_that_ser_does_not_come_before_all_estar()
    {
        var clozes = new List<ClozeRecord>();
        for (var i = 0; i < 4; i++) clozes.Add(Record(10 + i, "ser", "es", "ser-estar", 3));
        for (var i = 0; i < 4; i++) clozes.Add(Record(20 + i, "estar", "está", "ser-estar", 4));
        var picked = GrammarStep.Curate(clozes, new Dictionary<long, PairRecord>());
        Assert.Equal(8, picked.Count);
        Assert.Equal(Enumerable.Range(1, 8), picked.Select(c => c.Order!.Value).OrderBy(x => x));
        var byOrder = picked.OrderBy(c => c.Order).Select(c => c.Form).ToArray();
        Assert.Equal(["es", "está", "es", "está", "es", "está", "es", "está"], byOrder);
    }

    [Fact]
    public void Clozes_with_fallback_distractors_are_dropped_when_the_track_is_large_enough_without_them()
    {
        var weak = Record(1, "hablar", "habló", "preteritum", 100);
        var strong = Record(2, "hablar", "habló", "preteritum", 100);
        // Fyll spåret till MinFill med andra verb så att spåret klarar sig utan reservluckor.
        var filler = Enumerable.Range(0, GrammarStep.MinFill).Select(i => Record(1000 + i, $"verbo{i}", $"forma{i}", "preteritum", 200 + i)).ToList();
        var picked = GrammarStep.Curate([weak, strong, .. filler], new Dictionary<long, PairRecord>(), new GrammarStep.Options(PerLemma: 3, MaxPerCollection: 1500), new HashSet<(long, string)> { (1, "gram-preteritum") });
        Assert.Contains(picked, c => c.SentenceId == 2);
        Assert.DoesNotContain(picked, c => c.SentenceId == 1);                   // reservdistraktorer: bara när det annars inte finns nog
    }

    [Fact]
    public void A_small_track_keeps_its_fallback_clozes_rather_than_ending_up_empty()
    {
        var weak = Record(1, "hablar", "habló", "preteritum", 100);
        var picked = GrammarStep.Curate([weak], new Dictionary<long, PairRecord>(), new GrammarStep.Options(), new HashSet<(long, string)> { (1, "gram-preteritum") });
        Assert.Single(picked);
    }

    // ------------------------------------------------------------------------------------------------ tolkning av JSON och Morph

    [Fact]
    public void Cloze_records_round_trip_with_tag_morph_and_order_and_old_files_without_them_still_load()
    {
        var c = new ClozeRecord(1, "hablar", "habló", "VERB", 1, 0, 5, "Habló", ["a", "b", "c"], 100, "gram-preteritum", null, "preteritum", "Mood=Ind|Tense=Past|Person=3|Number=Sing", 7);
        var json = JsonSerializer.Serialize(c, Jsonl.Options);
        var back = JsonSerializer.Deserialize<ClozeRecord>(json, Jsonl.Options)!;
        Assert.Equal(("preteritum", "Mood=Ind|Tense=Past|Person=3|Number=Sing", 7), (back.GrammarTag, back.Morph, back.Order));

        // En rad från före grammatikspåren har inga av fälten.
        var old = JsonSerializer.Deserialize<ClozeRecord>(
            """{"sentenceId":1,"lemma":"x","form":"x","partOfSpeech":"NOUN","tokenIndex":0,"charStart":0,"charLength":1,"answer":"x","distractors":["a","b","c"],"frequencyRank":5,"collection":"top-1000"}""", Jsonl.Options)!;
        Assert.Null(old.GrammarTag);
        Assert.Null(old.Morph);
    }

    [Fact]
    public void Frequency_clozes_of_verbs_get_a_morph_but_no_grammar_tag()
    {
        var corpus = Verbs();
        var clozes = ClozeStep.Select(corpus, new Dictionary<string, int>(Ranks) { ["rápido"] = 10 });   // verbet är det mest sällsynta ordet
        var c = clozes.First(x => x.Answer == "habló");
        Assert.Null(c.GrammarTag);
        Assert.Equal("Mood=Ind|Tense=Past|Person=3|Number=Sing", c.Morph);
    }
}

/// <summary>`load` och `filter` med grammatikluckor: taggen och Morph skrivs, ingen FSRS-historik rörs och en mening med flera luckor bedöms en gång.</summary>
public sealed class GrammarLoadTests : IDisposable
{
    private readonly SqliteConnection _conn = new("DataSource=:memory:");
    private readonly ClozeDb _db;

    public GrammarLoadTests()
    {
        _conn.Open();
        _db = new ClozeDb(new DbContextOptionsBuilder<ClozeDb>().UseSqlite(_conn).Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose() { _db.Dispose(); _conn.Dispose(); }

    private static PairRecord P(long id) => new(id, "Ayer él entró en casa.", id + 5000, "Yesterday he came home.", "ana", "bob");
    private static ClozeRecord Freq(long sid) => new(sid, "casa", "casa", "NOUN", 4, 17, 4, "casa", ["mesa", "silla", "puerta"], 300, "top-1000");
    private static ClozeRecord Gram(long sid, string morph = "Mood=Ind|Tense=Past|Person=3|Number=Sing", int? order = null) =>
        new(sid, "entrar", "entró", "VERB", 2, 9, 5, "entró", ["entraba", "entra", "entrará"], 1200, "gram-preteritum", null, "preteritum", morph, order);
    private static QualityRecord Q(long sid) => new(sid, 3, null);

    private Task<LoadSummary> Load(ClozeRecord[] clozes) =>
        LoadStep.LoadAsync(_db, new Dictionary<long, PairRecord> { [1] = P(1) }, clozes, new Dictionary<long, QualityRecord> { [1] = Q(1) }, new Dictionary<long, AudioRecord>());

    [Fact]
    public async Task Tag_morph_and_order_are_stored_and_a_sentence_sits_in_a_frequency_and_a_grammar_collection()
    {
        await Load([Freq(1), Gram(1, order: 7)]);
        var all = _db.Clozes.OrderBy(c => c.Collection).ToList();
        Assert.Equal(["gram-preteritum", "top-1000"], all.Select(c => c.Collection).ToArray());
        Assert.Equal(("preteritum", "Mood=Ind|Tense=Past|Person=3|Number=Sing", 7), (all[0].GrammarTag, all[0].Morph, all[0].Rank));
        Assert.Null(all[1].GrammarTag);
        Assert.Equal(1, _db.Sentences.Count());
    }

    [Fact]
    public async Task Load_is_idempotent_and_keeps_cards_and_logs_when_only_the_morph_changes()
    {
        await Load([Gram(1)]);
        var id = _db.Clozes.Single().Id;
        _db.Cards.Add(new Card { UserId = User.LegacyId, ClozeId = id, State = CardState.Review, Stability = 9, Difficulty = 5, Due = DateTime.UtcNow, Reps = 3 });
        _db.ReviewLogs.Add(new ReviewLog { UserId = User.LegacyId, ClozeId = id, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = DateTime.UtcNow });
        await _db.SaveChangesAsync();

        var again = await Load([Gram(1)]);
        Assert.Equal((0, 1, 0), (again.NewClozes, again.UpdatedClozes, again.ResetCards));
        // en rättad Morph (regeln blev bättre) uppdaterar luckan utan att nollställa kortet
        var fixedMorph = await Load([Gram(1, "Mood=Ind|Tense=Past|Person=1|Number=Sing")]);
        Assert.Equal(0, fixedMorph.ResetCards);
        Assert.Equal("Mood=Ind|Tense=Past|Person=1|Number=Sing", _db.Clozes.Single().Morph);
        Assert.Equal(1, _db.Cards.IgnoreQueryFilters().Count());
        Assert.Equal(1, _db.ReviewLogs.IgnoreQueryFilters().Count());
        Assert.Equal(id, _db.Clozes.Single().Id);
        Assert.Equal(1, _db.Clozes.Count());
    }

    [Fact]
    public async Task A_cloze_loaded_without_a_tag_clears_an_old_one()
    {
        await Load([Gram(1)]);
        await Load([Gram(1) with { GrammarTag = null, Morph = null }]);
        var c = _db.Clozes.Single();
        Assert.Null(c.GrammarTag);
        Assert.Null(c.Morph);
    }

    [Fact]
    public async Task Filter_scores_a_sentence_with_several_clozes_once()
    {
        var dir = Directory.CreateTempSubdirectory("hueco-gram-filter");
        try
        {
            var work = new WorkDir(dir.FullName);
            Jsonl.Write(work.Pairs, new[] { P(1) });
            Jsonl.Write(work.Clozes, new[] { Freq(1), Gram(1) });
            await FilterStep.RunAsync(work, new HeuristicScorer(), null, CancellationToken.None);
            Assert.Single(Jsonl.Read<QualityRecord>(work.Quality));
        }
        finally { dir.Delete(true); }
    }
}
