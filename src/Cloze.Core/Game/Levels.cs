namespace Cloze.Core.Game;

/// <summary>Var en användare befinner sig på nivåskalan. <paramref name="PointsToNext"/> är poäng kvar till <paramref name="NextLevel"/>.</summary>
public sealed record LevelInfo(
    int Level,
    string Name,
    int Points,
    int LevelStart,
    int NextLevel,
    string NextName,
    int NextLevelAt,
    int IntoLevel,
    int PointsToNext,
    int Pct);

/// <summary>
/// Nivåer härledda ur livstidspoängen. Nivå n nås vid <c>5 · avrunda(20 · (n−1)^1,5)</c> poäng, det vill säga ungefär 100 · (n−1)^1,5 avrundat till
/// närmaste 5: snabbt i början (nivå 2 vid 100, nivå 5 vid 800) och allt långsammare (nivå 10 vid 2 700, nivå 20 vid 8 280, nivå 50 vid 34 300).
/// Poäng finns redan per svar; inget lagras om nivån. Samma formel och samma testvärden (tests/shared/levels.json) finns i klienten.
/// </summary>
public static class Levels
{
    /// <summary>Poäng som krävs för att nå nivå <paramref name="level"/> (nivå 1 = 0).</summary>
    public static int Threshold(int level)
    {
        if (level <= 1) return 0;
        var n = level - 1;
        return 5 * (int)Math.Round(20 * (n * Math.Sqrt(n)), MidpointRounding.AwayFromZero);
    }

    /// <summary>Namn per intervall: 1–4, 5–9, 10–19, 20–34 och 35 och uppåt.</summary>
    public static string Name(int level) => level switch
    {
        < 5 => "Nybörjare",
        < 10 => "Resenär",
        < 20 => "Samtalspartner",
        < 35 => "Berättare",
        _ => "Mästare",
    };

    public static LevelInfo For(long totalPoints)
    {
        var points = (int)Math.Clamp(totalPoints, 0, int.MaxValue / 2);
        var level = 1;
        while (Threshold(level + 1) <= points) level++;
        var start = Threshold(level);
        var next = Threshold(level + 1);
        var into = points - start;
        var span = next - start;
        return new LevelInfo(level, Name(level), points, start, level + 1, Name(level + 1), next, into, next - points, (int)(100L * into / span));
    }
}
