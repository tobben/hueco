using Cloze.Data;

namespace Cloze.Api.Auth;

/// <summary>
/// Vilken roll en användare har JUST NU. Räknas ut vid varje anrop ur konfigurationen och databasen, aldrig ur token:
/// admin kräver att adressen står i <see cref="AuthOptions.AdminEmails"/> OCH är verifierad. Annars kunde den som först
/// registrerade en admin-adress utan att äga den få rollen.
/// </summary>
public static class RoleResolver
{
    public static string For(string email, DateTime? emailVerifiedAt, AuthOptions o) =>
        emailVerifiedAt is not null && o.AdminEmails.Contains(email, StringComparer.OrdinalIgnoreCase) ? Roles.Admin : Roles.User;

    public static string For(User user, AuthOptions o) => For(user.Email, user.EmailVerifiedAt, o);
}
