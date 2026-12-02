using Cloze.Core.Game;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>Mål-temat (ADR 0024): vad Dagens runda föreslår först. Ren logik.</summary>
public class GoalThemesTests
{
    [Theory]
    [InlineData("resa", true)]
    [InlineData("jobb", true)]
    [InlineData("vanner", true)]
    [InlineData("skoj", true)]
    [InlineData("Resa", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("annat", false)]
    public void Only_the_four_themes_are_valid(string? theme, bool valid) => Assert.Equal(valid, GoalThemes.IsValid(theme));

    [Fact]
    public void Every_themed_grammar_tag_is_a_real_track_and_every_vocabulary_collection_a_frequency_band()
    {
        var known = Cloze.Api.GrammarTracks.All.Select(t => t.Tag).ToHashSet();
        foreach (var t in GoalThemes.All)
        {
            Assert.All(GoalThemes.GrammarTags(t), tag => Assert.Contains(tag, known));
            Assert.All(GoalThemes.VocabularyCollections(t), c => Assert.Matches("^top-[0-9]+$", c));
        }
    }

    [Fact]
    public void Mapping_matches_the_documented_choices_and_fun_or_no_theme_changes_nothing()
    {
        Assert.Equal(["top-1000"], GoalThemes.VocabularyCollections("resa"));
        Assert.Equal(["top-2000"], GoalThemes.VocabularyCollections("jobb"));
        Assert.Equal(["imperfekt", "preteritum"], GoalThemes.GrammarTags("jobb"));
        Assert.Equal(["ser-estar", "por-para"], GoalThemes.GrammarTags("vanner"));
        foreach (var t in new string?[] { "skoj", null, "" })
        {
            Assert.Empty(GoalThemes.VocabularyCollections(t));
            Assert.Empty(GoalThemes.GrammarTags(t));
        }
    }

    [Fact]
    public void PreferThemed_puts_the_themed_tracks_first_keeps_the_rest_in_order_and_is_deterministic()
    {
        string[] weak = ["gram-futurum", "gram-por-para", "gram-imperativ", "gram-ser-estar"];
        Assert.Equal(["gram-por-para", "gram-ser-estar", "gram-futurum", "gram-imperativ"], GoalThemes.PreferThemed(weak, s => s, "vanner"));
        Assert.Equal(weak, GoalThemes.PreferThemed(weak, s => s, "skoj"));
        Assert.Equal(weak, GoalThemes.PreferThemed(weak, s => s, null));
        Assert.Equal(GoalThemes.PreferThemed(weak, s => s, "vanner"), GoalThemes.PreferThemed(weak, s => s, "vanner"));
        Assert.Empty(GoalThemes.PreferThemed(Array.Empty<string>(), s => s, "jobb"));
    }

    [Fact]
    public void The_quota_is_not_touched_by_a_theme()
    {
        // Temat ändrar vilka kandidater som listas, aldrig kvoten.
        for (var n = 0; n <= 50; n++) { var q = SmartRound.Quotas(n); Assert.Equal(n, q.Due + q.Weak + q.New); }
        Assert.Equal((6, 2, 2), SmartRound.Quotas(10));
    }
}
