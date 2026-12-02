namespace Cloze.Core.Game;

/// <summary>
/// Mål-tema (ADR 0024): vad användaren vill med spanskan. Temat styr bara <i>vad som föreslås först</i> i "Dagens runda"; det ändrar inte kvoten
/// 60/20/20, inte rättningen och inte vad som går att öva. Ren logik utan databas, så att den går att testa.
///
/// Mappningen är medvetet enkel och ärlig: det finns inga samlingar för "fraser" eller "jobb", så temat pekar på de samlingar som finns
/// (frekvensband och grammatikspår, se <c>GrammarTracks</c>). <c>top-1000</c> är redan där frekvensordningen börjar, så Resa ger ingen annan ordning av nya ord
/// utan lyfter spåren för artiga önskemål och uppmaningar (konditionalis, imperativ).
/// </summary>
public static class GoalThemes
{
    public const string Travel = "resa";
    public const string Work = "jobb";
    public const string Friends = "vanner";
    public const string Fun = "skoj";

    /// <summary>Temana som wire-strängar (<c>SettingsDto.GoalTheme</c>) i den ordning de visas.</summary>
    public static readonly IReadOnlyList<string> All = [Travel, Work, Friends, Fun];

    public static bool IsValid(string? theme) => theme is not null && All.Contains(theme);

    /// <summary>Vilka frekvensband (samlingar) av nya ord som lyfts, i ordning. Tomt = inget.</summary>
    public static IReadOnlyList<string> VocabularyCollections(string? theme) => theme switch
    {
        Travel => ["top-1000"],
        Work => ["top-2000"],
        _ => [],
    };

    /// <summary>Grammatikspåren (spårets <c>Tag</c>, som <c>Cloze.GrammarTag</c>) som lyfts, i ordning. Tomt = inget.</summary>
    public static IReadOnlyList<string> GrammarTags(string? theme) => theme switch
    {
        Travel => ["konditionalis", "imperativ"],
        Work => ["imperfekt", "preteritum"],
        Friends => ["ser-estar", "por-para"],
        _ => [],
    };

    /// <summary>Grammatikspårens samlingsslugs (<c>gram-&lt;tag&gt;</c>) för temat.</summary>
    public static IReadOnlyList<string> GrammarCollections(string? theme) => GrammarTags(theme).Select(t => "gram-" + t).ToList();

    /// <summary>
    /// Ordnar kandidater så att de som hör till temat kommer först, annars i den ordning de kom (stabilt). Med inget tema, eller ett tema utan lyfta spår,
    /// är ordningen oförändrad. <paramref name="slugOf"/> ger kandidatens samlingsslug.
    /// </summary>
    public static IReadOnlyList<T> PreferThemed<T>(IEnumerable<T> items, Func<T, string> slugOf, string? theme)
    {
        var list = items.ToList();
        var preferred = GrammarCollections(theme);
        if (preferred.Count == 0) return list;
        return list.Where(i => preferred.Contains(slugOf(i))).Concat(list.Where(i => !preferred.Contains(slugOf(i)))).ToList();
    }
}
