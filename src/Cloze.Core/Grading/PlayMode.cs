namespace Cloze.Core.Grading;

public enum PlayMode
{
    Choice,
    Type,
    Listen,
    /// <summary>Användaren skriver hela meningen på spanska utifrån den engelska översättningen (E14-06).</summary>
    Translate,
    /// <summary>Användaren lyssnar på hela meningen och skriver ner den på spanska (E14-05).</summary>
    Dictate,
}

public enum Verdict
{
    Correct,
    /// <summary>Rätt ord men saknad accent (esta i stället för está).</summary>
    Accent,
    /// <summary>Ett annat ord än målordet som också passar i luckan (tengo/necesito). Räknas som rätt, aldrig Easy.</summary>
    Alternative,
    /// <summary>Stavfel: Damerau-Levenshtein-avstånd inom tröskeln för ordets längd, och det som skrevs är inte ett annat riktigt ord.</summary>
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
        PlayMode.Translate => "translate",
        PlayMode.Dictate => "dictate",
        _ => throw new ArgumentOutOfRangeException(nameof(mode)),
    };

    public static bool TryParse(string? value, out PlayMode mode)
    {
        switch (value?.ToLowerInvariant())
        {
            case "choice": mode = PlayMode.Choice; return true;
            case "type": mode = PlayMode.Type; return true;
            case "listen": mode = PlayMode.Listen; return true;
            case "translate": mode = PlayMode.Translate; return true;
            case "dictate": mode = PlayMode.Dictate; return true;
            default: mode = default; return false;
        }
    }
}
