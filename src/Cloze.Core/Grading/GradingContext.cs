namespace Cloze.Core.Grading;

/// <summary>Hur en saknad accent räknas (användarinställningen "Accenter").</summary>
public enum AccentMode
{
    /// <summary>Standard: rätt ord med fel eller saknad accent räknas som rätt (verdict accent, betyg Good, aldrig Easy), utom när accenten ändrar betydelsen.</summary>
    Forgiving,
    /// <summary>Som före E15: saknad accent ger verdict accent och betyget Hard.</summary>
    Strict,
}

public static class AccentModeExtensions
{
    public const string ForgivingWire = "forgiving", StrictWire = "strict";

    public static string ToWire(this AccentMode mode) => mode == AccentMode.Strict ? StrictWire : ForgivingWire;

    public static bool TryParse(string? value, out AccentMode mode)
    {
        switch (value?.ToLowerInvariant())
        {
            case ForgivingWire: mode = AccentMode.Forgiving; return true;
            case StrictWire: mode = AccentMode.Strict; return true;
            default: mode = AccentMode.Forgiving; return false;
        }
    }
}

/// <summary>
/// Ordlista över kända spanska former. Kärnbiblioteket vet inte var den kommer ifrån: servern ger formerna som importen
/// läste ur korpusen (tabellen <c>KnownForms</c>), och testerna ger en liten handskriven lista.
/// Används för att avgöra om ett svar som liknar målordet är ett stavfel (inte ett ord: <c>almost</c>) eller ett annat riktigt
/// ord (<c>pero</c> för <c>perro</c>: <c>wrong</c>). Formerna är gemener i NFC, med accenter.
/// </summary>
public interface IWordList
{
    bool Contains(string word);
}

public sealed class EmptyWordList : IWordList
{
    public static readonly EmptyWordList Instance = new();
    public bool Contains(string word) => false;
}

public sealed class SetWordList(IEnumerable<string> words) : IWordList
{
    private readonly HashSet<string> _set = new(words.Select(AnswerChecker.Normalize), StringComparer.Ordinal);
    public int Count => _set.Count;
    public IEnumerable<string> All => _set;
    public bool Contains(string word) => _set.Contains(AnswerChecker.Normalize(word));
}

/// <summary>
/// Allt rättningen behöver utöver svaret och facit.
/// <paramref name="Words"/>: känd ordlista (utan den kan ett stavfel inte skiljas från ett annat ord, och alla nära svar blir <c>almost</c>).
/// <paramref name="Alternatives"/>: andra ord som godtas i luckan (<c>ClozeAlternatives</c>). Ignoreras i flerval, som aldrig släpper igenom något, och i Diktamen.
/// <paramref name="AccentsMatter"/>: luckan är en grammatiklucka (ADR 0011). Där är accenten ofta själva skillnaden (entro/entró, hable/hablé: annan person eller tempus), så en saknad accent förlåts aldrig, i något accentläge.
/// </summary>
public sealed record GradingContext(AccentMode Accents = AccentMode.Forgiving, IWordList? Words = null, IReadOnlyCollection<string>? Alternatives = null, bool AccentsMatter = false)
{
    public static readonly GradingContext Default = new();
    public IWordList WordList => Words ?? EmptyWordList.Instance;
}

/// <summary>
/// Utfallet av en rättning.
/// <paramref name="Lenient"/>: bara för <see cref="Verdict.Accent"/>: accenten förlåts (räknas som rätt, betyg Good, aldrig Easy).
/// <paramref name="MeaningChanged"/>: bara för <see cref="Verdict.Accent"/>: accenten ändrar betydelsen (esta/está). Förlåts aldrig.
/// <paramref name="Alternative"/>: bara för <see cref="Verdict.Alternative"/>: ordet (normaliserat) som godtogs.
/// </summary>
public sealed record Grading(Verdict Verdict, bool Lenient = false, bool MeaningChanged = false, string? Alternative = null)
{
    public static implicit operator Grading(Verdict v) => new(v);
}

/// <summary>
/// Accentpar där accenten skiljer två olika ord. En saknad accent på ett av dem är aldrig ett förlåtet tryckfel utan något man
/// behöver lära sig, även i förlåtande läge. Orden lagras utan accent; båda formerna (med och utan) räknas.
/// Listan är medvetet kort och handvald (diakritisk accent enligt RAE):
/// esta/está, si/sí, el/él, tu/tú, mas/más, solo/sólo, se/sé, de/dé, te/té, mi/mí, aun/aún.
/// Obs: RAE avråder sedan 2010 från tilde på <i>solo</i>, men Tatoeba har båda och produktbeslutet är att behandla paret som betydelseskillnad.
/// Frågeord (qué/que, cómo/como) ingår inte: de är fler, och listan ska vara liten nog att granska.
/// </summary>
public static class AccentPairs
{
    private static readonly HashSet<string> Bases = new(StringComparer.Ordinal)
    {
        "esta", "si", "el", "tu", "mas", "solo", "se", "de", "te", "mi", "aun",
    };

    /// <summary>Är <paramref name="word"/> (med eller utan accent, skiftlägesokänsligt) en av formerna i ett betydelsepar?</summary>
    public static bool IsMeaningPair(string word) => Bases.Contains(AnswerChecker.StripAccents(AnswerChecker.Normalize(word)));
}
