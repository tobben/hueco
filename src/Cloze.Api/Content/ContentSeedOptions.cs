using Cloze.Data;

namespace Cloze.Api.Content;

/// <summary>
/// Konfiguration för att fylla databasen med innehåll vid uppstart (<c>Content__*</c>, docs/DRIFT.md). Innehållspaketet byggs in i
/// bilden under <c>/app/content</c> och packas upp och laddas i bakgrunden när kursen saknar innehåll.
/// </summary>
public sealed class ContentSeedOptions
{
    public const string Section = "Content";
    public const string DefaultFileName = "hueco-content-v1.tar.gz";

    /// <summary>
    /// <c>true</c> = ladda in när innehåll saknas, <c>false</c> = aldrig (inte ens med <see cref="ForceSeed"/>), tomt = ja i Production och nej i övriga miljöer.
    /// Även påslaget laddas inget om databasen redan har innehåll.
    /// </summary>
    public bool? AutoSeed { get; set; }

    /// <summary>Ladda om paketet en gång även om innehållet finns (till exempel efter en ny innehållsversion). Ta bort inställningen efteråt.</summary>
    public bool ForceSeed { get; set; }

    /// <summary>Sökväg till paketet (.tar.gz). Standard: <c>content/hueco-content-v1.tar.gz</c> bredvid API:t (<c>/app/content</c> i bilden).</summary>
    public string? Path { get; set; }

    /// <summary>Katalog att packa upp i. Standard: en ny temporär katalog som tas bort efteråt.</summary>
    public string? WorkDirectory { get; set; }

    /// <summary>Färre aktiva frekvensluckor (samlingar utan prefixet <c>gram-</c>) än så här räknas som att innehållet saknas.</summary>
    public int MinFrequencyClozes { get; set; } = 1000;

    public int CourseId { get; set; } = Course.SpanishFromEnglishId;

    /// <summary>Hur länge en instans väntar på att en annan instans ska bli klar med inläsningen innan den ger upp (minuter).</summary>
    public int LockWaitMinutes { get; set; } = 30;

    public string ResolvePath() => !string.IsNullOrWhiteSpace(Path) ? Path : System.IO.Path.Combine(AppContext.BaseDirectory, "content", DefaultFileName);
}

/// <summary>Vad databasen har för kursens innehåll (aktiva luckor; ordboken i rader).</summary>
public sealed record ContentCounts(int Glosses, int FrequencyClozes, int GrammarClozes)
{
    public int Clozes => FrequencyClozes + GrammarClozes;
}

public sealed record SeedDecision(bool Run, string Reason);

/// <summary>Beslutet om innehållet ska laddas in. Ren funktion så att den går att testa utan databas.</summary>
public static class ContentSeedDecision
{
    /// <summary>Saknar kursen innehåll? Sant om ordboken är tom, frekvenssamlingarna har färre än <see cref="ContentSeedOptions.MinFrequencyClozes"/> luckor eller inga grammatikspår finns.</summary>
    public static string? Missing(ContentCounts c, ContentSeedOptions o)
    {
        if (c.Glosses == 0) return "ordboken (WordGlosses) är tom";
        if (c.FrequencyClozes < o.MinFrequencyClozes) return $"bara {c.FrequencyClozes} frekvensluckor (minst {o.MinFrequencyClozes} krävs)";
        if (c.GrammarClozes == 0) return "grammatikspåren saknas";
        return null;
    }

    public static SeedDecision Decide(ContentSeedOptions o, bool isProduction, ContentCounts c)
    {
        if (o.AutoSeed == false) return new(false, "Content__AutoSeed=false");
        var enabled = o.AutoSeed ?? isProduction;
        if (!enabled && !o.ForceSeed) return new(false, "automatisk inläsning är bara påslagen i Production (sätt Content__AutoSeed=true för att slå på)");
        if (o.ForceSeed) return new(true, "Content__ForceSeed=true");
        return Missing(c, o) is { } missing ? new(true, missing) : new(false, "innehållet finns redan");
    }
}
