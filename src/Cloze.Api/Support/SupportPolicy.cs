namespace Cloze.Api.Support;

/// <summary>
/// Frivilliga donationer: en extern länk (till exempel Ko-fi, Buy Me a Coffee eller en Swish-sida) som klienten visar som en vanlig länk.
/// AV som standard (tom <c>Support__Url</c>). Ingen betalning sker i Hueco och ingenting bäddas in: länken öppnas i en ny flik.
/// </summary>
public class SupportOptions
{
    public const string Section = "Support";

    /// <summary>Https-adress till betalsidan. Tom = funktionen är av och ingenting visas.</summary>
    public string Url { get; set; } = "";

    /// <summary>Texten på knappen. Tom = standardtexten.</summary>
    public string Label { get; set; } = "";
}

/// <summary>Vitlistning och kontroll av <see cref="SupportOptions"/> vid uppstart (samma mönster som <see cref="Auth.SecretPolicy"/>).</summary>
public static class SupportPolicy
{
    public const int MaxUrlLength = 300;
    public const int MaxLabelLength = 40;
    public const string DefaultLabel = "Stötta Hueco";

    public static string? NormalizedUrl(SupportOptions o) => string.IsNullOrWhiteSpace(o.Url) ? null : o.Url.Trim();

    /// <summary>Knappens text: den angivna (trimmad) eller standardtexten.</summary>
    public static string EffectiveLabel(SupportOptions o) => string.IsNullOrWhiteSpace(o.Label) ? DefaultLabel : o.Label.Trim();

    /// <summary>Adressen som ska exponeras, eller null när funktionen är av (eller värdet är ogiltigt, vilket redan stoppat starten).</summary>
    public static string? PublicUrl(SupportOptions o) => Check(o) is null ? NormalizedUrl(o) : null;

    /// <summary>Null om inställningarna duger (tomt = av), annars ett tydligt felmeddelande. Nämner aldrig mer av värdet än nödvändigt.</summary>
    public static string? Check(SupportOptions o)
    {
        var label = (o.Label ?? "").Trim();
        if (label.Length > MaxLabelLength || label.Any(char.IsControl))
            return $"Support__Label får vara högst {MaxLabelLength} tecken och inte innehålla styrtecken.";

        var url = NormalizedUrl(o);
        if (url is null) return null;
        const string Hint = " Sätt en https-adress till din betalsida (till exempel https://ko-fi.com/dittnamn) eller töm Support__Url för att stänga av funktionen.";
        if (url.Length > MaxUrlLength) return $"Support__Url är för lång (högst {MaxUrlLength} tecken)." + Hint;
        if (url.Any(c => char.IsControl(c) || char.IsWhiteSpace(c) || c == '"' || c == '<' || c == '>' || c == '\\'))
            return "Support__Url innehåller blanksteg, styrtecken eller otillåtna tecken." + Hint;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri))
            return "Support__Url är ingen giltig adress." + Hint;
        if (uri.Scheme != Uri.UriSchemeHttps)
            return "Support__Url måste börja med https:// (inga http-, mailto- eller javascript-adresser)." + Hint;
        if (!string.IsNullOrEmpty(uri.UserInfo))
            return "Support__Url får inte innehålla användarnamn eller lösenord." + Hint;
        if (string.IsNullOrEmpty(uri.Host) || !uri.Host.Contains('.'))
            return "Support__Url måste peka på en riktig webbadress (värdnamn med punkt)." + Hint;
        return null;
    }
}
