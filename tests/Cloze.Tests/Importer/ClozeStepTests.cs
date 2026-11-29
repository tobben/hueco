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

public class CurateTests
{
    private static ClozeRecord C(long sid, string lemma, int rank) =>
        new(sid, lemma, lemma, "NOUN", 1, 0, 3, lemma, ["a", "b", "c"], rank, "top-1000");

    private static PairRecord P(long id, int words) =>
        new(id, string.Join(' ', Enumerable.Repeat("palabra", words)), id + 1000, "en", "a", "b");

    private static Dictionary<long, PairRecord> Pairs(params (long Id, int Words)[] p) => p.ToDictionary(x => x.Id, x => P(x.Id, x.Words));

    [Fact]
    public void Keeps_at_most_N_sentences_per_word_preferring_lengths_near_eight_words()
    {
        var clozes = new[] { C(1, "casa", 100), C(2, "casa", 100), C(3, "casa", 100), C(4, "casa", 100) };
        var pairs = Pairs((1, 3), (2, 8), (3, 9), (4, 18));

        var result = ClozeStep.Curate(clozes, pairs, max: 100, perLemma: 2);

        Assert.Equal([2L, 3L], result.Select(c => c.SentenceId).ToArray());   // 8 och 9 ord ligger närmast idealet
    }

    [Fact]
    public void Orders_by_frequency_and_stops_at_the_maximum()
    {
        var clozes = new[] { C(1, "rara", 900), C(2, "vanlig", 10), C(3, "mellan", 300), C(4, "annan", 50) };
        var pairs = Pairs((1, 8), (2, 8), (3, 8), (4, 8));

        var result = ClozeStep.Curate(clozes, pairs, max: 3, perLemma: 2);

        Assert.Equal(["vanlig", "annan", "mellan"], result.Select(c => c.Lemma).ToArray());   // det sällsyntaste faller bort
    }

    [Fact]
    public void Gives_variety_a_common_word_cannot_use_up_the_whole_budget()
    {
        var clozes = Enumerable.Range(1, 50).Select(i => C(i, "ser", 5))
            .Concat(Enumerable.Range(100, 5).Select(i => C(i, $"ord{i}", 100 + i))).ToList();
        var pairs = clozes.ToDictionary(c => c.SentenceId, c => P(c.SentenceId, 8));

        var result = ClozeStep.Curate(clozes, pairs, max: 4, perLemma: 2);

        Assert.Equal(2, result.Count(c => c.Lemma == "ser"));
        Assert.Equal(4, result.Count);
    }

    [Fact]
    public void Is_deterministic_and_handles_edge_cases()
    {
        var clozes = new[] { C(5, "a", 10), C(3, "a", 10), C(4, "b", 10) };
        var pairs = Pairs((5, 8), (3, 8), (4, 8));

        Assert.Equal(ClozeStep.Curate(clozes, pairs, 10, 1).Select(c => c.SentenceId), ClozeStep.Curate(clozes.Reverse(), pairs, 10, 1).Select(c => c.SentenceId));
        Assert.Empty(ClozeStep.Curate(clozes, pairs, max: 0));
        Assert.Equal(2, ClozeStep.Curate(clozes, pairs, max: 10, perLemma: 0).Count);   // perLemma < 1 behandlas som 1
        Assert.Empty(ClozeStep.Curate([], pairs));
    }

    [Fact]
    public void A_missing_pair_does_not_crash_and_counts_as_ideal_length()
    {
        var result = ClozeStep.Curate([C(1, "x", 1)], new Dictionary<long, PairRecord>());
        Assert.Single(result);
    }
}

public class FilterGuardTests
{
    private sealed class CountingScorer : IQualityScorer
    {
        public int Calls;
        public Task<IReadOnlyDictionary<long, QualityRecord>> ScoreAsync(IReadOnlyList<ScoreItem> items, CancellationToken ct)
        {
            Calls++;
            return Task.FromResult<IReadOnlyDictionary<long, QualityRecord>>(items.ToDictionary(i => i.SentenceId, i => new QualityRecord(i.SentenceId, 3, null)));
        }
    }

    private static WorkDir Prepare(int n)
    {
        var dir = Directory.CreateTempSubdirectory("hueco-guard");
        var work = new WorkDir(dir.FullName);
        Jsonl.Write(work.Pairs, Enumerable.Range(1, n).Select(i => new PairRecord(i, "Yo quiero pan hoy mismo.", i + 1, "I want bread.", "a", "b")));
        Jsonl.Write(work.Clozes, Enumerable.Range(1, n).Select(i => new ClozeRecord(i, "pan", "pan", "NOUN", 2, 9, 3, "pan", ["a", "b", "c"], 100, "top-1000")));
        return work;
    }

    [Fact]
    public async Task A_run_over_the_threshold_is_refused_without_limit_or_force_and_never_calls_the_paid_scorer()
    {
        var work = Prepare(FilterStep.GuardThreshold + 1);
        try
        {
            var scorer = new CountingScorer();
            var ex = await Assert.ThrowsAsync<InvalidOperationException>(() => FilterStep.RunAsync(work, scorer, limit: null, CancellationToken.None));
            Assert.Contains("--force", ex.Message);
            Assert.Equal(0, scorer.Calls);
        }
        finally { Directory.Delete(work.Root, true); }
    }

    [Fact]
    public async Task Limit_or_force_lets_a_large_run_through()
    {
        var work = Prepare(FilterStep.GuardThreshold + 5);
        try
        {
            var limited = new CountingScorer();
            await FilterStep.RunAsync(work, limited, limit: 10, CancellationToken.None);
            Assert.Equal(1, limited.Calls);

            var forced = new CountingScorer();
            await FilterStep.RunAsync(work, forced, limit: null, CancellationToken.None, force: true);
            Assert.Equal(1, forced.Calls);
        }
        finally { Directory.Delete(work.Root, true); }
    }

    [Fact]
    public async Task The_free_no_llm_scorer_is_not_guarded()
    {
        var work = Prepare(FilterStep.GuardThreshold + 1);
        try { await FilterStep.RunAsync(work, new ConstantScorer(), limit: null, CancellationToken.None); }
        finally { Directory.Delete(work.Root, true); }
    }
}
