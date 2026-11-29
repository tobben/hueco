using Cloze.Data;

namespace Cloze.Api.Auth;

/// <summary>Läser användarens id ur <c>sub</c> i access-token.</summary>
public sealed class HttpCurrentUser(IHttpContextAccessor accessor) : ICurrentUser
{
    public Guid? UserId =>
        Guid.TryParse(accessor.HttpContext?.User.FindFirst("sub")?.Value, out var id) ? id : null;
}

public static class CurrentUserExtensions
{
    public static Guid Required(this ICurrentUser user) =>
        user.UserId ?? throw new InvalidOperationException("Ingen inloggad användare.");
}
