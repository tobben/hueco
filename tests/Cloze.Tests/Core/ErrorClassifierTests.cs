using System.Text.Json;
using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>
/// Felklasserna (ADR 0015): klassificeringen är en ren funktion ovanpå rättningen. Testerna rättar först (som servern) och klassificerar sedan, så att
/// de också visar att klassen följer verdict, och att verdict aldrig beror på klassificeringen.
/// </summary>
public class ErrorClassifierTests
{
    private const string Past3Sing = "Mood=Ind|Tense=Past|Person=3|Number=Sing";
    private const string Pres3Sing = "Mood=Ind|Tense=Pres|Person=3|Number=Sing";
    private const string Pres1Sing = "Mood=Ind|Tense=Pres|Person=1|Number=Sing";

    /// <summary>Rättar och klassificerar. <paramref name="known"/> är ordlistan, <paramref name="facts"/> det servern annars slår upp.</summary>
    private static string? Kind(string? given, string expected, PlayMode mode = PlayMode.Type, string[]? known = null, ErrorFacts? facts = null, AccentMode accents = AccentMode.Forgiving, bool accentsMatter = false)
    {
        var words = new SetWordList(known ?? []);
        var g = AnswerChecker.Grade(mode, given, expected, null, new GradingContext(accents, words, null, accentsMatter));
        facts ??= new ErrorFacts();
        facts = facts with { GivenIsKnownWord = facts.GivenIsKnownWord || (given is not null && words.Contains(given)) };
        return ErrorClassifier.Classify(mode, g.Verdict, given, expected, facts);
    }

    [Theory]
    [InlineData("esta", "está")]              // betydelsepar: ändå accent
    [InlineData("cancion", "canción")]
    [InlineData("hablo", "habló")]            // saknad accent på verb: accent (formen är rätt skriven i övrigt)
    [InlineData("tu", "tú")]
    [InlineData("mas", "más")]                // tre bokstäver: inget stavfel tillåts, men accent går före
    [InlineData("ESTÁ", "esta")]              // fel accent åt andra hållet, versaler
    [InlineData("camion", "camión")]
    public void Missing_or_wrong_accent_is_accent(string given, string expected) =>
        Assert.Equal(ErrorKinds.Accent, Kind(given, expected));

    [Fact]
    public void Accent_is_an_error_class_even_when_the_accent_is_forgiven_or_strict()
    {
        Assert.Equal(ErrorKinds.Accent, Kind("cancion", "canción", accents: AccentMode.Forgiving));
        Assert.Equal(ErrorKinds.Accent, Kind("cancion", "canción", accents: AccentMode.Strict));
        Assert.Equal(ErrorKinds.Accent, Kind("entro", "entró", accentsMatter: true));   // grammatiklucka: aldrig förlåten
    }

    [Theory]
    [InlineData("pperro", "perro")]           // en tangent för mycket
    [InlineData("peroo", "perro")]
    [InlineData("hbalar", "hablar")]          // ombytta grannbokstäver
    [InlineData("recieve", "receive")]
    [InlineData("conosco", "conozco")]        // ett tecken fel i ett långt ord
    [InlineData("pelicla", "película")]       // saknad bokstav OCH saknad accent: ett stavfel (accenten ryms i toleransen)
    public void Near_misses_are_typo(string given, string expected) =>
        Assert.Equal(ErrorKinds.Typo, Kind(given, expected, known: ["pero"]));

    [Fact]
    public void Missing_tilde_on_n_is_a_typo_not_an_accent()
    {
        // ñ är en egen bokstav: nino för niño är ett stavfel (1 steg), inte en förlåten accent.
        Assert.Equal(ErrorKinds.Typo, Kind("nino", "niño"));
    }

    [Fact]
    public void A_three_letter_word_one_letter_away_is_wrong_or_other_word_never_typo()
    {
        Assert.Equal(ErrorKinds.Wrong, Kind("ano", "año"));                          // 3 bokstäver: ingen tolerans, och "ano" är okänt här
        Assert.Equal(ErrorKinds.OtherWord, Kind("ano", "año", known: ["ano"]));      // ano är ett riktigt ord (ändtarm): ett annat ord
        Assert.Equal(ErrorKinds.Wrong, Kind("cas", "las"));
    }

    [Fact]
    public void A_real_word_one_edit_away_is_another_word_not_a_typo()
    {
        Assert.Equal(ErrorKinds.OtherWord, Kind("pero", "perro", known: ["pero", "perra"]));
        Assert.Equal(ErrorKinds.OtherWord, Kind("perra", "perro", known: ["perra"]));
        Assert.Equal(ErrorKinds.Typo, Kind("pero", "perro"));                        // utan ordlista kan det inte skiljas: den säkra riktningen
    }

    [Fact]
    public void Another_form_of_the_same_word_is_inflection_when_no_tense_or_person_differs()
    {
        var facts = new ErrorFacts("perro", null, null, false, [new GivenForm("perro", null)]);
        Assert.Equal(ErrorKinds.Inflection, Kind("perros", "perro", known: ["perros"], facts: facts));
        // Samma lemma och samma böjning men en annan stavning/form: också böjning (ingen skillnad att peka ut).
        var same = new ErrorFacts("hablar", Past3Sing, null, false, [new GivenForm("hablar", Past3Sing)]);
        Assert.Equal(ErrorKinds.Inflection, Kind("habló2", "habló", facts: same, known: ["habló2"]));
    }

    [Theory]
    [InlineData("Mood=Ind|Tense=Imp|Person=1/3|Number=Sing", ErrorKinds.Tense)]    // hablaba i stället för habló
    [InlineData("Mood=Sub|Tense=Pres|Person=3|Number=Sing", ErrorKinds.Tense)]     // hable
    [InlineData("Mood=Ind|Tense=Fut|Person=3|Number=Sing", ErrorKinds.Tense)]      // hablará
    [InlineData("Mood=Cnd|Person=3|Number=Sing", ErrorKinds.Tense)]                // hablaría
    [InlineData("VerbForm=Part", ErrorKinds.Tense)]                                // hablado
    [InlineData("VerbForm=Ger", ErrorKinds.Tense)]                                 // hablando
    [InlineData("Mood=Ind|Tense=Past|Person=3|Number=Plur", ErrorKinds.Person)]    // hablaron: samma tempus, annat tal
    [InlineData("Mood=Ind|Tense=Past|Person=2|Number=Sing", ErrorKinds.Person)]    // hablaste
    [InlineData("Mood=Ind|Tense=Past|Person=1|Number=Plur", ErrorKinds.Person)]    // hablamos
    public void Same_verb_in_another_form_is_tense_or_person(string givenMorph, string expectedKind)
    {
        var facts = new ErrorFacts("hablar", Past3Sing, "preteritum", false, [new GivenForm("hablar", givenMorph)]);
        Assert.Equal(expectedKind, Kind("hablax", "habló", facts: facts, known: ["hablax"]));
    }

    [Fact]
    public void A_form_with_the_same_ending_for_two_persons_counts_as_equal_where_the_sets_overlap()
    {
        // Imperfekt hablaba (1/3): hablaba för habló är tempus, men 1/3 mot 3 är samma person.
        Assert.Null(ErrorClassifier.CompareMorph("Mood=Ind|Tense=Imp|Person=1/3|Number=Sing", "Mood=Ind|Tense=Imp|Person=3|Number=Sing"));
        Assert.Equal(ErrorKinds.Person, ErrorClassifier.CompareMorph("Mood=Ind|Tense=Imp|Person=1/3|Number=Sing", "Mood=Ind|Tense=Imp|Person=2|Number=Sing"));
    }

    [Theory]
    [InlineData(null, Past3Sing)]
    [InlineData(Past3Sing, null)]
    [InlineData("", "")]
    public void Missing_morphology_gives_no_tense_or_person_verdict(string? expected, string? given) =>
        Assert.Null(ErrorClassifier.CompareMorph(expected, given));

    [Fact]
    public void Tense_is_judged_before_person()
    {
        Assert.Equal(ErrorKinds.Tense, ErrorClassifier.CompareMorph(Pres3Sing, "Mood=Ind|Tense=Past|Person=1|Number=Plur"));
        Assert.Equal(ErrorKinds.Person, ErrorClassifier.CompareMorph(Pres3Sing, Pres1Sing));
        Assert.Null(ErrorClassifier.CompareMorph(Pres3Sing, Pres3Sing));
    }

    [Fact]
    public void Ser_for_estar_is_its_own_class_but_the_same_verb_in_another_tense_is_still_tense()
    {
        var other = new ErrorFacts("ser", Pres3Sing, "ser-estar", false, [new GivenForm("estar", Pres3Sing)]);
        Assert.Equal(ErrorKinds.SerEstar, Kind("está", "es", facts: other, known: ["está"]));
        var past = new ErrorFacts("ser", Pres3Sing, "ser-estar", false, [new GivenForm("ser", "Mood=Ind|Tense=Imp|Person=3|Number=Sing")]);
        Assert.Equal(ErrorKinds.Tense, Kind("era", "es", facts: past, known: ["era"]));
        // En form som både är ser och estar-lemma i tabellen (fue: ser/ir) räknas som samma verb om lemmat finns bland dem.
        var both = new ErrorFacts("ser", Pres3Sing, "ser-estar", false, [new GivenForm("ir", null), new GivenForm("ser", "Mood=Ind|Tense=Past|Person=3|Number=Sing")]);
        Assert.Equal(ErrorKinds.Tense, Kind("fue", "es", facts: both, known: ["fue"]));
    }

    [Fact]
    public void Ser_estar_class_is_only_used_in_the_ser_estar_track()
    {
        var facts = new ErrorFacts("comer", null, null, false, [new GivenForm("estar", null)]);
        Assert.Equal(ErrorKinds.OtherWord, Kind("está", "come", facts: facts, known: ["está"]));
    }

    [Theory]
    [InlineData("por", "para", "por-para")]
    [InlineData("Por", "para", "por-para")]
    [InlineData("para", "por", "por-para")]
    [InlineData("  PARA ", "por", "por-para")]
    public void Por_for_para_and_back_is_its_own_class_in_the_track(string given, string expected, string kind) =>
        Assert.Equal(kind, Kind(given, expected, facts: new ErrorFacts("por", null, "por-para", false), known: ["por", "para"]));

    [Fact]
    public void Por_and_para_outside_the_track_are_just_another_word_and_other_prepositions_are_other_words()
    {
        Assert.Equal(ErrorKinds.OtherWord, Kind("para", "por", known: ["por", "para"]));
        Assert.Equal(ErrorKinds.OtherWord, Kind("de", "por", facts: new ErrorFacts("por", null, "por-para"), known: ["de"]));
    }

    [Theory]
    [InlineData("xqzt", "perro")]
    [InlineData("hund", "perro")]             // svenska
    [InlineData("katten", "gato")]
    [InlineData("där", "allí")]
    [InlineData("12345", "perro")]
    [InlineData("a b c", "perro")]
    public void Something_that_is_no_word_at_all_is_wrong(string given, string expected) =>
        Assert.Equal(ErrorKinds.Wrong, Kind(given, expected));

    [Fact]
    public void Wrong_answers_that_are_known_words_are_another_word()
    {
        Assert.Equal(ErrorKinds.OtherWord, Kind("gato", "perro", known: ["gato"]));
        Assert.Equal(ErrorKinds.OtherWord, Kind("GATO", "perro", known: ["gato"]));
        Assert.Equal(ErrorKinds.OtherWord, Kind("estaba", "está", known: ["estaba"]));   // utan uppslag av lemma: bara ett annat riktigt ord
    }

    [Fact]
    public void A_choice_error_is_never_typo_or_accent_and_uses_the_given_facts()
    {
        // Flerval släpper bara igenom exakt träff, så ett felval är wrong; alternativen är riktiga ord (GivenIsKnownWord sätts av servern).
        var facts = new ErrorFacts("hablar", Past3Sing, null, true, []);
        Assert.Equal(ErrorKinds.OtherWord, Kind("hablaba", "habló", PlayMode.Choice, facts: facts));
        var forms = facts with { GivenForms = [new GivenForm("hablar", "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing")] };
        Assert.Equal(ErrorKinds.Tense, Kind("hablaba", "habló", PlayMode.Choice, facts: forms));
        // Flerval: accent/almost kan inte uppstå (ett nära svar är fel).
        Assert.Equal(ErrorKinds.OtherWord, Kind("cancion", "canción", PlayMode.Choice, facts: new ErrorFacts(null, null, null, true)));
    }

    [Fact]
    public void Listen_mode_is_classified_like_type()
    {
        Assert.Equal(ErrorKinds.Accent, Kind("cancion", "canción", PlayMode.Listen));
        Assert.Equal(ErrorKinds.Typo, Kind("pperro", "perro", PlayMode.Listen));
    }

    [Theory]
    [InlineData("perro", "perro")]            // rätt
    [InlineData("PERRO ", "perro")]           // rätt med versaler och blanksteg
    [InlineData("está", "está")]        // NFD-svar = rätt
    [InlineData("", "perro")]                 // tomt = visa svaret
    [InlineData("   ", "perro")]
    [InlineData(null, "perro")]
    public void Correct_and_shown_answers_have_no_class(string? given, string expected) =>
        Assert.Null(Kind(given, expected));

    [Fact]
    public void An_accepted_alternative_is_not_an_error()
    {
        var g = AnswerChecker.Grade(PlayMode.Type, "necesito", "tengo", null, new GradingContext(AccentMode.Forgiving, null, ["necesito"]));
        Assert.Equal(Verdict.Alternative, g.Verdict);
        Assert.Null(ErrorClassifier.Classify(PlayMode.Type, g.Verdict, "necesito", "tengo"));
    }

    [Theory]
    [InlineData(PlayMode.Translate)]
    [InlineData(PlayMode.Dictate)]
    public void Whole_sentence_modes_are_not_classified(PlayMode mode)
    {
        foreach (var v in Enum.GetValues<Verdict>())
            Assert.Null(ErrorClassifier.Classify(mode, v, "una frase", "otra frase"));
    }

    [Fact]
    public void The_classifier_has_no_say_in_grading_and_is_deterministic()
    {
        // Samma indata ger samma klass varje gång, och rättningens utfall är detsamma med eller utan klassificering (den körs efter och läser bara).
        var words = new SetWordList(["pero"]);
        var ctx = new GradingContext(AccentMode.Forgiving, words);
        var before = AnswerChecker.Grade(PlayMode.Type, "pero", "perro", null, ctx);
        var k1 = ErrorClassifier.Classify(PlayMode.Type, before.Verdict, "pero", "perro", new ErrorFacts(GivenIsKnownWord: true));
        var k2 = ErrorClassifier.Classify(PlayMode.Type, before.Verdict, "pero", "perro", new ErrorFacts(GivenIsKnownWord: true));
        var after = AnswerChecker.Grade(PlayMode.Type, "pero", "perro", null, ctx);
        Assert.Equal(k1, k2);
        Assert.Equal(before, after);
        Assert.Equal(Verdict.Wrong, before.Verdict);
    }

    public sealed class SharedForm { public string Lemma { get; set; } = ""; public string? Morph { get; set; } }

    /// <summary>Ett delat fall (tests/shared/error-cases.json): samma fall körs mot mockens klassificerare (web/src/mock-errors.test.ts).</summary>
    public sealed class SharedCase
    {
        public string Name { get; set; } = "";
        public string Mode { get; set; } = "type";
        public string? Given { get; set; }
        public string Expected { get; set; } = "";
        public string Accents { get; set; } = "forgiving";
        public List<string> Known { get; set; } = [];
        public List<string> Alternatives { get; set; } = [];
        public bool AccentsMatter { get; set; }
        public string? Lemma { get; set; }
        public string? Morph { get; set; }
        public string? GrammarTag { get; set; }
        public List<SharedForm> Forms { get; set; } = [];
        public string? Kind { get; set; }
        public override string ToString() => Name;
    }

    public static IEnumerable<object[]> SharedCases()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tests", "shared", "error-cases.json"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var json = File.ReadAllText(Path.Combine(dir!.FullName, "tests", "shared", "error-cases.json"));
        var cases = JsonSerializer.Deserialize<List<SharedCase>>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
        Assert.True(cases.Count >= 40);
        return cases.Select(c => new object[] { c });
    }

    [Theory]
    [MemberData(nameof(SharedCases))]
    public void Shared_cases_give_the_same_class_as_the_mock(SharedCase c)
    {
        Assert.True(PlayModeExtensions.TryParse(c.Mode, out var mode));
        Assert.True(AccentModeExtensions.TryParse(c.Accents, out var accents));
        var words = new SetWordList(c.Known);
        var g = AnswerChecker.Grade(mode, c.Given, c.Expected, c.Expected, new GradingContext(accents, words, mode == PlayMode.Choice ? [] : c.Alternatives, c.AccentsMatter));
        var facts = new ErrorFacts(c.Lemma, c.Morph, c.GrammarTag, mode == PlayMode.Choice || (c.Given is not null && words.Contains(c.Given)), c.Forms.Select(f => new GivenForm(f.Lemma, f.Morph)).ToList());
        Assert.Equal(c.Kind, ErrorClassifier.Classify(mode, g.Verdict, c.Given, c.Expected, facts));
    }

    [Fact]
    public void Every_class_has_a_name_and_a_description_and_the_slugs_are_unique_and_short()
    {
        Assert.Equal(ErrorKinds.All.Count, ErrorKinds.All.Select(k => k.Kind).Distinct().Count());
        foreach (var (kind, name, description) in ErrorKinds.All)
        {
            Assert.True(kind.Length <= 16, kind);   // kolumnens längd
            Assert.False(string.IsNullOrWhiteSpace(name));
            Assert.EndsWith(".", description);
            Assert.True(ErrorKinds.IsValid(kind));
        }
        Assert.False(ErrorKinds.IsValid("nonsense"));
        Assert.False(ErrorKinds.IsValid(null));
        Assert.False(ErrorKinds.IsValid("ACCENT"));
    }
}
