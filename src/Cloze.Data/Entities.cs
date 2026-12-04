using Cloze.Core.Fsrs;

namespace Cloze.Data;

/// <summary>Ett kurerat meningspar ES–EN med attribution och ljud.</summary>
public class Sentence
{
    /// <summary>Tatoeba-id för den spanska meningen. Importen matchar på det så att historiken följer med.</summary>
    public long Id { get; set; }
    /// <summary>Kursen meningen tillhör (målspråk + stödspråk). Innehåll är globalt och delas av alla användare.</summary>
    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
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
    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
    public string Lemma { get; set; } = "";
    public string Form { get; set; } = "";
    public int FrequencyRank { get; set; }
    public string PartOfSpeech { get; set; } = "";
    /// <summary>
    /// Antal förekomster av lemmat i frekvenslistan (summerat över dess former, som <c>RankStep</c> räknar fram); samma värde på alla
    /// former av lemmat. Underlag för ordförrådstäckningen. 0 = okänt (importerat före E3-täckningen).
    /// </summary>
    public long FrequencyCount { get; set; }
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
    /// <summary>Avstängd av en administratör (dålig mening). Visas aldrig för någon.</summary>
    public bool Disabled { get; set; }
    /// <summary>
    /// Indragen av importen (ADR 0021): luckan ingår inte längre i det inlästa urvalet eller bryter mot innehållsreglerna (blocklistan). Serveras aldrig
    /// som ny lucka, i någon sessionstyp, men befintliga kort, ReviewLog och statistik rörs inte. Null = aktiv. Sätts tillbaka till null om luckan kommer med igen.
    /// </summary>
    public DateTime? RetiredAt { get; set; }
    /// <summary>
    /// Grammatikspåret luckan tränar (<c>preteritum</c>, <c>ser-estar</c>, <c>por-para</c> …, se docs/adr/0011) och därmed samlingen <c>gram-&lt;spår&gt;</c>.
    /// Null för luckor i frekvenssamlingarna (och för rader från före grammatikspåren).
    /// </summary>
    public string? GrammarTag { get; set; }
    /// <summary>
    /// Verbformens böjning som en liten sträng, t.ex. <c>Mood=Ind|Tense=Past|Person=3|Number=Sing</c> (spaCy kontrollerad mot ändelsen). Person kan vara
    /// <c>1/3</c> när formen är densamma för båda. Null om luckan inte är en verbform. Förklaras på svenska på feedbackkortet.
    /// </summary>
    public string? Morph { get; set; }
}

/// <summary>
/// Ett annat ord än <see cref="Cloze.Answer"/> som också passar i luckan (tengo/necesito). Servern godtar det som verdict <c>alternative</c>.
/// Visas aldrig för klienten före svar och är aldrig en distraktor för samma lucka.
/// Egen tabell (inte en kolumn på Cloze) så att importen kan ersätta sina egna rader (<see cref="ImportSource"/>) vid varje körning
/// utan att röra de en administratör godkänt (<see cref="AdminSource"/>), och så att en rad kan bära sitt ursprung.
/// </summary>
public class ClozeAlternative
{
    public const string ImportSource = "import";
    public const string AdminSource = "admin";

    public long ClozeId { get; set; }
    /// <summary>Normaliserad (NFC, gemener, med accenter), samma normalisering som rättningen.</summary>
    public string Form { get; set; } = "";
    public string Source { get; set; } = ImportSource;
    public DateTime CreatedAt { get; set; }
}

/// <summary>
/// En känd spansk ordform i en kurs (gemener, NFC, med accenter), byggd av importen ur korpusen. Underlag för <c>IWordList</c>:
/// ett svar som liknar målordet men själv är en känd form är ett annat ord och inte ett stavfel.
/// </summary>
public class KnownForm
{
    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
    public string Form { get; set; } = "";
}

/// <summary>
/// Frekvensen för ett lemma i frekvenslistan (de vanligaste lemmana, högst <see cref="MaxRank"/>): underlag för täckningen ("andel av
/// löpande text") och för "vanligaste ord nr N" i ordslagningen. Lemman som inte är luckor finns här också, till skillnad från <see cref="Word"/>.
/// </summary>
public class LemmaFrequency
{
    /// <summary>Nämnaren i täckningen begränsas till så här många lemman, så att den långa svansen av sällsynta ord inte späder ut siffran.</summary>
    public const int MaxRank = 20_000;

    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
    public string Lemma { get; set; } = "";
    public int Rank { get; set; }
    public long Count { get; set; }
}

/// <summary>
/// En rad i ordboken för ordslagning (E3). Nyckel: kursen, ordformen (gemener, NFC) och <see cref="Sense"/> (ordningen mellan ordklasser;
/// 0 är den man visar först). Två slag av rader:
/// <list type="bullet">
/// <item>Egen post: <see cref="Glosses"/> har innehåll och <see cref="Lemma"/> är ordet självt (<c>casa</c>).</item>
/// <item>Pekare: <see cref="Glosses"/> är tom och <see cref="Lemma"/> är grundformen vars poster ska visas (<c>vive</c> pekar på <c>vivir</c>).
/// <see cref="Relation"/> är hur formen hänger ihop med grundformen, på svenska ("plural av"), eller null om pekaren kommer från lemmatiseringen.</item>
/// </list>
/// Datat härleds ur doozan/spanish_data (Wiktionary, CC BY-SA 3.0) och delas inte som fil, bara som uppslag via API:t (ADR 0012).
/// </summary>
public class WordGloss
{
    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
    public string Form { get; set; } = "";
    public int Sense { get; set; }
    /// <summary>Grundformen med sin egen skrivning (versaler kan ingå, "Madrid").</summary>
    public string Lemma { get; set; } = "";
    /// <summary>Ordklass som nyckel: noun, verb, adj, adv, prep, pron, conj, det, interj, num, art, contraction, phrase, prop, other. Tom på pekare.</summary>
    public string PartOfSpeech { get; set; } = "";
    /// <summary>m, f, mf eller n; null om ordet inte har genus.</summary>
    public string? Gender { get; set; }
    /// <summary>Högst tre korta översättningar (engelska), rensade från wikimarkup. Tom på pekare.</summary>
    public List<string> Glosses { get; set; } = [];
    public string? Relation { get; set; }
    /// <summary>
    /// Ordets plats bland de vanligaste orden (1 = vanligast, högst 20 000), bara på sense 0; null = inte med. Importen tar det bästa av grundformens,
    /// lemmatiseringens och formens egen rang, så att <c>un</c> (lemma <c>uno</c>) inte visas som ovanligt.
    /// </summary>
    public int? Rank { get; set; }
}

/// <summary>FSRS-tillståndet för en cloze. Skapas första gången du ser den.</summary>
public class Card
{
    public Guid UserId { get; set; }
    public long ClozeId { get; set; }
    public Cloze Cloze { get; set; } = null!;
    public CardState State { get; set; }
    public double Stability { get; set; }
    public double Difficulty { get; set; }
    public DateTime Due { get; set; }
    public DateTime? LastReview { get; set; }
    public int Reps { get; set; }
    public int Lapses { get; set; }
    /// <summary>
    /// Optimistisk samtidighet: ökas vid varje ändring. Två samtidiga repetitioner av samma kort kan inte längre skriva över
    /// varandra, så <see cref="Reps"/> alltid stämmer med antalet loggrader.
    /// </summary>
    public int Version { get; set; }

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
        Version++;
    }
}

/// <summary>Varje svar. Underlag för statistik och för att optimera FSRS-vikterna senare.</summary>
public class ReviewLog
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    /// <summary>Kursen repetitionen hörde till (kopia av meningens kurs, för billig filtrering i statistik).</summary>
    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
    public long ClozeId { get; set; }
    public string Mode { get; set; } = "";
    public int Rating { get; set; }
    public string Verdict { get; set; } = "";
    public string? Answer { get; set; }
    /// <summary>
    /// Felklassen för svaret (ADR 0015: <c>accent</c>, <c>typo</c>, <c>tense</c> …), satt när svaret rättas. Null för rätta svar, för Översätt och Diktamen
    /// och för rader som loggades innan felanalysen fanns (de räknas inte om).
    /// </summary>
    public string? ErrorKind { get; set; }
    public long ElapsedMs { get; set; }
    public bool HintUsed { get; set; }
    /// <summary>Poäng för svaret, enligt <c>Scoring</c> (0 för fel svar).</summary>
    public int Points { get; set; }
    /// <summary>Var kortet nytt när det besvarades? Används för dagens gräns för nya kort.</summary>
    public bool WasNew { get; set; }
    public DateTime ReviewedAt { get; set; }
    /// <summary>Klientgenererat id så att offline-kön kan skicka om utan dubbletter.</summary>
    public string? ClientId { get; set; }
    /// <summary>
    /// Kortets tillstånd precis före svaret (JSON, se <see cref="CardSnapshot"/>), så att "Ångra" kan återställa det.
    /// Tom för nya kort (då tas kortet bort) och för loggrader som skrevs innan funktionen fanns.
    /// </summary>
    public string? BeforeJson { get; set; }
}

/// <summary>Kortets schemaläggningstillstånd, sparat i <see cref="ReviewLog.BeforeJson"/>.</summary>
public record CardSnapshot(CardState State, double Stability, double Difficulty, DateTime Due, DateTime? LastReview, int Reps, int Lapses)
{
    public static CardSnapshot Of(Card c) => new(c.State, c.Stability, c.Difficulty, c.Due, c.LastReview, c.Reps, c.Lapses);
    public string ToJson() => System.Text.Json.JsonSerializer.Serialize(this);
    public static CardSnapshot? FromJson(string? json)
    {
        if (string.IsNullOrEmpty(json)) return null;
        try { return System.Text.Json.JsonSerializer.Deserialize<CardSnapshot>(json); }
        catch (System.Text.Json.JsonException) { return null; }
    }

    /// <summary>Lägger tillbaka tillståndet. <see cref="Card.Version"/> ökas som vid all annan ändring.</summary>
    public void RestoreTo(Card c)
    {
        c.State = State; c.Stability = Stability; c.Difficulty = Difficulty; c.Due = Due;
        c.LastReview = LastReview; c.Reps = Reps; c.Lapses = Lapses;
        c.Version++;
    }
}

/// <summary>Inställningar, en rad per användare. Skapas första gången de behövs.</summary>
public class AppSettings
{
    public Guid UserId { get; set; }
    public int NewPerDay { get; set; } = 20;
    public int MaxReviewsPerDay { get; set; } = 200;
    /// <summary>Antal meningar per runda (5–50).</summary>
    public int RoundSize { get; set; } = 10;
    /// <summary>Högst så här många förfallna kort i en runda. 0 = bara nya meningar.</summary>
    public int MaxReviewsPerRound { get; set; } = 50;
    /// <summary>Dagligt mål i poäng. 0 = inget mål.</summary>
    public int DailyGoalPoints { get; set; } = 100;
    /// <summary>Veckomål: så många spelade dagar per vecka (1–7).</summary>
    public int WeeklyDays { get; set; } = 4;
    /// <summary>Mål-tema (<c>resa</c>, <c>jobb</c>, <c>vanner</c>, <c>skoj</c>), eller null = ej valt (ADR 0024). Styr bara vad Dagens runda föreslår först.</summary>
    public string? GoalTheme { get; set; }
    /// <summary>Valt antal minuter per dag (5, 10 eller 20), eller null = ej valt. Bara för att visa planen; poängmålet och rundstorleken är de egna inställningarna.</summary>
    public int? DailyMinutes { get; set; }
    /// <summary>Dialekt (<c>es-ES</c>, <c>es-MX</c>, <c>es-AR</c>), eller null = ej valt (es-ES). Styr klientens talsyntes (ADR 0025).</summary>
    public string? Dialect { get; set; }
    public double TargetRetention { get; set; } = 0.9;
    public string PreferredVoice { get; set; } = "es-ES-ElviraNeural";
    public string TimeZone { get; set; } = "Europe/Stockholm";
    /// <summary>Accentläge: <c>forgiving</c> (standard) eller <c>strict</c>. Se <c>AccentMode</c>.</summary>
    public string Accents { get; set; } = "forgiving";
}

/// <summary>Ett målspråk med ett stödspråk. Idag finns bara spanska från engelska.</summary>
public class Course
{
    public const int SpanishFromEnglishId = 1;

    public int Id { get; set; }
    public string Name { get; set; } = "";
    /// <summary>ISO 639-1, till exempel "es".</summary>
    public string TargetLanguage { get; set; } = "";
    public string SupportLanguage { get; set; } = "";
}

public class UserCourse
{
    public Guid UserId { get; set; }
    public int CourseId { get; set; }
    public Course Course { get; set; } = null!;
    public DateTime EnrolledAt { get; set; }
    /// <summary>Nya kort börjar från den här lemmarangen (0 = från början). Sätts av placeringstestet eller av användaren.</summary>
    public int StartRank { get; set; }
}

public class User
{
    /// <summary>Användaren som äger all data som fanns före konton. Den första som registrerar sig övertar den raden.</summary>
    public static readonly Guid LegacyId = new("00000000-0000-0000-0000-000000000001");
    public const string LegacyEmail = "legacy@hueco.invalid";

    public Guid Id { get; set; }
    /// <summary>Alltid gemener. Unik.</summary>
    public string Email { get; set; } = "";
    /// <summary>Null för den ännu oövertagna <see cref="LegacyId"/>-användaren, som därför inte kan logga in.</summary>
    public string? PasswordHash { get; set; }
    public string DisplayName { get; set; } = "";
    public string Role { get; set; } = Roles.User;
    public DateTime CreatedAt { get; set; }
    public int? ActiveCourseId { get; set; }
    /// <summary>När e-postadressen bekräftades via länk. Null = ej bekräftad.</summary>
    public DateTime? EmailVerifiedAt { get; set; }
    /// <summary>
    /// Access-tokens utfärdade före detta klockslag (<c>iat</c>) gäller inte längre. Sätts vid logout-all, lösenordsbyte och lösenordsåterställning,
    /// så att en stulen access-token slutar fungera direkt och inte först när den går ut.
    /// </summary>
    public DateTime SessionsValidFrom { get; set; } = DateTime.UnixEpoch;
    public List<UserCourse> Courses { get; set; } = [];
}

public static class Roles
{
    public const string User = "user";
    public const string Admin = "admin";
}

/// <summary>Refresh-token (lagrad som hash). Roteras vid varje användning; en återanvänd token återkallar hela familjen.</summary>
public class RefreshToken
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid FamilyId { get; set; }
    public string TokenHash { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
    public DateTime? RevokedAt { get; set; }
}

/// <summary>Engångstoken som skickas per e-post: verifiera adress, återställa lösenord eller bekräfta byte av adress.</summary>
public class EmailToken
{
    public const string VerifyEmail = "verify-email";
    public const string ResetPassword = "reset-password";
    public const string ChangeEmail = "change-email";

    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Purpose { get; set; } = "";
    /// <summary>SHA-256 av token. Själva token finns bara i mejlet.</summary>
    public string TokenHash { get; set; } = "";
    /// <summary>Den nya adressen vid <see cref="ChangeEmail"/>.</summary>
    public string? NewEmail { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
}

/// <summary>Ett placeringstest. Sparas så att utvecklingen går att följa över tid.</summary>
public class PlacementResult
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    public int CourseId { get; set; }
    public DateTime TakenAt { get; set; }
    public int Vocabulary { get; set; }
    public string Cefr { get; set; } = "";
    public bool Partial { get; set; }
    public int SuggestedStartRank { get; set; }
    public int Items { get; set; }
    public int Correct { get; set; }
    /// <summary>Utfall per frekvensband som JSON: [{fromRank,toRank,items,correct}].</summary>
    public string BandsJson { get; set; } = "[]";
}

/// <summary>
/// AI-förklaring av en mening. Delas av alla användare och genereras en gång per mening och språk, så kostnaden växer med
/// innehållet och inte med antalet användare. Innehåller aldrig något om användaren.
/// </summary>
public class Explanation
{
    public long Id { get; set; }
    public long ClozeId { get; set; }
    /// <summary>"sv" eller "en".</summary>
    public string Language { get; set; } = "";
    public string Text { get; set; } = "";
    public string Model { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}

/// <summary>Kostnadsbärande anrop (LLM, TTS) per användare. Underlag för dagsgränser och för att räkna kostnad per användare.</summary>
public class LlmUsage
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    /// <summary>Till exempel "explain".</summary>
    public string Kind { get; set; } = "";
    public DateTime At { get; set; }
    public int InputTokens { get; set; }
    public int OutputTokens { get; set; }
}

/// <summary>Användarens egen anteckning till en mening. Privat.</summary>
public class CardNote
{
    public Guid UserId { get; set; }
    public long ClozeId { get; set; }
    public string Text { get; set; } = "";
    public DateTime UpdatedAt { get; set; }
}

/// <summary>"Visa aldrig mer": meningen tas ur användarens rundor men historiken finns kvar.</summary>
public class HiddenCloze
{
    public Guid UserId { get; set; }
    public long ClozeId { get; set; }
    public DateTime HiddenAt { get; set; }
}

/// <summary>Rapport om en dålig mening. Underlag för att rensa innehållet.</summary>
public class SentenceReport
{
    public const string BadSentence = "bad-sentence";
    public const string WrongTranslation = "wrong-translation";
    public const string WrongAudio = "wrong-audio";
    public const string Other = "other";
    /// <summary>"Mitt svar borde ha godkänts": <see cref="Comment"/> är svaret (normaliserat). Döljer inte meningen för den som rapporterar.</summary>
    public const string AlternativeAnswer = "alternative-answer";
    /// <summary>"Ordet saknas i ordboken" (ADR 0023): <see cref="Comment"/> är ordet som inte gick att slå upp. Döljer inte meningen.</summary>
    public const string UnknownWord = "unknown-word";
    public static readonly string[] Reasons = [BadSentence, WrongTranslation, WrongAudio, Other, AlternativeAnswer, UnknownWord];

    public long Id { get; set; }
    public Guid UserId { get; set; }
    public long ClozeId { get; set; }
    public string Reason { get; set; } = "";
    public string? Comment { get; set; }
    public DateTime CreatedAt { get; set; }
    public bool Resolved { get; set; }
}

/// <summary>
/// Fritt meddelande från en användare till administratören ("Ge feedback"). Hör till användaren: raderas med kontot (kaskad) och ingår i
/// dataexporten. <see cref="Context"/> är en liten JSON-text som servern själv bygger (skärm, appversion, enhetsfamilj, ev. mening/ord),
/// aldrig ett fingeravtryck. Ingen frågefilter på användare: användarens egna anrop filtrerar uttryckligen, administratörens ser alla.
/// </summary>
public class Feedback
{
    public const string Bug = "bug";
    public const string Idea = "idea";
    public const string Content = "content";
    public const string Praise = "praise";
    public static readonly string[] Kinds = [Bug, Idea, Content, Praise];
    public const int MaxMessageLength = 2000;

    public long Id { get; set; }
    public Guid? UserId { get; set; }
    public DateTime CreatedAt { get; set; }
    public string Kind { get; set; } = "";
    public string Message { get; set; } = "";
    public string? Context { get; set; }
    public bool Handled { get; set; }
    public DateTime? HandledAt { get; set; }
    /// <summary>När den ingick i en mejlsammanfattning till administratören (null = inte ännu eller aviseringen är av).</summary>
    public DateTime? NotifiedAt { get; set; }
}

/// <summary>En enhets push-prenumeration (ADR 0013). Webbpush: endpoint + nycklar. APNs/FCM (Capacitor): endpoint är enhetens token.</summary>
public class PushSubscription
{
    public const string WebPush = "webpush";
    public const string Apns = "apns";
    public const string Fcm = "fcm";

    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Kind { get; set; } = WebPush;
    public string Endpoint { get; set; } = "";
    public string? P256dh { get; set; }
    public string? Auth { get; set; }
    public string? UserAgent { get; set; }
    public DateTime CreatedAt { get; set; }
    /// <summary>Senast klienten bekräftade prenumerationen (appen förnyar den vid start). Äldst tas bort när gränsen nås.</summary>
    public DateTime LastSeenAt { get; set; }
    /// <summary>Misslyckade utskick i följd. Prenumerationen tas bort vid 404/410 från push-tjänsten eller efter 5 i följd (se ReminderDispatcher).</summary>
    public int FailureCount { get; set; }
}

/// <summary>Användarens val av daglig påminnelse. Tidszonen hämtas från <see cref="AppSettings.TimeZone"/>.</summary>
public class ReminderPreference
{
    public const int DefaultMinute = 19 * 60;

    public Guid UserId { get; set; }
    public bool Enabled { get; set; }
    /// <summary>Tid på dygnet i användarens tidszon, i minuter efter midnatt (0-1439).</summary>
    public int LocalMinute { get; set; } = DefaultMinute;
    /// <summary>Tyst läge: inga påminnelser till och med detta datum (användarens tidszon).</summary>
    public DateOnly? PausedUntil { get; set; }
    /// <summary>Lokalt datum då dagens påminnelse senast avgjordes (skickad, eller avstyrd för att användaren redan övat). Garanterar högst ett meddelande per dag, även vid omstart eller två servrar.</summary>
    public DateOnly? LastSentOn { get; set; }
    public DateTime UpdatedAt { get; set; }
}

/// <summary>
/// Ett ord användaren sparat ur ordboken ("Spara ord", ADR 0014). Nyckel: användare, kurs och <see cref="Lemma"/> (grundformen, med ordbokens skrivning),
/// så att <c>vive</c> och <c>vivir</c> blir samma rad. Ordet är användarens egna data: det ingår i dataexporten och raderas med kontot.
/// </summary>
public class UserWord
{
    public Guid UserId { get; set; }
    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
    /// <summary>Grundformen som <c>Word.Lemma</c> matchas mot när samlingen "Mina ord" väljer meningar.</summary>
    public string Lemma { get; set; } = "";
    /// <summary>Formen användaren tryckte på (gemener, NFC); bara för visning ("sparat som vive").</summary>
    public string Form { get; set; } = "";
    public DateTime SavedAt { get; set; }
    /// <summary>Meningen ordet slogs upp i, om klienten angav den. Ingen främmande nyckel: en importerad lucka som byts ut ska inte stoppa något.</summary>
    public long? SourceClozeId { get; set; }
}

/// <summary>
/// En daglig ögonblicksbild av användarens framsteg (E14-03, ADR 0027): underlag för kurvan "ord du kan" på Statistik. En rad per användare, kurs och
/// lokal dag, skriven första gången användaren är aktiv den dagen och uppdaterad högst var halvtimme efter det. Innehåller bara antal och procent,
/// inga ord. Tas bort med kontot och ingår i dataexporten.
/// </summary>
public class ProgressSnapshot
{
    public Guid UserId { get; set; }
    public int CourseId { get; set; } = Course.SpanishFromEnglishId;
    /// <summary>Lokal dag (användarens tidszon).</summary>
    public DateOnly Date { get; set; }
    /// <summary>Antal lemman som räknas som inlärda (samma definition som "Inlärda ord" i Statistik: stabilitet minst <c>Mastery.LearnedStabilityDays</c>).</summary>
    public int KnownLemmas { get; set; }
    /// <summary>Uppskattad ordförrådsstorlek: kända lemman plus de vanligaste orden som placeringstestet lät användaren hoppa över.</summary>
    public int EstimatedVocab { get; set; }
    /// <summary>Andel av löpande text som de inlärda lemmana täcker (0–100), eller null om kursen saknar frekvensdata.</summary>
    public double? CoveragePct { get; set; }
    /// <summary>Retention de senaste 30 dagarna (0–100), eller null utan repetitioner av redan sedda kort.</summary>
    public int? RetentionPct { get; set; }
    /// <summary>Studietid den dagen, i minuter (summan av svarstiderna, varje svar högst <c>ProgressService.MaxAnswerSeconds</c> sekunder).</summary>
    public double StudyMinutes { get; set; }
    public DateTime UpdatedAt { get; set; }
}
