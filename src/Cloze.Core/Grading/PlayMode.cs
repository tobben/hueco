namespace Cloze.Core.Grading;

public enum PlayMode
{
    Choice,
    Type,
    Listen,
}

public enum Verdict
{
    Correct,
    /// <summary>Rätt ord men saknad accent (esta i stället för está).</summary>
    Accent,
    /// <summary>Felstavat på Levenshtein-avstånd 1.</summary>
    Almost,
    Wrong,
    /// <summary>Användaren tryckte "visa svaret" eller lämnade tomt.</summary>
    Shown,
}

public static class PlayModeExtensions
{
    public static string ToWire(this PlayMode mode) => mode switch
    {
        PlayMode.Choice => "choice",
        PlayMode.Type => "type",
        PlayMode.Listen => "listen",
        _ => throw new ArgumentOutOfRangeException(nameof(mode)),
    };

    public static bool TryParse(string? value, out PlayMode mode)
    {
        switch (value?.ToLowerInvariant())
        {
            case "choice": mode = PlayMode.Choice; return true;
            case "type": mode = PlayMode.Type; return true;
            case "listen": mode = PlayMode.Listen; return true;
            default: mode = default; return false;
        }
    }
}
