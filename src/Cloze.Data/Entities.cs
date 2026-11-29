using Cloze.Core.Fsrs;

namespace Cloze.Data;

/// <summary>Ett kurerat meningspar ES–EN med attribution och ljud.</summary>
public class Sentence
{
    /// <summary>Tatoeba-id för den spanska meningen. Importen matchar på det så att historiken följer med.</summary>
    public long Id { get; set; }
    public string Text { get; set; } = "";
    public string Translation { get; set; } = "";
    public long TranslationId { get; set; }
    public string AuthorEs { get; set; } = "";
    public string AuthorEn { get; set; } = "";
    public string License { get; set; } = "CC BY 2.0 FR";
    /// <summary>LLM-bedömning 0–3. Importen släpper bara igenom ≥ 2.</summary>
    public int QualityScore { get; set; }
    public string? AudioUrl { get; set; }
    public string? Voice { get; set; }
}

/// <summary>Ordform med lemma och frekvensrang. Lemma gör att hablo och hablaste räknas till samma ord.</summary>
public class Word
{
    public int Id { get; set; }
    public string Lemma { get; set; } = "";
    public string Form { get; set; } = "";
    public int FrequencyRank { get; set; }
    public string PartOfSpeech { get; set; } = "";
}

/// <summary>En lucka i en mening. <see cref="Rank"/> styr ordningen inom en samling.</summary>
public class Cloze
{
    public long Id { get; set; }
    public long SentenceId { get; set; }
    public Sentence Sentence { get; set; } = null!;
    public int WordId { get; set; }
    public Word Word { get; set; } = null!;
    /// <summary>Index för luckans token, räknat i orden i <see cref="Sentence.Text"/> (mellanrumsseparerat).</summary>
    public int TokenIndex { get; set; }
    /// <summary>Teckenposition och längd för luckan i <see cref="Sentence.Text"/>, så att before/after blir exakta med skiljetecken.</summary>
    public int CharStart { get; set; }
    public int CharLength { get; set; }
    public string Answer { get; set; } = "";
    public List<string> Distractors { get; set; } = [];
    public string Collection { get; set; } = "";
    public int Rank { get; set; }
}

/// <summary>FSRS-tillståndet för en cloze. Skapas första gången du ser den.</summary>
public class Card
{
    public long ClozeId { get; set; }
    public Cloze Cloze { get; set; } = null!;
    public CardState State { get; set; }
    public double Stability { get; set; }
    public double Difficulty { get; set; }
    public DateTime Due { get; set; }
    public DateTime? LastReview { get; set; }
    public int Reps { get; set; }
    public int Lapses { get; set; }

    public CardMemory ToMemory() => new(State, Stability, Difficulty, LastReview, Reps, Lapses);

    public void Apply(SchedulingResult result)
    {
        State = result.Memory.State;
        Stability = result.Memory.Stability;
        Difficulty = result.Memory.Difficulty;
        LastReview = result.Memory.LastReview;
        Reps = result.Memory.Reps;
        Lapses = result.Memory.Lapses;
        Due = result.Due;
    }
}

/// <summary>Varje svar. Underlag för statistik och för att optimera FSRS-vikterna senare.</summary>
public class ReviewLog
{
    public long Id { get; set; }
    public long ClozeId { get; set; }
    public string Mode { get; set; } = "";
    public int Rating { get; set; }
    public string Verdict { get; set; } = "";
    public string? Answer { get; set; }
    public long ElapsedMs { get; set; }
    public bool HintUsed { get; set; }
    /// <summary>Var kortet nytt när det besvarades? Används för dagens gräns för nya kort.</summary>
    public bool WasNew { get; set; }
    public DateTime ReviewedAt { get; set; }
    /// <summary>Klientgenererat id så att offline-kön kan skicka om utan dubbletter.</summary>
    public string? ClientId { get; set; }
}

/// <summary>Enradstabell (Id = 1): appen har en enda användare.</summary>
public class AppSettings
{
    public int Id { get; set; } = 1;
    public int NewPerDay { get; set; } = 20;
    public int MaxReviewsPerDay { get; set; } = 200;
    public double TargetRetention { get; set; } = 0.9;
    public string PreferredVoice { get; set; } = "es-ES-ElviraNeural";
    public string TimeZone { get; set; } = "Europe/Stockholm";
}
