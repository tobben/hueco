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

/// <summary>Översätt kräver en mening: minst ceil(referensens olika ord ÷ 2) olika ord, annars högst Almost.</summary>
public class TranslateSentenceLengthTests
{
    private const string Ref = "Mañana tengo que levantarme temprano para el tren."; // 8 olika ord, krav 4

    [Theory]
    [InlineData("levantarme", Verdict.Almost)]                                   // bara ordet
    [InlineData("¡Levantarme!", Verdict.Almost)]                                 // skiljetecken är inga ord
    [InlineData("levantarme levantarme levantarme levantarme", Verdict.Almost)]  // upprepning ger inga fler ord
    [InlineData("Me levantarme LEVANTARME me", Verdict.Almost)]                  // "me" och "Me" är samma ord
    [InlineData("Quiero levantarme ya", Verdict.Almost)]                         // 3 ord: en under gränsen
    [InlineData("Quiero levantarme ya mismo", Verdict.Correct)]                  // 4 ord: exakt gränsen
    [InlineData("¿Tengo que levantarme temprano?", Verdict.Correct)]
    public void Too_short_answers_are_almost_even_with_the_target_word(string given, Verdict want) =>
        Assert.Equal(want, AnswerChecker.Check(PlayMode.Translate, given, "levantarme", Ref));

    [Fact]
    public void Missing_accent_in_a_too_short_answer_is_almost_and_a_long_one_stays_accent()
    {
        Assert.Equal(Verdict.Almost, AnswerChecker.Check(PlayMode.Translate, "esta", "está", "Mi casa está aquí ahora."));
        Assert.Equal(Verdict.Accent, AnswerChecker.Check(PlayMode.Translate, "mi casa esta", "está", "Mi casa está aquí ahora."));
    }

    [Fact]
    public void Wrong_and_shown_are_unaffected_by_the_length_rule()
    {
        Assert.Equal(Verdict.Wrong, AnswerChecker.Check(PlayMode.Translate, "hola", "levantarme", Ref));
        Assert.Equal(Verdict.Shown, AnswerChecker.Check(PlayMode.Translate, "", "levantarme", Ref));
        Assert.Equal(Verdict.Shown, AnswerChecker.Check(PlayMode.Translate, null, "levantarme", Ref));
    }

    [Theory]
    [InlineData("Hola", 1)]                                   // ett ord: krav 1, aldrig fler än referensen har
    [InlineData("Hola, amigo.", 1)]                           // två ord: krav 1
    [InlineData("Una dos tres", 2)]                           // tre: ceil(1,5) = 2
    [InlineData("Una dos tres cuatro", 2)]
    [InlineData("¿Dónde está la casa de la abuela?", 3)]      // 5 olika ord ("la" två gånger): ceil(5/2) = 3
    [InlineData("¿¡?!", 0)]
    public void Minimum_is_half_of_the_distinct_reference_words_rounded_up(string reference, int want)
    {
        Assert.Equal(want, AnswerChecker.MinTranslateWords(reference));
        Assert.True(AnswerChecker.MinTranslateWords(reference) <= AnswerChecker.DistinctWordCount(reference));
    }

    [Fact]
    public void A_short_reference_accepts_a_short_answer()
    {
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Translate, "Hola", "hola", "Hola."));
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Translate, "Hola", "hola", "Hola, amigo."));   // krav 1 av 2
    }

    [Fact]
    public void Without_a_reference_only_the_target_word_counts()
    {
        Assert.Equal(Verdict.Correct, AnswerChecker.Check(PlayMode.Translate, "casa", "casa"));
    }

    [Fact]
    public void A_too_short_answer_scores_nothing_and_is_hard()
    {
        var v = AnswerChecker.Check(PlayMode.Translate, "levantarme", "levantarme", Ref);
        Assert.Equal(0, Scoring.Points(v, PlayMode.Translate, 50, false, false));
        Assert.Equal(Rating.Hard, RatingDeriver.Derive(v, PlayMode.Translate, 1_000, false, 1));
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
