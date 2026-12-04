namespace Cloze.Api;

public record CardDto(
    long ClozeId,
    long SentenceId,
    string Mode,
    string Collection,
    bool IsNew,
    string Before,
    string Answer,
    string After,
    string Translation,
    IReadOnlyList<string>? Options,
    string? AudioUrl,
    string? Voice,
    string Lemma,
    string PartOfSpeech,
    int FrequencyRank,
    int SeenCount,
    string AuthorEs,
    string AuthorEn,
    int MasteryPct,
    string? Note,
    /// <summary>
    /// Kända ord som ligger inom stavfelsmarginalen från svaret men är andra ord (pero för perro). Bara i lägen där ett ord skrivs.
    /// Klienten behöver dem för att avgöra <c>almost</c> mot <c>wrong</c> som servern, även offline. Aldrig luckans godtagbara alternativ.
    /// </summary>
    IReadOnlyList<string>? Confusable = null,
    /// <summary>
    /// Grammatikspåret (<c>preteritum</c>, <c>ser-estar</c> …) när luckan tillhör en grammatiksamling, annars null. Klienten visar förklaringen ur
    /// <paramref name="Morph"/> först på feedbackkortet, aldrig före svar, och rättar accenter strikt (en accent är ofta själva skillnaden: entro/entró).
    /// </summary>
    string? GrammarTag = null,
    /// <summary>Böjningen, t.ex. <c>Mood=Ind|Tense=Past|Person=3|Number=Sing</c> (se Cloze.Morph). Null om luckan inte är en verbform.</summary>
    string? Morph = null,
    /// <summary>
    /// Bara i "Dagens runda" (<c>/session?smart=true</c>), annars null: varför kortet kom med, <c>due</c> (repetition), <c>weak</c> (svag grammatikpunkt),
    /// <c>new</c> (nytt ord) eller <c>mine</c> (sparat ord ur Mina ord). Se ADR 0016.
    /// </summary>
    string? Reason = null,
    /// <summary>Förklaringen på svenska som kortet kan visa diskret ("repetition", "svag punkt: Pretérito indefinido", "nytt ord", "mina ord"). Null utanför Dagens runda.</summary>
    string? ReasonLabel = null);

public record TodayCountsDto(int DueRemaining, int NewRemaining);

/// <param name="Accents">Användarens accentläge (<c>forgiving</c> eller <c>strict</c>), så att klienten rättar offline som servern.</param>
public record SessionDto(IReadOnlyList<CardDto> Cards, TodayCountsDto Today, string Accents = "forgiving");

public record ReviewRequest(
    long ClozeId,
    string? Mode,
    string? Answer,
    long ElapsedMs,
    bool HintUsed,
    string? ClientId,
    DateTime? AnsweredAt);

public record ReviewResponse(
    string Verdict,
    string Rating,
    string CorrectAnswer,
    DateTime NextDueAt,
    int IntervalDays,
    int MasteryPct,
    int Points,
    /// <summary>Vid verdict <c>alternative</c>: ordet som godtogs (normaliserat), så att feedbacken kan säga "Ett annat ord som också passar: X".</summary>
    string? Alternative = null);

public record KnownResponse(DateTime NextDueAt, int IntervalDays, int MasteryPct);

public record DayCountDto(string Date, int Count);

public record StatsDto(
    int Streak,
    int LearnedLemmas,
    int LearnedThisWeek,
    int? RetentionPct,
    int TargetRetentionPct,
    IReadOnlyList<DayCountDto> PerDay,
    TodayStatsDto Today,
    TomorrowStatsDto Tomorrow,
    IReadOnlyList<string> Hardest,
    PointsDto Points,
    GoalDto Goal,
    /// <summary>Tolv veckor, äldst först, bara med <c>?progress=true</c>; annars tom lista.</summary>
    IReadOnlyList<WeekDto> PerWeek,
    /// <summary>Streakskydd (E6): sparade skydd och vilka av de senaste 30 dagarna som ett skydd räddade.</summary>
    ShieldsDto Shields,
    /// <summary>Nivå härledd ur livstidspoängen.</summary>
    LevelDto Level,
    /// <summary>
    /// Ordförrådstäckning (E3): andel av orden i löpande spanska som tillhör lemman du lärt dig. Bara med <c>?progress=true</c>; annars och om
    /// kursen saknar frekvensdata <c>null</c>. En uppskattning ur frekvenser, inte ett test av vad du förstår.
    /// </summary>
    CoverageDto? Coverage = null);

/// <summary>
/// Täckningen i procent (<paramref name="Pct"/>, en decimal) med antal inlärda lemman inom topp <paramref name="OfTop"/> (så många lemman
/// ingår i nämnaren, högst 20 000), avståndet till 80/90/95 % och en kurva (antal vanligaste lemman -> täckning) att jämföra med.
/// </summary>
public record CoverageDto(double Pct, int LearnedLemmas, int OfTop, IReadOnlyList<CoverageGoalDto> Goals, IReadOnlyList<CoveragePointDto> Curve);

/// <summary>
/// <paramref name="Words"/> vanligaste lemman behövs för att tillsammans nå <paramref name="TargetPct"/> % av texten; <paramref name="Missing"/> av dem kan du inte än.
/// <paramref name="Reached"/>: din täckning är redan minst målet (kanske med andra ord än de vanligaste).
/// </summary>
public record CoverageGoalDto(int TargetPct, int Words, int Missing, bool Reached);

public record CoveragePointDto(int Words, double Pct);

/// <summary>En ordklass i en ordbokspost: nyckel (noun, verb, adj, adv, prep, pron, conj, det, art, num, interj, contraction, part, particle, prop, phrase), genus (m, f, mf, n) och översättningar.</summary>
public record LookupSenseDto(string PartOfSpeech, string? Gender, IReadOnlyList<string> Glosses);

public record LookupSourceDto(string Name, string License, string Url, string LicenseUrl);

/// <summary>En del av ett sammansatt ord: verbet och pronomenen i <c>dímelo</c>, eller prepositionen och artikeln i <c>del</c>. <paramref name="Role"/>: verb, pronoun, preposition, article.</summary>
public record LookupPartDto(string Form, string Role, string? Lemma, string? PartOfSpeech, IReadOnlyList<string> Glosses);

/// <summary>
/// Svar på ordslagning. <paramref name="Word"/> är det normaliserade ordet, <paramref name="Lemma"/> grundformen. De första ordklassens
/// uppgifter ligger i <paramref name="PartOfSpeech"/>, <paramref name="Gender"/> och <paramref name="Glosses"/> (engelska); övriga ordklasser i
/// <paramref name="OtherSenses"/>. <paramref name="InflectedFrom"/> är grundformen när ordet är en böjd form (annars null) och
/// <paramref name="Relation"/> hur formen hänger ihop med den, på svenska ("plural av casa"), när ordboken själv säger det.
/// <paramref name="FrequencyRank"/> är grundformens plats bland de vanligaste orden (null utanför topp 20 000).
/// Tillägg (ADR 0023, bara additiva): <paramref name="Found"/> är false för ett okänt ord (då är de äldre fälten tomma och svaret är ändå 200);
/// <paramref name="Kind"/> är entry, contraction, number, name eller unknown; <paramref name="Rule"/> är regeln som hittade posten (null = ordets egen form);
/// <paramref name="Note"/> en förklaring på svenska; <paramref name="Parts"/> delarna av ett sammansatt ord; <paramref name="Hint"/> och
/// <paramref name="Suggestions"/> (grundformen och de närmaste kända orden) hör till ett okänt ord.
/// </summary>
public record LookupDto(
    string Word,
    string Lemma,
    string PartOfSpeech,
    IReadOnlyList<string> Glosses,
    string? Gender,
    int? FrequencyRank,
    string? InflectedFrom,
    string? Relation,
    IReadOnlyList<LookupSenseDto> OtherSenses,
    LookupSourceDto Source,
    bool Found = true,
    string Kind = "entry",
    string? Rule = null,
    string? Note = null,
    IReadOnlyList<LookupPartDto>? Parts = null,
    string? Hint = null,
    IReadOnlyList<string>? Suggestions = null);

/// <summary>Streakskydd: <paramref name="Count"/> sparade (högst <paramref name="Max"/>), <paramref name="DaysToNext"/> spelade dagar till nästa, <paramref name="SavedDays"/> lokala datum (de senaste 30 dagarna) då ett skydd räddade streaken.</summary>
public record ShieldsDto(int Count, int Max, int DaysToNext, IReadOnlyList<string> SavedDays);

/// <summary>Nivå och framsteg till nästa. <paramref name="Pct"/> är 0–99 av vägen till nästa nivå.</summary>
public record LevelDto(int Level, string Name, int Points, int IntoLevel, int PointsToNext, int NextLevel, string NextName, int NextLevelAt, int Pct)
{
    public static LevelDto From(Cloze.Core.Game.LevelInfo i) => new(i.Level, i.Name, i.Points, i.IntoLevel, i.PointsToNext, i.NextLevel, i.NextName, i.NextLevelAt, i.Pct);
}

/// <summary>En prestation. <paramref name="EarnedOn"/> är lokalt datum när det går att härleda (annars null även om den är uppnådd). <paramref name="Progress"/> av <paramref name="Target"/> för de låsta.</summary>
public record AchievementDto(string Id, string Name, string Description, bool Earned, string? EarnedOn, int Progress, int Target);

public record AchievementsDto(IReadOnlyList<AchievementDto> Items, int Earned, int Total);

/// <summary>En vecka i framstegsdiagrammet. <paramref name="WeekStart"/> är måndagen (lokalt datum). <paramref name="LearnedLemmas"/> gäller veckans slut.</summary>
public record WeekDto(string WeekStart, int LearnedLemmas, int Points);

public record GoalDto(int Target, int Points, bool Reached);

public record PointsDto(int Today, int Week, int Total);

public record TodayStatsDto(int Reviewed, int DueRemaining, int NewRemaining);

public record TomorrowStatsDto(int Due, int New);

/// <param name="Kind"><c>frequency</c> (topp-N-ord) eller <c>grammar</c> (grammatikspår, slug <c>gram-…</c>).</param>
/// <param name="Description">Kort förklaring på svenska (bara grammatiksamlingar), t.ex. "Avslutade händelser i det förflutna".</param>
/// <param name="Level">CEFR-nivå i grammatikläroplanen (A2, B1, B2; bara grammatiksamlingar, ADR 0026). Samlingarna kommer i läroplansordning.</param>
public record CollectionDto(string Slug, string Name, int Total, int Seen, int Learned, string Kind = "frequency", string? Description = null, string? Level = null);

/// <summary>En av användarens grammatikpunkter med träffsäkerhet de senaste 30 dagarna (minst <c>WeakPoints.MinAnswers</c> svar).</summary>
/// <param name="Collection">Samlingen att träna (<c>gram-preteritum</c>), för "Träna <paramref name="Name"/>".</param>
/// <param name="Correct">Antal svar som räknas som rätt enligt <see cref="Cloze.Core.Grading.Accuracy"/> (ADR 0020).</param>
/// <param name="AccuracyPct"><paramref name="Correct"/> av <paramref name="Answers"/>, samma definition som veckorapporten och felstatistiken.</param>
/// <param name="Nearly">Av de övriga: stavfel och saknad accent (i grammatiken avgör accenten formen). Räknas inte i <paramref name="AccuracyPct"/>.</param>
public record WeakPointDto(string Tag, string Collection, string Name, int Answers, int Correct, int AccuracyPct, int Nearly = 0);

/// <summary>"Dina vanligaste fel" (ADR 0015): de vanligaste felklasserna de senaste <paramref name="Days"/> dagarna.</summary>
/// <param name="Total">Alla klassificerade fel i fönstret (inte bara de som visas).</param>
/// <param name="MinErrors">Så många fel krävs innan något visas. Under det är <paramref name="Enough"/> falskt och <paramref name="Kinds"/> tom.</param>
/// <param name="Kinds">Högst fem klasser, flest fel först.</param>
/// <param name="Answers">Alla svar i fönstret (rätta och felaktiga), nämnaren för <paramref name="AccuracyPct"/>.</param>
/// <param name="Nearly">Av dem: nästan rätt (stavfel, saknad accent i grammatik), ADR 0020.</param>
/// <param name="AccuracyPct">Procent rätt enligt den gemensamma definitionen (<see cref="Cloze.Core.Grading.Accuracy"/>). Null under <see cref="Cloze.Core.Grading.Accuracy.MinAnswersToShow"/> svar.</param>
public record ErrorStatsDto(int Days, int Total, int MinErrors, bool Enough, List<ErrorKindDto> Kinds, int Answers = 0, int Nearly = 0, int? AccuracyPct = null);

/// <param name="Kind">Sluggen (<c>accent</c>, <c>typo</c>, <c>tense</c>, <c>person</c>, <c>inflection</c>, <c>ser-estar</c>, <c>por-para</c>, <c>other-word</c>, <c>wrong</c>); värdet för <c>?errorKind=</c> på /session.</param>
/// <param name="SharePct">Andel av alla klassificerade fel i fönstret, avrundad.</param>
/// <param name="Examples">Upp till tre egna exempel, de senaste först, en per mening.</param>
public record ErrorKindDto(string Kind, string Name, string Description, int Count, int SharePct, List<ErrorExampleDto> Examples);

/// <summary>Meningen med luckan (<paramref name="Before"/> + lucka + <paramref name="After"/>), det användaren skrev och facit.</summary>
public record ErrorExampleDto(string Before, string Given, string Expected, string After);

/// <summary>
/// Veckorapporten (E15-07, ADR 0018): en vänlig sammanfattning av en vecka, måndag–söndag i användarens tidszon. Allt är härlett ur svarsloggen och korten
/// (ingen egen tabell) och gäller bara den inloggade användaren. <paramref name="Offset"/> 0 = pågående vecka, -1 = förra, -2 = förra-förra.
/// </summary>
/// <param name="WeekStart">Måndagen (lokalt datum, yyyy-MM-dd).</param>
/// <param name="WeekEnd">Söndagen (lokalt datum).</param>
/// <param name="InProgress">Veckan pågår (offset 0): siffrorna är hittills och förslaget gäller resten av veckan eller nästa.</param>
/// <param name="HasData">Minst ett svar i veckan. Annars visar klienten tomt läge (förslaget finns kvar för pågående vecka).</param>
/// <param name="Days">Veckans sju dagar, måndag först.</param>
/// <param name="PlayedDays">Dagar med minst ett svar (räddade dagar räknas inte).</param>
/// <param name="GoalDays">Veckomålet ur inställningarna (1–7).</param>
/// <param name="Answers">Antal svar i veckan.</param>
/// <param name="PrevAnswers">Antal svar veckan före (jämförelsen).</param>
/// <param name="AccuracyPct">Andel rätta svar i veckan enligt den gemensamma definitionen (<see cref="Cloze.Core.Grading.Accuracy"/>, ADR 0020). Null under <see cref="Cloze.Core.Grading.Accuracy.MinAnswersToShow"/> svar.</param>
/// <param name="Nearly">Av veckans svar: nästan rätt (stavfel, saknad accent i grammatik). Räknas inte i <paramref name="AccuracyPct"/>.</param>
/// <param name="PrevAccuracyPct">Samma för veckan före. Null under gränsen.</param>
/// <param name="NewWords">Antal lemman som blev inlärda (stabilitet minst 60 dagar) i veckan och inte var det vid föregående veckas slut.</param>
/// <param name="NewWordSamples">Upp till åtta av dem, i alfabetisk ordning.</param>
/// <param name="CoverageChangePp">Ändring av täckningen i procentenheter av vanlig text (ADR 0012), två decimaler; null om kursen saknar frekvensdata.</param>
/// <param name="CoveragePct">Täckningen nu. Bara för pågående vecka (annars null: det finns ingen täckningshistorik).</param>
/// <param name="StreakEnd">Streaken vid veckans slut (för pågående vecka: nu).</param>
/// <param name="BestStreak">Längsta streak i historiken (inom horisonten, ADR 0010).</param>
/// <param name="NewRecord">Den längsta streaken nåddes den här veckan (och är minst tre dagar).</param>
/// <param name="Achievements">Prestationer som tjänades i veckan.</param>
/// <param name="WeakGrammar">Svagaste grammatikpunkten just nu (som <c>/stats/grammar</c>). Bara för pågående vecka.</param>
/// <param name="WeakError">Vanligaste felklassen just nu (som <c>/stats/errors</c>, 30 dagar). Bara för pågående vecka och när det finns nog med fel.</param>
/// <param name="Suggestion">Ett litet förslag. Bara för pågående vecka.</param>
public record WeekReportDto(
    string WeekStart,
    string WeekEnd,
    int Offset,
    bool InProgress,
    bool HasData,
    IReadOnlyList<WeekDayDto> Days,
    int PlayedDays,
    int GoalDays,
    int Answers,
    int PrevAnswers,
    int? AccuracyPct,
    int? PrevAccuracyPct,
    int Nearly,
    int NewWords,
    IReadOnlyList<string> NewWordSamples,
    double? CoverageChangePp,
    double? CoveragePct,
    int StreakEnd,
    int BestStreak,
    bool NewRecord,
    IReadOnlyList<WeekAchievementDto> Achievements,
    WeakPointDto? WeakGrammar,
    WeekErrorDto? WeakError,
    WeekSuggestionDto? Suggestion);

/// <param name="Saved">Räddad av ett streakskydd (inte spelad).</param>
/// <param name="Future">Dagen har inte kommit än.</param>
public record WeekDayDto(string Date, bool Played, bool Saved, bool Future);

/// <param name="EarnedOn">Datum om det går att härleda; ordtrösklarna (<c>words-*</c>) har inget och är null.</param>
public record WeekAchievementDto(string Id, string Name, string Description, string? EarnedOn);

/// <summary>Vanligaste felklassen: <paramref name="Total"/> klassificerade fel de senaste 30 dagarna, varav <paramref name="Count"/> (<paramref name="SharePct"/> %) av klassen.</summary>
public record WeekErrorDto(string Kind, string Name, int Count, int SharePct, int Total);

/// <param name="Kind"><c>finish-week</c>, <c>days</c>, <c>grammar</c>, <c>errors</c> eller <c>keep</c>.</param>
/// <param name="Text">Förslaget som mening på svenska.</param>
/// <param name="Days">Antal dagar (för <c>finish-week</c> och <c>days</c>), annars null.</param>
/// <param name="Collection">Samlingen att träna (<c>grammar</c>), annars null.</param>
/// <param name="ErrorKind">Felklassen att träna (<c>errors</c>), annars null.</param>
public record WeekSuggestionDto(string Kind, string Text, int? Days, string? Collection, string? ErrorKind);

public record SettingsDto(
    int NewPerDay,
    int MaxReviewsPerDay,
    double TargetRetention,
    string PreferredVoice,
    string TimeZone,
    int RoundSize = 10,
    int MaxReviewsPerRound = 50,
    int DailyGoalPoints = 100,
    /// <summary><c>forgiving</c> (standard) eller <c>strict</c>: om en saknad accent räknas som rätt. Se docs/API.md. Utelämnad i PUT = oförändrad.</summary>
    string? Accents = null,
    /// <summary>Veckomål: så många dagar per vecka (1–7, standard 4). Utelämnad i PUT = oförändrad.</summary>
    int? WeeklyDays = null,
    /// <summary>Mål-tema (ADR 0024): <c>resa</c>, <c>jobb</c>, <c>vanner</c>, <c>skoj</c>; tom sträng rensar; null = ej valt (i PUT: oförändrat). Styr bara vad Dagens runda föreslår först.</summary>
    string? GoalTheme = null,
    /// <summary>Valda minuter per dag: 5, 10 eller 20; 0 rensar; null = ej valt (i PUT: oförändrat). Visas bara i planen.</summary>
    int? DailyMinutes = null,
    /// <summary>Dialekt (ADR 0025): <c>es-ES</c>, <c>es-MX</c>, <c>es-AR</c>; tom sträng rensar; null = ej valt (standard es-ES; i PUT: oförändrat). Styr klientens talsyntes.</summary>
    string? Dialect = null);

public record AboutSource(string Name, string Url, string License, string LicenseUrl, string Description);

/// <summary>Vilken version som körs. <c>BuildTimeUtc</c> är ISO 8601 i UTC (eller null om den saknas), <c>Environment</c> är miljönamnet (Development, Production). Ingenting annat: inga sökvägar, inga nycklar.</summary>
public record AboutVersion(string? BuildTimeUtc, string Environment);

/// <summary><c>SupportUrl</c>: https-adress till en frivillig donationssida, eller null när funktionen är av (då visas ingenting). <c>SupportLabel</c>: knappens text (null när av).</summary>
public record AboutDto(IReadOnlyList<AboutSource> Sources, AboutVersion Version, ContentStatusDto Content, string? SupportUrl = null, string? SupportLabel = null);

/// <summary>
/// Läget för kursens innehåll. <c>Ready</c>: ordbok, frekvensluckor och grammatikspår finns. <c>Seeding</c>: servern laddar just nu in innehållet
/// i bakgrunden (klienten visar då "Innehållet laddas in" i stället för tomma samlingar). <c>Clozes</c>: antal aktiva luckor.
/// </summary>
public record ContentStatusDto(bool Ready, bool Seeding, int Clozes);

public record ErrorDto(string Error, string? Code = null);

/// <summary><c>InviteCode</c> krävs i läget invite (utom för adresser i AdminEmails) och ignoreras annars. Den är en hemlighet och loggas aldrig.</summary>
public record RegisterRequest(string? Email, string? Password, string? DisplayName, string? InviteCode = null);

/// <summary>Registreringsläge: <c>open</c>, <c>invite</c> eller <c>closed</c>. Avslöjar inga koder.</summary>
public record RegistrationDto(string Mode);
public record LoginRequest(string? Email, string? Password);
public record RefreshRequest(string? RefreshToken);
public record LogoutRequest(string? RefreshToken);

public record CourseInfoDto(
    int Id,
    string Name,
    string TargetLanguage,
    string SupportLanguage,
    int StartRank = 0,
    int? EstimatedVocabulary = null,
    string? Cefr = null,
    DateTime? PlacementAt = null);

public record MeDto(
    Guid Id,
    string Email,
    string DisplayName,
    string Role,
    IReadOnlyList<CourseInfoDto> Courses,
    int? ActiveCourseId,
    bool EmailVerified,
    DateTime? CreatedAt = null);

public record UpdateMeRequest(string? DisplayName);
public record DeleteMeRequest(string? Password);

public record ExportCardDto(long ClozeId, string State, double Stability, double Difficulty, DateTime Due, DateTime? LastReview, int Reps, int Lapses);

public record ExportReviewDto(long ClozeId, string Mode, int Rating, string Verdict, string? Answer, long ElapsedMs, bool HintUsed, bool WasNew, DateTime ReviewedAt);

public record ExportDto(
    DateTime ExportedAt,
    Auth.UserDto Profile,
    SettingsDto Settings,
    IReadOnlyList<ExportCardDto> Cards,
    IReadOnlyList<ExportReviewDto> Reviews,
    IReadOnlyList<ExportNoteDto> Notes,
    IReadOnlyList<long> HiddenClozeIds,
    IReadOnlyList<ExportReportDto> Reports,
    IReadOnlyList<PlacementResultDto> PlacementResults,
    IReadOnlyList<ExportUsageDto> LlmUsage,
    IReadOnlyList<ExportWordDto> Words,
    IReadOnlyList<ExportFeedbackDto> Feedback,
    IReadOnlyList<ExportProgressDto> Progress);

public record ExportProgressDto(int CourseId, string Date, int KnownLemmas, int EstimatedVocab, double? CoveragePct, int? RetentionPct, double StudyMinutes);

/// <summary>
/// En dags ögonblicksbild (ADR 0027). <paramref name="KnownLemmas"/> = inlärda lemman; <paramref name="EstimatedVocab"/> = uppskattat ordförråd;
/// <paramref name="CoveragePct"/> = andel av löpande text som de inlärda lemmana täcker; <paramref name="RetentionPct"/> = retention 30 dagar.
/// </summary>
public record ProgressPointDto(string Date, int KnownLemmas, int EstimatedVocab, double? CoveragePct, int? RetentionPct, double StudyMinutes);

/// <summary>Serien äldst först, bara dagar med aktivitet. Tom för ett nytt konto.</summary>
public record ProgressDto(IReadOnlyList<ProgressPointDto> Points);

/// <summary>Produktmätning för ägaren (E14-12, ADR 0027): bara aggregat, aldrig e-post eller användar-id.</summary>
public record AdminMetricsDto(
    DateTime GeneratedAt,
    int TotalUsers,
    ActiveUsersDto Active,
    IReadOnlyList<CohortRetentionDto> Cohorts,
    RetentionTotalsDto Retention,
    IReadOnlyList<StudyWeekDto> StudyWeeks);

public record ActiveUsersDto(int Day1, int Day7, int Day30);

/// <summary>En registreringsvecka (måndag, UTC). <paramref name="D1"/> osv.: andel (0-100) som var tillbaka dag N efter registreringen, eller null om ingen i kohorten hunnit så långt.</summary>
public record CohortRetentionDto(string WeekStart, int Size, double? D1, double? D7, double? D30);

/// <summary>Retention över alla som registrerat sig de senaste 90 dagarna. <c>Eligible</c> = antal som hunnit N dagar, <c>Returned</c> = antal av dem som var tillbaka just dag N.</summary>
public record RetentionTotalsDto(RetentionPointDto D1, RetentionPointDto D7, RetentionPointDto D30);
public record RetentionPointDto(int Eligible, int Returned, double? Pct);

/// <summary>Medianen över aktiva användare av studietiden (minuter) under veckan (måndag, UTC).</summary>
public record StudyWeekDto(string WeekStart, int ActiveUsers, double MedianMinutes);

public record ExportNoteDto(long ClozeId, string Text, DateTime UpdatedAt);
public record ExportReportDto(long ClozeId, string Reason, string? Comment, DateTime CreatedAt, bool Resolved);
public record ExportFeedbackDto(string Kind, string Message, string? Context, DateTime CreatedAt, bool Handled);
public record ExportWordDto(int CourseId, string Lemma, string Form, DateTime SavedAt, long? SourceClozeId);
public record ExportUsageDto(string Kind, DateTime At, int InputTokens, int OutputTokens);

/// <summary>Ett sparat ord (ADR 0014). <c>Sentences</c> är antalet meningar i Mina ord som har ordet som lucka (0 = inga ännu).</summary>
public record UserWordDto(string Lemma, string Form, string PartOfSpeech, IReadOnlyList<string> Glosses, DateTime SavedAt, int Sentences, long? SourceClozeId);
public record UserWordsDto(IReadOnlyList<UserWordDto> Words, int Max);

/// <summary>En annan bekräftad form av samma verb (för rättningens "det där är imperfekt"). <c>Person</c> är 1s, 2s, 3s, 1p, 2p, 3p eller null (participio, gerundio).</summary>
public record ConjugationFormDto(string Form, string Tense, string? Person);

/// <summary>
/// Ett "Böj verbet"-kort (ADR 0017). <c>Id</c> är stabilt (<c>hablar|preteritum|3s</c>) så att klienten kan minnas vad som gick bra. <c>Gloss</c> är betydelsen på engelska ur ordboken, eller null.
/// <c>Answer</c> följer med (som på rundornas kort): rättningen görs i klienten, med accent som krav.
/// </summary>
public record ConjugationItemDto(string Id, string Lemma, string? Gloss, string Tense, string TenseName, string? Person, string Answer, IReadOnlyList<ConjugationFormDto> OtherForms);

/// <summary>Ett tempus i "Böj verbet": hur många bekräftade former och verb det har, och om det är en svag punkt (ur <c>/stats/grammar</c>).</summary>
public record ConjugationTenseDto(string Tense, string Name, string Description, int Forms, int Verbs, bool Weak);

public record ConjugationSetDto(IReadOnlyList<ConjugationItemDto> Items, IReadOnlyList<ConjugationTenseDto> Tenses);

public record HealthDto(string Status);

public record VerifyEmailRequest(string? Token);
public record ForgotPasswordRequest(string? Email);
public record ResetPasswordRequest(string? Token, string? NewPassword);
public record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);
public record ChangeEmailRequest(string? NewEmail, string? Password);
public record ConfirmEmailChangeRequest(string? Token);

public record PlacementItemDto(long ClozeId, string Before, string After, string Translation, IReadOnlyList<string> Options, int Band);
public record PlacementBandDto(int FromRank, int ToRank);
public record PlacementStartDto(IReadOnlyList<PlacementItemDto> Items, IReadOnlyList<PlacementBandDto> Bands);
public record PlacementAnswerDto(long ClozeId, string? Answer);
public record PlacementSubmitRequest(List<PlacementAnswerDto>? Answers);
public record PlacementBandResultDto(int FromRank, int ToRank, int Items, int Correct, double KnownShare);
public record PlacementResultDto(
    long Id,
    DateTime TakenAt,
    int EstimatedVocabulary,
    string Cefr,
    bool Partial,
    int SuggestedStartRank,
    int Items,
    int Correct,
    IReadOnlyList<PlacementBandResultDto> Bands);
public record StartRankRequest(int StartRank);

public record ExplainRequest(long ClozeId, string? Language);
public record ExplanationDto(string Text, string Language, bool Cached, bool AiGenerated, int RemainingToday);
public record ExplainStatusDto(bool Enabled, int DailyLimit, int RemainingToday, IReadOnlyList<string> Languages);

public record CardNoteRequest(string? Text);
public record ReportRequest(string? Reason, string? Comment);
public record HiddenClozeDto(long ClozeId, string Before, string Answer, string After, DateTime HiddenAt);
public record AdminReportDto(
    long ClozeId,
    string SentenceWithGap,
    string Answer,
    string Translation,
    bool Disabled,
    int Reports,
    IReadOnlyDictionary<string, int> Reasons,
    IReadOnlyList<string> Comments,
    DateTime LatestAt,
    /// <summary>Svar användare tycker borde godkännas ("Mitt svar borde ha godkänts"), med antal rapporter. Bara de som inte hanterats.</summary>
    IReadOnlyList<AlternativeSuggestionDto> Suggestions,
    /// <summary>Alternativ som redan godtas för luckan (importerade och godkända).</summary>
    IReadOnlyList<string> Alternatives);
public record AlternativeSuggestionDto(string Answer, int Reports);
public record AddAlternativeRequest(string? Answer);
public record SetDisabledRequest(bool Disabled);

/// <summary>Användarens dagliga påminnelse (ADR 0013). <c>Time</c> är HH:mm i <c>TimeZone</c> (hämtas från inställningarna).</summary>
/// <param name="PushAvailable">Är push påslaget på servern? Annars ska klienten dölja valet.</param>
/// <param name="VapidPublicKey">Serverns publika VAPID-nyckel för webbpush, eller null om push är avstängt.</param>
/// <param name="Devices">Antal enheter som prenumererar.</param>
public record ReminderDto(bool Enabled, string Time, string TimeZone, string? PausedUntil, bool PushAvailable, string? VapidPublicKey, int Devices);

/// <summary>Sätter påminnelsen. <c>PausedUntil</c> (ÅÅÅÅ-MM-DD) är tyst läge; utelämnad eller passerad = ingen paus.</summary>
public record ReminderRequest(bool Enabled, string? Time, string? PausedUntil = null);

/// <summary>En enhets push-prenumeration. <c>Kind</c> är webpush (standard), apns eller fcm; för de två sista är <c>Endpoint</c> enhetens token.</summary>
public record PushSubscriptionRequest(string? Endpoint, string? P256dh, string? Auth, string? Kind = null);

public record PushUnsubscribeRequest(string? Endpoint);

/// <summary>
/// "Ge feedback". <c>Route</c> och <c>Build</c> är skärmen och appversionen (servern rensar dem); enheten läses ur User-Agent på servern.
/// <c>ClozeId</c> och <c>Word</c> är valfria: meningen eller ordet som feedbacken gäller.
/// </summary>
public record FeedbackRequest(string? Kind, string? Message, string? Route, string? Build, long? ClozeId, string? Word);
public record FeedbackContextDto(string? Route, string? Build, string? Device, long? ClozeId, string? Word);
public record AdminFeedbackDto(long Id, DateTime CreatedAt, string Kind, string Message, FeedbackContextDto Context, string? From, bool Handled, DateTime? HandledAt);
public record AdminFeedbackPageDto(IReadOnlyList<AdminFeedbackDto> Items, int Total, int Page, int PageSize, int Unhandled);
