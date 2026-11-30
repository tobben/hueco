using Cloze.Api.Auth;
using Cloze.Data;

namespace Cloze.Api.Demo;

/// <summary>
/// Det tillfälliga demokontot (ADR 0007). AV som standard och utan några standardvärden: adress och lösenord finns bara i miljövariabler
/// (<c>Demo__Email</c>, <c>Demo__Password</c>), aldrig i repot. Kontot är en medveten bakdörr: stäng av det (<c>Demo__Enabled=false</c>) före publik lansering.
/// </summary>
public class DemoOptions
{
    public const string Section = "Demo";

    public bool Enabled { get; set; }
    public string Email { get; set; } = "";
    public string Password { get; set; } = "";

    /// <summary>Radera och så om demokontots data vid varje start (standard: ja när demo är på).</summary>
    public bool ResetOnStartup { get; set; } = true;

    /// <summary>Radera och så om demokontots data en gång per dygn kl. 04:00 Europe/Stockholm (standard: ja när demo är på).</summary>
    public bool ResetDaily { get; set; } = true;

    public string NormalizedEmail => (Email ?? "").Trim().ToLowerInvariant();
}

public static class DemoPolicy
{
    public const string HowToGeneratePassword = "Skapa ett med:  openssl rand -base64 18";

    /// <summary>Visningsnamnet på demokontot.</summary>
    public const string DisplayName = "Demo";

    /// <summary>
    /// Null om konfigurationen duger (eller demo är avstängt), annars ett svenskt felmeddelande. Meddelandet innehåller aldrig lösenordet.
    /// Utanför Development måste lösenordet vara starkt: ett demokonto med ett gissningsbart lösenord är en öppen bakdörr.
    /// </summary>
    public static string? Check(DemoOptions o, bool development)
    {
        if (!o.Enabled) return null;
        if (string.IsNullOrWhiteSpace(o.Email))
            return "Demo__Enabled är sann men Demo__Email saknas. Sätt adressen som demokontot ska ha, eller stäng av demot (Demo__Enabled=false).";
        if (AuthService.ValidateEmail(o.Email) is not null)
            return "Demo__Email är ingen giltig e-postadress.";
        if (o.NormalizedEmail == User.LegacyEmail)
            return "Demo__Email får inte vara den reserverade adressen för gammal data.";
        if (string.IsNullOrEmpty(o.Password))
            return "Demo__Enabled är sann men Demo__Password saknas. Sätt ett slumpat lösenord. " + HowToGeneratePassword;
        if (o.Password.Length > 200)
            return "Demo__Password är för långt (högst 200 tecken).";
        return development ? null : SecretPolicy.CheckDemoPassword(o.Password, o.NormalizedEmail);
    }

    /// <summary>Är den inloggade adressen demokontot? Avgörs bara av konfigurationen, inget i databasen.</summary>
    public static bool IsDemo(DemoOptions o, string email) =>
        o.Enabled && o.NormalizedEmail.Length > 0 && string.Equals(o.NormalizedEmail, email, StringComparison.OrdinalIgnoreCase);
}

/// <summary>Åtgärder som är avstängda för demokontot. Svar 403 med svensk text. Anrop från andra konton påverkas inte.</summary>
public static class DemoGuard
{
    public const string Item = "hueco.isDemo";
    public const string Code = "demo_account";
    public const string Message = "Det här är ett demokonto. Den åtgärden är avstängd, så att alla som provar appen får samma upplevelse.";

    public static RouteHandlerBuilder RejectDemoAccount(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter(async (ctx, next) =>
            ctx.HttpContext.Items.TryGetValue(Item, out var v) && v is true
                ? Results.Json(new ErrorDto(Message, Code), statusCode: StatusCodes.Status403Forbidden)
                : await next(ctx));
}
