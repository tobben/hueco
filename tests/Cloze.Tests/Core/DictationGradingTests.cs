using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>E14-05: Diktamen. Hela meningen rättas ordvis; betyget gäller målordet.</summary>
public class DictationGradingTests
{
    public sealed record Case(string Name, string Reference, string Target, string? Given, string Verdict, string Matches, string? TargetMatch)
    {
        public override string ToString() => Name;
    }

    /// <summary>Samma fall som webbklientens test läser (<c>tests/shared/dictation-cases.json</c>): servern och klienten måste ge samma utfall.</summary>
    public static IEnumerable<object[]> Cases()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tests", "shared", "dictation-cases.json"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var json = File.ReadAllText(Path.Combine(dir!.FullName, "tests", "shared", "dictation-cases.json"));
        var cases = JsonSerializer.Deserialize<List<Case>>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
        Assert.True(cases.Count >= 30);
        return cases.Select(c => new object[] { c });
    }

    private static string Letters(AnswerChecker.DictationResult r) =>
        string.Concat(r.Matches.Select(m => m switch { AnswerChecker.WordMatch.Exact => 'E', AnswerChecker.WordMatch.Accent => 'A', _ => 'M' }));

    [Theory]
    [MemberData(nameof(Cases))]
    public void Grades_the_whole_sentence_word_by_word(Case c)
    {
        var start = c.Reference.IndexOf(c.Target, StringComparison.Ordinal);
        var r = AnswerChecker.CheckDictation(c.Given, c.Reference, Math.Max(0, start), start < 0 ? 0 : c.Target.Length);
        Assert.Equal(c.Verdict, r.Verdict.ToString().ToLowerInvariant());
        Assert.Equal(c.Matches, Letters(r));
        Assert.Equal(c.TargetMatch, r.Target switch { null => null, AnswerChecker.WordMatch.Exact => "E", AnswerChecker.WordMatch.Accent => "A", _ => "M" });
        // Check() med läget Dictate är samma sak, med hela meningen som referens.
        Assert.Equal(r.Verdict, AnswerChecker.Check(PlayMode.Dictate, c.Given, c.Target, c.Reference));
    }

    [Fact]
    public void The_eighty_percent_limit_is_inclusive_and_counted_against_the_larger_sentence()
    {
        const string tenWords = "uno dos tres cuatro cinco seis siete ocho nueve diez";
        Assert.Equal(Verdict.Almost, AnswerChecker.CheckDictation("uno dos tres cuatro cinco seis siete ocho xx yy", tenWords).Verdict);   // 8 av 10
        Assert.Equal(Verdict.Wrong, AnswerChecker.CheckDictation("uno dos tres cuatro cinco seis siete xx yy zz", tenWords).Verdict);        // 7 av 10
        Assert.Equal(Verdict.Almost, AnswerChecker.CheckDictation(tenWords + " a b", tenWords).Verdict);                                     // 10 av 12 är 83 %
        Assert.Equal(Verdict.Wrong, AnswerChecker.CheckDictation(tenWords + " a b c", tenWords).Verdict);                                    // 10 av 13 är 77 %
    }

    [Fact]
    public void Dictation_does_not_forgive_misspellings_like_the_other_modes_do()
    {
        // Skriv tillåter Levenshtein 1 på ett enskilt ord ("almost"); i Diktamen är ett felstavat ord ett fel ord.
        Assert.Equal(Verdict.Almost, AnswerChecker.Check(PlayMode.Type, "levantarmo", "levantarme"));
        var r = AnswerChecker.CheckDictation("Quiero levantarmo", "Quiero levantarme");
        Assert.Equal(Verdict.Wrong, r.Verdict);   // 1 av 2 ord
    }

    [Fact]
    public void Blank_answers_are_shown_and_punctuation_alone_is_wrong()
    {
        Assert.Equal(Verdict.Shown, AnswerChecker.Check(PlayMode.Dictate, null, "casa", "La casa."));
        Assert.Equal(Verdict.Shown, AnswerChecker.Check(PlayMode.Dictate, "  ", "casa", "La casa."));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Dictate, "¿?", "casa", "La casa."));
    }
}

public class DictationRatingAndScoringTests
{
    private const string Ref = "Mañana tengo que levantarme temprano para el tren.";   // 8 ord

    private static Rating Rate(string? given, long ms, bool hint = false, string target = "levantarme")
    {
        var r = AnswerChecker.CheckDictation(given, Ref, Ref.IndexOf(target, StringComparison.Ordinal), target.Length);
        return RatingDeriver.DeriveDictation(r, ms, hint);
    }

    [Fact]
    public void A_perfect_sentence_is_rated_by_time_scaled_with_the_word_count()
    {
        // 8 ord: easy under 4 000 + 7 × 1 500 = 14 500 ms, hard över 15 000 + 7 × 4 000 = 43 000 ms.
        Assert.Equal(Rating.Easy, Rate(Ref, 14_499));
        Assert.Equal(Rating.Good, Rate(Ref, 14_500));
        Assert.Equal(Rating.Good, Rate(Ref, 43_000));
        Assert.Equal(Rating.Hard, Rate(Ref, 43_001));
        Assert.Equal(Rating.Hard, Rate(Ref, 5_000, hint: true));
    }

    [Fact]
    public void Small_errors_are_hard_and_a_wrong_sentence_or_shown_text_is_again()
    {
        Assert.Equal(Rating.Hard, Rate("Manana tengo que levantarme temprano para el tren", 2_000));   // ett fel ord: almost
        Assert.Equal(Rating.Again, Rate("levantarme", 2_000));                                         // bara målordet: wrong
        Assert.Equal(Rating.Again, Rate(null, 2_000));                                                 // visa text: shown
        Assert.Equal(Rating.Again, Rate("   ", 2_000));
    }

    [Fact]
    public void Missing_accents_on_the_whole_sentence_are_hard()
    {
        const string r = "¿Dónde está la casa?";
        var d = AnswerChecker.CheckDictation("donde esta la casa", r, r.IndexOf("casa", StringComparison.Ordinal), 4);
        Assert.Equal(Verdict.Accent, d.Verdict);
        Assert.Equal(Rating.Hard, RatingDeriver.DeriveDictation(d, 1_000, false));
    }

    [Fact]
    public void A_wrong_sentence_is_again_even_when_the_target_word_was_right()
    {
        var r = AnswerChecker.CheckDictation("levantarme", Ref, Ref.IndexOf("levantarme", StringComparison.Ordinal), "levantarme".Length);
        Assert.Equal(AnswerChecker.WordMatch.Exact, r.Target);
        Assert.Equal(Verdict.Wrong, r.Verdict);
        Assert.Equal(Rating.Again, RatingDeriver.DeriveDictation(r, 1_000, false));
    }

    [Fact]
    public void A_wrong_target_word_never_gives_better_than_hard()
    {
        // Resten av meningen är rätt men målordet är felstavat: almost, och aldrig Good/Easy.
        var almost = AnswerChecker.CheckDictation("Mañana tengo que levantarmo temprano para el tren", Ref, Ref.IndexOf("levantarme", StringComparison.Ordinal), 10);
        Assert.Equal(Verdict.Almost, almost.Verdict);
        Assert.Equal(AnswerChecker.WordMatch.Missed, almost.Target);
        Assert.Equal(Rating.Hard, RatingDeriver.DeriveDictation(almost, 1_000, false));

        // Spärren är en uttalad regel som aldrig lyfter ett betyg och som gäller även om utfallet vore bättre.
        var forced = new AnswerChecker.DictationResult(Verdict.Correct, 8, 8, Enumerable.Repeat(AnswerChecker.WordMatch.Exact, 8).ToList(), AnswerChecker.WordMatch.Missed);
        Assert.Equal(Rating.Hard, RatingDeriver.DeriveDictation(forced, 1_000, false));
    }

    [Fact]
    public void Missing_final_punctuation_is_still_correct()
    {
        // Skiljetecken räknas inte, så "tren" utan punkt är lika rätt som "tren.".
        Assert.Equal(Rating.Easy, Rate("Mañana tengo que levantarme temprano para el tren", 2_000));
    }

    [Theory]
    [InlineData(25, 8)]
    [InlineData(50, 16)]
    [InlineData(100, 32)]
    public void Dictation_scores_like_the_other_typed_modes(int mastery, int expected) =>
        Assert.Equal(expected, Scoring.Points(Verdict.Correct, PlayMode.Dictate, mastery, false, false));

    [Fact]
    public void Accent_scores_but_almost_and_wrong_do_not_and_hint_and_early_halve()
    {
        Assert.Equal(16, Scoring.Points(Verdict.Accent, PlayMode.Dictate, 50, false, false));
        Assert.Equal(0, Scoring.Points(Verdict.Almost, PlayMode.Dictate, 50, false, false));
        Assert.Equal(0, Scoring.Points(Verdict.Wrong, PlayMode.Dictate, 50, false, false));
        Assert.Equal(8, Scoring.Points(Verdict.Correct, PlayMode.Dictate, 50, true, false));
        Assert.Equal(4, Scoring.Points(Verdict.Correct, PlayMode.Dictate, 50, true, true));
    }

    [Fact]
    public void Mode_round_trips_on_the_wire_and_other_modes_are_unchanged()
    {
        Assert.Equal("dictate", PlayMode.Dictate.ToWire());
        Assert.True(PlayModeExtensions.TryParse("DICTATE", out var m));
        Assert.Equal(PlayMode.Dictate, m);
        Assert.Equal(Rating.Hard, RatingDeriver.Derive(Verdict.Correct, PlayMode.Type, 15_001, false, 10));
        Assert.Equal(Rating.Good, RatingDeriver.Derive(Verdict.Correct, PlayMode.Type, 5_000, false, 10));
    }
}
