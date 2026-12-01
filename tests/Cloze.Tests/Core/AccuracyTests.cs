using System.Text.Json;
using Cloze.Core.Grading;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>Träffsäkerhetens definition (ADR 0020), delade fall i tests/shared/accuracy-cases.json (körs också mot mocken, web/src/mock-accuracy.test.ts).</summary>
public class AccuracyTests
{
    public sealed record ClassifyCase(string Verdict, string Gap, string Outcome);
    public sealed record PercentCase(int Right, int Answers, int Min, int? Pct);
    public sealed record Row(string Verdict, string Gap, int N);
    public sealed record Summary(int Answers, int Right, int Nearly, int? Pct);
    public sealed record History(string Name, List<Row> Rows, Summary All, Summary? Grammar);
    public sealed record Shared(List<ClassifyCase> Classify, List<PercentCase> Percent, List<History> Histories);

    public static Shared Load()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tests", "shared", "accuracy-cases.json"))) dir = dir.Parent;
        return JsonSerializer.Deserialize<Shared>(File.ReadAllText(Path.Combine(dir!.FullName, "tests", "shared", "accuracy-cases.json")), new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
    }

    [Fact]
    public void Every_verdict_is_classified_as_in_the_shared_cases()
    {
        var cases = Load().Classify;
        Assert.Equal(12, cases.Count);
        foreach (var c in cases)
            Assert.True(Enum.Parse<AnswerOutcome>(c.Outcome, true) == Accuracy.Classify(c.Verdict, c.Gap == "grammar"), $"{c.Verdict}/{c.Gap}");
    }

    [Fact]
    public void The_shared_cases_cover_every_verdict_the_grader_can_produce()
    {
        var names = Enum.GetValues<Verdict>().Select(v => v.ToString().ToLowerInvariant()).ToHashSet();
        Assert.Equal(names, Load().Classify.Select(c => c.Verdict).ToHashSet());
        // Enum-överlagringen och strängarna i loggen ger samma utfall.
        foreach (var v in Enum.GetValues<Verdict>())
            foreach (var g in new[] { false, true })
                Assert.Equal(Accuracy.Classify(v.ToString().ToLowerInvariant(), g), Accuracy.Classify(v, g));
    }

    [Fact]
    public void Percent_rounds_half_up_and_respects_the_minimum()
    {
        foreach (var c in Load().Percent)
            Assert.True(c.Pct == Accuracy.Percent(c.Right, c.Answers, c.Min), $"{c.Right}/{c.Answers} min {c.Min}");
    }

    [Fact]
    public void Histories_tally_as_in_the_shared_cases()
    {
        foreach (var h in Load().Histories)
        {
            var all = h.Rows.Aggregate(new AccuracyTally(), (t, r) => t.Add(r.Verdict, r.Gap == "grammar", r.N));
            Assert.True(new Summary(h.All.Answers, h.All.Right, h.All.Nearly, h.All.Pct) == new Summary(all.Answers, all.Right, all.Nearly, all.Percent(Accuracy.MinAnswersToShow)), h.Name);
            Assert.Equal(all.Answers, all.Right + all.Nearly + all.Misses);
        }
    }

    [Fact]
    public void The_rules_never_depend_on_how_the_answer_scored()
    {
        // Ett stavfel (almost) ger 0 poäng och en saknad accent poäng (ADR 0010), men bara det första är alltid "nästan": accenten beror på luckan.
        Assert.Equal(AnswerOutcome.Nearly, Accuracy.Classify(Verdict.Almost, false));
        Assert.Equal(AnswerOutcome.Right, Accuracy.Classify(Verdict.Accent, false));
        Assert.Equal(AnswerOutcome.Nearly, Accuracy.Classify(Verdict.Accent, true));
        Assert.Equal(AnswerOutcome.Miss, Accuracy.Classify("okänt", false));
        Assert.Equal(AnswerOutcome.Miss, Accuracy.Classify(null, true));
    }
}
