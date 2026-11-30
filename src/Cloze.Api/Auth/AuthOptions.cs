namespace Cloze.Api.Auth;

public class AuthOptions
{
    public const string Section = "Auth";

    /// <summary>Hemlig nyckel för att signera access-tokens, minst 32 tecken. Krävs i produktion.</summary>
    public string SigningKey { get; set; } = "";
    public string Issuer { get; set; } = "hueco";
    public string Audience { get; set; } = "hueco-api";
    public int AccessTokenMinutes { get; set; } = 60;
    public int RefreshTokenDays { get; set; } = 30;

    /// <summary>
    /// Marginal i sekunder under vilken en nyss använd refresh-token inte tolkas som stöld. Två flikar eller en omstartad app kan
    /// förnya samtidigt, och utan marginal skulle den som kommer sist loggas ut. 0 stänger av marginalen.
    /// </summary>
    public int RefreshReuseGraceSeconds { get; set; } = 10;
    public int MinPasswordLength { get; set; } = 10;

    /// <summary>Max antal anrop per minut och IP (IPv6 räknas per /64) mot /auth/* utom /refresh. Bromsar gissning av lösenord.</summary>
    public int RateLimitPerMinute { get; set; } = 10;

    /// <summary>Max antal förnyelser (/auth/refresh) per minut och IP. Högre än inloggning: appen förnyar i bakgrunden, ofta från flera flikar.</summary>
    public int RefreshRateLimitPerMinute { get; set; } = 60;

    /// <summary>Max antal försök per normaliserad e-postadress mot /login respektive /forgot-password inom <see cref="RateLimitEmailWindowMinutes"/>, oavsett IP.</summary>
    public int RateLimitPerEmail { get; set; } = 10;
    public int RateLimitEmailWindowMinutes { get; set; } = 15;

    /// <summary>
    /// ENGÅNGSÅTGÄRD vid uppgradering från enanvändartiden: den första som registrerar sig övertar då den gamla datan. Av som standard, eftersom en
    /// främling annars kan hinna före ägaren. Slå på (<c>Auth__AdoptLegacyData=true</c>) bara medan du själv registrerar ägarkontot, och slå av igen efteråt.
    /// </summary>
    public bool AdoptLegacyData { get; set; }

    /// <summary>
    /// Kräv bekräftad e-postadress. Obekräftade användare får bara hämta sin profil, skicka om verifieringsmejlet och logga ut.
    /// Slå på innan registreringen öppnas för andra.
    /// </summary>
    public bool RequireVerifiedEmail { get; set; }

    /// <summary>Appens publika adress. Länkar i mejl pekar hit.</summary>
    public string PublicUrl { get; set; } = "http://localhost:5080";

    public int VerifyEmailHours { get; set; } = 48;
    public int ResetPasswordMinutes { get; set; } = 120;
    public int ChangeEmailMinutes { get; set; } = 120;

    /// <summary>Minsta tid mellan två mejl av samma sort till samma användare (skydd mot mejlbombning).</summary>
    public int EmailThrottleSeconds { get; set; } = 60;

    /// <summary>
    /// E-postadresser som har rollen admin, under förutsättning att adressen är VERIFIERAD. Rollen räknas ut vid varje anrop (den ligger inte i
    /// token), så en adress som tas bort härifrån förlorar admin direkt efter omstart, och en som verifieras får admin utan ny inloggning.
    /// </summary>
    public string[] AdminEmails { get; set; } = [];

    /// <summary>
    /// Vem som får skapa konto: <c>open</c> (alla), <c>invite</c> (kräver inbjudningskod) eller <c>closed</c> (ingen ny registrering).
    /// Tomt = <c>open</c> i Development och <c>invite</c> i alla andra miljöer. Adresser i <see cref="AdminEmails"/> får alltid registrera sig.
    /// </summary>
    public string RegistrationMode { get; set; } = "";

    /// <summary>
    /// Giltiga inbjudningskoder i läget <c>invite</c> (<c>Auth__InviteCodes__0</c>, <c>__1</c> …). Hemligheter: aldrig i repot, aldrig i loggar.
    /// En kod kan användas av flera. Utanför Development minst 12 tecken. Byte kräver omstart.
    /// </summary>
    public string[] InviteCodes { get; set; } = [];
}
