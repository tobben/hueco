using System.Text;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

public class AnswerCheckerTests
{
    [Theory]
    [InlineData("está", "está", Verdict.Correct)]
    [InlineData("ESTÁ", "está", Verdict.Correct)]
    [InlineData("  está  ", "está", Verdict.Correct)]
    [InlineData("esta", "está", Verdict.Accent)]
    [InlineData("ESTA", "está", Verdict.Accent)]
    [InlineData("estan", "están", Verdict.Accent)]
    [InlineData("hablaste", "hablaste", Verdict.Correct)]
    [InlineData("hablasta", "hablaste", Verdict.Almost)]
    [InlineData("hablast", "hablaste", Verdict.Almost)]
    [InlineData("hablastee", "hablaste", Verdict.Almost)]
    [InlineData("hablastes", "hablaste", Verdict.Almost)]
    [InlineData("hablamos", "hablaste", Verdict.Wrong)]
    [InlineData("casa", "perro", Verdict.Wrong)]
    [InlineData("", "está", Verdict.Shown)]
    [InlineData("   ", "está", Verdict.Shown)]
    [InlineData(null, "está", Verdict.Shown)]
    public void Type_mode_grades_per_spec(string? given, string expected, Verdict want)
    {
        Assert.Equal(want, AnswerChecker.Check(PlayMode.Type, given, expected));
        Assert.Equal(want, AnswerChecker.Check(PlayMode.Listen, given, expected));
    }

    [Fact]
    public void Missing_tilde_on_n_is_a_different_word_not_a_missing_accent()
    {
        // año (år) vs ano (anus): ska inte räknas som en ursäktlig saknad accent.
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Type, "ano", "año"));
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Type, "AÑO", "año"));
    }

    [Fact]
    public void Decomposed_input_matches_precomposed_expected_after_nfc()
    {
        var decomposed = "está".Normalize(NormalizationForm.FormD);
        Assert.NotEqual("está", decomposed);
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Type, decomposed, "está"));
    }

    [Fact]
    public void Short_words_are_never_almost()
    {
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Type, "el", "en"));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Type, "va", "ve"));
    }

    [Fact]
    public void Choice_mode_is_strict()
    {
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Choice, "levantarme", "levantarme"));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Choice, "levantarse", "levantarme"));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Choice, "esta", "está"));
        Assert.Equal(Verdict.Shown, AnswerChecker.Check(PlayMode.Choice, null, "está"));
    }

    [Theory]
    [InlineData("kitten", "sitting", 3)]
    [InlineData("", "abc", 3)]
    [InlineData("abc", "", 3)]
    [InlineData("abc", "abc", 0)]
    [InlineData("flaw", "lawn", 2)]
    public void Levenshtein_matches_known_values(string a, string b, int d)
    {
        Assert.Equal(d, AnswerChecker.Levenshtein(a, b));
        Assert.Equal(d, AnswerChecker.Levenshtein(b, a));
    }
}

public class RatingDeriverTests
{
    [Theory]
    [InlineData(Verdict.Wrong, PlayMode.Type, 1000, false, Rating.Again)]
    [InlineData(Verdict.Shown, PlayMode.Type, 1000, false, Rating.Again)]
    [InlineData(Verdict.Wrong, PlayMode.Choice, 1000, false, Rating.Again)]
    [InlineData(Verdict.Accent, PlayMode.Type, 1000, false, Rating.Hard)]
    [InlineData(Verdict.Almost, PlayMode.Type, 1000, false, Rating.Hard)]
    [InlineData(Verdict.Correct, PlayMode.Type, 1000, true, Rating.Hard)]      // ledtråd
    [InlineData(Verdict.Correct, PlayMode.Type, 15_001, false, Rating.Hard)]   // över 15 s
    [InlineData(Verdict.Correct, PlayMode.Type, 15_000, false, Rating.Good)]
    [InlineData(Verdict.Correct, PlayMode.Type, 3_999, false, Rating.Easy)]
    [InlineData(Verdict.Correct, PlayMode.Listen, 3_999, false, Rating.Easy)]
    [InlineData(Verdict.Correct, PlayMode.Type, 4_000, false, Rating.Good)]
    [InlineData(Verdict.Correct, PlayMode.Choice, 500, false, Rating.Good)]    // flerval ger aldrig Easy
    [InlineData(Verdict.Correct, PlayMode.Choice, 9_000, false, Rating.Good)]
    public void Derives_rating_per_spec(Verdict v, PlayMode m, long ms, bool hint, Rating want)
    {
        Assert.Equal(want, RatingDeriver.Derive(v, m, ms, hint));
    }
}
