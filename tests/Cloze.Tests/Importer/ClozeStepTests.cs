using Cloze.Importer;
using Cloze.Importer.Steps;
using Xunit;

namespace Cloze.Tests.Importer;

public class ClozeStepTests
{
    private static TokenRecord T(string text, string lemma, string pos, int start, string morph = "", string ent = "") =>
        new(text, lemma, pos, morph, start, start + text.Length, text.All(char.IsLetter), ent);

    /// <summary>Bygger tokens för en mening av "text/lemma/pos"-trippler åtskilda av blanksteg.</summary>
    private static SentenceTokens S(long id, params (string Text, string Lemma, string Pos, string Morph)[] words)
    {
        var tokens = new List<TokenRecord>();
        var pos = 0;
        foreach (var w in words)
        {
            tokens.Add(T(w.Text, w.Lemma, w.Pos, pos, w.Morph));
            pos += w.Text.Length + 1;
        }
        return new SentenceTokens(id, tokens);
    }

    private static readonly Dictionary<string, int> Ranks = new()
    {
        ["yo"] = 5, ["querer"] = 40, ["casa"] = 300, ["perro"] = 700, ["gato"] = 710, ["mesa"] = 720, ["libro"] = 730,
        ["comer"] = 120, ["beber"] = 130, ["correr"] = 140, ["rojo"] = 900, ["azul"] = 905,
        ["raro"] = 25_000,
    };

    private static List<SentenceTokens> Corpus() =>
    [
        S(1, ("Quiero", "querer", "VERB", "Pres"), ("comer", "comer", "VERB", "Inf"), ("perro", "perro", "NOUN", "Sing")),
        S(2, ("Veo", "ver", "VERB", "Pres"), ("gato", "gato", "NOUN", "Sing")),
        S(3, ("Compro", "comprar", "VERB", "Pres"), ("mesa", "mesa", "NOUN", "Sing")),
        S(4, ("Leo", "leer", "VERB", "Pres"), ("libro", "libro", "NOUN", "Sing")),
        S(5, ("Bebo", "beber", "VERB", "Inf"), ("casa", "casa", "NOUN", "Sing")),
        S(6, ("Corro", "correr", "VERB", "Inf"), ("rojo", "rojo", "ADJ", "Sing")),
        S(7, ("Pinto", "pintar", "VERB", "Inf"), ("azul", "azul", "ADJ", "Sing")),
    ];

    private static Dictionary<string, int> RanksWith(params (string, int)[] extra)
    {
        var d = new Dictionary<string, int>(Ranks);
        foreach (var (k, v) in extra) d[k] = v;
        return d;
    }

    [Theory]
    [InlineData(1, "top-1000")]
    [InlineData(1000, "top-1000")]
    [InlineData(1001, "top-2000")]
    [InlineData(2000, "top-2000")]
    [InlineData(2001, "top-5000")]
    [InlineData(5000, "top-5000")]
    [InlineData(5001, "top-20000")]
    public void Collections_follow_frequency_bands(int rank, string expected) =>
        Assert.Equal(expected, ClozeStep.CollectionFor(rank));

    [Fact]
    public void Picks_the_rarest_content_word_in_the_sentence()
    {
        var clozes = ClozeStep.Select(Corpus(), RanksWith(("comprar", 60), ("ver", 20), ("leer", 80), ("pintar", 500)));

        var c = clozes.Single(x => x.SentenceId == 1);
        Assert.Equal("perro", c.Answer);       // rang 700 > comer 120 > querer 40
        Assert.Equal("perro", c.Lemma);
        Assert.Equal(700, c.FrequencyRank);
        Assert.Equal("top-1000", c.Collection);
        Assert.Equal(2, c.TokenIndex);
        Assert.Equal("Quiero comer perro".IndexOf("perro", StringComparison.Ordinal), c.CharStart);
        Assert.Equal(5, c.CharLength);
    }

    [Fact]
    public void Distractors_share_pos_and_have_nearby_rank_and_distinct_lemmas()
    {
        var clozes = ClozeStep.Select(Corpus(), RanksWith(("comprar", 60), ("ver", 20), ("leer", 80), ("pintar", 500)));
        var c = clozes.Single(x => x.SentenceId == 1);          // svar "perro" (NOUN, rang 700)

        Assert.Equal(3, c.Distractors.Count);
        Assert.Equal(3, c.Distractors.Distinct().Count());
        Assert.DoesNotContain("perro", c.Distractors);
        // Närmaste substantiven i rang: gato 710, mesa 720, libro 730.
        Assert.Equal(["gato", "libro", "mesa"], c.Distractors.OrderBy(x => x).ToArray());
    }

    [Fact]
    public void Skips_proper_nouns_numbers_named_entities_and_rare_words()
    {
        var s = new SentenceTokens(9,
        [
            T("Madrid", "madrid", "PROPN", 0),
            T("dos", "dos", "NUM", 7),
            T("Lucía", "lucía", "NOUN", 11, ent: "PER"),
            T("raro", "raro", "ADJ", 17),                 // rang 25 000 > 20 000
            T("casa", "casa", "NOUN", 22),
        ]);
        var cloze = ClozeStep.Select([.. Corpus(), s], RanksWith(("madrid", 50), ("dos", 50), ("lucía", 500), ("comprar", 60), ("ver", 20), ("leer", 80), ("pintar", 500)))
            .Single(x => x.SentenceId == 9);
        Assert.Equal("casa", cloze.Answer);
    }

    [Fact]
    public void Skips_sentence_when_the_only_candidate_form_is_repeated()
    {
        var s = S(9, ("casa", "casa", "NOUN", "Sing"), ("y", "y", "CCONJ", ""), ("casa", "casa", "NOUN", "Sing"));
        var result = ClozeStep.Select([.. Corpus(), s], Ranks);
        Assert.DoesNotContain(result, c => c.SentenceId == 9);
    }

    [Fact]
    public void Skips_sentences_without_three_distinct_distractors()
    {
        // Bara ett substantiv i hela korpusen: inga distraktorer att hämta.
        var lonely = new List<SentenceTokens> { S(1, ("Veo", "ver", "VERB", ""), ("casa", "casa", "NOUN", "Sing")) };
        Assert.Empty(ClozeStep.Select(lonely, Ranks));
    }

    [Fact]
    public void Distractors_follow_the_capitalisation_of_the_answer()
    {
        var corpus = Corpus();
        corpus.Add(S(8, ("Perros", "perro", "NOUN", "Plur")));
        corpus[^1].Tokens[0] = corpus[^1].Tokens[0];
        var c = ClozeStep.Select([S(10, ("Mesa", "mesa", "NOUN", "Sing")), .. corpus], RanksWith(("comprar", 60), ("ver", 20), ("leer", 80), ("pintar", 500)))
            .Single(x => x.SentenceId == 10);
        Assert.Equal("Mesa", c.Answer);
        Assert.All(c.Distractors, d => Assert.True(char.IsUpper(d[0]), d));
    }

    [Fact]
    public void Prefers_distractors_with_the_same_inflection()
    {
        string[] stems = ["alf", "bet", "gam"];
        var infinitives = stems.Select((x, i) => S(20 + i, ($"{x}ar", $"{x}ar", "VERB", "Inf"))).ToList();
        var presents = stems.Select((x, i) => S(30 + i, ($"{x}o", $"{x}o", "VERB", "Pres"))).ToList();
        var target = S(1, ("hablo", "hablar", "VERB", "Pres"));
        var ranks = new Dictionary<string, int> { ["hablar"] = 500 };
        for (var i = 0; i < 3; i++) { ranks[$"{stems[i]}ar"] = 501 + i; ranks[$"{stems[i]}o"] = 520 + i; }

        var c = ClozeStep.Select([target, .. infinitives, .. presents], ranks).Single(x => x.SentenceId == 1);

        // Infinitiven ligger närmare i rang men böjningen är fel; presensformerna ska väljas.
        Assert.Equal(3, c.Distractors.Count);
        Assert.All(c.Distractors, d => Assert.EndsWith("o", d));
    }
}
