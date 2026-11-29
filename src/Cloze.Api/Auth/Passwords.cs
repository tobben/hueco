using Cloze.Data;
using Microsoft.AspNetCore.Identity;

namespace Cloze.Api.Auth;

/// <summary>Lösenordshashning och regler på ett ställe.</summary>
public static class Passwords
{
    private static readonly PasswordHasher<User> Hasher = new();

    // Används när kontot inte finns, så att svarstiden inte avslöjar vilka konton som finns.
    private static readonly string DummyHash = Hasher.HashPassword(new User(), "dummy-password-for-timing");

    /// <summary>
    /// Regler: minst <paramref name="minLength"/> tecken, inte ett av de vanligaste lösenorden, inte en upprepning eller en rak talföljd
    /// och inte e-postadressen. Ingen krav på blandade tecken (längd är det som skyddar), och ingen kontroll mot läckta lösenord (kräver nätverk).
    /// </summary>
    public static string? Validate(string? password, int minLength, string? email = null)
    {
        if (password is null || password.Length < minLength) return $"Lösenordet måste vara minst {minLength} tecken.";
        if (password.Length > 200) return "Lösenordet är för långt.";

        var lower = password.ToLowerInvariant();
        if (Common.Contains(lower) || IsRepetitionOrSequence(lower)) return "Lösenordet är för vanligt. Välj något som är svårare att gissa.";
        if (!string.IsNullOrWhiteSpace(email))
        {
            var e = email.Trim().ToLowerInvariant();
            var local = e.Split('@')[0];
            if (lower == e || (local.Length >= 6 && lower == local)) return "Lösenordet får inte vara din e-postadress.";
        }
        return null;
    }

    private static bool IsRepetitionOrSequence(string s)
    {
        if (s.Distinct().Count() <= 2) return true;                          // aaaaaaaaaa, abababab
        var asc = true; var desc = true;
        for (var i = 1; i < s.Length; i++)
        {
            if (s[i] != s[i - 1] + 1) asc = false;
            if (s[i] != s[i - 1] - 1) desc = false;
        }
        return asc || desc;                                                  // 1234567890, abcdefghij, 0987654321
    }

    /// <summary>De vanligaste lösenorden som ändå är minst 10 tecken (kortare stoppas redan av längdkravet).</summary>
    private static readonly HashSet<string> Common = new(StringComparer.Ordinal)
    {
        "password123", "password1234", "passw0rd123", "1234567890", "12345678910", "123456789012", "qwertyuiop", "qwerty12345", "qwerty123456",
        "1q2w3e4r5t", "1qaz2wsx3edc", "iloveyou12", "iloveyou123", "letmein1234", "welcome123", "welcome1234", "administrator", "adminadmin",
        "admin12345", "abc1234567", "abcd123456", "monkey1234", "dragon12345", "football123", "baseball123", "superman123", "trustno1234",
        "changeme123", "changemenow", "lösenord123", "losenord123", "lösenord1234", "losenord1234", "hemligt123", "sverige1234", "spanska123",
        "0123456789", "9876543210", "0987654321", "1234567891", "1234567899", "1111111111", "0000000000", "password!!", "password12", "passwordpassword", "correcthorse", "letmeinplease",
    };


    public static string Hash(User user, string password) => Hasher.HashPassword(user, password);

    public static PasswordVerificationResult Verify(User? user, string? password) =>
        Hasher.VerifyHashedPassword(user ?? new User(), user?.PasswordHash ?? DummyHash, password ?? "");

    public static bool IsCorrect(User user, string? password) =>
        user.PasswordHash is not null && Verify(user, password) != PasswordVerificationResult.Failed;
}
