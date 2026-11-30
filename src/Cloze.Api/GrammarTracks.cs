namespace Cloze.Api;

/// <summary>
/// Grammatikspåren (ADR 0011): slug, svenskt namn och en kort förklaring per spår. Texterna ligger här (inte i klienten) så att de följer med
/// samlingen i <c>/collections</c> och att en ny version av spåret inte kräver en ny klient. De är skrivna försiktigt: det som sägs ska stämma för
/// nybörjare utan att vara hela sanningen (se ADR 0011 om hur de granskats).
/// </summary>
public static class GrammarTracks
{
    public const string Preteritum = "preteritum";
    public const string Imperfekt = "imperfekt";
    public const string PresensKonjunktiv = "presens-konjunktiv";
    public const string Futurum = "futurum";
    public const string Konditionalis = "konditionalis";
    public const string Imperativ = "imperativ";
    public const string Participio = "participio";
    public const string Gerundio = "gerundio";
    public const string SerEstar = "ser-estar";
    public const string PorPara = "por-para";

    public const string CollectionPrefix = "gram-";

    /// <summary>Spåren i den ordning de visas (enklast och vanligast först).</summary>
    public static readonly IReadOnlyList<GrammarTrack> All =
    [
        new(Preteritum, "Pretérito indefinido", "Avslutade händelser i det förflutna: ayer entró, comió, fue."),
        new(Imperfekt, "Pretérito imperfecto", "Vanor och pågående eller beskrivande tillstånd i det förflutna: hablaba, era, tenía."),
        new(Participio, "Pretérito perfecto", "Haber + participio, det som har hänt: he comido, ha llegado."),
        new(Futurum, "Futuro simple", "Det som kommer att hända: hablaré, vendrá."),
        new(Konditionalis, "Condicional", "Det som skulle hända, och artiga önskemål: hablaría, me gustaría."),
        new(PresensKonjunktiv, "Presente de subjuntivo", "Önskan, tvivel och känslor, ofta efter que: quiero que vengas."),
        new(Imperativ, "Imperativo", "Uppmaningar och order: mira, dime, no hablen."),
        new(Gerundio, "Gerundio", "Något som pågår, ofta med estar: estoy comiendo."),
        new(SerEstar, "Ser eller estar", "Båda betyder \"vara\". Ser för vad något är, estar för hur något är just nu eller var det finns."),
        new(PorPara, "Por eller para", "Por för orsak, väg och tid, para för syfte, mål och mottagare."),
    ];

    public static GrammarTrack? Find(string slug) =>
        slug.StartsWith(CollectionPrefix, StringComparison.Ordinal) ? All.FirstOrDefault(t => CollectionPrefix + t.Tag == slug) : null;

    public static int OrderOf(string slug) => All.ToList().FindIndex(t => CollectionPrefix + t.Tag == slug);

    /// <summary>Vilka grammatikpunkter som visas i Statistik behöver minst så här många svar de senaste <see cref="WindowDays"/> dagarna.</summary>
    public const int MinAnswers = 10;
    public const int WindowDays = 30;
}

/// <param name="Tag">Spåret (<c>Cloze.GrammarTag</c>); samlingen heter <c>gram-&lt;Tag&gt;</c>.</param>
public record GrammarTrack(string Tag, string Name, string Description)
{
    public string Collection => GrammarTracks.CollectionPrefix + Tag;
}
