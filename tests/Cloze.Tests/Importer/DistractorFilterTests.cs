using Cloze.Importer;
using Cloze.Importer.Steps;
using Xunit;

namespace Cloze.Tests.Importer;

public class DistractorFilterTests
{
    private static PairRecord P(long id, string text) => new(id, text, id + 1000, "x", "a", "b");

    private static DistractorFilter Filter(DistractorCheckMode mode, int minCount, params string[] corpus) =>
        new(corpus.Select((t, i) => P(i + 1, t)), new DistractorCheckOptions(mode, minCount));

    // Mening 99 är den som luckan sitter i; den ligger också i korpusen eftersom pairs.jsonl innehåller allt.
    private const string Target = "Vivo en la casa grande.";
    private static readonly int GapStart = Target.IndexOf("casa", StringComparison.Ordinal);

    private static bool Rejects(DistractorFilter f, string distractor) => f.Rejects(1, GapStart, distractor);

    [Fact]
    public void Pieces_lowercase_words_and_treat_punctuation_as_boundaries()
    {
        var pieces = DistractorFilter.Pieces("¿Dónde ESTÁ, 2 casas?");

        Assert.Equal([null, "dónde", "está", null, "2", "casas", null], pieces.Select(p => p.Word).ToArray());
        Assert.Equal("ESTÁ", pieces[2].Raw);
        Assert.Equal(1, pieces[1].Start); // "Dónde" börjar efter "¿"
    }

    [Fact]
    public void Trigram_rejects_a_distractor_whose_context_occurs_in_the_corpus()
    {
        var f = Filter(DistractorCheckMode.Trigram, 1, Target, "Vimos la mesa grande ayer.");

        Assert.True(Rejects(f, "mesa"));        // "la mesa grande" finns
        Assert.True(Rejects(f, "MESA"));        // skiftläge spelar ingen roll
        Assert.False(Rejects(f, "silla"));      // "la silla grande" finns inte
        Assert.Equal(3, f.Stats.Checked);
        Assert.Equal(2, f.Stats.Rejected);
    }

    [Fact]
    public void Trigram_needs_both_neighbours_and_never_crosses_punctuation()
    {
        var f = Filter(DistractorCheckMode.Trigram, 1,
            Target,
            "Vimos una mesa grande.",       // fel föregående ord
            "Vimos la mesa pequeña.",       // fel nästa ord
            "Vimos la silla, grande.");     // komma mellan: "la silla </s>", inte "la silla grande"

        Assert.False(Rejects(f, "mesa"));
        Assert.False(Rejects(f, "silla"));
    }

    [Fact]
    public void Trigram_uses_sentence_boundaries_when_the_gap_is_first_or_last()
    {
        // Luckan sist: "la ____." -> trigram (la, d, </s>)
        var g = Filter(DistractorCheckMode.Trigram, 1, "Compré la casa.", "Vendió la silla.", "Quiero la casa grande.");
        var start = "Compré la casa.".IndexOf("casa", StringComparison.Ordinal);
        Assert.True(g.Rejects(1, start, "silla"));    // "la silla ." finns i mening 2
        Assert.False(g.Rejects(1, start, "grande"));  // "la grande ." finns inte

        // Luckan först: "____ grande." -> trigram (<s>, d, grande)
        var h = Filter(DistractorCheckMode.Trigram, 1, "Perro grande.", "Gato grande.", "Gato pequeño.");
        Assert.True(h.Rejects(1, 0, "gato"));
        Assert.True(h.Rejects(2, 0, "perro"));        // "<s> perro grande" finns i mening 1
    }

    [Fact]
    public void Sentence_mode_only_rejects_when_the_whole_sentence_exists()
    {
        var f = Filter(DistractorCheckMode.Sentence, 1, Target, "Vivo en la mesa grande.", "Vivo en la silla pequeña.");

        Assert.True(Rejects(f, "mesa"));
        Assert.False(Rejects(f, "silla"));      // bara trigrammet "la silla pequeña", inte hela meningen
    }

    [Fact]
    public void MinCount_requires_that_many_occurrences()
    {
        var corpus = new[] { Target, "Vimos la mesa grande.", "Ella tiene la mesa grande." };
        Assert.True(Rejects(Filter(DistractorCheckMode.Trigram, 2, corpus), "mesa"));
        Assert.False(Rejects(Filter(DistractorCheckMode.Trigram, 3, corpus), "mesa"));
    }

    [Fact]
    public void Bigrams_mode_rejects_when_both_sides_occur_separately()
    {
        var corpus = new[] { Target, "Vimos la mesa.", "Una mesa grande." };

        Assert.True(Rejects(Filter(DistractorCheckMode.Bigrams, 1, corpus), "mesa"));    // "la mesa" och "mesa grande"
        Assert.False(Rejects(Filter(DistractorCheckMode.Trigram, 1, corpus), "mesa"));   // men aldrig "la mesa grande"
        Assert.False(Rejects(Filter(DistractorCheckMode.Bigrams, 1, Target, "Vimos la mesa."), "mesa"));
    }

    [Fact]
    public void Off_unknown_sentence_and_misplaced_gap_never_reject()
    {
        var corpus = new[] { Target, "Vimos la mesa grande." };

        Assert.False(Rejects(Filter(DistractorCheckMode.Off, 1, corpus), "mesa"));
        var f = Filter(DistractorCheckMode.Trigram, 1, corpus);
        Assert.False(f.Rejects(12345, GapStart, "mesa"));       // okänd mening
        Assert.False(f.Rejects(1, GapStart + 1, "mesa"));       // luckan börjar inte på ett ord
        Assert.Equal(0, f.Stats.Rejected);
    }

    [Fact]
    public void MinCount_below_one_is_refused() =>
        Assert.Throws<ArgumentException>(() => Filter(DistractorCheckMode.Trigram, 0, Target));

    [Theory]
    [InlineData("trigram", true, DistractorCheckMode.Trigram)]
    [InlineData("Bigrams", true, DistractorCheckMode.Bigrams)]
    [InlineData("off", true, DistractorCheckMode.Off)]
    [InlineData("tvåord", false, DistractorCheckMode.Off)]
    [InlineData("7", false, DistractorCheckMode.Off)]
    public void Mode_parsing_accepts_only_known_names(string value, bool ok, DistractorCheckMode expected)
    {
        Assert.Equal(ok, DistractorCheckOptions.TryParseMode(value, out var mode));
        if (ok) Assert.Equal(expected, mode);
    }
}

public class ClozeStepDistractorCheckTests
{
    private static TokenRecord T(string text, string lemma, string pos, int start) =>
        new(text, lemma, pos, "", start, start + text.Length, true, "");

    private static SentenceTokens S(long id, params (string Text, string Lemma, string Pos)[] words)
    {
        var tokens = new List<TokenRecord>();
        var pos = 0;
        foreach (var w in words) { tokens.Add(T(w.Text, w.Lemma, w.Pos, pos)); pos += w.Text.Length + 1; }
        return new SentenceTokens(id, tokens);
    }

    private static readonly Dictionary<string, int> Ranks = new()
    {
        ["querer"] = 40, ["comer"] = 120, ["casa"] = 300, ["perro"] = 700, ["gato"] = 710, ["mesa"] = 720, ["libro"] = 730, ["ver"] = 20,
    };

    // Mening 1 ("Quiero comer perro", svar "perro") får gato, mesa, libro som närmaste substantiv; casa är enda reserven.
    private static List<SentenceTokens> Sentences() =>
    [
        S(1, ("Quiero", "querer", "VERB"), ("comer", "comer", "VERB"), ("perro", "perro", "NOUN")),
        S(2, ("Veo", "ver", "VERB"), ("gato", "gato", "NOUN")),
        S(3, ("Leo", "leer", "VERB"), ("mesa", "mesa", "NOUN")),
        S(4, ("Cojo", "coger", "VERB"), ("libro", "libro", "NOUN")),
        S(5, ("Dejo", "dejar", "VERB"), ("casa", "casa", "NOUN")),
    ];

    private static DistractorFilter Check(params string[] extraCorpus)
    {
        var pairs = Sentences().Select(s => new PairRecord(s.Id, string.Join(" ", s.Tokens.Select(t => t.Text)), 0, "x", "a", "b")).ToList();
        pairs.AddRange(extraCorpus.Select((t, i) => new PairRecord(100 + i, t, 0, "x", "a", "b")));
        return new DistractorFilter(pairs, new DistractorCheckOptions(DistractorCheckMode.Trigram));
    }

    private static ClozeRecord Cloze1(DistractorFilter? filter) =>
        ClozeStep.Select(Sentences(), Ranks, filter).Single(c => c.SentenceId == 1);

    [Fact]
    public void Without_a_filter_the_three_nearest_nouns_are_used()
    {
        Assert.Equal(["gato", "libro", "mesa"], Cloze1(null).Distractors.OrderBy(x => x).ToArray());
    }

    [Fact]
    public void A_rejected_distractor_is_replaced_by_the_next_candidate()
    {
        var filter = Check("Quiero comer gato");            // "comer gato </s>" finns => gato avvisas

        var c = Cloze1(filter);

        Assert.Equal(["casa", "libro", "mesa"], c.Distractors.OrderBy(x => x).ToArray());
        Assert.Equal(1, filter.Stats.Rejected);
        Assert.Equal(1, filter.Stats.ClozesWithRejection);
        Assert.Equal(0, filter.Stats.ClozesDropped);
    }

    [Fact]
    public void A_cloze_that_runs_out_of_distractors_is_dropped_and_counted()
    {
        var filter = Check("Quiero comer gato", "Quiero comer casa");   // gato och casa avvisas: bara libro och mesa kvar

        Assert.DoesNotContain(ClozeStep.Select(Sentences(), Ranks, filter), c => c.SentenceId == 1);
        Assert.Equal(1, filter.Stats.ClozesDropped);
    }

    [Fact]
    public void Distractors_are_checked_in_lowercase_but_returned_with_the_answers_capitalisation()
    {
        var sentences = Sentences();
        sentences[0] = S(1, ("Quiero", "querer", "VERB"), ("comer", "comer", "VERB"), ("Perro", "perro", "NOUN"));
        var pairs = sentences.Select(s => new PairRecord(s.Id, string.Join(" ", s.Tokens.Select(t => t.Text)), 0, "x", "a", "b")).ToList();
        pairs.Add(new PairRecord(100, "QUIERO COMER GATO", 0, "x", "a", "b"));
        var filter = new DistractorFilter(pairs, new DistractorCheckOptions(DistractorCheckMode.Trigram));

        var c = ClozeStep.Select(sentences, Ranks, filter).Single(x => x.SentenceId == 1);

        Assert.DoesNotContain("Gato", c.Distractors);
        Assert.All(c.Distractors, d => Assert.True(char.IsUpper(d[0])));
    }
}
