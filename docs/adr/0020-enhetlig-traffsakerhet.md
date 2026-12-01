# ADR 0020: Enhetlig träffsäkerhet

Status: beslutad (K2). Ersätter de motstridiga träffsäkerhetsreglerna i ADR 0011 ("Svagpunkter"), ADR 0015 (felklassernas population) och ADR 0018 ("Innehållet och hur det räknas", raden om träffsäkerhet, samt öppen fråga 2).
Berör `Cloze.Core.Grading.Accuracy`, `AccuracyQuery`, `StatsService.WeakPointsAsync`, `ErrorStatsService`, `WeekReportService`, `GET /stats/grammar`, `GET /stats/errors`, `GET /stats/week`, klientens "Så räknar vi".
Rättningen (verdict, betyg, poäng, FSRS) och loggraderna är oförändrade; det här gäller bara hur loggrader blir procent.

## Sammanhang

Samma svarshistorik gav olika procent på tre ställen:

| Plats | "Rätt" var | Nämnare |
|---|---|---|
| Veckorapporten (ADR 0018) | `correct`, `alternative`, `accent` (det som gav poäng) | alla svar i veckan |
| Svaga punkter, `/stats/grammar` (ADR 0011) | `correct`, `alternative`, `almost` (man kunde formen); `accent` var miss | svar på grammatikluckor, 30 dagar |
| Dina vanligaste fel, `/stats/errors` (ADR 0015) | ingen procent, men en egen population: allt med en felklass, där även en förlåten saknad accent räknades | klassificerade fel |

Skillnaderna var avsiktliga var för sig (poäng och nivåer; accenten avgör formen i ett tempus; träna det som kan tränas) men tillsammans motsade de varandra: ett stavfel var en träff i grammatiken och en miss i veckan,
en saknad accent tvärtom, och en användare kunde se 80 % på en skärm och 60 % på nästa för exakt samma svar. ADR 0018 lämnade det som öppen fråga. Även avrundningen skilde: veckan avrundade .5 uppåt, grammatiken
använde bankers avrundning (`Math.Round` utan läge: 2,5 % blev 2 %).

## Beslut

**Tre utfall, en funktion.** `Accuracy.Classify(verdict, grammarGap)` i `Cloze.Core` ger `Right`, `Nearly` eller `Miss` för en loggrad, och används av alla tre ställena (via `AccuracyQuery`, som är den enda frågan som gör loggrader till tal).

| Verdict | Vanlig lucka (frekvensord) | Grammatiklucka (`GrammarTag` satt) |
|---|---|---|
| `correct`, `alternative` | rätt | rätt |
| `accent` (saknad accent) | **rätt**: ordet kunde du, och svaret gav poäng (ADR 0009/0010) | **nästan**: accenten är hela skillnaden (entro/entró, ADR 0011) |
| `almost` (stavfel) | nästan | nästan |
| `wrong`, `shown` | fel | fel |

* **Procent rätt = rätt / alla svar** i fönstret (alla loggrader, oavsett läge), avrundat till heltal med .5 uppåt. **Nästan är inte en halv träff:** det räknas inte i procenten men visas bredvid ("3 svar var nästan rätt").
  Skälet till att stavfel inte räknas som rätt: det ger 0 poäng och bryter en följd av tio rätta (ADR 0010), och en nybörjare ska inte tro att ett ord sitter när det skrevs fel. Skälet till att accenten ändå är rätt i vanliga luckor:
  rättningen förlåter den där (Good, ADR 0009) och nivåer och prestationer räknar den som rätt; i en grammatiklucka förlåts den aldrig (ADR 0011), så där är det konsekvent att den inte är rätt.
* **Fönster.** Veckan: måndag–söndag. Svaga punkter: 30 dagar, per grammatikspår (bara svar på spårets luckor). Dina vanligaste fel: 30 eller 90 dagar, alla svar. Samma svar ger alltså samma procent bara inom samma fönster och samma urval; det är det enda som skiljer.
* **Gränser för visning** (påverkar inte siffran): veckan och felstatistiken visar ingen procent under 5 svar (`Accuracy.MinAnswersToShow`), ett grammatikspår visas från 10 svar (ADR 0011).
* **Dina vanligaste fel** får `answers`, `nearly` och `accuracyPct` med samma definition, så att kortet säger "72 % rätt av 180 svar". Själva felklasserna är oförändrade (ADR 0015): `accent` är kvar som klass även när accenten förlåts, eftersom den är värd att träna.
  Det är den enda avvikelsen: felantalet kan vara större än "svar minus rätt" med just de förlåtna accenterna. Det står i "Så räknar vi".
* En loggrad vars lucka inte längre finns räknas som vanlig lucka (vänsterkoppling), så ingen rad försvinner ur nämnaren.
* API: `WeakPointDto.nearly`, `ErrorStatsDto.answers/nearly/accuracyPct`, `WeekReportDto.nearly` (alla tillagda; inget borttaget). `WeakPointDto.correct` betyder nu antalet rätt enligt definitionen.

**Klienten.** "Så räknar vi" (en fällbar förklaring, `HowWeCount`) på de tre ställena: Veckorapportens befintliga "Så räknar vi" (samma text), under Dina svagaste grammatikpunkter och under Dina vanligaste fel. Texten är en enda källa (`lib/accuracy.ts`).

## Konsekvenser

* Siffrorna på Svaga punkter sjunker för den som gör stavfel (de var träffar), och Veckorapporten sjunker något för den som skriver utan accent i grammatikspår. Båda är nu desamma som Statistik visar.
* Förslagen som bygger på Svaga punkter (Dagens runda, Böj verbet, Veckans förslag; trösklarna 75–80 %) flyttas något: stavfel räknas inte längre som träff. Trösklarna är oförändrade; de var en bedömning även tidigare.
* Poäng, betyg, FSRS, nivåer och prestationer rörs inte. Inga migreringar.
* Tester: delade fall (`tests/shared/accuracy-cases.json`: utfallen, avrundningen, fem historiker) körs mot Core (`AccuracyTests`), mot samma historik genom alla tre endpoints (`AccuracyConsistencyTests`, SQLite) och mot Postgres
  (`AccuracyPostgresTests`), och mot mocken (`mock-accuracy.test.ts`). Det visar att samma historik ger samma procent.

## Valdes bort

* **Stavfel som rätt överallt:** skulle göra veckan mer generös men motsäga poäng och prestationer (ett stavfel ger 0 poäng).
* **Saknad accent som rätt överallt:** grammatikens skäl (accenten avgör formen) skulle försvinna, och en elev som aldrig lär sig `habló` skulle se 100 % på pretéritum.
* **Saknad accent som nästan överallt:** straffar den som saknar spanskt tangentbord för något rättningen belönar med full poäng.
* **Halva träffar (t.ex. 0,5 per nästan):** en procent som ingen kan räkna om för hand.
* **Räkna om felklasserna efter den nya definitionen:** klasserna är lagrade vid svar (ADR 0015) och förblir det; bara procenten delas.
