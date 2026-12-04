namespace Cloze.Core.Game;

/// <summary>
/// Dialekt (ADR 0025): vilken spanska användaren vill lära sig. Idag styr valet bara klientens talsyntes (språkkod och röst); innehållet och rättningen
/// är oförändrade. Wire-strängarna är BCP 47-koder. Null i inställningarna = ej valt = es-ES.
/// </summary>
public static class Dialects
{
    public const string Spain = "es-ES";
    public const string Mexico = "es-MX";
    public const string Argentina = "es-AR";

    /// <summary>Dialekterna som wire-strängar (<c>SettingsDto.Dialect</c>) i den ordning de visas.</summary>
    public static readonly IReadOnlyList<string> All = [Spain, Mexico, Argentina];

    public static bool IsValid(string? dialect) => dialect is not null && All.Contains(dialect);
}
