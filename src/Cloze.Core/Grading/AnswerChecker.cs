using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Cloze.Core.Grading;

/// <summary>Rättar ett svar mot facit enligt specens regler.</summary>
public static partial class AnswerChecker
{
    /// <summary>Som <see cref="Grade"/> men bara verdict. Utan ordlista och alternativ (förlåtande accenter; ett nära svar är alltid <c>almost</c>).</summary>
    /// <param name="reference">Hela referensmeningen. Behövs bara i Översätt, där svaret måste vara en mening (se <see cref="MinTranslateWords"/>).</param>
    public static Verdict Check(PlayMode mode, string? given, string expected, string? reference = null) =>
        Grade(mode, given, expected, reference).Verdict;

    /// <summary>Tillåtna stavfel (Damerau-Levenshtein) för ett målord med <paramref name="length"/> bokstäver: ≤ 3: inget, 4–7: ett, ≥ 8: två.</summary>
    public static int MaxTypos(int length) => length <= 3 ? 0 : length <= 7 ? 1 : 2;

    /// <summary>
    /// Rättar ett svar mot facit. Ordningen i Skriv/Lyssna är: exakt träff (<c>correct</c>) → bara accent skiljer (<c>accent</c>, med
    /// <see cref="Grading.MeaningChanged"/> för esta/está) → ett godtaget alternativ (<c>alternative</c>) → stavfel (<c>almost</c>) → <c>wrong</c>.
    /// Ett stavfel är ett svar inom <see cref="MaxTypos"/> från målordet <b>som inte i sig är ett känt spanskt ord</b> (se <see cref="IWordList"/>):
    /// <c>pero</c> för <c>perro</c> är ett annat ord, inte ett tryckfel. Flerval släpper bara igenom exakt träff.
    /// </summary>
    public static Grading Grade(PlayMode mode, string? given, string expected, string? reference = null, GradingContext? context = null)
    {
        context ??= GradingContext.Default;
        if (string.IsNullOrWhiteSpace(given)) return Verdict.Shown;
        if (mode == PlayMode.Translate) return GradeTranslation(given, expected, reference, context);
        if (mode == PlayMode.Dictate) return GradeDictation(given, reference ?? expected, context).Grading;

        var g = Normalize(given);
        var e = Normalize(expected);

        if (g == e) return Verdict.Correct;

        // Flerval är ett tryck på ett färdigt alternativ: ingen släpphänthet.
        if (mode == PlayMode.Choice) return Verdict.Wrong;

        var gs = StripAccents(g);
        var es = StripAccents(e);
        if (gs == es)
        {
            var meaning = context.AccentsMatter || AccentPairs.IsMeaningPair(e);
            return new Grading(Verdict.Accent, Lenient: !meaning && context.Accents == AccentMode.Forgiving, MeaningChanged: meaning);
        }

        if (context.Alternatives is { Count: > 0 } alts && alts.Any(a => Normalize(a) == g))
            return new Grading(Verdict.Alternative, Alternative: g);

        // Stavfel: nära målordet, men bara om det som skrevs inte själv är ett annat riktigt ord.
        var max = MaxTypos(es.Length);
        if (max > 0 && DamerauLevenshtein(gs, es) <= max && !context.WordList.Contains(g))
            return Verdict.Almost;

        return Verdict.Wrong;
    }

    /// <summary>Ett ord: bokstäver och siffror, med enstaka bindestreck eller apostrof inuti. Skiljetecken som ¿?¡!.,;:- räknas inte.</summary>
    [GeneratedRegex(@"[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*")]
    private static partial Regex WordPattern();

    /// <summary>Delar en text i ord (NFC). Skiljetecken och mellanrum försvinner.</summary>
    public static List<string> Words(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return [];
        return WordPattern().Matches(text.Normalize(NormalizationForm.FormC)).Select(m => m.Value).ToList();
    }

    /// <summary>
    /// Rättning i Översätt (E14-06): betyget gäller bara om användaren skrev <b>målordet</b> som ett helt ord i sin mening.
    /// Resten av meningen påverkar inte betyget, eftersom en engelsk mening ofta har flera riktiga översättningar.
    /// Varje ord (eller ordföljd, om målet är en fras) jämförs med samma regler som i Skriv; det bästa utfallet gäller.
    /// "casa" i "casas" är alltså inte en träff utan högst <see cref="Verdict.Almost"/> (Levenshtein 1), och "casa" inuti ett längre ord räknas aldrig.
    /// </summary>
    public static Verdict CheckTranslation(string? given, string expected, string? reference = null) =>
        GradeTranslation(given, expected, reference, GradingContext.Default).Verdict;

    public static Grading GradeTranslation(string? given, string expected, string? reference, GradingContext context)
    {
        var v = GradeTargetWord(given, expected, context);
        // Bara målordet räcker inte: det ska vara en mening. För kort svar kan högst bli Almost (ingen poäng, ingen Easy).
        if (v.Verdict is Verdict.Correct or Verdict.Accent or Verdict.Alternative && reference is not null && DistinctWordCount(given) < MinTranslateWords(reference))
            return Verdict.Almost;
        return v;
    }

    /// <summary>Nämnaren i kravet på meningens längd: minst en <c>1/MinWordsDivisor</c> av referensens ord. Ändras här, på ett ställe.</summary>
    public const int MinWordsDivisor = 2;

    /// <summary>
    /// Antal olika ord (skiftläges- och accentokänsligt). Upprepningar räknas en gång, så "casa casa casa" är ett ord och inte en mening.
    /// Regeln är medvetet enkel: samma ord flera gånger bidrar inte till längden.
    /// </summary>
    public static int DistinctWordCount(string? text) => Words(text).Select(w => StripAccents(Normalize(w))).Distinct().Count();

    /// <summary>Hur många olika ord en översättning minst ska ha: ceil(referensens olika ord ÷ 2), aldrig fler än referensen har.</summary>
    public static int MinTranslateWords(string reference)
    {
        var n = DistinctWordCount(reference);
        return Math.Min(n, (n + MinWordsDivisor - 1) / MinWordsDivisor);
    }

    private static Grading GradeTargetWord(string? given, string expected, GradingContext context)
    {
        if (string.IsNullOrWhiteSpace(given)) return Verdict.Shown;
        var target = Words(expected);
        var words = Words(given);
        if (target.Count == 0 || words.Count < target.Count) return Verdict.Wrong;

        var targetText = string.Join(' ', target);
        Grading best = Verdict.Wrong;
        for (var i = 0; i + target.Count <= words.Count; i++)
        {
            var candidate = string.Join(' ', words.Skip(i).Take(target.Count));
            var v = Grade(PlayMode.Type, candidate, targetText, null, context);
            if (Better(v, best)) best = v;
            if (best.Verdict == Verdict.Correct) break;
        }
        return best;
    }

    /// <summary>Bäst enligt enum-ordningen (Correct &lt; Accent &lt; Alternative &lt; Almost &lt; Wrong); mellan två accenter vinner den som förlåts.</summary>
    private static bool Better(Grading a, Grading b) =>
        a.Verdict < b.Verdict || (a.Verdict == b.Verdict && a.Verdict == Verdict.Accent && a.Lenient && !b.Lenient);

    /// <summary>Hur ett ord i referensmeningen blev skrivet i ett diktamen.</summary>
    public enum WordMatch
    {
        /// <summary>Samma ord (NFC, skiftlägesokänsligt).</summary>
        Exact,
        /// <summary>Rätt ord men fel eller saknad accent (esta för está).</summary>
        Accent,
        /// <summary>Ordet saknas eller är fel stavat.</summary>
        Missed,
    }

    /// <param name="Verdict">Hela meningens utfall.</param>
    /// <param name="RefWords">Antal ord i referensmeningen.</param>
    /// <param name="GivenWords">Antal ord användaren skrev.</param>
    /// <param name="Matches">En post per referensord, i referensens ordning.</param>
    /// <param name="Target">Målordets (luckans) utfall: sämsta utfallet bland dess ord. Null om målet inte hittas i meningen.</param>
    /// <param name="AccentChangesMeaning">Minst ett ord med bara fel accent är ett betydelsepar (esta/está, se <see cref="AccentPairs"/>).</param>
    public sealed record DictationResult(Verdict Verdict, int RefWords, int GivenWords, IReadOnlyList<WordMatch> Matches, WordMatch? Target, bool AccentChangesMeaning = false)
    {
        public int Exact => Matches.Count(m => m == WordMatch.Exact);
        public int AccentOnly => Matches.Count(m => m == WordMatch.Accent);
        public int Right => Exact + AccentOnly;
    }

    /// <summary>Andelen rätta ord (av det större av referensens och ditt antal ord) som krävs för <see cref="Verdict.Almost"/>: 4/5 = 80 %.</summary>
    public const int AlmostNumerator = 4, AlmostDenominator = 5;

    /// <summary>
    /// Rättning i Diktamen (E14-05): hela meningen jämförs ordvis mot referensen. Orden paras ihop med längsta gemensamma delföljd
    /// (accent- och skiftlägesokänsligt), så ett extra eller saknat ord förskjuter inte resten. Ett parat ord är <see cref="WordMatch.Exact"/>
    /// eller <see cref="WordMatch.Accent"/>; ett oparat referensord är <see cref="WordMatch.Missed"/>. Felstavning är fel (diktamen tränar stavning).
    /// <list type="bullet">
    /// <item><b>correct</b>: alla ord exakta och inga extra ord.</item>
    /// <item><b>accent</b>: alla ord rätta, minst ett bara med fel accent, inga extra ord.</item>
    /// <item><b>almost</b>: minst 80 % rätta, räknat mot det större av referensens och ditt antal ord (extra ord kostar alltså lika mycket som saknade).</item>
    /// <item><b>wrong</b>: annars. <b>shown</b>: tom text.</item>
    /// </list>
    /// <paramref name="targetStart"/> och <paramref name="targetLength"/> är målordets tecken i referensen (luckan); de används bara för <see cref="DictationResult.Target"/>.
    /// </summary>
    public static DictationResult CheckDictation(string? given, string reference, int targetStart = 0, int targetLength = 0)
    {
        var refSpans = WordSpans(reference);
        var n = refSpans.Count;
        if (string.IsNullOrWhiteSpace(given))
            return new DictationResult(Verdict.Shown, n, 0, Enumerable.Repeat(WordMatch.Missed, n).ToList(), null);

        var g = Words(given);
        var m = g.Count;
        var gk = g.Select(w => StripAccents(Normalize(w))).ToArray();
        var rk = refSpans.Select(s => StripAccents(Normalize(s.Text))).ToArray();

        var lcs = new int[m + 1, n + 1];
        for (var i = m - 1; i >= 0; i--)
            for (var j = n - 1; j >= 0; j--)
                lcs[i, j] = gk[i] == rk[j] ? lcs[i + 1, j + 1] + 1 : Math.Max(lcs[i + 1, j], lcs[i, j + 1]);

        var matches = Enumerable.Repeat(WordMatch.Missed, n).ToArray();
        for (int i = 0, j = 0; i < m && j < n;)
        {
            if (gk[i] == rk[j])
            {
                matches[j] = Normalize(g[i]) == Normalize(refSpans[j].Text) ? WordMatch.Exact : WordMatch.Accent;
                i++; j++;
            }
            else if (lcs[i + 1, j] >= lcs[i, j + 1]) i++;
            else j++;
        }

        var right = lcs[0, 0];
        var exact = matches.Count(x => x == WordMatch.Exact);
        Verdict verdict;
        if (n == 0) verdict = Verdict.Wrong;
        else if (m == n && exact == n) verdict = Verdict.Correct;
        else if (m == n && right == n) verdict = Verdict.Accent;
        else if (right * AlmostDenominator >= Math.Max(n, m) * AlmostNumerator) verdict = Verdict.Almost;
        else verdict = Verdict.Wrong;

        WordMatch? target = null;
        for (var j = 0; j < n; j++)
        {
            var s = refSpans[j];
            if (targetLength <= 0 || s.Start + s.Length <= targetStart || s.Start >= targetStart + targetLength) continue;
            if (target is null || matches[j] > target) target = matches[j];   // Exact < Accent < Missed
        }
        var meaning = Enumerable.Range(0, n).Any(j => matches[j] == WordMatch.Accent && AccentPairs.IsMeaningPair(refSpans[j].Text));
        return new DictationResult(verdict, n, m, matches, target, meaning);
    }

    /// <summary>
    /// <see cref="CheckDictation"/> med accentläget tillämpat. Diktamen tränar stavning och hörförståelse, så stavfel och alternativ
    /// (andra ord än de som sades) godtas aldrig här; bara accenten påverkas av <see cref="GradingContext.Accents"/>.
    /// </summary>
    public static (DictationResult Result, Grading Grading) GradeDictation(string? given, string reference, GradingContext context, int targetStart = 0, int targetLength = 0)
    {
        var r = CheckDictation(given, reference, targetStart, targetLength);
        var g = r.Verdict == Verdict.Accent
            ? new Grading(Verdict.Accent, Lenient: !r.AccentChangesMeaning && context.Accents == AccentMode.Forgiving, MeaningChanged: r.AccentChangesMeaning)
            : new Grading(r.Verdict);
        return (r, g);
    }

    private readonly record struct WordSpan(string Text, int Start, int Length);

    private static List<WordSpan> WordSpans(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return [];
        return WordPattern().Matches(text.Normalize(NormalizationForm.FormC)).Select(m => new WordSpan(m.Value, m.Index, m.Length)).ToList();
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

    /// <summary>
    /// Damerau-Levenshtein (optimal string alignment): infogning, borttagning, ersättning och <b>byte av två intilliggande tecken</b>
    /// kostar ett steg vardera. <i>perro</i>→<i>pero</i> är ett (borttagning), <i>recieve</i>→<i>receive</i> ett (byte), där ren Levenshtein ger två.
    /// </summary>
    public static int DamerauLevenshtein(string a, string b)
    {
        if (a == b) return 0;
        if (a.Length == 0) return b.Length;
        if (b.Length == 0) return a.Length;

        var d = new int[a.Length + 1, b.Length + 1];
        for (var i = 0; i <= a.Length; i++) d[i, 0] = i;
        for (var j = 0; j <= b.Length; j++) d[0, j] = j;
        for (var i = 1; i <= a.Length; i++)
            for (var j = 1; j <= b.Length; j++)
            {
                var cost = a[i - 1] == b[j - 1] ? 0 : 1;
                d[i, j] = Math.Min(Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1), d[i - 1, j - 1] + cost);
                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1])
                    d[i, j] = Math.Min(d[i, j], d[i - 2, j - 2] + 1);
            }
        return d[a.Length, b.Length];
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
