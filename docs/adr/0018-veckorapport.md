# ADR 0018: Veckorapport, "Så gick din vecka"

Status: beslutad (E15-07, bygger på E14-02, E14-03, ADR 0010, 0012, 0015). Berör `WeekReportService`, `WeekWindow`, `GET /stats/week`, `LearnedHistory.LemmasPerWeek`, `CoverageService.ChangeAsync`,
`ErrorStatsService.GetAsync(…, withExamples)`, klientens skärm `/vecka` (`Week.tsx`, `lib/week.ts`) och länken i Framsteg-kortet i Statistik.

## Sammanhang

Statistik har allt som behövs för en veckosammanfattning men visar det som ett dussin kort: streak, poäng, framsteg över 12 veckor, täckning, svagpunkter, fel och prestationer. Det saknas en tydlig bild av *den här veckan*:
gick det bättre än förra veckan, vilka nya ord kom till, vad bör jag göra härnäst. Produktägaren vill ha en kort, vänlig sammanfattning och ETT litet förslag, utan att skapa ett nytt sätt att jämföra sig med andra och utan att kräva ny lagring.

## Beslut

### Veckogräns: måndag–söndag i användarens tidszon

Samma gräns som `perWeek` i `/stats` (ADR 0010: dagar är lokala datum i `AppSettings.TimeZone`). `WeekWindow.For(DayWindow, offset)` ger måndagen, söndagen och veckans start och slut som UTC-tidpunkter via `DayWindow.StartOfDayUtc`
(lokal midnatt omräknad), så att en vecka med sommartidsbyte är 167 eller 169 timmar lång och ett svar 23:59 på söndagen aldrig hamnar i nästa vecka. Veckorna ligger kant i kant (slutet på en är början på nästa). En okänd tidszon faller tillbaka på UTC, som i resten av appen.
Ett svar hör till den vecka dess *lokala* tidpunkt ligger i: samma UTC-ögonblick kan alltså vara söndag för en användare i Stockholm och måndag för en i Auckland, vilket är avsikten.

### Endpoint: `GET /stats/week?offset=0|-1|-2`

En egen endpoint, som `/stats/grammar` och `/stats/errors`: Hem anropar `/stats` och ska inte betala för veckoberäkningen. `offset` är 0 (pågående, standard), -1 (förra) eller -2 (veckan före den); annat värde ger `400`.
Tre veckor räcker för syftet ("hur gick det nyss"); längre bakåt hör till Framsteg-diagrammen (12 veckor). `?course=` som övriga stats. Hela svarsformen står i `docs/API.md`.
**Ingen ny tabell och ingen migrering**: allt härleds ur `ReviewLog`, `Card`, `Word`, `LemmaFrequency` och `Settings`.

### Innehållet och hur det räknas

| Del | Beräkning |
|---|---|
| **Dagar du övat av veckomålet** | Speldagar ur `PlayDays` (en grupperad rad per dag, som Hem). `playedDays` av `weeklyDays`. Dagar som ett streakskydd räddade visas som räddade (streckad ring, text) men räknas inte som spelade, som i veckoprickarna på Hem och Statistik. |
| **Antal svar och träffsäkerhet** | `ReviewLog`-rader i veckan, grupperade på `Verdict`. Jämförs med veckan före. **Rätt = verdict `correct`, `alternative` eller `accent`**, det vill säga svar som gav poäng (ADR 0010: "ett svar med poäng räknas som rätt"; saknad accent ger poäng i båda accentlägena). *(Ersatt av ADR 0020: samma definition som Svaga punkter och Dina vanligaste fel; saknad accent i en grammatiklucka är "nästan".)* Stavfel (`almost`), fel och "visa svaret" räknas inte. Visas först från **5 svar** i veckan; under det är siffran `null` ("för få svar") och ingen jämförelse görs. |
| **Nya ord** | Lemman som var inlärda (Review och stabilitet ≥ 60 dagar, samma definition som `learnedLemmas`) vid veckans slut men inte vid föregående veckas slut. Rekonstruktionen är `LearnedHistory` (ADR/E14-03) över fönstret "veckan före till nu"; `LemmasPerWeek` är samma uppspelning som `CountPerWeek` men ger mängderna i stället för antalet (ett test visar att de har samma storlek). Fönstret måste sluta *nu*, eftersom sista delen i rekonstruktionen alltid är kortens faktiska tillstånd: för en äldre vecka förlängs fönstret till 3–4 veckor, och kostnaden följer det (aldrig hela historiken). Upp till åtta exempel, alfabetiskt (deterministiskt; frekvensordning vore trevligare men kräver en rang per rad). Bruttot räknas: ett ord som glöms och lärs om kan räknas igen, och ett glömt ord drar ned täckningen (se nedan) men inte "nya ord". |
| **Täckningsändring** | Procentenheter av vanlig text (ADR 0012): summan av `Word.FrequencyCount` för de nya lemmana (topp 20 000) minus de som slutat vara inlärda, delat med samma nämnare som `/stats`, två decimaler (`CoverageService.ChangeAsync`). Det räknas bara på de lemman som ändrats (en liten uppslagning), inte om hela täljaren. Nuvarande täckning (`coveragePct`) visas bara för den pågående veckan: **det finns ingen täckningshistorik**, och att dra bort senare ändringar från nuläget för att få en äldre veckas nivå vore falsk precision. `null` om kursen saknar frekvensdata. |
| **Längsta streak** | `streakEnd` = streaken vid veckans slut (pågående vecka: nu) enligt `Streaks.Compute` (ADR 0010). `bestStreak` = längsta streak i historiken (inom `StreakHorizonDays`, 400). `newRecord` = den längsta streaken nåddes under veckan (och är minst tre dagar, så att en tvådagarsstreak hos en ny användare inte kallas rekord). |
| **Prestationer** | `AchievementService` (oförändrad). Med datum: de vars `earnedOn` ligger i veckan. Ordtrösklarna (`words-*`) saknar datum (ADR 0010), men passerandet går att datera till veckan med samma rekonstruktion: antalet inlärda ord vid veckans slut är minst tröskeln och vid föregående veckas slut under den. |
| **Svagaste punkter** | Första raden ur `StatsService.WeakPointsAsync` (30 dagar, minst 10 svar i spåret) och första klassen ur `ErrorStatsService.GetAsync(30)` (minst 10 fel; utan exempel, för det behövs inte). **Bara för pågående vecka**: båda är ett nuläge över ett rullande fönster, och att ge en äldre veckas rapport dagens svagpunkter vore missvisande. |

*Skillnad i träffsäkerhet mot `/stats/grammar` (avsiktlig; **upphävd av ADR 0020**).* Grammatikvyn räknar stavfel som träff och saknad accent som miss, eftersom accenten ofta är hela skillnaden i ett tempus. Veckorapporten utgår från det som gav poäng, i linje med nivåer och prestationer.
De två siffrorna står på olika ställen och beskrivs var för sig ("Så räknar vi" på skärmen); jag valde det framför att ändra någon av dem.

### Förslaget (ETT, deterministiskt)

Bara för pågående vecka (en äldre veckas förslag vore inaktuellt). Första träffen av:

1. **`finish-week`**: veckomålet är inte nått men går att nå (dagar kvar att spela, idag räknad om den inte spelats): "Öva N dagar till i veckan så når du veckomålet."
2. **`days`**: målet nås inte i veckan: "Nästa vecka: öva *spelade + 1* dagar" (högst målet, minst 1): ett litet steg, aldrig ett krav.
3. **`grammar`**: målet nått och svagaste grammatikpunkten under 75 %: "Nästa vecka: ta dig an Pretérito indefinido" (knapp som startar en runda i samlingen).
4. **`errors`**: målet nått och en felklass med minst 30 % av felen: "öva på ditt vanligaste fel, saknad accent" (knapp som startar `errorKind`-rundan, i Skriv för accent och stavfel som "Träna det här").
5. **`days`**: målet nått: "prova *mål + 1* dagar".
6. **`keep`**: redan sju av sju: "fortsätt som nu".

Regelmässighet går före innehåll (1–2 före 3–4): repetition med mellanrum bygger på att man kommer tillbaka, och den som missat sitt veckomål har sällan nytta av en ny grammatikpunkt. Tröskelvärdena (75 %, 30 %, 5 svar) är en bedömning och inte mätta på elever.
Samma text och regler finns i mocken (`web/dev-mock/week.mjs`); elva delade fall i `tests/shared/week-suggestions.json` körs mot servern (`WeekSuggestionTests`) och mocken (`mock-week.test.ts`). Förslaget ändrar aldrig veckomålet (en inställning, E14-02): det är en mening, inte en automatisk ändring.

### Tomt läge

En vecka utan svar (`hasData` falskt) visar ett vänligt tomt läge ("Du har inte övat den här veckan än. En runda på någon minut räcker för att komma igång." respektive "Du övade inte den veckan. Det händer: en ny vecka är en ny chans."), som `role=status`, utan nollor i en tabell.
Förslaget visas ändå för pågående vecka. Under 5 svar visas ingen träffsäkerhet ("För få svar för en träffsäkerhet"), och finns inget att jämföra med står det i ord ("Inget att jämföra med: förra veckan hade för få svar"): inga påhittade jämförelser. Misslyckas hämtningen visas ett felmeddelande med "Försök igen" (rapporten kräver nät).
Nya användare och veckor före kontot fanns ger samma tomma läge, inget fel.

### Integritet och tenancy

Bara den inloggades egna data: `ReviewLog`, `Card` och `Settings` har frågefilter på `UserId`, och rapporten läser bara via dem (och delad korpus: `Word`, `LemmaFrequency`, `Cloze`, som saknar användardata). Inga topplistor, inga jämförelser med andra, ingenting lämnar kontot (ADR 0010).
Test: `One_users_week_never_contains_another_users_data` (en annan användare får tomt svar, även för äldre veckor), samt de delade kontroller som redan gäller varje endpoint (401 utan token, 404 för okänd kurs).

### Var länken sitter

**Länk från Statistik utan att röra `Stats.tsx`:** en knapp "Så gick din vecka" längst ned i Framsteg-kortet (`ProgressCharts`, som bara Statistik använder). Det är den naturliga platsen (veckodiagrammen), kräver ingen ändring i `Stats.tsx`, och påverkar inte Inställningar eller Hem.
Skärmen har en tillbakalänk "← Statistik" och ligger på egen adress (`/vecka`, valet av vecka i `?vecka=-1`) så att den går att länka och ladda om. Ingen femte flik i navigeringen: tre flikar är rätt för en iPhone, och veckorapporten är en djupvy av Statistik, inte ett eget läge.
En framtida påminnelse (se nedan) kan länka direkt till `/vecka`.

### E-post är en uppföljning och är inte byggd

Veckorapport per e-post byggs **inte nu**. Så kan ADR 0013:s bakgrundstjänst skicka den (en skiss, ingenting av detta finns):

* `ReminderScheduler` (en `BackgroundService` med en vaktpost per minut) och `ReminderDispatcher` väljer redan ut användare per lokal tid och skickar högst ett meddelande per dag. Veckorapporten blir en andra "sändningsklass" med egen kolumn
  (`ReminderPreferences.WeeklyReportEmail` och `LastWeeklyReportOn`, eller en egen tabell) och ett urval: lokal dag = måndag, lokal tid ≥ vald tid (standard 08:00), bekräftad e-post, valt "ja", och ingen rapport skickad den här veckan.
* Innehållet är `WeekReportService.GetAsync(courseId, offset: -1)` för användaren (tjänsten är scoped på `ICurrentUser`; dispatchern har redan mönstret att skapa en scope per användare och sätta användaren), renderat till en kort mejltext av samma meningar som klienten (texterna bör flyttas från `lib/week.ts` till servern, eller dupliceras en gång, för att inte glida isär).
* Det kräver SMTP i drift (`IEmailSender`/`SmtpEmailSender` finns, men produktionen kör än så länge `LogEmailSender`), en avanmälningslänk i varje mejl och en ett-klicks-avstängning (`List-Unsubscribe`), ett val i Inställningar (som påminnelsen; **där får jag inte lägga något nu**), och en gräns mot att skicka till adresser som studsar. Ett mejl per vecka är lågt för kostnad och skräppostrisk, men valet måste vara aktivt (opt-in).
* Alternativ som ger mer för mindre: en **push-notis** på måndagen ("Din vecka är klar, se hur det gick") som öppnar `/vecka`, via samma dispatcher och prenumerationer som den dagliga påminnelsen. Ingen e-post, ingen ny tjänst.

## Konsekvenser

* En endpoint, en tjänst och en skärm; inga migreringar, inga bakgrundsjobb, ingen lagring. Reglerna kan ändras genom att ändra en funktion (och då ändras även gamla veckors rapporter).
* `LearnedHistory` fick en andra offentlig metod (`LemmasPerWeek`) med samma rekonstruktion; `CoverageService` fick `ChangeAsync`; `ErrorStatsService.GetAsync` fick en överlagring utan exempel. Befintliga anrop och resultat är oförändrade.
* Kontraktet: `WeekReportDto` (och `WeekDayDto`, `WeekAchievementDto`, `WeekErrorDto`, `WeekSuggestionDto`) i `docs/openapi.json` och `web/src/api/schema.d.ts`; de nullbara objektfälten (`weakGrammar`, `weakError`, `suggestion`) lyfts till `nullable` av `NullableObjectSchemaFilter`, som tidigare bara gällde `coverage`.
  Mocken (`web/dev-mock/server.mjs`) har samma endpoint, validerad mot schemat i `mock-contract.test.ts`.

## Mätt och inte mätt

* **Mätt** (lokal Postgres, två kärnor, bullrig delad maskin, medianer av sju anrop, en användare med 96 000 loggrader över ett år, 8 000 inlärda kort): `GET /stats` 530 ms, `/stats?progress=true` 620 ms, **`/stats/week` 490 ms (offset 0), 485 ms (-1), 465 ms (-2)**. Veckorapporten kostar alltså ungefär som Framsteg-anropet och betalas bara när skärmen öppnas;
  den största posten är att läsa alla inlärda kort (som i Statistik) och listan av prestationer. Ingen optimering gjord; om det behövs är första steget att dela kort- och speldagsläsningen med prestationerna.
* **Inte provat:** riktig iPhone och VoiceOver (kontrollerat: etiketter, rubriknivåer, tryckytor och 320 px i Chromium), riktiga användare (förslagets trösklar och formuleringarna är min bedömning), äldre veckors "nya ord" för användare med loggrader från före `BeforeJson` (de kortens tillstånd byter vid sista repetitionen, som i Framsteg).
* **Känd begränsning:** "nya ord" och täckningsändring för en äldre vecka är en rekonstruktion (som `perWeek`): "kan redan" dateras till nästa svar eller kortets sista repetition. Pågående veckas siffra är exakt mot nuläget.

## Öppna frågor

1. **Veckorapport per e-post (uppföljning):** ska den byggas, och i så fall som mejl eller som måndagsnotis? Kräver SMTP i drift och ett val i Inställningar (se ovan).
2. **Träffsäkerhet:** två definitioner. *Besvarad av ADR 0020: de är förenade.*
3. **Förslagets trösklar** (75 %, 30 %, 5 svar) och om "regelmässighet först" är rätt prioritering bör följas upp med riktiga användare.
4. **Veckomålet i förslaget:** ska "prova 5 dagar" ha en knapp som höjer `weeklyDays`? Avstod: det vore en ändring i Inställningar (inte min yta) och en automatik användaren inte bett om.

## Valdes bort

* **Egen sparad rapport per vecka (en tabell med ögonblicksbilder):** exakt facit för äldre veckor, men lagring, migrering, ett bakgrundsjobb och fel som hamnar ur synk. Rekonstruktionen finns redan och räcker.
* **Fler veckor än tre (offset till -11):** diagrammet i Statistik täcker 12 veckor; rapporten är för "nyss".
* **Veckodag och tidszon som kunden skickar:** servern är facit för tidszonen (`Settings.TimeZone`), så klient och server kan inte vara oense om vilken dag det är.
* **En femte flik "Vecka" i navigeringen:** trängre på 320 px och fel nivå; det är en djupvy av Statistik.
* **Rangordnade förslag (flera):** ETT förslag är poängen; flera blir en lista att prioritera.
* **LLM-formulerade sammanfattningar:** kostnad, icke-determinism och ingen nytta när meningarna är få och fasta.
