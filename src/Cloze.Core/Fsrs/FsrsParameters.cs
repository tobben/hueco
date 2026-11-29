namespace Cloze.Core.Fsrs;

/// <summary>
/// Parametrar för FSRS-5 (19 vikter). Standardvikterna är de publicerade i open-spaced-repetition/fsrs4anki
/// för FSRS-5. Byt ut <see cref="Weights"/> mot optimerade vikter när <c>ReviewLog</c> har några tusen rader.
/// </summary>
public sealed record FsrsParameters
{
    public const string Version = "FSRS-5";

    public static readonly double[] DefaultWeights =
    [
        0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
        1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
    ];

    public double[] Weights { get; init; } = DefaultWeights;

    /// <summary>Målretention, 0,7–0,97. Standard 0,9 enligt spec.</summary>
    public double RequestRetention { get; init; } = 0.9;

    public int MaximumIntervalDays { get; init; } = 36500;

    public static FsrsParameters Default { get; } = new();
}
