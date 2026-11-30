using Cloze.Core.Game;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>Blandningen i "Dagens runda" (E15-05, ADR 0016). Ren logik, ingen databas.</summary>
public class SmartRoundTests
{
    private static List<SmartCandidate> Due(int from, int count, SmartReason reason = SmartReason.Due) =>
        Enumerable.Range(from, count).Select(i => new SmartCandidate(i, 1000 + i, reason, false, "d" + i)).ToList();
    private static List<SmartCandidate> Weak(int from, int count, bool isNew = false) =>
        Enumerable.Range(from, count).Select(i => new SmartCandidate(i, 1000 + i, SmartReason.Weak, isNew, "w" + i)).ToList();
    private static List<SmartCandidate> Fresh(int from, int count, SmartReason reason = SmartReason.New) =>
        Enumerable.Range(from, count).Select(i => new SmartCandidate(i, 1000 + i, reason, true, "n" + i, UniqueLemma: reason == SmartReason.New)).ToList();

    private static IReadOnlyList<SmartCandidate> Run(int size, List<SmartCandidate> due, List<SmartCandidate> weak, List<SmartCandidate> fresh, int maxRep = 1000, int maxNew = 1000) =>
        SmartRound.Compose(size, maxRep, maxNew, due, weak, fresh);

    private static int Count(IEnumerable<SmartCandidate> r, SmartReason reason) => r.Count(c => c.Reason == reason);

    [Theory]
    [InlineData(5, 3, 1, 1)]
    [InlineData(10, 6, 2, 2)]
    [InlineData(7, 4, 2, 1)]    // 4,2 / 1,4 / 1,4: resten går till de största, vid lika till den tidigare källan
    [InlineData(8, 5, 2, 1)]
    [InlineData(50, 30, 10, 10)]
    [InlineData(1, 1, 0, 0)]
    public void Quotas_are_60_20_20_with_largest_remainder_and_always_sum_to_the_size(int size, int due, int weak, int fresh)
    {
        Assert.Equal((due, weak, fresh), SmartRound.Quotas(size));
        for (var n = 0; n <= 60; n++) { var q = SmartRound.Quotas(n); Assert.Equal(n, q.Due + q.Weak + q.New); }
    }

    [Fact]
    public void A_full_mix_follows_the_quota_and_is_ordered_due_then_weak_then_new()
    {
        var r = Run(10, Due(1, 20), Weak(100, 20), Fresh(200, 20));
        Assert.Equal(10, r.Count);
        Assert.Equal((6, 2, 2), (Count(r, SmartReason.Due), Count(r, SmartReason.Weak), Count(r, SmartReason.New)));
        Assert.Equal([SmartReason.Due, SmartReason.Due, SmartReason.Due, SmartReason.Due, SmartReason.Due, SmartReason.Due, SmartReason.Weak, SmartReason.Weak, SmartReason.New, SmartReason.New],
            r.Select(c => c.Reason).ToArray());
    }

    [Fact]
    public void Candidates_are_taken_in_the_order_the_source_gave_them()
    {
        var r = Run(5, Due(1, 10), [], Fresh(200, 10));
        Assert.Equal([1L, 2, 3, 4, 200], r.Select(c => c.ClozeId).ToArray());   // 3 + 0 (tom) → resten omfördelas: förfallna först
    }

    [Fact]
    public void An_empty_weak_source_hands_its_share_to_due_first()
    {
        var r = Run(10, Due(1, 20), [], Fresh(200, 20));
        Assert.Equal((8, 0, 2), (Count(r, SmartReason.Due), Count(r, SmartReason.Weak), Count(r, SmartReason.New)));   // svagas 2 kort går till förfallna (högst prioritet); de nya behåller sin kvot
    }

    [Fact]
    public void Redistribution_when_due_is_short_goes_to_weak_then_new()
    {
        var r = Run(10, Due(1, 2), Weak(100, 20), Fresh(200, 20));
        Assert.Equal(10, r.Count);
        Assert.Equal(2, Count(r, SmartReason.Due));
        Assert.Equal(8, Count(r, SmartReason.Weak) + Count(r, SmartReason.New));
        Assert.True(Count(r, SmartReason.Weak) >= 2 && Count(r, SmartReason.New) >= 2);
    }

    [Fact]
    public void A_user_with_nothing_due_and_no_weak_spots_gets_only_new_cards_up_to_the_new_limit()
    {
        var r = Run(10, [], [], Fresh(200, 40), maxNew: 6);
        Assert.Equal(6, r.Count);
        Assert.All(r, c => Assert.True(c.IsNew));
    }

    [Fact]
    public void All_sources_empty_gives_an_empty_round()
    {
        Assert.Empty(Run(10, [], [], []));
        Assert.Empty(Run(10, Due(1, 5), Weak(100, 5), Fresh(200, 5), maxRep: 0, maxNew: 0));
    }

    [Fact]
    public void The_repetition_and_new_limits_hold_across_all_sources_including_new_weak_cards()
    {
        // Svaga punkter med både sedda och nya kort: de nya räknas mot dagens gräns för nya, de sedda mot repetitionerna.
        var weak = Weak(100, 4).Concat(Weak(110, 4, isNew: true)).ToList();
        var r = Run(10, Due(1, 20), weak, Fresh(200, 20), maxRep: 5, maxNew: 3);
        Assert.True(r.Count(c => !c.IsNew) <= 5);
        Assert.True(r.Count(c => c.IsNew) <= 3);
        Assert.Equal(8, r.Count);   // gränserna stoppar rundan hellre än att tänja dem
    }

    [Fact]
    public void The_same_card_is_never_taken_twice_even_when_two_sources_offer_it()
    {
        // Ett förfallet kort i ett svagt spår erbjuds både som förfallet och som svag punkt; en lucka erbjuds både som sparat ord och som frekvensord.
        var shared = Due(1, 10);
        var r = Run(10, shared, shared.Take(5).Select(c => c with { Reason = SmartReason.Weak }).Concat(Weak(100, 5)).ToList(), Fresh(200, 5).Concat(Fresh(200, 5)).ToList());
        Assert.Equal(r.Count, r.Select(c => c.ClozeId).Distinct().Count());
        Assert.Equal(r.Count, r.Select(c => c.SentenceId).Distinct().Count());
    }

    [Fact]
    public void Two_clozes_in_the_same_sentence_are_never_in_one_round()
    {
        var a = new SmartCandidate(1, 77, SmartReason.Due, false);
        var b = new SmartCandidate(2, 77, SmartReason.Due, false);
        var c = new SmartCandidate(3, 78, SmartReason.Due, false);
        Assert.Equal([1L, 3], Run(5, [a, b, c], [], []).Select(x => x.ClozeId).ToArray());
    }

    [Fact]
    public void New_frequency_cards_never_repeat_a_lemma_that_is_already_in_the_round()
    {
        var due = new List<SmartCandidate> { new(1, 11, SmartReason.Due, false, "comer") };
        var fresh = new List<SmartCandidate>
        {
            new(2, 12, SmartReason.New, true, "comer", UniqueLemma: true),   // samma lemma som det förfallna
            new(3, 13, SmartReason.New, true, "beber", UniqueLemma: true),
            new(4, 14, SmartReason.New, true, "beber", UniqueLemma: true),   // samma som föregående
            new(5, 15, SmartReason.New, true, "vivir", UniqueLemma: true),
        };
        Assert.Equal([1L, 3, 5], Run(10, due, [], fresh).Select(c => c.ClozeId).ToArray());
    }

    [Fact]
    public void Saved_words_and_frequency_words_alternate_inside_the_new_quota_saved_first()
    {
        var mine = Fresh(300, 5, SmartReason.Mine);
        var freq = Fresh(400, 5);
        var fresh = SmartRound.Interleave(mine, freq);
        Assert.Equal([300L, 400, 301, 401, 302, 402, 303, 403, 304, 404], fresh.Select(c => c.ClozeId).ToArray());

        var r = Run(10, Due(1, 20), [], fresh, maxNew: 100);   // ingen svag punkt: 2 nya + 2 omfördelade
        var news = r.Where(c => c.IsNew).ToList();
        Assert.Equal([SmartReason.Mine, SmartReason.New], news.Take(2).Select(c => c.Reason).ToArray());
    }

    [Fact]
    public void Interleave_continues_with_the_longer_list_when_one_runs_out()
    {
        Assert.Equal([1L, 10, 2, 11, 12], SmartRound.Interleave(Fresh(1, 2), Fresh(10, 3)).Select(c => c.ClozeId).ToArray());
        Assert.Equal([10L, 11], SmartRound.Interleave([], Fresh(10, 2)).Select(c => c.ClozeId).ToArray());
    }

    [Fact]
    public void The_result_is_deterministic()
    {
        var a = Run(12, Due(1, 30), Weak(100, 9), Fresh(200, 30)).Select(c => c.ClozeId).ToArray();
        var b = Run(12, Due(1, 30), Weak(100, 9), Fresh(200, 30)).Select(c => c.ClozeId).ToArray();
        Assert.Equal(a, b);
    }

    [Fact]
    public void Reasons_have_stable_wire_names()
    {
        Assert.Equal(["due", "weak", "new", "mine"], new[] { SmartReason.Due, SmartReason.Weak, SmartReason.New, SmartReason.Mine }.Select(r => r.ToWire()).ToArray());
    }
}
