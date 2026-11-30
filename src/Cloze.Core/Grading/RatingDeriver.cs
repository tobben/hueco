using Cloze.Core.Fsrs;

namespace Cloze.Core.Grading;

/// <summary>Härleder FSRS-betyg ur svaret. Användaren betygsätter aldrig själv.</summary>
public static class RatingDeriver
{
    public const int SlowAfterMs = 15_000;
    public const int FastBelowMs = 4_000;

    // Översätt (E14-06): hela meningen ska skrivas, så tiden skalas med antalet ord användaren skrev i stället för ett fast tak.
    // Easy kräver högst ~1,5 s per ord utöver 4 s (6 ord: under 13 s, ungefär skrivtempo utan att fundera).
    // Svårt (för långsamt) börjar vid ~4 s per ord utöver 15 s (6 ord: över 39 s).
    public const int TranslateFastPerWordMs = 1_500;
    public const int TranslateSlowPerWordMs = 4_000;

    /// <summary>Lägen där hela meningen skrivs, så att tiden skalas med antalet ord.</summary>
    private static bool ScalesWithWords(PlayMode mode) => mode is PlayMode.Translate or PlayMode.Dictate;

    public static long SlowAfter(PlayMode mode, int words) =>
        ScalesWithWords(mode) ? SlowAfterMs + (long)TranslateSlowPerWordMs * Math.Max(0, words - 1) : SlowAfterMs;

    public static long FastBelow(PlayMode mode, int words) =>
        ScalesWithWords(mode) ? FastBelowMs + (long)TranslateFastPerWordMs * Math.Max(0, words - 1) : FastBelowMs;

    /// <param name="words">Antal ord användaren skrev (i Diktamen: referensens). Översätt och Diktamen skalar tiden med det.</param>
    public static Rating Derive(Verdict verdict, PlayMode mode, long elapsedMs, bool hintUsed, int words = 1)
    {
        switch (verdict)
        {
            case Verdict.Wrong:
            case Verdict.Shown:
                return Rating.Again;

            // Saknad accent och felstavning är inte ett fullt minne: svårt, men kortet nollställs inte.
            case Verdict.Accent:
            case Verdict.Almost:
                return Rating.Hard;
        }

        if (hintUsed || elapsedMs > SlowAfter(mode, words)) return Rating.Hard;

        // Flerval ger aldrig Easy: att känna igen ett ord är lättare än att komma på det.
        if (mode != PlayMode.Choice && elapsedMs < FastBelow(mode, words)) return Rating.Easy;

        return Rating.Good;
    }

    /// <summary>
    /// Betyg i Diktamen (E14-05). Kortets schemaläggning gäller <b>målordet</b> (luckan), men det är hela meningen som skrivs. Därför:
    /// <list type="bullet">
    /// <item>Betyget härleds ur meningens utfall som i övriga lägen (wrong/shown → again, accent/almost → hard, correct → tid och ledtråd avgör).
    /// En <c>wrong</c> mening är alltså <b>again</b> även om målordet råkade vara rätt: ordet hördes inte i ett sammanhang du klarade.</item>
    /// <item>Är målordet självt fel (saknas eller felstavat) blir betyget aldrig bättre än <b>hard</b>, även om resten av meningen var bra.
    /// (Eftersom correct kräver alla ord exakta följer det redan av utfallet; spärren står ändå kvar som en uttalad regel.)</item>
    /// </list>
    /// Tiden skalas med referensens antal ord.
    /// </summary>
    public static Rating DeriveDictation(AnswerChecker.DictationResult result, long elapsedMs, bool hintUsed)
    {
        var rating = Derive(result.Verdict, PlayMode.Dictate, elapsedMs, hintUsed, Math.Max(1, result.RefWords));
        if (result.Target == AnswerChecker.WordMatch.Missed && rating > Rating.Hard) rating = Rating.Hard;
        return rating;
    }
}
