namespace Cloze.Core.Grading;

/// <summary>Hur ett loggat svar räknas i träffsäkerhet (ADR 0020): rätt, nästan eller fel.</summary>
public enum AnswerOutcome
{
    /// <summary>Du kunde det. Räknas i "% rätt".</summary>
    Right,
    /// <summary>Du kände igen ordet eller formen men skrev den inte rätt: stavfel, eller saknad accent där accenten avgör. Räknas <b>inte</b> i "% rätt", men visas som "nästan".</summary>
    Nearly,
    /// <summary>Fel ord, eller du tryckte "visa svaret".</summary>
    Miss,
}

/// <summary>
/// EN definition av träffsäkerhet för Veckorapporten, grammatikens svaga punkter och "Dina vanligaste fel" (ADR 0020, ersätter motsägelserna i ADR 0011, 0015 och 0018).
/// Bara en visning: rättningens verdict, betyg, poäng och FSRS ändras inte av något här.
/// <list type="table">
/// <item><term>Rätt</term><description><c>correct</c>, <c>alternative</c>, och <c>accent</c> i en vanlig lucka (frekvensord): saknad accent gav poäng (ADR 0009/0010) och ordet kunde du.</description></item>
/// <item><term>Nästan</term><description><c>almost</c> (stavfel, 0 poäng) överallt, och <c>accent</c> i en <b>grammatiklucka</b>: där är accenten hela skillnaden (entro/entró, ADR 0011).</description></item>
/// <item><term>Fel</term><description><c>wrong</c> och <c>shown</c> ("visa svaret", tomt svar).</description></item>
/// </list>
/// Träffsäkerheten är <b>rätt / alla svar</b> (alla loggrader i fönstret, oavsett läge), avrundad till heltal, .5 uppåt. Nästan är inte en halv träff: det visas bredvid, inte inräknat.
/// </summary>
public static class Accuracy
{
    /// <summary>Under så här många svar i fönstret visar Veckorapporten och Statistik ingen procent: några få svar säger mer om slump än om nivå.</summary>
    public const int MinAnswersToShow = 5;

    /// <param name="verdict">Verdict som loggat (gemener: <c>correct</c>, <c>accent</c>, <c>alternative</c>, <c>almost</c>, <c>wrong</c>, <c>shown</c>).</param>
    /// <param name="grammarGap">Luckan har ett grammatikspår (<c>Cloze.GrammarTag</c> satt).</param>
    public static AnswerOutcome Classify(string? verdict, bool grammarGap) => verdict switch
    {
        "correct" or "alternative" => AnswerOutcome.Right,
        "accent" => grammarGap ? AnswerOutcome.Nearly : AnswerOutcome.Right,
        "almost" => AnswerOutcome.Nearly,
        _ => AnswerOutcome.Miss,
    };

    public static AnswerOutcome Classify(Verdict verdict, bool grammarGap) => Classify(verdict.ToString().ToLowerInvariant(), grammarGap);

    /// <summary>Procent rätt, avrundat .5 uppåt. Null utan svar, eller under <paramref name="minAnswers"/>.</summary>
    public static int? Percent(int right, int answers, int minAnswers = 1) =>
        answers >= Math.Max(1, minAnswers) ? (int)Math.Round(100.0 * right / answers, MidpointRounding.AwayFromZero) : null;
}

/// <summary>Räknare för en grupp svar enligt <see cref="Accuracy"/>.</summary>
public readonly record struct AccuracyTally(int Answers, int Right, int Nearly)
{
    public int Misses => Answers - Right - Nearly;
    public int? Percent(int minAnswers = 1) => Accuracy.Percent(Right, Answers, minAnswers);

    public AccuracyTally Add(string? verdict, bool grammarGap, int n = 1) => Accuracy.Classify(verdict, grammarGap) switch
    {
        AnswerOutcome.Right => new(Answers + n, Right + n, Nearly),
        AnswerOutcome.Nearly => new(Answers + n, Right, Nearly + n),
        _ => new(Answers + n, Right, Nearly),
    };
}
