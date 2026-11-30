using System.Text;

namespace Cloze.Api.Services;

/// <summary>
/// Ankis textimport (Arkiv, Importera, en .txt-fil med tabbseparerade rader och filhuvud). Vi valde den framför ett .apkg-paket:
/// ett paket är en zip med en SQLite-databas och kräver att vi bygger Ankis schema själva, medan textfilen är ren text som vi kan
/// skriva rad för rad (strömmande) och som Anki själv mappar till notetypen "Cloze". Det enda vi tappar är schemaläggningen, som
/// Anki sköter själv och som vi uttryckligen inte för över.
///
/// Format (https://docs.ankiweb.net/importing/text-files.html):
/// <code>
/// #separator:tab
/// #html:true
/// #guid column:1
/// #notetype:Cloze
/// #deck:Hueco
/// #tags column:4            (bara med taggar)
/// hueco:123 TAB Text TAB Back Extra TAB taggar
/// </code>
/// Kolumn 1 är en stabil GUID (<c>hueco:</c> + cloze-id) så att en ny import uppdaterar korten i stället för att göra dubbletter. Kolumnerna
/// som inte är GUID, notetyp, lek eller taggar mappas i ordning till notetypens fält: <c>Text</c> och <c>Back Extra</c>.
/// </summary>
public static class AnkiFormat
{
    public const string NoteType = "Cloze";
    public const string Deck = "Hueco";
    public const string GuidPrefix = "hueco:";
    public const string LicenseUrl = "https://creativecommons.org/licenses/by/2.0/fr/";

    public static string Header(bool withTags)
    {
        var sb = new StringBuilder();
        sb.Append("#separator:tab\n#html:true\n#guid column:1\n#notetype:").Append(NoteType).Append("\n#deck:").Append(Deck).Append('\n');
        if (withTags) sb.Append("#tags column:4\n");
        return sb.ToString();
    }

    /// <summary>Allt formateringen behöver veta om ett kort. Ingen schemaläggning: den följer inte med.</summary>
    public sealed record Card(
        long ClozeId, long SentenceId, string Text, int CharStart, int CharLength, string Answer, string Translation,
        string AuthorEs, string AuthorEn, string License, string Lemma, string PartOfSpeech, string Collection,
        int? MasteryPercent, string? Note);

    /// <summary>En rad (utan radbrytning) eller null om luckan inte går att placera i meningen, vilket aldrig bör hända med data från importen.</summary>
    public static string? Row(Card c, bool withTags, bool withNote)
    {
        var text = c.Text;
        var start = Math.Clamp(c.CharStart, 0, text.Length);
        var length = Math.Clamp(c.CharLength, 0, text.Length - start);
        if (length == 0)
        {
            // Lucka utan längd: försök hitta svaret i meningen i stället för att tappa kortet.
            var at = c.Answer.Length == 0 ? -1 : text.IndexOf(c.Answer, StringComparison.OrdinalIgnoreCase);
            if (at < 0) return null;
            start = at; length = c.Answer.Length;
        }

        // Ordet exakt som i meningen (med versal), och bara den här positionen blir lucka: andra förekomster av samma ord lämnas orörda.
        var cloze = "{{c1::" + Escape(text[start..(start + length)], inCloze: true) + "}}";
        var front = Escape(text[..start]) + cloze + Escape(text[(start + length)..]);

        var back = new StringBuilder();
        back.Append("<b>").Append(Escape(c.Translation)).Append("</b>");
        if (c.Lemma.Length > 0)
        {
            back.Append("<br>").Append(Escape(c.Lemma));
            if (c.PartOfSpeech.Length > 0) back.Append(" (").Append(Escape(c.PartOfSpeech.ToLowerInvariant())).Append(')');
        }
        if (withNote && !string.IsNullOrWhiteSpace(c.Note)) back.Append("<br>").Append(Escape(c.Note, keepLineBreaks: true));
        back.Append("<br><small>").Append(Attribution(c)).Append("</small>");

        var sb = new StringBuilder();
        sb.Append(GuidPrefix).Append(c.ClozeId).Append('\t').Append(Field(front)).Append('\t').Append(Field(back.ToString()));
        if (withTags) sb.Append('\t').Append(Tags(c));
        return sb.ToString();
    }

    /// <summary>
    /// Källa och författare på varje kort: Tatoebas licens (CC BY 2.0 FR) kräver det. Meningarna har olika författare (spanska och engelska),
    /// och länken går till meningen på Tatoeba så att man kan se upphovet.
    /// </summary>
    public static string Attribution(Card c)
    {
        string Who(string name) => string.IsNullOrWhiteSpace(name) ? "okänd" : Escape(name.Trim());
        var license = string.IsNullOrWhiteSpace(c.License) ? "CC BY 2.0 FR" : c.License.Trim();
        var licenseHtml = license == "CC BY 2.0 FR"
            ? $"<a href=\"{LicenseUrl}\">{Escape(license)}</a>"
            : Escape(license);
        return $"Tatoeba, {licenseHtml}, es: {Who(c.AuthorEs)} · en: {Who(c.AuthorEn)} · "
             + $"<a href=\"https://tatoeba.org/sentences/show/{c.SentenceId}\">tatoeba.org/sentences/show/{c.SentenceId}</a>";
    }

    /// <summary>Taggar kan inte innehålla blanksteg i Anki; "::" bygger hierarki (hueco::top-1000).</summary>
    public static string Tags(Card c)
    {
        var tags = new List<string>();
        if (c.Collection.Length > 0) tags.Add("hueco::" + TagPart(c.Collection));
        if (c.PartOfSpeech.Length > 0) tags.Add("pos::" + TagPart(c.PartOfSpeech));
        if (c.MasteryPercent is { } m) tags.Add("mastery::" + m);
        return string.Join(' ', tags);
    }

    private static string TagPart(string s)
    {
        var sb = new StringBuilder();
        foreach (var ch in s.Normalize(NormalizationForm.FormC).ToLowerInvariant())
            sb.Append(char.IsLetterOrDigit(ch) || ch is '-' or '_' ? ch : '-');
        return sb.Length == 0 ? "okand" : sb.ToString();
    }

    /// <summary>
    /// Gör ett textstycke säkert för ett Anki-fält med <c>#html:true</c>:
    /// <list type="bullet">
    /// <item><c>&amp; &lt; &gt;</c> blir HTML-entiteter (annars tolkas texten som HTML).</item>
    /// <item><c>{</c> och <c>}</c> blir numeriska entiteter, så att en <c>{{</c> i originaltexten inte blir en falsk lucka (Ankis lucksyntax läser den råa fälttexten, webbvyn avkodar entiteten).</item>
    /// <item>Tabb och radbrytning blir blanksteg (eller &lt;br&gt; i anteckningar): de skulle annars bryta kolumn eller rad.</item>
    /// <item>I själva luckan blir även <c>:</c> en entitet, så att "::" i ordet inte läses som ledtråd.</item>
    /// <item>Styrtecken tas bort. Unicode normaliseras till NFC, tecknen i övrigt lämnas orörda (¿¡áéíóúñü).</item>
    /// </list>
    /// </summary>
    public static string Escape(string s, bool inCloze = false, bool keepLineBreaks = false)
    {
        s = s.Normalize(NormalizationForm.FormC);
        var sb = new StringBuilder(s.Length + 8);
        for (var i = 0; i < s.Length; i++)
        {
            var ch = s[i];
            switch (ch)
            {
                case '&': sb.Append("&amp;"); break;
                case '<': sb.Append("&lt;"); break;
                case '>': sb.Append("&gt;"); break;
                case '{': sb.Append("&#123;"); break;
                case '}': sb.Append("&#125;"); break;
                case ':' when inCloze: sb.Append("&#58;"); break;
                case '\r':
                    if (i + 1 < s.Length && s[i + 1] == '\n') i++;
                    sb.Append(keepLineBreaks ? "<br>" : " ");
                    break;
                case '\n': sb.Append(keepLineBreaks ? "<br>" : " "); break;
                case '\t': sb.Append(' '); break;
                default:
                    if (!char.IsControl(ch)) sb.Append(ch);
                    break;
            }
        }
        return sb.ToString();
    }

    /// <summary>
    /// CSV-regeln som Anki följer: ett fält med citattecken läggs inom citattecken och inre citattecken dubbleras. (Ett fält som
    /// börjar med <c>"</c> tolkas annars som ett citerat fält och förstör raden.) Tabb och radbrytning finns inte kvar efter <see cref="Escape"/>.
    /// </summary>
    public static string Field(string s) => s.Contains('"') ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
}
