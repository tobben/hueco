using System.Data.Common;

namespace Cloze.Api.Auth;

/// <summary>
/// Kontroller av hemligheter vid uppstart. Platshållare som följt med exempelfiler (.env.example, dokumentation, tester) är
/// publikt kända: den som kör med en sådan nyckel kan signera en admin-token åt sig själv. Utanför Development vägras de.
/// </summary>
public static class SecretPolicy
{
    public const string HowToGenerate = "Skapa en med:  openssl rand -base64 48";

    private static readonly string[] PlaceholderParts =
    [
        "byt-mig", "bytmig", "change-me", "changeme", "change_me", "test-signing-key", "signing-key", "your-key", "your_key",
        "secret", "password", "losenord", "lösenord", "placeholder", "example", "exempel", "insecure", "dev-key",
        "minst-32", "slumpad", "replace",
    ];

    private static readonly string[] PlaceholderPasswords = ["byt-mig", "change-me", "changeme", "cloze", "postgres", "password", "secret", "admin", "test"];

    /// <summary>Null om nyckeln duger, annars ett felmeddelande som säger vad som är fel och hur man skapar en bra nyckel.</summary>
    public static string? CheckSigningKey(string key, bool development)
    {
        if (key.Length < 32) return "Auth:SigningKey måste vara minst 32 tecken. " + HowToGenerate;
        if (development) return null;

        var lower = key.ToLowerInvariant();
        if (PlaceholderParts.Any(lower.Contains))
            return "Auth:SigningKey är en känd platshållare (den står i en exempelfil eller dokumentation) och kan därför inte vara hemlig. " + HowToGenerate;
        if (LowEntropy(key))
            return "Auth:SigningKey har för låg entropi (för få olika tecken eller ett upprepat mönster). " + HowToGenerate;
        return null;
    }

    /// <summary>Kontrollerar lösenordet i anslutningssträngen mot kända platshållare och standardvärden. Null om det duger eller inte går att läsa.</summary>
    public static string? CheckDatabasePassword(string? connectionString, bool development)
    {
        if (development || string.IsNullOrWhiteSpace(connectionString)) return null;
        string? password;
        try
        {
            var b = new DbConnectionStringBuilder { ConnectionString = connectionString };
            password = b.TryGetValue("Password", out var p) ? p?.ToString() : b.TryGetValue("Pwd", out var q) ? q?.ToString() : null;
        }
        catch (ArgumentException) { return null; }
        if (string.IsNullOrEmpty(password)) return null;

        var lower = password.ToLowerInvariant();
        if (PlaceholderPasswords.Contains(lower) || lower.Contains("byt-mig") || lower.Contains("change-me"))
            return "Databasens lösenord är en känd platshållare eller ett standardvärde. Sätt POSTGRES_PASSWORD i .env till ett eget, slumpat lösenord (till exempel: openssl rand -base64 24).";
        return null;
    }

    /// <summary>
    /// Kontroll av demokontots lösenord utanför Development: minst 16 tecken, inte en känd platshållare, inte ett vanligt lösenord eller en
    /// talföljd, inte adressen, och inte låg entropi. Ett lösenord från <c>openssl rand -base64 18</c> (24 tecken) klarar kraven.
    /// Null om det duger. Felmeddelandet innehåller aldrig lösenordet.
    /// </summary>
    public static string? CheckDemoPassword(string password, string email)
    {
        const string how = "Skapa ett med:  openssl rand -base64 18";
        if (password.Length < 16) return "Demo__Password måste vara minst 16 tecken utanför Development. " + how;
        var lower = password.ToLowerInvariant();
        if (PlaceholderParts.Any(lower.Contains) || DemoPlaceholderParts.Any(lower.Contains))
            return "Demo__Password är en känd platshållare eller ett gissningsbart ord. " + how;
        if (Passwords.Validate(password, 16, email) is not null)
            return "Demo__Password är för vanligt, en rak talföljd eller liknar adressen. " + how;
        // Lägre gräns än för signeringsnyckeln: ett slumpat lösenord på 16 tecken har sällan fler än 14 olika, men aldrig under 8.
        if (LowEntropy(password, minDistinct: 10)) return "Demo__Password har för låg entropi (för få olika tecken eller ett upprepat mönster). " + how;
        return null;
    }

    private static readonly string[] DemoPlaceholderParts = ["demo", "hueco", "spanska", "spanish", "qwerty", "letmein", "welcome", "hunter2", "12345", "abcde"];

    /// <summary>
    /// För inbjudningskoder (kortare och mindre varierade än signeringsnyckeln): sant om koden innehåller en känd platshållare, har färre än
    /// 6 olika tecken eller består av ett upprepat block. Längdkravet kontrolleras av anroparen.
    /// </summary>
    public static bool IsPlaceholderOrWeak(string code)
    {
        var lower = code.ToLowerInvariant();
        return PlaceholderParts.Any(lower.Contains) || code.Distinct().Count() < 6 || Repeats(code);
    }

    private static bool LowEntropy(string key, int minDistinct = 16) => key.Distinct().Count() < minDistinct || Repeats(key);

    private static bool Repeats(string key)
    {
        // Ett kort block som upprepas (abcabcabc..., 0123456789 0123456789 ...) ger bara skenbar längd.
        for (var period = 1; period <= key.Length / 2; period++)
        {
            var repeats = true;
            for (var i = period; i < key.Length && repeats; i++) repeats = key[i] == key[i - period];
            if (repeats) return true;
        }
        return false;
    }
}
