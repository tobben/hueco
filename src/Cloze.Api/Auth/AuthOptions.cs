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

    /// <summary>Max antal anrop per minut och IP mot /auth/*. Bromsar gissning av lösenord.</summary>
    public int RateLimitPerMinute { get; set; } = 10;

    /// <summary>
    /// Den första som registrerar sig övertar data från tiden före konton (migrerad från en användare).
    /// Slå av om databasen delas av flera från start.
    /// </summary>
    public bool AdoptLegacyData { get; set; } = true;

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

    /// <summary>E-postadresser som får rollen admin vid registrering.</summary>
    public string[] AdminEmails { get; set; } = [];
}
