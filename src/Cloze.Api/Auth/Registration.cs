using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Auth;

/// <summary>Vem som får skapa konto. Se docs/adr/0008-registrering-och-inbjudningskoder.md.</summary>
public enum RegistrationMode { Open, Invite, Closed }

/// <summary>Varför en registrering nekades. Kodsträngarna är en del av API-kontraktet.</summary>
public enum RegistrationDenial { InviteRequired, Closed }

/// <summary>Tolkning och kontroll av registreringsinställningarna vid uppstart.</summary>
public static class RegistrationPolicy
{
    /// <summary>Kortaste inbjudningskod utanför Development. Koden är det enda som skyddar mot främlingar, så den ska inte gå att gissa.</summary>
    public const int MinInviteCodeLength = 12;

    public const string HowToGenerate = "Skapa en med:  openssl rand -base64 12 | tr '+/' '-_'";

    public static string ToWire(RegistrationMode m) => m switch
    {
        RegistrationMode.Open => "open",
        RegistrationMode.Invite => "invite",
        _ => "closed",
    };

    /// <summary>
    /// Läget ur konfigurationen. Tomt värde ger standard: <c>open</c> i Development, annars <c>invite</c> (alltså även i Staging och Production).
    /// Null om värdet är ogiltigt, och då är <paramref name="error"/> ett felmeddelande.
    /// </summary>
    public static RegistrationMode? Resolve(string? configured, bool development, out string? error)
    {
        error = null;
        var v = configured?.Trim().ToLowerInvariant();
        switch (v)
        {
            case null or "": return development ? RegistrationMode.Open : RegistrationMode.Invite;
            case "open": return RegistrationMode.Open;
            case "invite": return RegistrationMode.Invite;
            case "closed": return RegistrationMode.Closed;
            default:
                error = $"Auth:RegistrationMode har ett ogiltigt värde ('{configured!.Trim()}'). Giltiga värden: open (alla får registrera sig), " +
                        "invite (kräver inbjudningskod) och closed (ingen ny registrering). Tomt värde ger invite utanför Development.";
                return null;
        }
    }

    /// <summary>Kontrollerar läget och inbjudningskoderna. Null om allt är i sin ordning. Felmeddelandena nämner aldrig själva koden.</summary>
    public static string? Validate(AuthOptions o, bool development)
    {
        if (Resolve(o.RegistrationMode, development, out var modeError) is null) return modeError;
        if (development) return null;
        for (var i = 0; i < o.InviteCodes.Length; i++)
        {
            var code = (o.InviteCodes[i] ?? "").Trim();
            if (code.Length == 0) continue;   // tomma platser ignoreras (compose skickar tomma variabler vidare)
            if (code.Length < MinInviteCodeLength)
                return $"Auth:InviteCodes:{i} är för kort: en inbjudningskod måste vara minst {MinInviteCodeLength} tecken utanför Development. " + HowToGenerate;
            if (SecretPolicy.IsPlaceholderOrWeak(code))
                return $"Auth:InviteCodes:{i} är en känd platshållare eller har för låg variation. En inbjudningskod är en hemlighet. " + HowToGenerate;
        }
        return null;
    }
}

/// <summary>
/// Avgör om en registrering får gå vidare. Singleton: koderna hashas en gång vid uppstart (byte av kod kräver omstart, se ADR 0008).
/// Kodjämförelsen sker i konstant tid (SHA-256 av båda sidor och <see cref="CryptographicOperations.FixedTimeEquals"/>, så att
/// varken innehåll eller längd påverkar tiden), och går igenom ALLA koder utan att avbryta vid första träffen.
/// </summary>
public sealed class RegistrationGate
{
    private readonly byte[][] _codeHashes;
    private readonly HashSet<string> _admins;

    public RegistrationMode Mode { get; }

    public RegistrationGate(IOptions<AuthOptions> options, Microsoft.Extensions.Hosting.IHostEnvironment env)
    {
        var o = options.Value;
        var development = env.IsDevelopment();
        if (RegistrationPolicy.Validate(o, development) is { } error) throw new InvalidOperationException(error);
        Mode = RegistrationPolicy.Resolve(o.RegistrationMode, development, out _)!.Value;
        _codeHashes = o.InviteCodes.Select(c => (c ?? "").Trim()).Where(c => c.Length > 0).Select(Hash).ToArray();
        _admins = o.AdminEmails.Select(Normalize).Where(e => e.Length > 0).ToHashSet();
    }

    /// <summary>Null om registreringen får gå vidare. Adresser i AdminEmails får alltid registrera sig, så att den första administratören kan skapas.</summary>
    public RegistrationDenial? Check(string? email, string? inviteCode)
    {
        if (Mode == RegistrationMode.Open) return null;
        if (_admins.Contains(Normalize(email))) return null;
        if (Mode == RegistrationMode.Closed) return RegistrationDenial.Closed;
        return CodeMatches(inviteCode) ? null : RegistrationDenial.InviteRequired;
    }

    private bool CodeMatches(string? supplied)
    {
        var candidate = Hash((supplied ?? "").Trim());
        var match = false;
        foreach (var h in _codeHashes) match |= CryptographicOperations.FixedTimeEquals(candidate, h);   // inget kortslutande || här
        return match;
    }

    private static byte[] Hash(string s) => SHA256.HashData(Encoding.UTF8.GetBytes(s));
    private static string Normalize(string? email) => (email ?? "").Trim().ToLowerInvariant();
}
