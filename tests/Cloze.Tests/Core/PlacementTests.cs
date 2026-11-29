using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

public class PlacementTests
{
    private static BandResult B(int band, int correct, int items = 4) =>
        new(Placement.Bands[band].From, Placement.Bands[band].To, items, correct);

    private static List<BandResult> All(params int[] correct) => correct.Select((c, i) => B(i, c)).ToList();

    [Theory]
    [InlineData(4, 4, 1.0)]
    [InlineData(1, 4, 0.0)]    // 25 % = ren gissning
    [InlineData(0, 4, 0.0)]    // sämre än slump klampas till 0
    [InlineData(3, 4, 2.0 / 3.0)]
    [InlineData(2, 4, 1.0 / 3.0)]
    [InlineData(0, 0, 0.0)]
    public void Known_share_corrects_for_guessing(int correct, int items, double expected) =>
        Assert.Equal(expected, Placement.KnownShare(correct, items), 9);

    [Theory]
    [InlineData(1, 0)]
    [InlineData(500, 0)]
    [InlineData(501, 1)]
    [InlineData(1500, 1)]
    [InlineData(3000, 2)]
    [InlineData(6000, 3)]
    [InlineData(12000, 4)]
    [InlineData(12001, -1)]
    [InlineData(0, -1)]
    public void Band_index_covers_rank_1_to_12000(int rank, int expected) =>
        Assert.Equal(expected, Placement.BandIndex(rank));

    [Fact]
    public void Bands_are_contiguous_and_non_overlapping()
    {
        Assert.Equal(1, Placement.Bands[0].From);
        for (var i = 1; i < Placement.Bands.Length; i++)
            Assert.Equal(Placement.Bands[i - 1].To + 1, Placement.Bands[i].From);
    }

    [Fact]
    public void Perfect_score_equals_the_sum_of_all_band_widths()
    {
        var e = Placement.Estimate(All(4, 4, 4, 4, 4));
        Assert.Equal(12000, e.Vocabulary);
        Assert.Equal("C2", e.Cefr);
        Assert.False(e.Partial);
    }

    [Fact]
    public void Pure_guessing_gives_zero_vocabulary_and_a1()
    {
        var e = Placement.Estimate(All(1, 1, 1, 1, 1));
        Assert.Equal(0, e.Vocabulary);
        Assert.Equal("A1", e.Cefr);
        Assert.Equal(0, e.SuggestedStartRank);
    }

    [Fact]
    public void A_typical_intermediate_learner_lands_in_the_middle()
    {
        // Kan nästan alla vanliga ord, hälften av band 3, lite av band 4, inget av band 5.
        var e = Placement.Estimate(All(4, 4, 3, 2, 1));
        // 500*1 + 1000*1 + 1500*(2/3) + 3000*(1/3) + 6000*0 = 3500
        Assert.Equal(3500, e.Vocabulary);
        Assert.Equal("B2", e.Cefr);                       // gränsen 3500 hör till B2
    }

    [Fact]
    public void Missing_bands_make_the_estimate_partial_and_count_as_zero()
    {
        var bands = new List<BandResult> { B(0, 4), B(1, 4), new(Placement.Bands[2].From, Placement.Bands[2].To, 0, 0) };
        var e = Placement.Estimate(bands);
        Assert.Equal(1500, e.Vocabulary);
        Assert.True(e.Partial);
    }

    [Fact]
    public void Very_few_items_in_a_band_also_make_it_partial()
    {
        var e = Placement.Estimate([B(0, 1, items: 1)]);
        Assert.True(e.Partial);
    }

    [Theory]
    [InlineData(0, "A1")]
    [InlineData(999, "A1")]
    [InlineData(1000, "A2")]
    [InlineData(1999, "A2")]
    [InlineData(2000, "B1")]
    [InlineData(3499, "B1")]
    [InlineData(3500, "B2")]
    [InlineData(5499, "B2")]
    [InlineData(5500, "C1")]
    [InlineData(8999, "C1")]
    [InlineData(9000, "C2")]
    public void Cefr_thresholds(int vocabulary, string expected) => Assert.Equal(expected, Placement.Cefr(vocabulary));

    // ---------- var ska nya kort börja? ----------

    [Fact]
    public void Start_rank_is_the_first_band_where_the_learner_knows_less_than_eighty_percent()
    {
        // Band 1 och 2 sitter, band 3 gör det inte (2/4 rätt = 33 % känt).
        Assert.Equal(Placement.Bands[2].From, Placement.SuggestedStartRank(All(4, 4, 2, 1, 1)));
    }

    [Fact]
    public void Start_rank_is_zero_when_even_the_most_common_words_are_shaky()
    {
        Assert.Equal(0, Placement.SuggestedStartRank(All(2, 1, 1, 1, 1)));
    }

    [Fact]
    public void Start_rank_is_just_after_the_last_band_when_everything_is_known()
    {
        Assert.Equal(12001, Placement.SuggestedStartRank(All(4, 4, 4, 4, 4)));
    }

    [Fact]
    public void Bands_without_items_are_skipped_when_suggesting_a_start()
    {
        var bands = new List<BandResult> { B(0, 4), new(Placement.Bands[1].From, Placement.Bands[1].To, 0, 0), B(2, 1) };
        Assert.Equal(Placement.Bands[2].From, Placement.SuggestedStartRank(bands));
    }

    [Fact]
    public void Three_of_four_right_is_not_enough_to_skip_a_band()
    {
        // 3/4 = 67 % känt, under 80 %: börja i det bandet.
        Assert.Equal(Placement.Bands[1].From, Placement.SuggestedStartRank(All(4, 3, 4, 4, 4)));
    }
}
