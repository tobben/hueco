using Cloze.Api.Services;

namespace Cloze.Api.Push;

/// <summary>
/// Kontroll av push-inställningarna vid uppstart (samma mönster som <see cref="Auth.SecretPolicy"/>). Påslaget utan nycklar i Production startar inte:
/// hellre ett tydligt fel vid start än påminnelser som tyst aldrig skickas.
/// </summary>
public static class PushPolicy
{
    public const string HowToGenerate = "Skapa ett nyckelpar med:  bash scripts/gen-vapid.sh mailto:du@example.com  (se docs/DEPLOY.md, avsnittet om påminnelser).";

    /// <summary>Null om inställningarna duger, annars ett felmeddelande som säger vad som saknas. Innehåller aldrig själva nycklarna.</summary>
    public static string? Check(PushOptions o, bool development)
    {
        if (!o.Enabled) return null;
        var hasPublic = !string.IsNullOrWhiteSpace(o.VapidPublicKey);
        var hasPrivate = !string.IsNullOrWhiteSpace(o.VapidPrivateKey);

        if (!development)
        {
            if (!hasPublic || !hasPrivate)
                return "Push__Enabled=true kräver Push__VapidPublicKey och Push__VapidPrivateKey (utan dem kan inga påminnelser skickas). " + HowToGenerate;
            if (o.AllowLocalEndpoints) return "Push__AllowLocalEndpoints är bara till för tester och får inte vara på i Production.";
        }
        // Nycklar som finns måste vara riktiga, även i Development: ett skrivfel ger annars bara en prenumeration som aldrig fungerar.
        if (hasPublic && hasPrivate)
        {
            try { VapidSigner.ParseKeyPair(o.VapidPublicKey, o.VapidPrivateKey); }
            catch (FormatException ex) { return $"Push__VapidPublicKey/Push__VapidPrivateKey duger inte: {ex.Message} " + HowToGenerate; }
        }
        else if (hasPublic && !IsValidPublicKey(o.VapidPublicKey))
            return "Push__VapidPublicKey är ingen giltig VAPID-nyckel (65 byte, base64url). " + HowToGenerate;
        else if (hasPrivate)
            return "Push__VapidPrivateKey är satt utan Push__VapidPublicKey. " + HowToGenerate;

        if (hasPublic && hasPrivate && !ValidSubject(o.Subject))
            return "Push__Subject måste vara en mailto:- eller https-adress (till exempel mailto:du@example.com): push-tjänsterna använder den för att nå dig vid problem.";
        return null;
    }

    public static bool ValidSubject(string? subject)
    {
        if (string.IsNullOrWhiteSpace(subject)) return false;
        if (subject.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)) return subject.Length > 10 && subject.Contains('@');
        return Uri.TryCreate(subject, UriKind.Absolute, out var u) && u.Scheme == Uri.UriSchemeHttps;
    }

    private static bool IsValidPublicKey(string key)
    {
        try
        {
            var b = WebPushCrypto.FromBase64Url(key);
            if (b.Length != WebPushCrypto.PublicKeyLength || b[0] != 0x04) return false;
            using var k = System.Security.Cryptography.ECDsa.Create(new System.Security.Cryptography.ECParameters
            {
                Curve = System.Security.Cryptography.ECCurve.NamedCurves.nistP256,
                Q = new System.Security.Cryptography.ECPoint { X = b[1..33], Y = b[33..65] },
            });
            return true;
        }
        catch (Exception ex) when (ex is FormatException or System.Security.Cryptography.CryptographicException) { return false; }
    }
}
