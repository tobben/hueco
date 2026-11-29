namespace Cloze.Core.Fsrs;

/// <summary>Det FSRS behöver veta om ett kort inför en repetition.</summary>
public sealed record CardMemory(
    CardState State,
    double Stability,
    double Difficulty,
    DateTime? LastReview,
    int Reps,
    int Lapses)
{
    public static CardMemory New { get; } = new(CardState.New, 0, 0, null, 0, 0);
}

public sealed record SchedulingResult(
    CardMemory Memory,
    DateTime Due,
    int IntervalDays);

/// <summary>
/// Ren implementation av FSRS-5 (https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm).
/// Inga lärstegar: ett kort som missas kommer tillbaka tidigast nästa dag, vilket passar rundor om 10 kort.
/// </summary>
public sealed class FsrsScheduler
{
    private const double Decay = -0.5;
    private const double Factor = 19.0 / 81.0; // 0.9^(1/Decay) - 1 = Factor => R(S, S) = 0.9

    /// <summary>Stabilitet i dagar som "kan redan" ger. Intervallet blir ungefär detsamma vid 90 % retention.</summary>
    public const double KnownStability = 60;

    private readonly FsrsParameters _p;
    private readonly double[] _w;

    public FsrsScheduler(FsrsParameters? parameters = null)
    {
        _p = parameters ?? FsrsParameters.Default;
        _w = _p.Weights;
        if (_w.Length != 19)
            throw new ArgumentException("FSRS-5 kräver 19 vikter.", nameof(parameters));
    }

    /// <summary>Sannolikhet att kortet minns efter <paramref name="elapsedDays"/> dagar med stabilitet <paramref name="stability"/>.</summary>
    public static double Retrievability(double elapsedDays, double stability)
    {
        if (stability <= 0) return 0;
        return Math.Pow(1 + Factor * Math.Max(0, elapsedDays) / stability, Decay);
    }

    /// <summary>Intervall i dagar som ger precis <paramref name="retention"/> i retention.</summary>
    public static double IntervalFor(double stability, double retention) =>
        stability / Factor * (Math.Pow(retention, 1 / Decay) - 1);

    public double InitialStability(Rating rating) => Math.Max(0.1, _w[(int)rating - 1]);

    public double InitialDifficulty(Rating rating) =>
        ClampDifficulty(_w[4] - Math.Exp(_w[5] * ((int)rating - 1)) + 1);

    public SchedulingResult Review(CardMemory card, Rating rating, DateTime nowUtc)
    {
        CardMemory next;
        if (card.State == CardState.New || card.LastReview is null)
        {
            next = new CardMemory(
                rating == Rating.Again ? CardState.Learning : CardState.Review,
                InitialStability(rating),
                InitialDifficulty(rating),
                nowUtc,
                card.Reps + 1,
                card.Lapses);
        }
        else
        {
            var elapsed = Math.Max(0, (nowUtc - card.LastReview.Value).TotalDays);
            var r = Retrievability(elapsed, card.Stability);
            var d = NextDifficulty(card.Difficulty, rating);

            double s;
            if (elapsed < 1)
            {
                // Upprepad repetition samma dag (kort som kommer tillbaka i samma runda).
                s = card.Stability * Math.Exp(_w[17] * ((int)rating - 3 + _w[18]));
                if (rating >= Rating.Good) s = Math.Max(s, card.Stability);
            }
            else if (rating == Rating.Again)
            {
                s = NextForgetStability(card.Difficulty, card.Stability, r);
            }
            else
            {
                s = NextRecallStability(card.Difficulty, card.Stability, r, rating);
            }

            var state = rating == Rating.Again
                ? (card.State == CardState.Learning ? CardState.Learning : CardState.Relearning)
                : CardState.Review;

            next = new CardMemory(
                state,
                Math.Max(s, StabilityMin), // inget övre tak, precis som i referensen; bara intervallet kapas
                d,
                nowUtc,
                card.Reps + 1,
                card.Lapses + (rating == Rating.Again && card.State == CardState.Review ? 1 : 0));
        }

        var days = IntervalDays(next.Stability);
        return new SchedulingResult(next, nowUtc.AddDays(days), days);
    }

    /// <summary>"Kan redan": lång startstabilitet så att kortet dyker upp igen först om ett par månader.</summary>
    public SchedulingResult MarkKnown(CardMemory card, DateTime nowUtc)
    {
        var stability = Math.Max(card.Stability, KnownStability);
        var memory = new CardMemory(CardState.Review, stability, Math.Min(card.State == CardState.New ? 3 : card.Difficulty, 3), nowUtc,
            card.Reps + 1, card.Lapses);
        var days = IntervalDays(memory.Stability);
        return new SchedulingResult(memory, nowUtc.AddDays(days), days);
    }

    public int IntervalDays(double stability)
    {
        var raw = IntervalFor(stability, _p.RequestRetention);
        return (int)Math.Clamp(Math.Round(raw), 1, _p.MaximumIntervalDays);
    }

    private double NextDifficulty(double d, Rating rating)
    {
        var delta = -_w[6] * ((int)rating - 3);
        var linearlyDamped = d + delta * (10 - d) / 9;
        // Medelvärdesåtergång mot startsvårigheten för "Easy".
        var reverted = _w[7] * InitialDifficulty(Rating.Easy) + (1 - _w[7]) * linearlyDamped;
        return ClampDifficulty(reverted);
    }

    private double NextRecallStability(double d, double s, double r, Rating rating)
    {
        var hardPenalty = rating == Rating.Hard ? _w[15] : 1;
        var easyBonus = rating == Rating.Easy ? _w[16] : 1;
        return s * (1 + Math.Exp(_w[8]) * (11 - d) * Math.Pow(s, -_w[9])
                        * (Math.Exp(_w[10] * (1 - r)) - 1) * hardPenalty * easyBonus);
    }

    private double NextForgetStability(double d, double s, double r)
    {
        var sf = _w[11] * Math.Pow(d, -_w[12]) * (Math.Pow(s + 1, _w[13]) - 1) * Math.Exp(_w[14] * (1 - r));
        // Referensen (py-fsrs, FSRS-5) kapar med S / e^(w17*w18), inte med S.
        return Math.Min(sf, s / Math.Exp(_w[17] * _w[18]));
    }

    private const double StabilityMin = 0.001;

    private static double ClampDifficulty(double d) => Math.Clamp(d, 1, 10);
}
