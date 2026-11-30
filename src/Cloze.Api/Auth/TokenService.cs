using System.IdentityModel.Tokens.Jwt;
using System.Security.Cryptography;
using System.Text;
using Cloze.Data;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace Cloze.Api.Auth;

public sealed class TokenService(IOptions<AuthOptions> options, TimeProvider clock)
{
    private readonly AuthOptions _o = options.Value;

    public static SymmetricSecurityKey KeyFrom(string signingKey) => new(Encoding.UTF8.GetBytes(signingKey));

    public (string Token, DateTime ExpiresAt) CreateAccessToken(User user)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var expires = now.AddMinutes(_o.AccessTokenMinutes);
        var jwt = new JwtSecurityToken(
            _o.Issuer,
            _o.Audience,
            [
                new System.Security.Claims.Claim("sub", user.Id.ToString()),
                new System.Security.Claims.Claim("email", user.Email),
                // Rollen ligger MEDVETET inte i token: den läses från databasen och konfigurationen vid varje anrop (se RoleResolver).
                new System.Security.Claims.Claim("jti", Guid.NewGuid().ToString("N")),
                // Utfärdad-tid i hela sekunder. Jämförs mot User.SessionsValidFrom så att logout-all och lösenordsbyte slår igenom direkt.
                new System.Security.Claims.Claim("iat", new DateTimeOffset(now, TimeSpan.Zero).ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture), System.Security.Claims.ClaimValueTypes.Integer64),
            ],
            notBefore: null, // bara exp behövs; en nbf skulle avvisa tokens vid klockskillnader
            expires: expires,
            signingCredentials: new SigningCredentials(KeyFrom(_o.SigningKey), SecurityAlgorithms.HmacSha256));
        return (new JwtSecurityTokenHandler().WriteToken(jwt), expires);
    }

    /// <summary>Slumpmässig token (256 bit) och dess hash. Bara hashen lagras.</summary>
    public (string Token, string Hash) NewRefreshToken()
    {
        var token = Base64Url(RandomNumberGenerator.GetBytes(32));
        return (token, Hash(token));
    }

    public static string Hash(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
