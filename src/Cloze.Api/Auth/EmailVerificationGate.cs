using Microsoft.Extensions.Options;

namespace Cloze.Api.Auth;

/// <summary>
/// När <see cref="AuthOptions.RequireVerifiedEmail"/> är på får en användare med obekräftad adress bara hämta sin profil,
/// skicka om verifieringsmejlet, logga ut och hantera sitt konto. Övningsfunktionerna ger 403 med koden <c>email_not_verified</c>.
/// </summary>
public sealed class EmailVerificationGate(RequestDelegate next, IOptions<AuthOptions> options)
{
    public const string VerifiedItem = "hueco.emailVerified";

    public async Task InvokeAsync(HttpContext ctx)
    {
        if (options.Value.RequireVerifiedEmail
            && ctx.Items.TryGetValue(VerifiedItem, out var v) && v is false
            && ctx.Request.Path.StartsWithSegments("/api/v1")
            && !Allowed(ctx.Request))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            await ctx.Response.WriteAsJsonAsync(new ErrorDto("Bekräfta din e-postadress först.", "email_not_verified"));
            return;
        }
        await next(ctx);
    }

    /// <summary>
    /// Allt som rör kontot självt (/me och under) fungerar alltid: man måste kunna rätta en felskriven adress, byta lösenord, hämta sin
    /// data och radera kontot utan att först bekräfta. Det är övningsfunktionerna som spärras.
    /// </summary>
    private static bool Allowed(HttpRequest r) =>
        r.Path.StartsWithSegments("/api/v1/auth") || r.Path.StartsWithSegments("/api/v1/me");
}
