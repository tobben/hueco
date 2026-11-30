using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Cloze.Api.Push;

/// <summary>
/// VAPID (RFC 8292): applikationsservern bevisar vem den är för push-tjänsten med en ES256-signerad JWT. Nycklarna är ett P-256-par:
/// den publika (65 byte, base64url) ger klienten till <c>applicationServerKey</c>, den privata (32 byte, base64url) stannar på servern.
/// </summary>
public sealed class VapidSigner
{
    private readonly ECParameters _key;
    private readonly string _subject;
    public string PublicKey { get; }

    public VapidSigner(string publicKey, string privateKey, string subject)
    {
        _key = ParseKeyPair(publicKey, privateKey);
        _subject = subject;
        PublicKey = WebPushCrypto.ToBase64Url(WebPushCrypto.Concat([0x04], _key.Q.X!, _key.Q.Y!));
    }

    /// <summary>Tolkar och kontrollerar nyckelparet: rätt längd, giltig punkt på kurvan och att den privata nyckeln hör till den publika.</summary>
    public static ECParameters ParseKeyPair(string publicKey, string privateKey)
    {
        byte[] pub, d;
        try { pub = WebPushCrypto.FromBase64Url(publicKey); d = WebPushCrypto.FromBase64Url(privateKey); }
        catch (FormatException) { throw new FormatException("VAPID-nycklarna måste vara base64url."); }
        if (pub.Length != WebPushCrypto.PublicKeyLength || pub[0] != 0x04) throw new FormatException("Den publika VAPID-nyckeln måste vara 65 byte (okomprimerad P-256-punkt).");
        if (d.Length != 32) throw new FormatException("Den privata VAPID-nyckeln måste vara 32 byte.");
        var p = new ECParameters { Curve = ECCurve.NamedCurves.nistP256, D = d, Q = new ECPoint { X = pub[1..33], Y = pub[33..65] } };
        try
        {
            // ImportParameters kontrollerar inte alltid att D och Q hör ihop: härled punkten ur D och jämför.
            using var fromD = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, D = d });
            var q = fromD.ExportParameters(false).Q;
            if (!WebPushCrypto.Pad32(q.X!).AsSpan().SequenceEqual(p.Q.X) || !WebPushCrypto.Pad32(q.Y!).AsSpan().SequenceEqual(p.Q.Y))
                throw new FormatException("Den privata och den publika VAPID-nyckeln hör inte ihop.");
            using var check = ECDsa.Create(p);   // punkten måste ligga på kurvan
        }
        catch (CryptographicException ex) { throw new FormatException("VAPID-nycklarna är inte ett giltigt P-256-par.", ex); }
        return p;
    }

    /// <summary>Värdet för <c>Authorization</c>-huvudet: <c>vapid t=&lt;jwt&gt;, k=&lt;publik nyckel&gt;</c> (RFC 8292 avsnitt 3).</summary>
    public string AuthorizationHeader(Uri endpoint, DateTimeOffset now)
    {
        var audience = endpoint.GetLeftPart(UriPartial.Authority);   // schema + värd + port, utan sökväg
        var header = Segment(new { typ = "JWT", alg = "ES256" });
        var claims = Segment(new { aud = audience, exp = now.AddHours(12).ToUnixTimeSeconds(), sub = _subject });   // exp högst 24 h framåt
        var signingInput = $"{header}.{claims}";
        using var ecdsa = ECDsa.Create(_key);
        var sig = ecdsa.SignData(Encoding.ASCII.GetBytes(signingInput), HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        return $"vapid t={signingInput}.{WebPushCrypto.ToBase64Url(sig)}, k={PublicKey}";
    }

    private static string Segment(object o) => WebPushCrypto.ToBase64Url(JsonSerializer.SerializeToUtf8Bytes(o));

    /// <summary>Ett nytt nyckelpar (publik, privat), båda base64url. Samma sak gör <c>scripts/gen-vapid.sh</c>.</summary>
    public static (string Public, string Private) Generate()
    {
        using var k = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var p = k.ExportParameters(true);
        return (WebPushCrypto.ToBase64Url(WebPushCrypto.Concat([0x04], WebPushCrypto.Pad32(p.Q.X!), WebPushCrypto.Pad32(p.Q.Y!))), WebPushCrypto.ToBase64Url(WebPushCrypto.Pad32(p.D!)));
    }
}
