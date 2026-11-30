using Cloze.Importer.Steps;
using Xunit;

namespace Cloze.Tests.Importer;

public class PairStepTests
{
    [Fact]
    public void ParseDetailed_reads_tsv_and_maps_missing_author()
    {
        var rows = PairStep.ParseDetailed([
            "1\tspa\tHola, ¿cómo estás hoy?\tmaria\t2020-01-01\t2020-01-02",
            "2\tspa\tQuiero un café con leche.\t\\N\t2020-01-01\t2020-01-02",
            "",
            "skräp",
            "x\tspa\tfel id\tnn",
        ]).ToList();

        Assert.Equal(2, rows.Count);
        Assert.Equal("maria", rows[0].Author);
        Assert.Equal("okänd", rows[1].Author);
    }

    private static PairStep.Row R(long id, string text, string author = "a") => new(id, text, author);

    [Fact]
    public void Pair_picks_shortest_translation_and_drops_sentences_outside_3_to_20_words()
    {
        var spanish = new[]
        {
            R(1, "Quiero comer una manzana roja."),
            R(2, "No."),                                    // för kort
            R(3, "Uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno"), // 21 ord
            R(4, "Tres palabras bien."),                    // exakt 3 ord: kvar
        };
        var english = new Dictionary<long, PairStep.Row>
        {
            [101] = R(101, "I want to eat a red apple, please, right now."),
            [102] = R(102, "I want to eat a red apple."),
            [104] = R(104, "Three words fine."),
        };
        var links = new (long, long)[] { (1, 101), (1, 102), (2, 101), (3, 101), (4, 104), (4, 999) };

        var pairs = PairStep.Pair(spanish, links, english);

        Assert.Equal([1L, 4L], pairs.Select(p => p.Id).ToArray());
        Assert.Equal(102, pairs[0].TranslationId);
        Assert.Equal("I want to eat a red apple.", pairs[0].Translation);
    }

    [Fact]
    public void Pair_breaks_translation_length_ties_by_lowest_id_and_drops_duplicate_spanish_text()
    {
        var spanish = new[] { R(10, "Me gusta el mar."), R(11, "me gusta el mar."), R(12, "Sin traducción aquí.") };
        var english = new Dictionary<long, PairStep.Row> { [201] = R(201, "I like the sea."), [200] = R(200, "I like the sea."), [202] = R(202, "I like the sea.") };
        var links = new (long, long)[] { (10, 201), (10, 200), (11, 202), (12, 777) };

        var pairs = PairStep.Pair(spanish, links, english);

        Assert.Single(pairs);                // 11 är en dubblett (skiftlägesokänsligt), 12 saknar översättning
        Assert.Equal(10, pairs[0].Id);
        Assert.Equal(200, pairs[0].TranslationId);
    }

    [Fact]
    public void Pair_keeps_author_names_for_attribution()
    {
        var pairs = PairStep.Pair([R(1, "Hoy hace mucho frío.", "ana")], [(1, 2)], new Dictionary<long, PairStep.Row> { [2] = R(2, "It is very cold today.", "bob") });
        Assert.Equal("ana", pairs[0].AuthorEs);
        Assert.Equal("bob", pairs[0].AuthorEn);
    }
}

public class RankStepTests
{
    [Fact]
    public void Rank_sums_counts_across_forms_of_the_same_lemma()
    {
        var lines = new[] { "de 1000", "hablo 300", "habló 250", "hablar 200", "casa 600", "casas 100" };
        var forms = new Dictionary<string, string> { ["hablo"] = "hablar", ["habló"] = "hablar", ["casas"] = "casa" };

        var ranks = RankStep.Rank(lines, forms);

        Assert.Equal(1, ranks["de"]);        // 1000
        Assert.Equal(2, ranks["hablar"]);    // 750
        Assert.Equal(3, ranks["casa"]);      // 700
    }

    [Fact]
    public void A_lemma_that_is_not_an_attested_word_is_never_used_the_form_ranks_as_itself()
    {
        // spaCy-fel: "olvídalo" -> "olvídalir" finns inte i listan, så formen rankas som sig själv och skräplemmat får ingen rank.
        var lines = new[] { "olvídalo 300", "olvidar 200", "olvidé 50" };
        var forms = new Dictionary<string, string> { ["olvídalo"] = "olvídalir", ["olvidé"] = "olvidar" };

        var ranks = RankStep.Rank(lines, forms);

        Assert.False(ranks.ContainsKey("olvídalir"));
        Assert.Equal(1, ranks["olvídalo"]);
        Assert.Equal(2, ranks["olvidar"]);   // 200 + 50
    }

    [Fact]
    public void Rank_ignores_numbers_punctuation_and_malformed_lines()
    {
        var ranks = RankStep.Rank(["2018 500", "ok-ish 400", "hola 100", "sinantal", "mal xyz"], new Dictionary<string, string>());
        Assert.Equal(new[] { "hola" }, ranks.Keys.ToArray());
    }

    [Fact]
    public void Rank_is_deterministic_on_ties()
    {
        var r = RankStep.Rank(["beta 10", "alfa 10"], new Dictionary<string, string>());
        Assert.Equal(1, r["alfa"]);
        Assert.Equal(2, r["beta"]);
    }
}
