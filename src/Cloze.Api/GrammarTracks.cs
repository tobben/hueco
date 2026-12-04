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
    public const string ImperfektKonjunktiv = "imperfekt-konjunktiv";
    public const string PreteritumImperfekt = "preteritum-imperfekt";

    public const string CollectionPrefix = "gram-";

    /// <summary>Spåren i läroplansordning, A2 till B2 (se ADR 0026).</summary>
    public static readonly IReadOnlyList<GrammarTrack> All =
    [
        // Läroplanen (ADR 0026): A2 först, B2 sist, och inom en nivå det enklaste och vanligaste först. Nivåerna är en riktlinje (Plan curricular del Instituto Cervantes
        // som förebild), inte ett prov: en elev kan öppna vilket spår som helst.
        new(SerEstar, "Ser eller estar", "Båda betyder \"vara\". Ser för vad något är, estar för hur något är just nu eller var det finns.", "A2"),
        new(Gerundio, "Gerundio", "Något som pågår, ofta med estar: estoy comiendo.", "A2"),
        new(Participio, "Pretérito perfecto", "Haber + participio, det som har hänt: he comido, ha llegado.", "A2"),
        new(Preteritum, "Pretérito indefinido", "Avslutade händelser i det förflutna: ayer entró, comió, fue.", "A2"),
        new(Imperfekt, "Pretérito imperfecto", "Vanor och pågående eller beskrivande tillstånd i det förflutna: hablaba, era, tenía.", "A2"),
        new(Imperativ, "Imperativo", "Uppmaningar och order, jakande och nekande: mira, dime, no hables.", "A2"),
        new(Futurum, "Futuro simple", "Det som kommer att hända: hablaré, vendrá.", "B1"),
        new(Konditionalis, "Condicional", "Det som skulle hända, och artiga önskemål: hablaría, me gustaría.", "B1"),
        new(PorPara, "Por eller para", "Por för orsak, väg och tid, para för syfte, mål och mottagare.", "B1"),
        new(PreteritumImperfekt, "Pretérito o imperfecto", "Valet mellan de två förflutna tiderna när båda finns i samma mening: Cuando llegué, llovía.", "B1"),
        new(PresensKonjunktiv, "Presente de subjuntivo", "Önskan, tvivel och känslor, ofta efter que: quiero que vengas.", "B1"),
        new(ImperfektKonjunktiv, "Imperfecto de subjuntivo", "Konjunktiv i förfluten tid och \"om jag vore\": quería que vinieras, si tuviera tiempo.", "B2"),
    ];

    public static GrammarTrack? Find(string slug) =>
        slug.StartsWith(CollectionPrefix, StringComparison.Ordinal) ? All.FirstOrDefault(t => CollectionPrefix + t.Tag == slug) : null;

    public static int OrderOf(string slug) => All.ToList().FindIndex(t => CollectionPrefix + t.Tag == slug);

    /// <summary>Vilka grammatikpunkter som visas i Statistik behöver minst så här många svar de senaste <see cref="WindowDays"/> dagarna.</summary>
    public const int MinAnswers = 10;
    public const int WindowDays = 30;
}

/// <param name="Tag">Spåret (<c>Cloze.GrammarTag</c>); samlingen heter <c>gram-&lt;Tag&gt;</c>.</param>
/// <param name="Level">CEFR-nivå i läroplanen (A2, B1, B2).</param>
public record GrammarTrack(string Tag, string Name, string Description, string Level)
{
    public string Collection => GrammarTracks.CollectionPrefix + Tag;
}
