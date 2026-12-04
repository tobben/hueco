using Cloze.Api;
using Cloze.Importer;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Läroplanen för grammatikspåren (ADR 0026): ordning A2 till B2, samma spår på servern och i importen.</summary>
public class GrammarCurriculumTests
{
    [Fact]
    public void The_server_and_the_importer_know_the_same_tracks()
    {
        Assert.Equal(GrammarTags.All.OrderBy(t => t, StringComparer.Ordinal), GrammarTracks.All.Select(t => t.Tag).OrderBy(t => t, StringComparer.Ordinal));
        Assert.Equal(GrammarTracks.All.Count, GrammarTracks.All.Select(t => t.Tag).Distinct().Count());
    }

    [Fact]
    public void The_tracks_are_in_curriculum_order_from_A2_to_B2()
    {
        var levels = GrammarTracks.All.Select(t => t.Level).ToList();
        Assert.Equal("A2", levels.First());
        Assert.Equal("B2", levels.Last());
        Assert.All(levels, l => Assert.Contains(l, new[] { "A2", "B1", "B2" }));
        // nivåerna får aldrig gå bakåt: A2 före B1 före B2
        Assert.Equal(levels.OrderBy(l => l, StringComparer.Ordinal), levels);
    }

    [Fact]
    public void The_hard_tenses_have_their_own_tracks_at_the_levels_where_learners_get_stuck()
    {
        string LevelOf(string tag) => GrammarTracks.All.Single(t => t.Tag == tag).Level;
        Assert.Equal("B1", LevelOf(GrammarTracks.PresensKonjunktiv));
        Assert.Equal("B2", LevelOf(GrammarTracks.ImperfektKonjunktiv));
        Assert.Equal("B1", LevelOf(GrammarTracks.PreteritumImperfekt));
        Assert.Equal("B1", LevelOf(GrammarTracks.Konditionalis));
        // subjuntivo kommer efter de tempus det bygger på (pretérito och imperfecto), och imperfecto de subjuntivo efter presens
        var order = GrammarTracks.All.Select(t => t.Tag).ToList();
        Assert.True(order.IndexOf(GrammarTracks.Preteritum) < order.IndexOf(GrammarTracks.PreteritumImperfekt));
        Assert.True(order.IndexOf(GrammarTracks.PreteritumImperfekt) < order.IndexOf(GrammarTracks.PresensKonjunktiv));
        Assert.True(order.IndexOf(GrammarTracks.PresensKonjunktiv) < order.IndexOf(GrammarTracks.ImperfektKonjunktiv));
    }

    [Fact]
    public void Every_track_has_a_name_and_a_swedish_description_and_a_collection_that_Find_resolves()
    {
        foreach (var t in GrammarTracks.All)
        {
            Assert.False(string.IsNullOrWhiteSpace(t.Name));
            Assert.True(t.Description.Length > 20, t.Tag);
            Assert.Same(t, GrammarTracks.Find(t.Collection));
            Assert.Equal(GrammarTracks.All.ToList().IndexOf(t), GrammarTracks.OrderOf(t.Collection));
        }
    }
}
