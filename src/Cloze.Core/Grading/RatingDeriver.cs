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

    public static long SlowAfter(PlayMode mode, int words) =>
        mode == PlayMode.Translate ? SlowAfterMs + (long)TranslateSlowPerWordMs * Math.Max(0, words - 1) : SlowAfterMs;

    public static long FastBelow(PlayMode mode, int words) =>
        mode == PlayMode.Translate ? FastBelowMs + (long)TranslateFastPerWordMs * Math.Max(0, words - 1) : FastBelowMs;

    /// <param name="words">Antal ord användaren skrev. Bara Översätt skalar tiden med det.</param>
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
}
