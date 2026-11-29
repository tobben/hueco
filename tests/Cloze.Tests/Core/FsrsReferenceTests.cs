using System.Text.Json;
using Cloze.Core.Fsrs;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>
/// Jämför <see cref="FsrsScheduler"/> mot den OFFICIELLA implementationen (py-fsrs 5.1.1, FSRS-5) steg för steg.
/// Referensvärdena genereras av <c>tests/fixtures/make_fsrs_reference.py</c>. Gapen är under ett dygn eller hela dygn, eftersom referensen
/// räknar förflutna dagar som heltal medan appen räknar bråkdelar av dygn (då är de likvärdiga).
/// </summary>
public class FsrsReferenceTests
{
    private record Step(int Rating, int GapHours, double Stability, double Difficulty, int IntervalDays);

    private static List<(int Index, string Mode, List<Step> Steps)> Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "fixtures", "fsrs-reference.json");
        using var doc = JsonDocument.Parse(File.ReadAllText(path));
        return doc.RootElement.GetProperty("sequences").EnumerateArray().Select((s, i) => (
            i,
            s.GetProperty("mode").GetString()!,
            s.GetProperty("steps").EnumerateArray().Select(x => new Step(
                x.GetProperty("rating").GetInt32(), x.GetProperty("gapHours").GetInt32(),
                x.GetProperty("stability").GetDouble(), x.GetProperty("difficulty").GetDouble(),
                x.GetProperty("intervalDays").GetInt32())).ToList())).ToList();
    }

    [Fact]
    public void Matches_the_official_py_fsrs_on_every_reference_step()
    {
        var scheduler = new FsrsScheduler();
        var mismatches = new List<string>();
        var compared = 0;

        foreach (var (index, mode, steps) in Load())
        {
            var memory = CardMemory.New;
            var t = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            for (var i = 0; i < steps.Count; i++)
            {
                var step = steps[i];
                t = t.AddHours(step.GapHours);
                var result = scheduler.Review(memory, (Rating)step.Rating, t);
                memory = result.Memory;
                compared++;

                bool Close(double a, double b) => Math.Abs(a - b) <= 1e-9 * Math.Max(1, Math.Abs(b));
                if (!Close(memory.Stability, step.Stability) || !Close(memory.Difficulty, step.Difficulty) || result.IntervalDays != step.IntervalDays)
                    mismatches.Add($"sekvens {index} ({mode}) steg {i} betyg {step.Rating} efter {step.GapHours} h: " +
                                   $"S {memory.Stability:R} (ref {step.Stability:R}), D {memory.Difficulty:R} (ref {step.Difficulty:R}), " +
                                   $"intervall {result.IntervalDays} (ref {step.IntervalDays})");
            }
        }

        Assert.True(compared > 1500, $"för få steg jämfördes: {compared}");
        Assert.True(mismatches.Count == 0,
            $"{mismatches.Count} av {compared} steg avviker från den officiella implementationen. De första:\n" + string.Join("\n", mismatches.Take(8)));
    }

    [Fact]
    public void The_reference_covers_all_ratings_short_term_and_long_gaps()
    {
        var all = Load().SelectMany(s => s.Steps).ToList();
        foreach (var r in new[] { 1, 2, 3, 4 }) Assert.Contains(all, s => s.Rating == r);
        Assert.Contains(all, s => s.GapHours is > 0 and < 24);       // kortvarig stabilitet (samma dygn)
        Assert.Contains(all, s => s.GapHours >= 24 * 100);           // långa gap
        Assert.Contains(all, s => s.IntervalDays > 365);             // långa intervall
    }
}
