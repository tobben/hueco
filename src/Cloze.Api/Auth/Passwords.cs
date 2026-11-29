using Cloze.Data;
using Microsoft.AspNetCore.Identity;

namespace Cloze.Api.Auth;

/// <summary>Lösenordshashning och regler på ett ställe.</summary>
public static class Passwords
{
    private static readonly PasswordHasher<User> Hasher = new();

    // Används när kontot inte finns, så att svarstiden inte avslöjar vilka konton som finns.
    private static readonly string DummyHash = Hasher.HashPassword(new User(), "dummy-password-for-timing");

    public static string? Validate(string? password, int minLength)
    {
        if (password is null || password.Length < minLength) return $"Lösenordet måste vara minst {minLength} tecken.";
        if (password.Length > 200) return "Lösenordet är för långt.";
        return null;
    }

    public static string Hash(User user, string password) => Hasher.HashPassword(user, password);

    public static PasswordVerificationResult Verify(User? user, string? password) =>
        Hasher.VerifyHashedPassword(user ?? new User(), user?.PasswordHash ?? DummyHash, password ?? "");

    public static bool IsCorrect(User user, string? password) =>
        user.PasswordHash is not null && Verify(user, password) != PasswordVerificationResult.Failed;
}
