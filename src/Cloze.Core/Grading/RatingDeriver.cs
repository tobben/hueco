using Cloze.Core.Fsrs;

namespace Cloze.Core.Grading;

/// <summary>Härleder FSRS-betyg ur svaret. Användaren betygsätter aldrig själv.</summary>
public static class RatingDeriver
{
    public const int SlowAfterMs = 15_000;
    public const int FastBelowMs = 4_000;

    public static Rating Derive(Verdict verdict, PlayMode mode, long elapsedMs, bool hintUsed)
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

        if (hintUsed || elapsedMs > SlowAfterMs) return Rating.Hard;

        // Flerval ger aldrig Easy: att känna igen ett ord är lättare än att komma på det.
        if (mode != PlayMode.Choice && elapsedMs < FastBelowMs) return Rating.Easy;

        return Rating.Good;
    }
}
