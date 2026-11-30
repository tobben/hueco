namespace Cloze.Core.Game;

/// <summary>
/// Det som prestationerna räknas ur. Alla fält är härledda ur befintliga rader (svarshistorik och kort); ingen status sparas.
/// Datum är lokala dagar i användarens tidszon, null när det inte går att härleda.
/// </summary>
public sealed record AchievementFacts(
    DateOnly? FirstCorrectOn,
    int LearnedWords,
    int BestStreak,
    IReadOnlyList<DateOnly> StreakReachedOn,
    DateOnly? FirstTranslateOn,
    DateOnly? FirstDictateOn,
    DateOnly? PerfectRunOn,
    DateOnly? ThousandPointDayOn,
    DateOnly? ComebackOn,
    DateOnly? ShieldUsedOn);

public sealed record AchievementResult(string Id, string Name, string Description, bool Earned, DateOnly? EarnedOn, int Progress, int Target);

/// <summary>
/// Prestationerna. Varje har ett id (stabilt, används av klienten för "sett"), ett svenskt namn och en förklaring av vad som krävs.
/// Villkoren är medvetet enkla att räkna ut ur historiken:
///  - "Felfri tia" är 10 rätta svar i följd. Rundor sparas inte, så det är det närmaste en perfekt runda som går att härleda.
///  - "Välkommen tillbaka" är ett uppehåll på minst sju hela dagar utan spel, följt av en spelad dag.
///  - Inlärda ord räknas som idag (stabilitet minst 60 dagar). Ett ord som glöms bort kan alltså ta tillbaka en tröskel; datum saknas för dem.
/// </summary>
public static class Achievements
{
    public const int PerfectRunLength = 10;
    public const int PointsInADay = 1000;
    /// <summary>Hela dagar utan spel som krävs före en återkomst.</summary>
    public const int ComebackPauseDays = 7;

    public static IReadOnlyList<AchievementResult> Evaluate(AchievementFacts f)
    {
        var list = new List<AchievementResult>
        {
            Once("first-correct", "Första steget", "Svara rätt på din första mening.", f.FirstCorrectOn),
            Words("words-10", "Ordsamlare", 10, f),
            Words("words-50", "Ordkännare", 50, f),
            Words("words-100", "Hundra ord", 100, f),
            Words("words-500", "Ordmästare", 500, f),
            Streak("streak-3", "Tre i rad", 3, f),
            Streak("streak-7", "En hel vecka", 7, f),
            Streak("streak-30", "En hel månad", 30, f),
            Streak("streak-100", "Hundra dagar", 100, f),
            Once("first-translate", "Översättaren", "Översätt din första mening från svenska till spanska.", f.FirstTranslateOn),
            Once("first-dictate", "Gott öra", "Gör din första diktamen.", f.FirstDictateOn),
            Once("perfect-run", "Felfri tia", $"Svara rätt på {PerfectRunLength} meningar i följd.", f.PerfectRunOn),
            Once("thousand-day", "Tusenpoängsdagen", "Samla 1 000 poäng på en dag.", f.ThousandPointDayOn),
            Once("comeback", "Välkommen tillbaka", $"Spela igen efter minst {ComebackPauseDays} dagars uppehåll.", f.ComebackOn),
            Once("shield-used", "Räddad av skyddet", "Låt ett streakskydd rädda din streak efter en missad dag.", f.ShieldUsedOn),
        };
        return list;
    }

    private static AchievementResult Once(string id, string name, string description, DateOnly? on) =>
        new(id, name, description, on is not null, on, on is not null ? 1 : 0, 1);

    private static AchievementResult Words(string id, string name, int target, AchievementFacts f) =>
        new(id, name, $"Lär dig {target} ord så stadigt att du väntas minnas dem i ungefär två månader.", f.LearnedWords >= target, null, Math.Min(f.LearnedWords, target), target);

    private static AchievementResult Streak(string id, string name, int target, AchievementFacts f)
    {
        var earned = f.BestStreak >= target;
        DateOnly? on = earned && f.StreakReachedOn.Count >= target ? f.StreakReachedOn[target - 1] : null;
        return new AchievementResult(id, name, $"Spela {target} dagar i rad (streakskyddade dagar bryter inte).", earned, on, Math.Min(f.BestStreak, target), target);
    }
}
