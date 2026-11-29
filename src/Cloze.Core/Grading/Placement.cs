namespace Cloze.Core.Grading;

/// <summary>Ett frekvensband (lemmarang, inklusive) och utfallet i det.</summary>
public record BandResult(int FromRank, int ToRank, int Items, int Correct)
{
    public int Width => ToRank - FromRank + 1;

    /// <summary>Andel av bandets ord användaren bedöms kunna, korrigerat för att flerval kan gissas rätt.</summary>
    public double KnownShare => Placement.KnownShare(Correct, Items);
}

public record PlacementEstimate(
    int Vocabulary,
    string Cefr,
    /// <summary>True om något band saknar underlag. Uppskattningen är då en nedre gräns.</summary>
    bool Partial,
    int SuggestedStartRank);

/// <summary>
/// Placeringstest: uppskattar ordförrådets storlek ur träffsäkerhet i fem frekvensband och föreslår var nya kort ska börja.
///
/// Metoden är enkel och förklarlig, inte psykometriskt validerad. Osäkerheten är stor med ~20 frågor, och CEFR-gränserna är
/// en grov tumregel för hur stort ordförråd olika nivåer brukar motsvara. Använd det som ett startvärde, inte som ett betyg.
/// </summary>
public static class Placement
{
    /// <summary>Lemmarang från–till. Bredare band högre upp, eftersom ord där är glesare och svårare att täcka med få frågor.</summary>
    public static readonly (int From, int To)[] Bands = [(1, 500), (501, 1500), (1501, 3000), (3001, 6000), (6001, 12000)];

    public const int ItemsPerBand = 4;

    /// <summary>Flerval med fyra alternativ: 25 % gissas rätt av en slump.</summary>
    public const double GuessRate = 0.25;

    /// <summary>Från och med det första bandet där användaren kan färre än så här av orden börjar nya kort.</summary>
    public const double ComfortShare = 0.8;

    public static double KnownShare(int correct, int items)
    {
        if (items <= 0) return 0;
        var accuracy = (double)correct / items;
        return Math.Clamp((accuracy - GuessRate) / (1 - GuessRate), 0, 1);
    }

    public static int BandIndex(int rank)
    {
        for (var i = 0; i < Bands.Length; i++)
            if (rank >= Bands[i].From && rank <= Bands[i].To) return i;
        return -1;
    }

    /// <summary>Summa av (bandets bredd × andel kända). Band utan frågor räknas som 0 och gör uppskattningen partiell.</summary>
    public static PlacementEstimate Estimate(IReadOnlyList<BandResult> bands)
    {
        var vocabulary = 0.0;
        var partial = false;
        foreach (var b in bands)
        {
            if (b.Items == 0) { partial = true; continue; }
            if (b.Items < ItemsPerBand / 2) partial = true;
            vocabulary += b.Width * b.KnownShare;
        }

        var rounded = (int)Math.Round(vocabulary);
        return new PlacementEstimate(rounded, Cefr(rounded), partial, SuggestedStartRank(bands));
    }

    /// <summary>
    /// Första bandet där användaren kan mindre än <see cref="ComfortShare"/> av orden: nya kort börjar där. Kan hen nästan
    /// allt i ett band hoppas det över. Kan hen inte ens de vanligaste orden börjar vi från början (0).
    /// </summary>
    public static int SuggestedStartRank(IReadOnlyList<BandResult> bands)
    {
        foreach (var b in bands.OrderBy(b => b.FromRank))
        {
            if (b.Items == 0) continue;
            if (b.KnownShare < ComfortShare) return b.FromRank == Bands[0].From ? 0 : b.FromRank;
        }
        // Allt sett var tillräckligt bra: börja efter det sista bandet som testades.
        var last = bands.Where(b => b.Items > 0).OrderBy(b => b.ToRank).LastOrDefault();
        return last is null ? 0 : last.ToRank + 1;
    }

    /// <summary>Grov tumregel: ordförrådets storlek (lemman) och motsvarande CEFR-nivå.</summary>
    public static string Cefr(int vocabulary) => vocabulary switch
    {
        < 1000 => "A1",
        < 2000 => "A2",
        < 3500 => "B1",
        < 5500 => "B2",
        < 9000 => "C1",
        _ => "C2",
    };
}
