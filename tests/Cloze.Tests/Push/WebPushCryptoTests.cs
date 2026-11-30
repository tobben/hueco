using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Cloze.Api.Push;
using Cloze.Api.Services;
using Xunit;

namespace Cloze.Tests.Push;

/// <summary>Webbpush-krypteringen (RFC 8291, bilaga A), VAPID (RFC 8292) och push-policyn vid uppstart.</summary>
public class WebPushCryptoTests
{
    // RFC 8291, bilaga A: "Example of Push Message Encryption". Alla värden är base64url.
    private const string AsPrivate = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
    private const string AsPublic = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    private const string UaPrivate = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
    private const string UaPublic = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    private const string AuthSecret = "BTBZMqHH6r4Tts7J_aSIgg";
    private const string Salt = "DGv6ra1nlYgDCS1FRnbzlw";
    private const string Message = "When I grow up, I want to be a watermelon";
    private const string ExpectedBody =
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A" +
        "_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";

    private static byte[] B(string s) => WebPushCrypto.FromBase64Url(s);

    private static ECDiffieHellman Key(string priv, string pub)
    {
        var p = B(pub);
        return ECDiffieHellman.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, D = B(priv), Q = new ECPoint { X = p[1..33], Y = p[33..65] } });
    }

    [Fact]
    public void Encryption_matches_the_RFC_8291_test_vector()
    {
        using var asKey = Key(AsPrivate, AsPublic);
        var body = WebPushCrypto.Encrypt(Encoding.UTF8.GetBytes(Message), B(UaPublic), B(AuthSecret), asKey, B(Salt));
        Assert.Equal(ExpectedBody, WebPushCrypto.ToBase64Url(body));
    }

    [Fact]
    public void The_receiver_can_decrypt_what_a_random_sender_produced()
    {
        // Mottagarsidan enligt RFC 8291 avsnitt 4 (användarens webbläsare), skriven från specen och oberoende av Encrypt.
        using var ua = Key(UaPrivate, UaPublic);
        var plain = JsonSerializer.SerializeToUtf8Bytes(new { title = "Hueco", body = "12 kort väntar på repetition. Ta en kort runda?", url = "/" });
        var body = WebPushCrypto.Encrypt(plain, B(UaPublic), B(AuthSecret));

        Assert.Equal(WebPushCrypto.HeaderLength + plain.Length + 1 + 16, body.Length);
        var salt = body[..16];
        Assert.Equal(4096u, System.Buffers.Binary.BinaryPrimitives.ReadUInt32BigEndian(body.AsSpan(16, 4)));
        Assert.Equal(65, body[20]);
        var asPublic = body[21..86];
        using var asPub = ECDiffieHellman.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = asPublic[1..33], Y = asPublic[33..65] } });
        var secret = ua.DeriveRawSecretAgreement(asPub.PublicKey);
        var ikm = HKDF.Expand(HashAlgorithmName.SHA256, HKDF.Extract(HashAlgorithmName.SHA256, secret, B(AuthSecret)), 32,
            [.. Encoding.ASCII.GetBytes("WebPush: info\0"), .. B(UaPublic), .. asPublic]);
        var prk = HKDF.Extract(HashAlgorithmName.SHA256, ikm, salt);
        var cek = HKDF.Expand(HashAlgorithmName.SHA256, prk, 16, Encoding.ASCII.GetBytes("Content-Encoding: aes128gcm\0"));
        var nonce = HKDF.Expand(HashAlgorithmName.SHA256, prk, 12, Encoding.ASCII.GetBytes("Content-Encoding: nonce\0"));
        var cipher = body[86..^16];
        var tag = body[^16..];
        var record = new byte[cipher.Length];
        using (var gcm = new AesGcm(cek, 16)) gcm.Decrypt(nonce, cipher, tag, record);
        Assert.Equal(0x02, record[^1]);
        Assert.Equal(plain, record[..^1]);
    }

    [Fact]
    public void Two_messages_never_share_salt_or_sender_key()
    {
        var a = WebPushCrypto.Encrypt("x"u8, B(UaPublic), B(AuthSecret));
        var b = WebPushCrypto.Encrypt("x"u8, B(UaPublic), B(AuthSecret));
        Assert.NotEqual(a[..16], b[..16]);
        Assert.NotEqual(a[21..86], b[21..86]);
    }

    [Fact]
    public void Bad_inputs_are_rejected_before_anything_is_sent()
    {
        Assert.Throws<ArgumentException>(() => WebPushCrypto.Encrypt(new byte[WebPushCrypto.MaxPlaintext + 1], B(UaPublic), B(AuthSecret)));
        Assert.Equal(3993, WebPushCrypto.MaxPlaintext);   // RFC 8291 avsnitt 4
        Assert.Equal(4096, WebPushCrypto.Encrypt(new byte[WebPushCrypto.MaxPlaintext], B(UaPublic), B(AuthSecret)).Length);
        Assert.Throws<ArgumentException>(() => WebPushCrypto.Encrypt("x"u8, B(UaPublic)[..64], B(AuthSecret)));
        Assert.Throws<ArgumentException>(() => WebPushCrypto.Encrypt("x"u8, B(UaPublic), B(AuthSecret)[..15]));
        var offCurve = B(UaPublic); offCurve[40] ^= 0xFF;
        Assert.ThrowsAny<CryptographicException>(() => WebPushCrypto.Encrypt("x"u8, offCurve, B(AuthSecret)));
    }

    // ---------- VAPID ----------

    [Fact]
    public void Vapid_header_carries_a_valid_ES256_jwt_for_the_push_service_origin()
    {
        var (pub, priv) = VapidSigner.Generate();
        var signer = new VapidSigner(pub, priv, "mailto:ops@hueco.example");
        var now = new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);
        var header = signer.AuthorizationHeader(new Uri("https://web.push.apple.com/QGMy6o0x/secret-path?x=1"), now);

        Assert.StartsWith("vapid t=", header);
        var parts = header["vapid t=".Length..].Split(", k=");
        Assert.Equal(pub, parts[1]);
        var jwt = parts[0].Split('.');
        Assert.Equal(3, jwt.Length);
        Assert.Equal("""{"typ":"JWT","alg":"ES256"}""", Encoding.UTF8.GetString(B(jwt[0])));
        var claims = JsonDocument.Parse(B(jwt[1])).RootElement;
        Assert.Equal("https://web.push.apple.com", claims.GetProperty("aud").GetString());   // utan sökväg: den är en hemlighet
        Assert.Equal("mailto:ops@hueco.example", claims.GetProperty("sub").GetString());
        var exp = claims.GetProperty("exp").GetInt64();
        Assert.True(exp > now.ToUnixTimeSeconds() && exp - now.ToUnixTimeSeconds() <= 24 * 3600);   // RFC 8292: högst 24 timmar

        // Signaturen är rå r||s (64 byte) och går att kontrollera med den publika nyckeln.
        var sig = B(jwt[2]);
        Assert.Equal(64, sig.Length);
        var pk = B(pub);
        using var verifier = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = pk[1..33], Y = pk[33..65] } });
        Assert.True(verifier.VerifyData(Encoding.ASCII.GetBytes($"{jwt[0]}.{jwt[1]}"), sig, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation));
        Assert.False(verifier.VerifyData(Encoding.ASCII.GetBytes($"{jwt[0]}.{jwt[1]}x"), sig, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation));
    }

    [Fact]
    public void Key_pairs_are_checked_for_length_curve_and_match()
    {
        var (pub, priv) = VapidSigner.Generate();
        var (pub2, priv2) = VapidSigner.Generate();
        Assert.Equal(87, pub.Length);   // 65 byte som base64url
        Assert.Equal(43, priv.Length);  // 32 byte
        VapidSigner.ParseKeyPair(pub, priv);
        Assert.Throws<FormatException>(() => VapidSigner.ParseKeyPair(pub, priv2));        // hör inte ihop
        Assert.Throws<FormatException>(() => VapidSigner.ParseKeyPair(pub2, "kort"));
        Assert.Throws<FormatException>(() => VapidSigner.ParseKeyPair("inte base64!", priv));
        Assert.Throws<FormatException>(() => VapidSigner.ParseKeyPair(pub[..80], priv));
    }

    // ---------- policy ----------

    private static PushOptions Good(Action<PushOptions>? tweak = null)
    {
        var (pub, priv) = VapidSigner.Generate();
        var o = new PushOptions { Enabled = true, VapidPublicKey = pub, VapidPrivateKey = priv, Subject = "mailto:ops@hueco.example" };
        tweak?.Invoke(o);
        return o;
    }

    [Fact]
    public void Policy_refuses_enabled_push_without_keys_in_production_but_allows_it_in_development()
    {
        Assert.Null(PushPolicy.Check(new PushOptions(), development: false));   // av = inget krav
        var noKeys = new PushOptions { Enabled = true };
        var err = PushPolicy.Check(noKeys, development: false);
        Assert.NotNull(err);
        Assert.Contains("Push__VapidPrivateKey", err);
        Assert.Contains("gen-vapid.sh", err);
        Assert.Null(PushPolicy.Check(noKeys, development: true));

        Assert.NotNull(PushPolicy.Check(Good(o => o.VapidPrivateKey = ""), development: false));
        Assert.Null(PushPolicy.Check(Good(), development: false));
    }

    [Fact]
    public void Policy_checks_subject_key_match_and_test_only_switches_without_echoing_the_keys()
    {
        Assert.Contains("Push__Subject", PushPolicy.Check(Good(o => o.Subject = ""), development: false));
        Assert.Contains("Push__Subject", PushPolicy.Check(Good(o => o.Subject = "ops@hueco.example"), development: false));
        Assert.Null(PushPolicy.Check(Good(o => o.Subject = "https://hueco.example/kontakt"), development: false));
        Assert.Contains("Push__AllowLocalEndpoints", PushPolicy.Check(Good(o => o.AllowLocalEndpoints = true), development: false));
        Assert.Null(PushPolicy.Check(Good(o => o.AllowLocalEndpoints = true), development: true));

        var wrong = Good(o => o.VapidPrivateKey = VapidSigner.Generate().Private);
        var msg = PushPolicy.Check(wrong, development: true)!;   // felaktiga nycklar nekas överallt
        Assert.Contains("hör inte ihop", msg);
        Assert.DoesNotContain(wrong.VapidPrivateKey, msg);
        Assert.NotNull(PushPolicy.Check(new PushOptions { Enabled = true, VapidPublicKey = "inte-en-nyckel" }, development: true));
    }

    // ---------- push-tjänstens svar och skyddet mot interna adresser ----------

    [Theory]
    [InlineData(201, PushOutcome.Delivered)]
    [InlineData(200, PushOutcome.Delivered)]
    [InlineData(404, PushOutcome.Gone)]
    [InlineData(410, PushOutcome.Gone)]
    [InlineData(429, PushOutcome.Transient)]
    [InlineData(500, PushOutcome.Transient)]
    [InlineData(503, PushOutcome.Transient)]
    [InlineData(400, PushOutcome.Rejected)]
    [InlineData(401, PushOutcome.Rejected)]
    [InlineData(403, PushOutcome.Rejected)]
    [InlineData(413, PushOutcome.Rejected)]
    [InlineData(302, PushOutcome.Rejected)]
    public void Responses_are_classified(int status, PushOutcome expected) =>
        Assert.Equal(expected, WebPushSender.Classify((HttpStatusCode)status, null, DateTimeOffset.UnixEpoch).Outcome);

    [Fact]
    public void Retry_After_is_read_as_seconds_or_as_a_date()
    {
        var now = new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);
        Assert.Equal(TimeSpan.FromSeconds(120), WebPushSender.Classify(HttpStatusCode.TooManyRequests, new RetryConditionHeaderValue(TimeSpan.FromSeconds(120)), now).RetryAfter);
        Assert.Equal(TimeSpan.FromMinutes(5), WebPushSender.Classify(HttpStatusCode.ServiceUnavailable, new RetryConditionHeaderValue(now.AddMinutes(5)), now).RetryAfter);
        Assert.Null(WebPushSender.Classify(HttpStatusCode.TooManyRequests, new RetryConditionHeaderValue(now.AddMinutes(-5)), now).RetryAfter);
        Assert.Equal(TimeSpan.FromMinutes(1), ReminderDispatcher.Backoff(1, null));
        Assert.Equal(TimeSpan.FromMinutes(30), ReminderDispatcher.Backoff(9, null));
        Assert.Equal(TimeSpan.FromMinutes(10), ReminderDispatcher.Backoff(1, TimeSpan.FromMinutes(10)));
        Assert.Equal(TimeSpan.FromHours(1), ReminderDispatcher.Backoff(1, TimeSpan.FromDays(2)));   // aldrig längre än en timme
    }

    [Theory]
    [InlineData("127.0.0.1", false)]
    [InlineData("10.1.2.3", false)]
    [InlineData("172.16.0.1", false)]
    [InlineData("172.32.0.1", true)]
    [InlineData("192.168.1.1", false)]
    [InlineData("169.254.169.254", false)]   // molnens metadata-adress
    [InlineData("100.64.0.1", false)]
    [InlineData("0.0.0.0", false)]
    [InlineData("::1", false)]
    [InlineData("fe80::1", false)]
    [InlineData("fd00::1", false)]
    [InlineData("::ffff:10.0.0.1", false)]
    [InlineData("17.253.144.10", true)]       // Apple
    [InlineData("142.250.74.74", true)]
    [InlineData("2a00:1450:4001:81b::200a", true)]
    public void Only_public_addresses_are_allowed_as_push_endpoints(string ip, bool expected) =>
        Assert.Equal(expected, WebPushSender.IsPublic(IPAddress.Parse(ip)));

    [Fact]
    public async Task A_private_endpoint_is_never_connected_to()
    {
        var o = new PushOptions { TimeoutSeconds = 5 };
        using var http = new HttpClient(WebPushSender.CreateHandler(o));
        var ex = await Assert.ThrowsAsync<HttpRequestException>(() => http.GetAsync("https://127.0.0.1:9/"));
        Assert.IsType<PushEndpointBlockedException>(ex.GetBaseException());
    }
}
