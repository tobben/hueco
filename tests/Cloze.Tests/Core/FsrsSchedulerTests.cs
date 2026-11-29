using Cloze.Core.Fsrs;
using Xunit;

namespace Cloze.Tests.Core;

public class FsrsSchedulerTests
{
    private static readonly DateTime T0 = new(2026, 11, 1, 12, 0, 0, DateTimeKind.Utc);
    private readonly FsrsScheduler _s = new();

    [Fact]
    public void Retrievability_is_90_percent_when_elapsed_equals_stability()
    {
        Assert.Equal(0.9, FsrsScheduler.Retrievability(10, 10), 10);
        Assert.Equal(1.0, FsrsScheduler.Retrievability(0, 10), 10);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(7.5)]
    [InlineData(120)]
    public void Interval_for_90_percent_retention_equals_stability(double stability)
    {
        Assert.Equal(stability, FsrsScheduler.IntervalFor(stability, 0.9), 9);
    }

    [Theory]
    [InlineData(Rating.Again, 0.40255)]
    [InlineData(Rating.Hard, 1.18385)]
    [InlineData(Rating.Good, 3.173)]
    [InlineData(Rating.Easy, 15.69105)]
    public void First_review_sets_initial_stability_from_weights(Rating rating, double expected)
    {
        var r = _s.Review(CardMemory.New, rating, T0);
        Assert.Equal(expected, r.Memory.Stability, 5);
        Assert.Equal(1, r.Memory.Reps);
    }

    [Fact]
    public void First_review_initial_difficulty_matches_formula()
    {
        // D0(G) = w4 - exp(w5 * (G - 1)) + 1  ->  Good: 7.1949 - e^1.069 + 1 ≈ 5.2825
        var r = _s.Review(CardMemory.New, Rating.Good, T0);
        Assert.Equal(5.2825, r.Memory.Difficulty, 3);
    }

    [Fact]
    public void New_card_rated_good_is_due_in_three_days_and_state_is_review()
    {
        var r = _s.Review(CardMemory.New, Rating.Good, T0);
        Assert.Equal(CardState.Review, r.Memory.State);
        Assert.Equal(3, r.IntervalDays);
        Assert.Equal(T0.AddDays(3), r.Due);
    }

    [Fact]
    public void New_card_rated_again_comes_back_tomorrow_never_sooner()
    {
        var r = _s.Review(CardMemory.New, Rating.Again, T0);
        Assert.Equal(CardState.Learning, r.Memory.State);
        Assert.Equal(1, r.IntervalDays);
    }

    [Fact]
    public void Good_review_at_due_time_grows_stability_as_the_published_formula_predicts()
    {
        var first = _s.Review(CardMemory.New, Rating.Good, T0);
        var second = _s.Review(first.Memory, Rating.Good, first.Due);

        // Handräknat ur FSRS-5-formlerna: S' ≈ 3.173 * (1 + 4.69 * 5.72 * 0.871 * 0.102) ≈ 10.7
        Assert.InRange(second.Memory.Stability, 10.2, 11.3);
        Assert.Equal(CardState.Review, second.Memory.State);
    }

    [Fact]
    public void Intervals_are_ordered_hard_good_easy_after_a_review_at_due_time()
    {
        var first = _s.Review(CardMemory.New, Rating.Good, T0);
        var at = first.Due;
        var hard = _s.Review(first.Memory, Rating.Hard, at).IntervalDays;
        var good = _s.Review(first.Memory, Rating.Good, at).IntervalDays;
        var easy = _s.Review(first.Memory, Rating.Easy, at).IntervalDays;
        Assert.True(hard < good, $"hard {hard} < good {good}");
        Assert.True(good < easy, $"good {good} < easy {easy}");
    }

    [Fact]
    public void Again_on_a_review_card_is_a_lapse_and_never_raises_stability()
    {
        var first = _s.Review(CardMemory.New, Rating.Good, T0);
        var second = _s.Review(first.Memory, Rating.Good, first.Due);
        var lapse = _s.Review(second.Memory, Rating.Again, second.Due);

        Assert.Equal(CardState.Relearning, lapse.Memory.State);
        Assert.Equal(1, lapse.Memory.Lapses);
        Assert.True(lapse.Memory.Stability <= second.Memory.Stability);
        Assert.True(lapse.Memory.Stability < second.Memory.Stability / 2, "ett glömt kort tappar mycket stabilitet");
        Assert.True(lapse.Memory.Difficulty > second.Memory.Difficulty);
    }

    [Fact]
    public void Relearning_card_returns_to_review_when_answered_correctly()
    {
        var a = _s.Review(CardMemory.New, Rating.Good, T0);
        var b = _s.Review(a.Memory, Rating.Again, a.Due);
        var c = _s.Review(b.Memory, Rating.Good, b.Due);
        Assert.Equal(CardState.Review, c.Memory.State);
    }

    [Fact]
    public void Difficulty_stays_within_1_and_10_and_moves_in_the_right_direction()
    {
        var m = _s.Review(CardMemory.New, Rating.Good, T0);
        var t = m.Due;
        var mem = m.Memory;
        for (var i = 0; i < 30; i++)
        {
            var r = _s.Review(mem, Rating.Again, t);
            Assert.InRange(r.Memory.Difficulty, 1, 10);
            Assert.True(r.Memory.Difficulty >= mem.Difficulty - 1e-9);
            mem = r.Memory;
            t = r.Due;
        }
        Assert.True(mem.Difficulty > 9);

        for (var i = 0; i < 60; i++)
        {
            var r = _s.Review(mem, Rating.Easy, t);
            Assert.InRange(r.Memory.Difficulty, 1, 10);
            mem = r.Memory;
            t = r.Due;
        }
        Assert.True(mem.Difficulty < 5);
    }

    [Fact]
    public void Same_day_repeat_does_not_throw_and_keeps_stability_positive()
    {
        var first = _s.Review(CardMemory.New, Rating.Good, T0);
        var again = _s.Review(first.Memory, Rating.Good, T0.AddMinutes(5));
        Assert.True(again.Memory.Stability >= first.Memory.Stability);
        var fail = _s.Review(first.Memory, Rating.Again, T0.AddMinutes(5));
        Assert.True(fail.Memory.Stability > 0);
        Assert.True(fail.IntervalDays >= 1);
    }

    [Fact]
    public void Interval_is_never_below_one_day_and_never_above_the_maximum()
    {
        Assert.Equal(1, _s.IntervalDays(0.0001));
        Assert.Equal(36500, _s.IntervalDays(1e9));
    }

    [Fact]
    public void Higher_target_retention_gives_shorter_intervals()
    {
        var strict = new FsrsScheduler(new FsrsParameters { RequestRetention = 0.95 });
        var lax = new FsrsScheduler(new FsrsParameters { RequestRetention = 0.80 });
        Assert.True(strict.IntervalDays(20) < _s.IntervalDays(20));
        Assert.True(_s.IntervalDays(20) < lax.IntervalDays(20));
    }

    [Fact]
    public void Known_card_is_due_in_about_two_months_and_easy_state()
    {
        var r = _s.MarkKnown(CardMemory.New, T0);
        Assert.Equal(CardState.Review, r.Memory.State);
        Assert.InRange(r.IntervalDays, 55, 65);
        Assert.True(r.Memory.Difficulty <= 3);
    }

    [Fact]
    public void Known_never_shortens_an_already_long_stability()
    {
        var strong = new CardMemory(CardState.Review, 200, 4, T0.AddDays(-10), 9, 0);
        var r = _s.MarkKnown(strong, T0);
        Assert.Equal(200, r.Memory.Stability);
    }

    [Fact]
    public void Wrong_number_of_weights_is_rejected()
    {
        Assert.Throws<ArgumentException>(() => new FsrsScheduler(new FsrsParameters { Weights = [1, 2, 3] }));
    }
}
