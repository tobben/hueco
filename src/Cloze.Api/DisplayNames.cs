using System.Globalization;
using System.Text;

namespace Cloze.Api;

/// <summary>
/// Regler för visningsnamn. Namnet är fritext från användaren och får inte kunna bära radbrytningar, styrtecken eller osynliga
/// tecken (de används för att förfalska layout och dölja text). Blanksteg normaliseras: kantblanksteg tas bort och upprepade
/// blanksteg blir ett. Namnet läggs inte i mejl (se <c>EmailTemplates</c>), men valideras ändå vid källan.
/// </summary>
public static class DisplayNames
{
    public const int MaxLength = 50;

    /// <summary>Ger det normaliserade namnet, eller ett svenskt felmeddelande.</summary>
    public static (string? Name, string? Error) Normalize(string? raw)
    {
        var sb = new StringBuilder();
        var pendingSpace = false;
        foreach (var rune in (raw ?? "").EnumerateRunes())
        {
            var cat = Rune.GetUnicodeCategory(rune);
            if (cat is UnicodeCategory.SpaceSeparator)
            {
                pendingSpace = sb.Length > 0;
                continue;
            }
            if (cat is UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.LineSeparator
                or UnicodeCategory.ParagraphSeparator or UnicodeCategory.PrivateUse or UnicodeCategory.OtherNotAssigned
                or UnicodeCategory.Surrogate)
                return (null, "Namnet får inte innehålla radbrytningar, styrtecken eller osynliga tecken.");
            if (pendingSpace) { sb.Append(' '); pendingSpace = false; }
            sb.Append(rune.ToString());
        }
        var name = sb.ToString();
        if (new StringInfo(name).LengthInTextElements > MaxLength) return (null, $"Namnet är för långt (högst {MaxLength} tecken).");
        return (name, null);
    }
}
