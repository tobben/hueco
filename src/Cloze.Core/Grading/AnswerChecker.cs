using System.Globalization;
using System.Text;

namespace Cloze.Core.Grading;

/// <summary>Rättar ett svar mot facit enligt specens regler.</summary>
public static class AnswerChecker
{
    public static Verdict Check(PlayMode mode, string? given, string expected)
    {
        if (string.IsNullOrWhiteSpace(given)) return Verdict.Shown;

        var g = Normalize(given);
        var e = Normalize(expected);

        if (g == e) return Verdict.Correct;

        // Flerval är ett tryck på ett färdigt alternativ: ingen släpphänthet.
        if (mode == PlayMode.Choice) return Verdict.Wrong;

        var gs = StripAccents(g);
        var es = StripAccents(e);
        if (gs == es) return Verdict.Accent;

        // Korta ord (≤3 tecken) skiljer sig för lätt med ett enda tecken, t.ex. "es" och "en".
        if (es.Length >= 4 && Levenshtein(gs, es) == 1) return Verdict.Almost;

        return Verdict.Wrong;
    }

    /// <summary>NFC, trimmat, enkla mellanrum och skiftlägesokänsligt.</summary>
    public static string Normalize(string s)
    {
        var nfc = s.Normalize(NormalizationForm.FormC).Trim();
        var collapsed = string.Join(' ', nfc.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return collapsed.ToLower(CultureInfo.GetCultureInfo("es-ES"));
    }

    /// <summary>
    /// Tar bort accenter och trema men behåller ñ: <i>año</i> och <i>ano</i> är olika ord,
    /// så den skillnaden ska inte räknas som en ursäktlig saknad accent.
    /// </summary>
    public static string StripAccents(string s)
    {
        var d = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(d.Length);
        foreach (var ch in d)
        {
            var cat = CharUnicodeInfo.GetUnicodeCategory(ch);
            if (cat == UnicodeCategory.NonSpacingMark)
            {
                if (ch == '̃' && sb.Length > 0 && (sb[^1] == 'n' || sb[^1] == 'N'))
                    sb.Append(ch); // behåll ñ
                continue;
            }
            sb.Append(ch);
        }
        return sb.ToString().Normalize(NormalizationForm.FormC);
    }

    public static int Levenshtein(string a, string b)
    {
        if (a == b) return 0;
        if (a.Length == 0) return b.Length;
        if (b.Length == 0) return a.Length;

        var prev = new int[b.Length + 1];
        var curr = new int[b.Length + 1];
        for (var j = 0; j <= b.Length; j++) prev[j] = j;

        for (var i = 1; i <= a.Length; i++)
        {
            curr[0] = i;
            for (var j = 1; j <= b.Length; j++)
            {
                var cost = a[i - 1] == b[j - 1] ? 0 : 1;
                curr[j] = Math.Min(Math.Min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
            }
            (prev, curr) = (curr, prev);
        }
        return prev[b.Length];
    }
}
