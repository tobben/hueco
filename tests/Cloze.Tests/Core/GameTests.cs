using System.Text.Json;
using Cloze.Core.Game;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>Streak med streakskydd, nivåer och prestationernas villkor (E6). Ren logik, ingen databas.</summary>
public class StreakTests
{
    private static readonly DateOnly Today = new(2026, 11, 29);

    /// <summary>Spelade dagar som "antal dagar sedan idag" (0 = idag).</summary>
    private static StreakResult Run(params int[] daysAgo) => Streaks.Compute(daysAgo.Select(d => Today.AddDays(-d)), Today);

    /// <summary>Spelade dagar från och med <paramref name="from"/> till och med <paramref name="to"/> (dagar sedan idag, from ≥ to).</summary>
    private static IEnumerable<int> Span(int from, int to) => Enumerable.Range(to, from - to + 1);

    private static StreakResult Run(IEnumerable<int> daysAgo) => Run(daysAgo.ToArray());

    [Fact]
    public void Empty_history_is_zero_without_shields()
    {
        var r = Run();
        Assert.Equal(0, r.Streak);
        Assert.Equal(0, r.Shields);
        Assert.Equal(7, r.DaysToNextShield);
        Assert.Empty(r.ProtectedDays);
    }

    [Fact]
    public void An_unbroken_run_counts_every_day_including_today()
    {
        Assert.Equal(5, Run(Span(4, 0)).Streak);
    }

    [Fact]
    public void Today_not_played_yet_does_not_break_the_streak()
    {
        var r = Run(Span(3, 1));      // i förrgår..i går, idag ännu inte
        Assert.Equal(3, r.Streak);
    }

    [Fact]
    public void A_missed_day_without_a_shield_breaks_the_streak()
    {
        Assert.Equal(0, Run(Span(5, 2)).Streak);                  // 4 dagar, i går missad, idag inte spelad
        Assert.Equal(1, Run(Span(5, 2).Append(0)).Streak);        // spelar idag: en ny streak på 1
    }

    [Fact]
    public void A_shield_is_not_earned_before_the_seventh_day_but_is_on_it()
    {
        Assert.Equal(0, Run(Span(5, 0)).Shields);                 // 6 dagar
        var seven = Run(Span(6, 0));
        Assert.Equal(7, seven.Streak);
        Assert.Equal(1, seven.Shields);
        Assert.Equal(7, seven.DaysToNextShield);
        Assert.Equal(1, Run(Span(5, 0)).DaysToNextShield);        // 6 dagar: en kvar
        // Sex dagar och sedan en missad: inget skydd, bruten. Sju dagar och en missad: räddad.
        Assert.Equal(0, Run(Span(7, 2)).Streak);
        Assert.Equal(7, Run(Span(8, 2)).Streak);
    }

    [Fact]
    public void A_missed_day_uses_a_shield_and_the_streak_continues_without_counting_the_day()
    {
        var days = Span(8, 2).Append(0);                          // sju dagar, i går missad, idag spelad
        var r = Run(days);
        Assert.Equal(8, r.Streak);                                // 7 + idag; den skyddade dagen räknas inte
        Assert.Equal(0, r.Shields);
        Assert.Equal([Today.AddDays(-1)], r.ProtectedDays);
    }

    [Fact]
    public void Yesterday_missed_and_today_not_played_yet_is_still_saved_by_a_shield()
    {
        var r = Run(Span(8, 2));                                  // sju dagar, i går missad, idag ännu inte
        Assert.Equal(7, r.Streak);
        Assert.Equal(0, r.Shields);
        Assert.Equal([Today.AddDays(-1)], r.ProtectedDays);
    }

    [Fact]
    public void Two_missed_days_need_two_shields()
    {
        // 7 dagar ger ett skydd: två missade dagar bryter.
        Assert.Equal(1, Run(Span(10, 3).Append(0)).Streak);
        // 14 dagar ger två skydd: två missade dagar räddas.
        var r = Run(Span(17, 3).Append(0));
        Assert.Equal(16, r.Streak);                               // 15 spelade dagar + idag
        Assert.Equal(0, r.Shields);
        Assert.Equal(2, r.ProtectedDays.Count);
    }

    [Fact]
    public void Three_missed_days_break_even_with_two_shields_and_the_shields_are_gone()
    {
        var r = Run(Span(18, 4).Append(0));                       // 15 dagar, tre missade, idag spelad
        Assert.Equal(1, r.Streak);
        Assert.Equal(0, r.Shields);
        Assert.Empty(r.ProtectedDays);                            // skydden räddade inget, så de räknas inte som använda
    }

    [Fact]
    public void Shields_are_capped_at_two()
    {
        Assert.Equal(2, Run(Span(13, 0)).Shields);                // 14 dagar
        Assert.Equal(2, Run(Span(20, 0)).Shields);                // 21 dagar: det tredje går förlorat
        Assert.Equal(2, Run(Span(40, 0)).Shields);
    }

    [Fact]
    public void Earning_continues_after_using_a_shield_and_counts_played_days_only()
    {
        // Dag 1-7 spelade, en missad, dag 8-14 spelade: sjunde dagen efter skyddet ger ett nytt (14 spelade dagar).
        var days = Span(15, 9).Concat(Span(7, 1));                // 7 dagar, missad dag 8 sedan, 7 dagar
        var r = Run(days);
        Assert.Equal(14, r.Streak);
        Assert.Equal(1, r.Shields);                               // ett förbrukat, ett nytt tjänat
    }

    [Fact]
    public void A_broken_streak_starts_over_and_earns_shields_again_from_seven()
    {
        var r = Run(Span(20, 14).Concat(Span(6, 0)));             // 7 dagar, långt uppehåll, 7 nya
        Assert.Equal(7, r.Streak);
        Assert.Equal(1, r.Shields);
    }

    [Fact]
    public void A_long_pause_after_the_last_played_day_breaks_it()
    {
        var r = Run(Span(10, 5));
        Assert.Equal(0, r.Streak);
        Assert.Equal(0, r.Shields);
        Assert.Equal(7, r.DaysToNextShield);
    }

    [Fact]
    public void Days_in_the_future_are_ignored_and_duplicates_count_once()
    {
        Assert.Equal(2, Streaks.Compute([Today, Today, Today.AddDays(-1), Today.AddDays(3)], Today).Streak);
    }

    [Fact]
    public void Best_streak_and_the_date_each_length_was_first_reached()
    {
        // 7 dagar (30..24 dagar sedan), ett uppehåll som bryter, sedan 11 dagar (10..0 dagar sedan).
        var r = Run(Span(30, 24).Concat(Span(10, 0)));
        Assert.Equal(11, r.BestStreak);
        Assert.Equal(Today.AddDays(-30), r.BestReachedOn[0]);
        Assert.Equal(Today.AddDays(-24), r.BestReachedOn[6]);    // sjunde dagen i första streaken
        Assert.Equal(Today.AddDays(-3), r.BestReachedOn[7]);     // åttonde dagen nåddes först i den andra
    }
}

public class LevelTests
{
    private record Threshold(int Level, int Points);
    private record Case(int Points, int Level, string Name, int IntoLevel, int PointsToNext, int Pct);
    private record Vectors(List<Threshold> Thresholds, List<Case> Cases);

    /// <summary>Samma vektorer som webbklientens test läser (<c>tests/shared/levels.json</c>).</summary>
    private static Vectors Load()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tests", "shared", "levels.json"))) dir = dir.Parent;
        return JsonSerializer.Deserialize<Vectors>(File.ReadAllText(Path.Combine(dir!.FullName, "tests", "shared", "levels.json")), new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    }

    [Fact]
    public void Thresholds_match_the_shared_table()
    {
        foreach (var t in Load().Thresholds) Assert.Equal(t.Points, Levels.Threshold(t.Level));
    }

    [Fact]
    public void Boundaries_one_point_below_and_at_each_threshold_and_names_match_the_shared_cases()
    {
        foreach (var c in Load().Cases)
        {
            var i = Levels.For(c.Points);
            Assert.Equal(c.Level, i.Level);
            Assert.Equal(c.Name, i.Name);
            Assert.Equal(c.IntoLevel, i.IntoLevel);
            Assert.Equal(c.PointsToNext, i.PointsToNext);
            Assert.Equal(c.Pct, i.Pct);
        }
    }

    [Fact]
    public void The_curve_is_fast_early_and_slower_later_and_strictly_increasing()
    {
        var gaps = Enumerable.Range(1, 60).Select(n => Levels.Threshold(n + 1) - Levels.Threshold(n)).ToList();
        Assert.All(gaps, g => Assert.True(g > 0));
        Assert.True(gaps[0] < gaps[5] && gaps[5] < gaps[30]);     // varje nivå kostar mer än den förra
        Assert.Equal(0, Levels.Threshold(1));
        Assert.Equal(100, Levels.Threshold(2));
    }

    [Fact]
    public void Negative_or_zero_points_are_level_one()
    {
        Assert.Equal(1, Levels.For(-5).Level);
        Assert.Equal(0, Levels.For(0).Pct);
        Assert.Equal(100, Levels.For(0).PointsToNext);
    }
}

public class AchievementRuleTests
{
    private static readonly DateOnly D = new(2026, 11, 1);

    private static AchievementFacts Facts(int words = 0, int best = 0, DateOnly? firstCorrect = null) =>
        new(firstCorrect, words, best, Enumerable.Range(0, best).Select(i => D.AddDays(i)).ToList(), null, null, null, null, null, null);

    private static AchievementResult Get(AchievementFacts f, string id) => Achievements.Evaluate(f).Single(a => a.Id == id);

    [Theory]
    [InlineData("words-10", 10)]
    [InlineData("words-50", 50)]
    [InlineData("words-100", 100)]
    [InlineData("words-500", 500)]
    public void Word_thresholds_are_earned_exactly_at_the_target(string id, int target)
    {
        Assert.False(Get(Facts(words: target - 1), id).Earned);
        var at = Get(Facts(words: target), id);
        Assert.True(at.Earned);
        Assert.Null(at.EarnedOn);                                  // datum går inte att härleda
        Assert.Equal(target - 1, Get(Facts(words: target - 1), id).Progress);
    }

    [Theory]
    [InlineData("streak-3", 3)]
    [InlineData("streak-7", 7)]
    [InlineData("streak-30", 30)]
    [InlineData("streak-100", 100)]
    public void Streak_thresholds_are_earned_exactly_at_the_target_with_the_date_the_length_was_reached(string id, int target)
    {
        Assert.False(Get(Facts(best: target - 1), id).Earned);
        var at = Get(Facts(best: target), id);
        Assert.True(at.Earned);
        Assert.Equal(D.AddDays(target - 1), at.EarnedOn);
    }

    [Fact]
    public void There_are_fifteen_achievements_with_unique_ids_names_and_descriptions()
    {
        var all = Achievements.Evaluate(Facts());
        Assert.Equal(15, all.Count);
        Assert.Equal(all.Count, all.Select(a => a.Id).Distinct().Count());
        Assert.All(all, a => { Assert.False(a.Earned); Assert.False(string.IsNullOrWhiteSpace(a.Name)); Assert.False(string.IsNullOrWhiteSpace(a.Description)); });
    }

    [Fact]
    public void A_single_event_achievement_is_earned_with_its_date()
    {
        var f = Facts(firstCorrect: D);
        var r = Get(f, "first-correct");
        Assert.True(r.Earned);
        Assert.Equal(D, r.EarnedOn);
        Assert.Equal(1, r.Progress);
    }
}
