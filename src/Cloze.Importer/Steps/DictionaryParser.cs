using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace Cloze.Importer.Steps;

/// <summary>En översättning (<c>gloss:</c>) med eventuellt kvalificerande ord (<c>q:</c>, till exempel "intransitive").</summary>
public sealed record DictGloss(string Text, string? Qualifier);

/// <summary>Ett avsnitt per ordklass i en post (<c>pos:</c> med sina <c>gloss:</c>-rader). <paramref name="Pos"/> är Wiktionarys egen kod: n, v, adj, ...</summary>
public sealed record DictBlock(string Pos, string? Gender, List<DictGloss> Glosses);

public sealed record DictEntry(string Headword, List<DictBlock> Blocks);

/// <summary>
/// Läser <c>es-en.data</c> ur <see href="https://github.com/doozan/spanish_data">doozan/spanish_data</see> (Wiktionary, CC BY-SA 3.0).
/// Formatet, som det ser ut i den riktiga filen:
/// <code>
/// _____
/// vivir
/// pos: v
///   meta: {{es-verb}} {{es-conj}}
///   etymology: From Old Spanish "bevir" …
///   gloss: to live; to be alive
///     q: intransitive
///     syn: residir; habitar
/// pos: n
///   g: m
///   gloss: life; lifestyle
/// _____
/// </code>
/// Poster skiljs av en rad med bara <c>_____</c>; raden efter är ordet. Varje <c>pos:</c> (ingen indrag) startar ett avsnitt; i det finns
/// rader med två blanksteg indrag (<c>gloss:</c>, <c>g:</c> = genus, <c>meta:</c>, <c>etymology:</c>, <c>usage:</c>) och med fyra
/// (<c>q:</c>, <c>syn:</c>, <c>id:</c> hör till glossen ovanför). Parsern är förlåtande: okända nycklar och rader utanför ett avsnitt
/// hoppas över, en post utan giltigt ord eller utan någon översättning ger ingen post, och en trasig post stoppar aldrig resten av filen.
/// </summary>
public static class DictionaryParser
{
    public const string Separator = "_____";

    private static readonly Regex KeyValue = new(@"^(?<indent> +)(?<key>[a-z_]+):(?: (?<value>.*))?$", RegexOptions.CultureInvariant | RegexOptions.Compiled);

    public static IEnumerable<DictEntry> Parse(IEnumerable<string> lines)
    {
        string? headword = null;
        var broken = false;           // posten har inget giltigt ord: hoppa över tills nästa avgränsare
        var expectHeadword = true;
        List<DictBlock> blocks = [];
        DictBlock? block = null;
        DictGloss? lastGloss = null;
        var lastGlossIndex = -1;

        DictEntry? Flush()
        {
            var entry = headword is not null && !broken && blocks.Count > 0 ? new DictEntry(headword, blocks) : null;
            headword = null; broken = false; blocks = []; block = null; lastGloss = null; lastGlossIndex = -1;
            return entry;
        }

        foreach (var raw in lines)
        {
            var line = raw.TrimEnd('\r', '\n');
            if (line.TrimEnd() == Separator)
            {
                if (Flush() is { } done) yield return done;
                expectHeadword = true;
                continue;
            }
            if (broken) continue;
            if (expectHeadword)
            {
                expectHeadword = false;
                // En post måste börja med ordet. Börjar den med indrag, "pos:" eller är tom är den trasig.
                if (line.Length == 0 || char.IsWhiteSpace(line[0]) || line.StartsWith("pos:", StringComparison.Ordinal)) { broken = true; continue; }
                headword = line.Trim();
                continue;
            }
            if (line.StartsWith("pos:", StringComparison.Ordinal))
            {
                block = new DictBlock(line[4..].Trim(), null, []);
                blocks.Add(block);
                lastGloss = null;
                continue;
            }
            if (block is null) continue;
            var m = KeyValue.Match(line);
            if (!m.Success) continue;
            var indent = m.Groups["indent"].Length;
            var key = m.Groups["key"].Value;
            var value = m.Groups["value"].Value.Trim();
            if (indent == 2 && key == "gloss")
            {
                if (value.Length == 0) { lastGloss = null; continue; }
                lastGloss = new DictGloss(value, null);
                block.Glosses.Add(lastGloss);
                lastGlossIndex = block.Glosses.Count - 1;
            }
            else if (indent == 2 && key == "g" && block.Gender is null && value.Length > 0)
            {
                blocks[^1] = block = block with { Gender = value };
            }
            else if (indent == 4 && key == "q" && lastGloss is not null && lastGloss.Qualifier is null && value.Length > 0)
            {
                block.Glosses[lastGlossIndex] = lastGloss = lastGloss with { Qualifier = value };
            }
        }
        if (Flush() is { } last) yield return last;
    }
}

/// <summary>Rensning och förkortning av översättningar ur Wiktionary till korta, läsbara texter.</summary>
public static class GlossText
{
    public const int MaxLength = 80;

    private static readonly Regex Template = new(@"\{\{[^{}]*\}\}", RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex WikiLink = new(@"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex Html = new(@"<[^>]*>", RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex Spaces = new(@"\s+", RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex UsageNote = new(@"^\(see usage notes?( below)?\)\s*", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);

    /// <summary>
    /// Tar bort wikimarkup (<c>{{mallar}}</c>, <c>[[länkar]]</c>, <c>''kursiv''</c>, HTML) och hänvisningar till användningsnoter.
    /// Ger null om inget läsbart finns kvar, eller om texten är trasig (obalanserade <c>{{</c> och <c>&lt;&lt;</c> som Wiktionary-exporten
    /// ibland lämnar efter sig i ortnamn).
    /// </summary>
    public static string? Clean(string raw)
    {
        var s = raw;
        for (var i = 0; i < 3 && s.Contains("{{", StringComparison.Ordinal); i++) s = Template.Replace(s, "");
        if (s.Contains("{{", StringComparison.Ordinal) || s.Contains("}}", StringComparison.Ordinal)
            || s.Contains("<<", StringComparison.Ordinal) || s.Contains(">>", StringComparison.Ordinal)) return null;
        s = WikiLink.Replace(s, "$1");
        s = s.Replace("'''", "").Replace("''", "");
        s = Html.Replace(s, "");
        s = WebUtility.HtmlDecode(s);
        s = Spaces.Replace(s, " ").Trim();
        s = UsageNote.Replace(s, "");
        s = s.Trim().TrimEnd(':', ',', ';').Trim();
        return s.Length == 0 ? null : s;
    }

    /// <summary>
    /// Kortar till högst <paramref name="max"/> tecken. Först hela delar vid ";" (som är separata översättningar), sedan vid ",",
    /// sist ett ordgräns-snitt med "…". Delar skärs aldrig mitt i en parentes.
    /// </summary>
    public static string Shorten(string s, int max = MaxLength)
    {
        if (s.Length <= max) return s;
        // "wine (An alcoholic beverage made by …)": ett avslutande förklarande parentes får gå först.
        if (s.EndsWith(')') && TrailingParenStart(s) is { } paren and > 0 && s[..paren].TrimEnd() is { Length: > 0 } bare && bare.Length <= max)
            return bare;
        foreach (var sep in new[] { ';', ',' })
        {
            var parts = SplitTopLevel(s, sep);
            if (parts.Count < 2) continue;
            var joiner = sep == ';' ? "; " : ", ";
            var sb = new StringBuilder(parts[0]);
            if (sb.Length > max) continue;
            for (var i = 1; i < parts.Count && sb.Length + joiner.Length + parts[i].Length <= max; i++) sb.Append(joiner).Append(parts[i]);
            return sb.ToString();
        }
        var cut = s.LastIndexOf(' ', Math.Min(s.Length - 1, max - 1));
        if (cut < max / 2) cut = max - 1;
        var head = s[..cut].TrimEnd(' ', ',', ';', ':', '(', '-');
        var open = head.Count(c => c == '(') - head.Count(c => c == ')');
        var cutAtParen = false;
        while (open > 0)
        {
            var p = head.LastIndexOf('(');
            if (p <= 0) break;
            head = head[..p].TrimEnd(' ', ',', ';', ':');
            open--;
            cutAtParen = true;
        }
        return head + (cutAtParen ? "" : "…");
    }

    private static int? TrailingParenStart(string s)
    {
        var depth = 0;
        for (var i = s.Length - 1; i >= 0; i--)
        {
            if (s[i] == ')') depth++;
            else if (s[i] == '(' && --depth == 0) return i;
        }
        return null;
    }

    private static List<string> SplitTopLevel(string s, char sep)
    {
        var parts = new List<string>();
        var depth = 0;
        var start = 0;
        for (var i = 0; i < s.Length; i++)
        {
            if (s[i] == '(') depth++;
            else if (s[i] == ')') depth = Math.Max(0, depth - 1);
            else if (s[i] == sep && depth == 0)
            {
                parts.Add(s[start..i].Trim());
                start = i + 1;
            }
        }
        parts.Add(s[start..].Trim());
        return parts.Where(p => p.Length > 0).ToList();
    }
}
