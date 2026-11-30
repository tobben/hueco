using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;

namespace Cloze.Api.Push;

/// <summary>
/// Webbpush-kryptering enligt RFC 8291 (innehållskodning <c>aes128gcm</c>, RFC 8188), på .NET:s inbyggda kryptografi:
/// ECDH P-256, HKDF-SHA-256 och AES-128-GCM. Ett meddelande får en enda post (högst 3993 byte klartext), vilket räcker gott för en notis.
/// Provas mot testvektorn i RFC 8291, bilaga A (<c>WebPushCryptoTests</c>).
/// </summary>
public static class WebPushCrypto
{
    public const int PublicKeyLength = 65;
    public const int SaltLength = 16;
    public const int RecordSize = 4096;
    /// <summary>Huvudet: salt (16) + record size (4) + id-längd (1) + avsändarens publika nyckel (65).</summary>
    public const int HeaderLength = SaltLength + 4 + 1 + PublicKeyLength;
    /// <summary>Push-tjänsterna tar emot högst 4096 byte. Av det går huvudet (86), avgränsaren (1) och GCM-taggen (16) åt.</summary>
    public const int MaxPlaintext = RecordSize - HeaderLength - 1 - 16;

    /// <summary>Krypterar med en ny efemär nyckel och ett slumpat salt.</summary>
    public static byte[] Encrypt(ReadOnlySpan<byte> plaintext, byte[] uaPublic, byte[] authSecret)
    {
        using var asKey = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        return Encrypt(plaintext, uaPublic, authSecret, asKey, RandomNumberGenerator.GetBytes(SaltLength));
    }

    /// <summary>Som ovan men med given avsändarnyckel och salt (för testvektorn). <paramref name="uaPublic"/> är mottagarens 65 byte långa okomprimerade P-256-punkt.</summary>
    public static byte[] Encrypt(ReadOnlySpan<byte> plaintext, byte[] uaPublic, byte[] authSecret, ECDiffieHellman asKey, byte[] salt)
    {
        if (plaintext.Length > MaxPlaintext) throw new ArgumentException($"Meddelandet är längre än {MaxPlaintext} byte.", nameof(plaintext));
        if (uaPublic.Length != PublicKeyLength || uaPublic[0] != 0x04) throw new ArgumentException("p256dh måste vara en okomprimerad P-256-punkt (65 byte).", nameof(uaPublic));
        if (authSecret.Length != 16) throw new ArgumentException("auth måste vara 16 byte.", nameof(authSecret));
        if (salt.Length != SaltLength) throw new ArgumentException("salt måste vara 16 byte.", nameof(salt));

        using var ua = ECDiffieHellman.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint { X = uaPublic[1..33], Y = uaPublic[33..65] },
        });
        var asPublic = PublicPoint(asKey);
        var ecdhSecret = asKey.DeriveRawSecretAgreement(ua.PublicKey);

        // RFC 8291 avsnitt 3.4: nyckelmaterialet binds till båda publika nycklarna och till mottagarens auth-hemlighet.
        var prkKey = HKDF.Extract(HashAlgorithmName.SHA256, ecdhSecret, authSecret);
        var keyInfo = Concat(Encoding.ASCII.GetBytes("WebPush: info\0"), uaPublic, asPublic);
        var ikm = HKDF.Expand(HashAlgorithmName.SHA256, prkKey, 32, keyInfo);

        // RFC 8188 avsnitt 2.2-2.3.
        var prk = HKDF.Extract(HashAlgorithmName.SHA256, ikm, salt);
        var cek = HKDF.Expand(HashAlgorithmName.SHA256, prk, 16, Encoding.ASCII.GetBytes("Content-Encoding: aes128gcm\0"));
        var nonce = HKDF.Expand(HashAlgorithmName.SHA256, prk, 12, Encoding.ASCII.GetBytes("Content-Encoding: nonce\0"));

        // Sista (och enda) posten avgränsas med 0x02. Ingen utfyllnad.
        var record = new byte[plaintext.Length + 1];
        plaintext.CopyTo(record);
        record[^1] = 0x02;

        var body = new byte[HeaderLength + record.Length + 16];
        salt.CopyTo(body, 0);
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(body.AsSpan(SaltLength, 4), RecordSize);
        body[SaltLength + 4] = PublicKeyLength;
        asPublic.CopyTo(body, SaltLength + 5);
        using (var gcm = new AesGcm(cek, 16))
            gcm.Encrypt(nonce, record, body.AsSpan(HeaderLength, record.Length), body.AsSpan(HeaderLength + record.Length, 16));
        return body;
    }

    /// <summary>Okomprimerad punkt (0x04 || X || Y, 65 byte) för en P-256-nyckel.</summary>
    public static byte[] PublicPoint(ECDiffieHellman key)
    {
        var q = key.ExportParameters(false).Q;
        return Concat([0x04], Pad32(q.X!), Pad32(q.Y!));
    }

    public static byte[] Pad32(byte[] v) => v.Length == 32 ? v : v.Length < 32 ? [.. new byte[32 - v.Length], .. v] : throw new CryptographicException("Ogiltig koordinat.");

    public static byte[] Concat(params byte[][] parts) => [.. parts.SelectMany(p => p)];

    /// <summary>base64url (med eller utan utfyllnad) till byte. Kastar FormatException vid ogiltig indata.</summary>
    public static byte[] FromBase64Url(string s) => Base64Url.DecodeFromChars(s.Trim().TrimEnd('='));

    public static string ToBase64Url(ReadOnlySpan<byte> b) => Base64Url.EncodeToString(b);
}
