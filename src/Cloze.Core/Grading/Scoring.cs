namespace Cloze.Core.Grading;

/// <summary>
/// Poäng per svar, efter Clozemasters publicerade formel: (4 poäng för flerval, 8 för skriv, översätt och diktamen) × (% mastered ÷ 25).
/// Ledtråd och för tidig repetition halverar. Fel svar ger 0.
/// Procenten är efter svaret, så ett nytt kort som besvaras rätt (25 %) ger 1× baspoängen.
/// </summary>
public static class Scoring
{
    public const int ChoiceBase = 4;
    public const int TypedBase = 8;

    /// <summary>En repetition räknas som för tidig om kortet var minst så här långt från att förfalla.</summary>
    public static readonly TimeSpan EarlyThreshold = TimeSpan.FromHours(12);

    public static int Points(Verdict verdict, PlayMode mode, int masteryAfterPercent, bool hintUsed, bool early)
    {
        // Saknad accent och ett godtaget alternativ räknas som rätt (se rättningsreglerna). Felstavning (almost) och fel ger 0.
        if (verdict is not (Verdict.Correct or Verdict.Accent or Verdict.Alternative)) return 0;

        var basePoints = mode == PlayMode.Choice ? ChoiceBase : TypedBase;
        var multiplier = Math.Max(1, masteryAfterPercent / 25);
        var points = basePoints * multiplier;
        if (hintUsed) points /= 2;
        if (early) points /= 2;
        return Math.Max(1, points);
    }
}
