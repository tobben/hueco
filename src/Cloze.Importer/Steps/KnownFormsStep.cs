using System.Text;

namespace Cloze.Importer.Steps;

/// <summary>
/// Bygger listan över kända spanska ordformer som servern använder för att skilja ett stavfel från ett annat riktigt ord
/// (<c>pero</c> är inte ett tryckfel för <c>perro</c>). Källan är dels korpusen (alla former som förekommer i minst
/// <see cref="MinCorpusCount"/> meningar, vilket sållar bort Tatoebas egna tryckfel), dels de <see cref="FrequencyTop"/> vanligaste
/// orden i frekvenslistan (OpenSubtitles). Båda behövs: korpusen har böjningar som listan saknar, listan har ord som korpusen inte råkar ha.
/// Formerna är gemener, NFC och med accenter; en form innehåller bara bokstäver.
/// </summary>
public static class KnownFormsStep
{
    public const int MinCorpusCount = 2;
    public const int FrequencyTop = 50_000;
    public const int MaxLength = 60;

    public static HashSet<string> Build(IEnumerable<string> sentenceTexts, IEnumerable<string>? frequencyLines = null)
    {
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var text in sentenceTexts)
        {
            // Räkna varje form en gång per mening.
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var piece in DistractorFilter.Pieces(text))
                if (piece.Word is { } w && IsWord(w) && seen.Add(w)) counts[w] = counts.GetValueOrDefault(w) + 1;
        }

        var known = counts.Where(kv => kv.Value >= MinCorpusCount).Select(kv => kv.Key).ToHashSet(StringComparer.Ordinal);

        if (frequencyLines is not null)
        {
            var taken = 0;
            foreach (var line in frequencyLines)
            {
                if (taken >= FrequencyTop) break;
                var word = line.Split(' ', 2, StringSplitOptions.TrimEntries)[0].Normalize(NormalizationForm.FormC).ToLowerInvariant();
                if (word.Length == 0) continue;
                taken++;
                if (IsWord(word)) known.Add(word);
            }
        }
        return known;
    }

    private static bool IsWord(string w) => w.Length is > 0 and <= MaxLength && w.All(char.IsLetter);
}
