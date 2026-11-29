using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;

namespace Cloze.Api;

public class ApiKeyOptions
{
    /// <summary>Tom nyckel = öppet API (endast för utveckling).</summary>
    public string ApiKey { get; set; } = "";
}

/// <summary>Allt under /api ligger bakom en enda nyckel eftersom appen bara har en användare.</summary>
public class ApiKeyMiddleware(RequestDelegate next, IOptions<ApiKeyOptions> options)
{
    public const string HeaderName = "X-Api-Key";
    private readonly byte[] _expected = Encoding.UTF8.GetBytes(options.Value.ApiKey ?? "");

    public async Task InvokeAsync(HttpContext ctx)
    {
        if (_expected.Length > 0 && ctx.Request.Path.StartsWithSegments("/api")
            && !HttpMethods.IsOptions(ctx.Request.Method))
        {
            var given = Encoding.UTF8.GetBytes(ctx.Request.Headers[HeaderName].ToString());
            if (!CryptographicOperations.FixedTimeEquals(given, _expected))
            {
                ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
                await ctx.Response.WriteAsJsonAsync(new { error = "Ogiltig eller saknad API-nyckel." });
                return;
            }
        }
        await next(ctx);
    }
}
