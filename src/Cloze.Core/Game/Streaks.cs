namespace Cloze.Core.Game;

/// <summary>Resultatet av streakberäkningen (se <see cref="Streaks.Compute"/>).</summary>
/// <param name="Streak">Antal spelade dagar i den pågående streaken. Dagar som ett streakskydd räddade räknas inte som spelade och läggs inte till.</param>
/// <param name="Shields">Sparade streakskydd (0 till <see cref="Streaks.MaxShields"/>).</param>
/// <param name="DaysToNextShield">Spelade dagar kvar till nästa tjänade skydd (1–7).</param>
/// <param name="ProtectedDays">Alla dagar där ett skydd räddade en streak, i datumordning. Missade dagar som bröt streaken finns inte med.</param>
/// <param name="BestStreak">Längsta streak i historiken (samma regler).</param>
/// <param name="BestReachedOn">Index n-1: första datum då en streak nådde n spelade dagar (ger prestationernas datum).</param>
public sealed record StreakResult(
    int Streak,
    int Shields,
    int DaysToNextShield,
    IReadOnlyList<DateOnly> ProtectedDays,
    int BestStreak,
    IReadOnlyList<DateOnly> BestReachedOn);

/// <summary>
/// Streak med förlåtelse. Ren funktion av de dagar man spelat (lokala datum) och dagens datum: ingen lagrad status, så samma historik
/// ger alltid samma svar, oavsett när eller hur ofta det räknas ut. Algoritmen står i docs/adr/0010-streakskydd.md.
///
/// Man går igenom historiken dag för dag:
///  - En spelad dag lägger 1 till streaken. Vid var 7:e spelad dag i streaken tjänas ett streakskydd (högst <see cref="MaxShields"/> sparade).
///  - En missad dag förbrukar ett skydd om det finns ett, och streaken fortsätter (dagen räknas inte som spelad). Av flera missade dagar i rad
///    förbrukas ett skydd per dag. Räcker de inte bryts streaken, skydden är slut och nästa spelade dag startar en ny streak på 1.
///  - Dagens datum är aldrig en missad dag: har man inte spelat än är dagen inte slut, så den bryter ingenting.
/// </summary>
public static class Streaks
{
    public const int MaxShields = 2;
    public const int DaysPerShield = 7;

    public static StreakResult Compute(IEnumerable<DateOnly> playedDays, DateOnly today)
    {
        var days = playedDays.Where(d => d <= today).Distinct().Order().ToList();
        var protectedDays = new List<DateOnly>();
        var bestReached = new List<DateOnly>();
        var streak = 0;
        var shields = 0;

        // Dagarna from till och med toInclusive är missade. Skydd förbrukas om de räcker, annars bryts streaken.
        void Missed(DateOnly from, DateOnly toInclusive)
        {
            var missed = toInclusive.DayNumber - from.DayNumber + 1;
            if (missed <= 0) return;
            if (missed <= shields)
            {
                shields -= missed;
                for (var d = from; d <= toInclusive; d = d.AddDays(1)) protectedDays.Add(d);
            }
            else
            {
                streak = 0;
                shields = 0;
            }
        }

        DateOnly? prev = null;
        foreach (var day in days)
        {
            if (prev is { } p && streak > 0) Missed(p.AddDays(1), day.AddDays(-1));
            streak++;
            if (streak > bestReached.Count) bestReached.Add(day);
            if (streak % DaysPerShield == 0) shields = Math.Min(MaxShields, shields + 1);
            prev = day;
        }

        // Efter sista spelade dagen: dagarna fram till i går är missade. Idag är det inte (än).
        if (prev is { } last && streak > 0) Missed(last.AddDays(1), today.AddDays(-1));

        if (streak == 0) shields = 0;
        return new StreakResult(streak, shields, DaysPerShield - streak % DaysPerShield, protectedDays, bestReached.Count, bestReached);
    }
}
