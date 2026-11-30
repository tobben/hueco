using System.Text;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>E14-06: Översätt. Betyget gäller bara målordet i användarens egen mening.</summary>
public class TranslateGradingTests
{
    [Theory]
    [InlineData("Mañana tengo que levantarme temprano.", "levantarme", Verdict.Correct)]
    [InlineData("MAÑANA TENGO QUE LEVANTARME TEMPRANO", "levantarme", Verdict.Correct)]       // skiftläge
    [InlineData("¿Dónde está la casa?", "casa", Verdict.Correct)]                              // ¿ och ?
    [InlineData("¡Qué casa!", "casa", Verdict.Correct)]                                        // ¡ och !
    [InlineData("Casa, hogar, techo", "casa", Verdict.Correct)]                                // komma direkt efter
    [InlineData("hola,casa", "casa", Verdict.Correct)]                                         // utan mellanslag efter komma
    [InlineData("Dime — casa — ahora", "casa", Verdict.Correct)]                               // tankstreck som eget tecken
    [InlineData("  Yo   vivo   en   mi   casa  ", "casa", Verdict.Correct)]                    // extra mellanrum
    [InlineData("casa casa casa", "casa", Verdict.Correct)]                                    // upprepat ord
    [InlineData("¿Cómo estás tú?", "estás", Verdict.Correct)]
    [InlineData("¿Como estas tu?", "estás", Verdict.Accent)]                                   // saknad accent
    [InlineData("Cuando esta en casa", "está", Verdict.Accent)]
    [InlineData("Quiero hablasta mañana", "hablaste", Verdict.Almost)]                         // felstavat, avstånd 1
    [InlineData("Las casas son grandes", "casa", Verdict.Almost)]                              // "casas" är inte "casa": aldrig Correct
    [InlineData("Me gusta la casaca", "casa", Verdict.Wrong)]                                  // målordet som del av ett längre ord
    [InlineData("Vivo en un piso", "casa", Verdict.Wrong)]
    [InlineData("El perro es bonito", "en", Verdict.Wrong)]                                    // korta ord får inga felstavningar
    [InlineData("Tengo un año", "año", Verdict.Correct)]
    [InlineData("Tengo un ano", "año", Verdict.Wrong)]                                         // ñ är inte en accent
    [InlineData("", "casa", Verdict.Shown)]
    [InlineData("   ", "casa", Verdict.Shown)]
    [InlineData(null, "casa", Verdict.Shown)]
    [InlineData("¿¡?!...,;:-", "casa", Verdict.Wrong)]                                         // bara skiljetecken
    public void Translate_grades_the_target_word_inside_the_sentence(string? given, string expected, Verdict want)
    {
        Assert.Equal(want, AnswerChecker.Check(PlayMode.Translate, given, expected));
    }

    [Fact]
    public void Casa_inside_casas_is_never_a_hit()
    {
        var v = AnswerChecker.Check(PlayMode.Translate, "Las casas son grandes", "casa");
        Assert.NotEqual(Verdict.Correct, v);
        Assert.NotEqual(Verdict.Accent, v);
        Assert.Equal(0, Scoring.Points(v, PlayMode.Translate, 50, false, false));
    }

    [Fact]
    public void The_rest_of_the_sentence_never_changes_the_verdict()
    {
        foreach (var sentence in new[] { "levantarme", "Me voy a levantarme, tío.", "Mañana tengo que levantarme temprano para el tren.", "Tomorrow I levantarme early" })
            Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Translate, sentence, "levantarme"));
        // En helt rätt mening utan målordet är fel, hur bra den än är.
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Translate, "Mañana debo despertarme temprano para el tren.", "levantarme"));
    }

    [Fact]
    public void Decomposed_input_is_normalized()
    {
        var decomposed = "¿Dónde está?".Normalize(NormalizationForm.FormD);
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Translate, decomposed, "está"));
    }

    [Fact]
    public void A_phrase_target_must_appear_in_order_as_whole_words()
    {
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Translate, "Voy a por ello ahora", "por ello"));
        Assert.Equal(Verdict.Accent, AnswerChecker.Check(PlayMode.Translate, "Voy a por ello ahora", "por élló"));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Translate, "ello por", "por ello"));
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Translate, "por", "por ello"));
    }

    [Fact]
    public void Words_ignores_punctuation_and_keeps_inner_hyphen_and_apostrophe()
    {
        Assert.Equal(new[] { "Cómo", "ex-novio", "d'accord" }, AnswerChecker.Words("¿Cómo? ¡ex-novio! — d'accord."));
        Assert.Empty(AnswerChecker.Words(null));
        Assert.Empty(AnswerChecker.Words("¿?¡!"));
    }
}

public class TranslateRatingAndScoringTests
{
    [Theory]
    // Ett ord: som i Skriv.
    [InlineData(Verdict.Correct, 3_999, 1, false, Rating.Easy)]
    [InlineData(Verdict.Correct, 4_000, 1, false, Rating.Good)]
    // Sex ord: easy under 4 000 + 5 × 1 500 = 11 500 ms, svårt över 15 000 + 5 × 4 000 = 35 000 ms.
    [InlineData(Verdict.Correct, 11_499, 6, false, Rating.Easy)]
    [InlineData(Verdict.Correct, 11_500, 6, false, Rating.Good)]
    [InlineData(Verdict.Correct, 35_000, 6, false, Rating.Good)]
    [InlineData(Verdict.Correct, 35_001, 6, false, Rating.Hard)]
    [InlineData(Verdict.Correct, 5_000, 6, true, Rating.Hard)]      // ledtråd
    [InlineData(Verdict.Accent, 2_000, 6, false, Rating.Hard)]
    [InlineData(Verdict.Almost, 2_000, 6, false, Rating.Hard)]
    [InlineData(Verdict.Wrong, 2_000, 6, false, Rating.Again)]
    [InlineData(Verdict.Shown, 2_000, 6, false, Rating.Again)]
    public void Time_limits_scale_with_the_number_of_words(Verdict v, long ms, int words, bool hint, Rating want) =>
        Assert.Equal(want, RatingDeriver.Derive(v, PlayMode.Translate, ms, hint, words));

    [Fact]
    public void Other_modes_ignore_the_word_count()
    {
        Assert.Equal(Rating.Hard, RatingDeriver.Derive(Verdict.Correct, PlayMode.Type, 15_001, false, 10));
        Assert.Equal(Rating.Good, RatingDeriver.Derive(Verdict.Correct, PlayMode.Type, 5_000, false, 10));
    }

    [Theory]
    [InlineData(25, 8)]
    [InlineData(50, 16)]
    [InlineData(100, 32)]
    public void Translate_scores_like_the_other_typed_modes(int mastery, int expected) =>
        Assert.Equal(expected, Scoring.Points(Verdict.Correct, PlayMode.Translate, mastery, false, false));

    [Fact]
    public void Hint_and_early_halve_and_wrong_scores_nothing()
    {
        Assert.Equal(8, Scoring.Points(Verdict.Correct, PlayMode.Translate, 50, true, false));
        Assert.Equal(4, Scoring.Points(Verdict.Correct, PlayMode.Translate, 50, true, true));
        Assert.Equal(0, Scoring.Points(Verdict.Wrong, PlayMode.Translate, 50, false, false));
        Assert.Equal(0, Scoring.Points(Verdict.Almost, PlayMode.Translate, 50, false, false));
    }

    [Fact]
    public void Mode_round_trips_on_the_wire()
    {
        Assert.Equal("translate", PlayMode.Translate.ToWire());
        Assert.True(PlayModeExtensions.TryParse("TRANSLATE", out var m));
        Assert.Equal(PlayMode.Translate, m);
    }
}
