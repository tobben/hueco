namespace Cloze.Core.Fsrs;

/// <summary>
/// "% mastered" per mening (0/25/50/75/100), härledd ur FSRS-stabiliteten. Visas för användaren och styr poängen.
/// Tröskelvärdena är en produktregel, inte en del av FSRS: stabilitet = hur många dagar kortet minns med 90 % sannolikhet.
/// </summary>
public static class Mastery
{
    /// <summary>Från och med så här många dagars stabilitet är en mening "inlärd" (100 %). "Kan redan" ger exakt detta.</summary>
    public const double LearnedStabilityDays = 60;

    private const double Level50Days = 7;
    private const double Level75Days = 21;

    public static int Percent(CardState state, double stability)
    {
        // Ett kort som aldrig besvarats rätt (nytt, eller första svaret var fel) har 0 %.
        if (state is CardState.New or CardState.Learning) return 0;
        return stability switch
        {
            < Level50Days => 25,
            < Level75Days => 50,
            < LearnedStabilityDays => 75,
            _ => 100,
        };
    }

    public static int Percent(CardMemory memory) => Percent(memory.State, memory.Stability);

    public static bool IsLearned(CardState state, double stability) => Percent(state, stability) == 100;
}
