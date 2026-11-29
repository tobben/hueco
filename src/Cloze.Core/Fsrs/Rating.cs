namespace Cloze.Core.Fsrs;

/// <summary>FSRS-betyg. Värdena är samma som i referensimplementationen (1–4).</summary>
public enum Rating
{
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

public enum CardState
{
    New = 0,
    Learning = 1,
    Review = 2,
    Relearning = 3,
}
