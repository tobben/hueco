using Cloze.Api.Services;
using Cloze.Core.Grading;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Förfiltret i <see cref="WordLists"/> sparar den dyra Damerau-Levenshtein-matrisen för nästan alla former (R2: 4,4 s för en kall runda om 50 kort mot 117 000 former).
/// Det får aldrig släppa fram färre lookalikes än den fulla jämförelsen.
/// </summary>
public class WordListsConfusablesTests
{
    private static byte[] Sig(string s)
    {
        var sig = new byte[32];
        foreach (var c in s) sig[c & 31]++;
        return sig;
    }

    [Fact]
    public void The_prefilter_never_rejects_a_pair_that_is_within_the_typo_margin()
    {
        var rnd = new Random(4242);
        const string alphabet = "abcdefghijklmnopqrstuvwxyzñáéíóú";
        string Word(int n) => new(Enumerable.Range(0, n).Select(_ => alphabet[rnd.Next(alphabet.Length)]).ToArray());
        string Mutate(string w)
        {
            var c = w.ToCharArray().ToList();
            for (var k = rnd.Next(0, 4); k > 0 && c.Count > 2; k--)
                switch (rnd.Next(4))
                {
                    case 0: c.RemoveAt(rnd.Next(c.Count)); break;
                    case 1: c.Insert(rnd.Next(c.Count + 1), alphabet[rnd.Next(alphabet.Length)]); break;
                    case 2: c[rnd.Next(c.Count)] = alphabet[rnd.Next(alphabet.Length)]; break;
                    default: { var i = rnd.Next(c.Count - 1); (c[i], c[i + 1]) = (c[i + 1], c[i]); break; }
                }
            return new string(c.ToArray());
        }

        var close = 0;
        for (var i = 0; i < 20_000; i++)
        {
            var a = AnswerChecker.StripAccents(Word(rnd.Next(4, 13)));
            var b = AnswerChecker.StripAccents(i % 2 == 0 ? Mutate(a) : Word(rnd.Next(4, 13)));
            var max = AnswerChecker.MaxTypos(a.Length);
            if (max == 0 || AnswerChecker.DamerauLevenshtein(a, b) > max) continue;
            close++;
            Assert.True(WordLists.MayBeWithin(Sig(b), Sig(a), max), $"{a} / {b} avstånd {AnswerChecker.DamerauLevenshtein(a, b)} (max {max}) avvisades av förfiltret");
        }
        Assert.True(close > 2_000, "provet ska ha prövat många nära par");
    }

    [Fact]
    public void The_prefilter_rejects_most_unrelated_words()
    {
        Assert.False(WordLists.MayBeWithin(Sig("perro"), Sig("mundo"), 1));
        Assert.True(WordLists.MayBeWithin(Sig("perro"), Sig("pero"), 1));
        Assert.True(WordLists.MayBeWithin(Sig("recieve"), Sig("receive"), 1));   // omkastning ändrar inga bokstavsantal
    }
}
