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
    public int MinPasswordLength { get; set; } = 10;

    /// <summary>Max antal anrop per minut och IP mot /auth/*. Bromsar gissning av lösenord.</summary>
    public int RateLimitPerMinute { get; set; } = 10;

    /// <summary>
    /// Den första som registrerar sig övertar data från tiden före konton (migrerad från en användare).
    /// Slå av om databasen delas av flera från start.
    /// </summary>
    public bool AdoptLegacyData { get; set; } = true;

    /// <summary>E-postadresser som får rollen admin vid registrering.</summary>
    public string[] AdminEmails { get; set; } = [];
}
