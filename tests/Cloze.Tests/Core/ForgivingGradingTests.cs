using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>
/// Förlåtande rättning (E15): stavfel som Damerau-Levenshtein med tolerans efter längd, ett annat riktigt ord är inte ett stavfel,
/// accentläge och betydelsepar, och godtagbara alternativ. De delade fallen i tests/shared/grading-cases.json läses också av klienten och mocken.
/// </summary>
public class ForgivingGradingTests
{
    public sealed class Case
    {
        public string Name { get; set; } = "";
        public string Mode { get; set; } = "type";
        public string? Given { get; set; }
        public string Expected { get; set; } = "";
        public string? Reference { get; set; }
        public string Accents { get; set; } = "forgiving";
        public List<string> Known { get; set; } = [];
        public List<string> Alternatives { get; set; } = [];
        public bool AccentsMatter { get; set; }
        public long ElapsedMs { get; set; }
        public bool Hint { get; set; }
        public string Verdict { get; set; } = "";
        public bool Lenient { get; set; }
        public bool MeaningChanged { get; set; }
        public string? Alternative { get; set; }
        public string Rating { get; set; } = "";
        public override string ToString() => Name;
    }

    public static IEnumerable<object[]> Cases()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tests", "shared", "grading-cases.json"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var json = File.ReadAllText(Path.Combine(dir!.FullName, "tests", "shared", "grading-cases.json"));
        var cases = JsonSerializer.Deserialize<List<Case>>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
        Assert.True(cases.Count >= 60);
        return cases.Select(c => new object[] { c });
    }

    private static string Wire(Verdict v) => v.ToString().ToLowerInvariant();

    [Theory]
    [MemberData(nameof(Cases))]
    public void Shared_cases_give_the_same_verdict_and_rating_as_the_client(Case c)
    {
        Assert.True(PlayModeExtensions.TryParse(c.Mode, out var mode));
        Assert.True(AccentModeExtensions.TryParse(c.Accents, out var accents));
        var context = new GradingContext(accents, new SetWordList(c.Known), mode == PlayMode.Choice ? [] : c.Alternatives, c.AccentsMatter);

        Grading g;
        Rating rating;
        if (mode == PlayMode.Dictate)
        {
            var (r, grading) = AnswerChecker.GradeDictation(c.Given, c.Reference!, context);
            g = grading;
            rating = RatingDeriver.DeriveDictation(r, c.ElapsedMs, c.Hint, grading.Lenient);
        }
        else
        {
            g = AnswerChecker.Grade(mode, c.Given, c.Expected, c.Reference, context);
            rating = RatingDeriver.Derive(g, mode, c.ElapsedMs, c.Hint, Math.Max(1, AnswerChecker.Words(c.Given).Count));
        }

        Assert.Equal(c.Verdict, Wire(g.Verdict));
        Assert.Equal(c.Rating, rating.ToString().ToLowerInvariant());
        if (c.Verdict == "accent")
        {
            Assert.Equal(c.Lenient, g.Lenient);
            Assert.Equal(c.MeaningChanged, g.MeaningChanged);
        }
        if (c.Verdict == "alternative") Assert.Equal(c.Alternative, g.Alternative);
    }

    [Theory]
    [InlineData("kitten", "sitting", 3)]
    [InlineData("", "abc", 3)]
    [InlineData("abc", "abc", 0)]
    [InlineData("flaw", "lawn", 2)]
    [InlineData("recieve", "receive", 1)]   // ren Levenshtein ger 2
    [InlineData("hbalar", "hablar", 1)]
    [InlineData("ca", "abc", 3)]            // optimal string alignment: ingen delsträng redigeras två gånger
    public void Damerau_Levenshtein_counts_a_swapped_neighbour_as_one(string a, string b, int d)
    {
        Assert.Equal(d, AnswerChecker.DamerauLevenshtein(a, b));
        Assert.Equal(d, AnswerChecker.DamerauLevenshtein(b, a));
    }

    [Theory]
    [InlineData(1, 0)]
    [InlineData(3, 0)]
    [InlineData(4, 1)]
    [InlineData(7, 1)]
    [InlineData(8, 2)]
    [InlineData(15, 2)]
    public void Typo_tolerance_scales_with_the_word_length_at_the_boundaries(int length, int max) =>
        Assert.Equal(max, AnswerChecker.MaxTypos(length));

    [Fact]
    public void A_typo_that_is_itself_a_known_word_is_another_word_not_a_typo()
    {
        var known = new GradingContext(Words: new SetWordList(["pero", "casa", "caza"]));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Grade(PlayMode.Type, "pero", "perro", null, known).Verdict);
        Assert.Equal(Verdict.Wrong, AnswerChecker.Grade(PlayMode.Type, "caza", "casa", null, known).Verdict);
        // Samma svar utan ordlista går inte att skilja från ett tryckfel: den säkra riktningen (aldrig strängare än förut).
        Assert.Equal(Verdict.Almost, AnswerChecker.Grade(PlayMode.Type, "pero", "perro").Verdict);
        // Ett okänt nära ord är ett stavfel även med en ordlista.
        Assert.Equal(Verdict.Almost, AnswerChecker.Grade(PlayMode.Type, "perrp", "perro", null, known).Verdict);
    }

    [Fact]
    public void Another_word_that_is_known_is_wrong_in_Translate_too()
    {
        var known = new GradingContext(Words: new SetWordList(["pero"]));
        Assert.Equal(Verdict.Wrong, AnswerChecker.GradeTranslation("Yo tengo un pero aquí", "perro", "Tengo un perro en casa.", known).Verdict);
        Assert.Equal(Verdict.Almost, AnswerChecker.GradeTranslation("Yo tengo un perr aquí", "perro", "Tengo un perro en casa.", known).Verdict);
    }

    [Fact]
    public void A_typo_gives_Hard_never_Again_and_so_no_lapse()
    {
        var g = AnswerChecker.Grade(PlayMode.Type, "hablr", "hablar");
        Assert.Equal(Verdict.Almost, g.Verdict);
        foreach (var ms in new long[] { 100, 6_000, 60_000 })
            foreach (var hint in new[] { false, true })
                Assert.Equal(Rating.Hard, RatingDeriver.Derive(g, PlayMode.Type, ms, hint));
        // Poängen följer det som redan gällde: ett stavfel ger ingen poäng.
        Assert.Equal(0, Scoring.Points(Verdict.Almost, PlayMode.Type, 100, false, false));
    }

    [Theory]
    [InlineData("esta", "está")]
    [InlineData("si", "sí")]
    [InlineData("el", "él")]
    [InlineData("tu", "tú")]
    [InlineData("mas", "más")]
    [InlineData("solo", "sólo")]
    [InlineData("se", "sé")]
    [InlineData("de", "dé")]
    [InlineData("te", "té")]
    [InlineData("mi", "mí")]
    [InlineData("aun", "aún")]
    [InlineData("sí", "si")]
    public void Meaning_pairs_are_never_forgiven_in_either_mode(string given, string expected)
    {
        foreach (var accents in new[] { AccentMode.Forgiving, AccentMode.Strict })
        {
            var g = AnswerChecker.Grade(PlayMode.Type, given, expected, null, new GradingContext(accents));
            Assert.Equal(Verdict.Accent, g.Verdict);
            Assert.True(g.MeaningChanged);
            Assert.False(g.Lenient);
            Assert.Equal(Rating.Hard, RatingDeriver.Derive(g, PlayMode.Type, 1_000, false));
        }
    }

    [Fact]
    public void Missing_accent_is_forgiven_in_forgiving_mode_and_hard_in_strict_mode()
    {
        var forgiving = AnswerChecker.Grade(PlayMode.Type, "cancion", "canción", null, new GradingContext(AccentMode.Forgiving));
        Assert.Equal(new Grading(Verdict.Accent, Lenient: true), forgiving);
        Assert.Equal(Rating.Good, RatingDeriver.Derive(forgiving, PlayMode.Type, 500, false));       // aldrig Easy
        Assert.Equal(Rating.Hard, RatingDeriver.Derive(forgiving, PlayMode.Type, 500, true));        // ledtråd väger fortfarande
        Assert.Equal(8, Scoring.Points(Verdict.Accent, PlayMode.Type, 25, false, false));             // full poäng

        var strict = AnswerChecker.Grade(PlayMode.Type, "cancion", "canción", null, new GradingContext(AccentMode.Strict));
        Assert.Equal(new Grading(Verdict.Accent), strict);
        Assert.Equal(Rating.Hard, RatingDeriver.Derive(strict, PlayMode.Type, 500, false));
        // Det gamla anropet utan Grading är strikt, som före E15 (Demo-simuleringen och äldre tester).
        Assert.Equal(Rating.Hard, RatingDeriver.Derive(Verdict.Accent, PlayMode.Type, 500, false));
    }

    [Fact]
    public void An_accepted_alternative_is_Good_with_full_points_never_Easy_and_never_in_Choice()
    {
        var ctx = new GradingContext(Alternatives: ["necesito"]);
        var g = AnswerChecker.Grade(PlayMode.Type, "Necesito", "tengo", null, ctx);
        Assert.Equal(Verdict.Alternative, g.Verdict);
        Assert.Equal("necesito", g.Alternative);
        Assert.Equal(Rating.Good, RatingDeriver.Derive(g, PlayMode.Type, 300, false));
        Assert.Equal(Rating.Hard, RatingDeriver.Derive(g, PlayMode.Type, 300, true));
        Assert.Equal(8, Scoring.Points(Verdict.Alternative, PlayMode.Type, 25, false, false));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Grade(PlayMode.Choice, "necesito", "tengo", null, ctx).Verdict);
        Assert.Equal(Verdict.Wrong, AnswerChecker.Grade(PlayMode.Type, "quiero", "tengo", null, ctx).Verdict);
    }

    [Fact]
    public void Dictation_ignores_typo_tolerance_and_alternatives_but_follows_the_accent_mode()
    {
        var ctx = new GradingContext(Alternatives: ["melodía"]);
        // Ett ord med stavfel eller ett annat ord räknas som saknat: diktamen tränar stavning och hörförståelse.
        Assert.Equal(Verdict.Almost, AnswerChecker.GradeDictation("me gusta la melodía de hoy", "Me gusta la canción de hoy.", ctx).Grading.Verdict);
        var accent = AnswerChecker.GradeDictation("me gusta la cancion de hoy", "Me gusta la canción de hoy.", ctx);
        Assert.True(accent.Grading.Lenient);
        Assert.False(AnswerChecker.GradeDictation("me gusta la cancion de hoy", "Me gusta la canción de hoy.", new GradingContext(AccentMode.Strict)).Grading.Lenient);
        var meaning = AnswerChecker.GradeDictation("esta en la casa", "Está en la casa.", ctx);
        Assert.True(meaning.Result.AccentChangesMeaning);
        Assert.False(meaning.Grading.Lenient);
    }

    [Fact]
    public void Rating_table_is_complete()
    {
        // verdict × läge × tid × ledtråd, exakt som tabellen i docs/API.md.
        var fast = 1_000L; var normal = 8_000L; var slow = 20_000L;
        Rating R(Grading g, PlayMode m, long ms, bool hint) => RatingDeriver.Derive(g, m, ms, hint);
        foreach (var mode in new[] { PlayMode.Choice, PlayMode.Type, PlayMode.Listen })
        {
            Assert.Equal(Rating.Again, R(Verdict.Wrong, mode, fast, false));
            Assert.Equal(Rating.Again, R(Verdict.Shown, mode, fast, false));
            Assert.Equal(Rating.Hard, R(Verdict.Almost, mode, fast, false));
            Assert.Equal(Rating.Hard, R(new Grading(Verdict.Accent), mode, fast, false));
            Assert.Equal(Rating.Hard, R(new Grading(Verdict.Accent, MeaningChanged: true), mode, normal, false));
            Assert.Equal(Rating.Good, R(new Grading(Verdict.Accent, Lenient: true), mode, fast, false));
            Assert.Equal(Rating.Good, R(new Grading(Verdict.Accent, Lenient: true), mode, normal, false));
            Assert.Equal(Rating.Hard, R(new Grading(Verdict.Accent, Lenient: true), mode, slow, false));
            Assert.Equal(Rating.Good, R(Verdict.Alternative, mode, fast, false));
            Assert.Equal(Rating.Hard, R(Verdict.Alternative, mode, slow, false));
            Assert.Equal(Rating.Hard, R(Verdict.Correct, mode, normal, true));
            Assert.Equal(Rating.Hard, R(Verdict.Correct, mode, slow, false));
            Assert.Equal(mode == PlayMode.Choice ? Rating.Good : Rating.Easy, R(Verdict.Correct, mode, fast, false));
            Assert.Equal(Rating.Good, R(Verdict.Correct, mode, normal, false));
        }
    }
}
