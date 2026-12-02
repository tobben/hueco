using System.Text;
using System.Text.RegularExpressions;

namespace Cloze.Core.Lexicon;

/// <summary>
/// Små, rena textverktyg för ordslagningen (ADR 0023): normalisering, accenter, tokenisering (samma ordbegrepp som klientens <c>chunkSentence</c>)
/// och Damerau-Levenshtein-avstånd för förslag.
/// </summary>
public static class SpanishText
{
    public const int MaxWordLength = 64;

    private const string Acute = "áéíóú";
    private const string Plain = "aeiou";

    /// <summary>Ett ord enligt klienten: bokstäver och kombinerande tecken. Allt annat (¿ ¡ , . siffror bindestreck) är inte ett ord.</summary>
    private static readonly Regex WordPattern = new(@"[\p{L}\p{M}]+", RegexOptions.Compiled);

    /// <summary>Trimmar, NFC och tar bort tecken som inte är bokstav eller siffra i början och slutet (¿ ¡ « " ( … , .). Ordets versaler behålls.</summary>
    public static string StripEdges(string? raw)
    {
        var s = (raw ?? "").Normalize(NormalizationForm.FormC).Trim();
        var from = 0;
        var to = s.Length;
        while (from < to && !char.IsLetterOrDigit(s[from])) from++;
        while (to > from && !char.IsLetterOrDigit(s[to - 1])) to--;
        // Ordningstal som 1º och 2ª och mått som 20% och 5€ är siffror med ett tecken efter: behåll det.
        if (to < s.Length && to > from && char.IsDigit(s[to - 1]) && s[to] is 'º' or 'ª' or '°' or '%' or '€' or '$') to++;
        return s[from..to];
    }

    /// <summary>Gemener (invariant) och NFC, utan skiljetecken i kanterna. Tom sträng om inget ord återstår.</summary>
    public static string Clean(string? raw) => StripEdges(raw).ToLowerInvariant();

    public static bool HasDigit(string s) => s.Any(char.IsDigit);

    /// <summary>Tar bort akuta accenter (á é í ó ú) och trema på u (ü). ñ rörs aldrig: <c>año</c> och <c>ano</c> är olika ord.</summary>
    public static string StripAccents(string s)
    {
        if (s.All(c => Acute.IndexOf(c) < 0 && c != 'ü')) return s;
        var sb = new StringBuilder(s.Length);
        foreach (var c in s)
        {
            var i = Acute.IndexOf(c);
            sb.Append(i >= 0 ? Plain[i] : c == 'ü' ? 'u' : c);
        }
        return sb.ToString();
    }

    public static bool IsVowel(char c) => "aeiouáéíóúü".IndexOf(c) >= 0;

    /// <summary>
    /// Ordet med och utan accent: ordet självt, ordet utan accenter, och ordet utan accenter med en akut accent på varje vokal (sista vokalen först).
    /// Utan dubbletter, i den ordningen. Fångar <c>dijo</c> och <c>dijó</c>, <c>nacion</c> och <c>nación</c>.
    /// </summary>
    public static IEnumerable<string> AccentVariants(string s)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal) { s };
        yield return s;
        var plain = StripAccents(s);
        if (seen.Add(plain)) yield return plain;
        for (var i = plain.Length - 1; i >= 0; i--)
        {
            var v = Plain.IndexOf(plain[i]);
            if (v < 0) continue;
            var accented = string.Concat(plain.AsSpan(0, i), Acute[v].ToString(), plain.AsSpan(i + 1));
            if (seen.Add(accented)) yield return accented;
        }
    }

    /// <summary>Ordens bokstavsföljder i en text, med teckenposition, så som klientens <c>chunkSentence</c> delar den.</summary>
    public static IEnumerable<(string Word, int Start)> Words(string text)
    {
        foreach (Match m in WordPattern.Matches(text)) yield return (m.Value, m.Index);
    }

    /// <summary>
    /// Orden i en mening så som klienten skickar dem till ordboken: ordet med sin egen stavning (versaler bevaras, så att servern kan se ett namn) och om det
    /// <c>Start</c>ar en mening (först i texten eller efter ett meningsslut eller en ny sats: . ! ? … ¿ ¡ :). En versal i meningens början betyder inget, en versal mitt i meningen är ett namn.
    /// </summary>
    public static IEnumerable<(string Word, bool Start)> SentenceLookupWords(string text)
    {
        var sentenceStart = true;
        var prevEnd = 0;
        foreach (var (word, start) in Words(text))
        {
            if (text.AsSpan(prevEnd, start - prevEnd).IndexOfAny(".!?…¿¡:") >= 0) sentenceStart = true;
            yield return (word, sentenceStart);
            sentenceStart = false;
            prevEnd = start + word.Length;
        }
    }

    /// <summary>Damerau-Levenshtein (optimal string alignment): infogning, borttagning, byte och byte av två intilliggande tecken kostar 1 var.</summary>
    public static int EditDistance(string a, string b, int max = int.MaxValue)
    {
        if (a == b) return 0;
        if (Math.Abs(a.Length - b.Length) > max) return max + 1;
        var d = new int[a.Length + 1, b.Length + 1];
        for (var i = 0; i <= a.Length; i++) d[i, 0] = i;
        for (var j = 0; j <= b.Length; j++) d[0, j] = j;
        for (var i = 1; i <= a.Length; i++)
        {
            for (var j = 1; j <= b.Length; j++)
            {
                var cost = a[i - 1] == b[j - 1] ? 0 : 1;
                var v = Math.Min(Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1), d[i - 1, j - 1] + cost);
                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) v = Math.Min(v, d[i - 2, j - 2] + 1);
                d[i, j] = v;
            }
        }
        return d[a.Length, b.Length];
    }
}
