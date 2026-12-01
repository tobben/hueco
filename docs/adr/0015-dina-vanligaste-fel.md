# ADR 0015: Dina vanligaste fel

Status: beslutad (E15-04, bygger på E14-04 och ADR 0009/0011). Berör `Cloze.Core.Grading.ErrorClassifier`, `ReviewLog` (migreringen `ErrorKinds`), `ReviewService`, `ErrorStatsService`,
`GET /stats/errors`, `GET /session?errorKind=`, klientens Statistik (`ErrorsCard`) och rundans `?errorKind=`.

## Sammanhang

Statistik visar svagaste *grammatikpunkter* (`/stats/grammar`) men inte *vad för slags* fel man gör: att man missar accenter, böjer verb i fel tempus eller förväxlar *por* och *para* syns inte,
och "Träna mina svåra ord" väljer kort efter FSRS-svårighet, inte efter felets art. Produktägaren vill att det ska synas exakt vad som bör tränas, utan språkmodell och utan att rättningen ändras.

## Beslut

**Felklasser, deterministiska.** Nio klasser (sluggen är det som lagras och går över tråden): `accent`, `typo`, `tense`, `person`, `inflection`, `ser-estar`, `por-para`, `other-word`, `wrong`.
Reglerna (i `ErrorClassifier.Classify`, en ren funktion av läge, verdict, svar, facit och `ErrorFacts`):

| Verdict ur rättningen | Klass |
|---|---|
| `accent` (saknad eller fel accent, även när den förlåts) | `accent` |
| `almost` (stavfel inom toleransen och inte ett känt ord) | `typo` |
| `wrong`, grammatikspåret `por-para`, svaret är *por* eller *para* och inte facit | `por-para` |
| `wrong`, svaret är en form av samma lemma som luckan, annat tempus/modus/verbform (`Mood`, `Tense`, `VerbForm` skiljer) | `tense` |
| `wrong`, samma lemma, samma tempus, annan person eller annat tal | `person` |
| `wrong`, samma lemma, ingen skillnad i böjning (eller böjning saknas) | `inflection` |
| `wrong`, spåret `ser-estar`, svaret är en form av det andra verbet | `ser-estar` |
| `wrong`, svaret är ett känt ord (ordlistan, eller i Flerval alltid) men inget av ovan | `other-word` |
| `wrong` annars | `wrong` |
| `correct`, `alternative`, `shown`, och alla svar i Översätt och Diktamen | ingen klass |

*Samma lemma* avgörs av tabellen `Words` (`CourseId`, `Lemma`, `Form`): svaret slås upp som `Form` för luckans lemma (för ser/estar även `ser` och `estar`). Böjningen hos den skrivna formen är `Cloze.Morph` på en lucka som har den formen;
facits böjning är `Cloze.Morph` på luckan. Saknas någondera (formen är inte en lucka i datat) kan tempus och person inte avgöras och klassen blir `inflection` i stället för att gissas. `Person=1/3` räknas lika med en
person i mängden (imperfektformen *hablaba* är både 1:a och 3:e person). Tempus avgörs före person. Accent är en felklass även när accenten förlåts (ADR 0009: räknas som rätt och ger Good): det är ändå
något man bör träna, och klassen påverkar inte betyget.

**Lagras vid svar, inte räknas om.** `ReviewLog.ErrorKind` (nullbar `varchar(16)`, migreringen `ErrorKinds`, ingen default, inget index: `(UserId, ReviewedAt)` räcker och loggen filtreras på fönstret först). Skälen mot att räkna ur `Answer` vid läsning:
1. Underlaget (lemma, `Morph`, ordtabell, ordlista, spår) ändras när importen körs om; en lagrad klass är det som *rättades då*, och en statistik som ändrar sig av en import vore förvirrande.
2. Kostnaden: klassificeringen behöver uppslag mot `Words` (och `Clozes`) per fel. Vid svaret är det ett indexuppslag (`CourseId, Lemma, Form`) och bara vid `wrong`; vid läsning vore det en join per loggrad i fönstret.
3. Statistiken blir en enkel gruppering.
Priset: **gamla rader har ingen klass och räknas inte om** (avsiktligt; tomt läge säger det). Och en förbättrad regel gäller bara nya svar.

*Ändrar inget i rättningen.* Klassificeringen körs efter `AnswerChecker.Grade` och `RatingDeriver.Derive`, läser bara, och dess resultat går bara till `ReviewLog.ErrorKind`. Ett undantag i klassificeringen (till exempel ett databasfel i uppslaget)
fångas och ger bara `null`: ett svar förloras aldrig av att felanalysen misslyckas. Verdict, betyg, poäng och schemaläggning är oförändrade (test: `The_error_class_is_logged_at_answer_time_and_never_changes_verdict_rating_or_points`).

*ADR 0020: `/stats/errors` har fått `answers`, `nearly` och `accuracyPct` med samma träffsäkerhetsdefinition som veckan och Svaga punkter. Felklasserna nedan är oförändrade.*

**`GET /stats/errors?days=30|90`.** Gruppering av `ErrorKind` för användaren och kursen, högst fem klasser, flest först, `sharePct` av *alla* klassificerade fel i fönstret, upp till tre exempel per klass
(en per lucka, senaste först; meningen med luckan, det som skrevs och facit). **Minst 10 fel** i fönstret krävs: under det är `enough` falskt, `kinds` tom och `total` antalet hittills.
Varken fördelningen eller exempel visas under gränsen (färre fel säger mer om slump än om mönster). Egen endpoint, som `/stats/grammar`, i stället för fält i `GET /stats`: Hem anropar `/stats` och ska inte betala
för en gruppering och exempel som bara Statistik visar. Ingen ny tabell. Isolering: `ReviewLog` har frågefilter på användaren; exemplens meningar är korpusens och delas av alla, svaren är användarens egna.

**Klient.** Avsnittet "Dina vanligaste fel" i Statistik (`ErrorsCard`), under grammatiksvagpunkterna. Per klass: rubrik (h3), "12 fel · 34 % av dina fel" som text (stapeln är dekor, `aria-hidden`), förklaring, fällbara exempel
(native `<details>`: tangentbord och VoiceOver sköter det, ingen egen JavaScript) och "Träna det här" med VoiceOver-etiketten "Träna det här: Accent". Val av period (30/90 dagar) som två knappar med `aria-pressed`.
Tomt läge är en `role=status` som säger hur många fel som krävs, hur många som räknats och att svar från före funktionen inte räknas. Alla tryckytor är minst 44 px, ingen `:hover`, text bryts (`overflow-wrap`) så 320 px ryms,
safe areas ärvs från sidan. Misslyckas hämtningen visas avsnittet inte alls (övrig statistik berörs inte).

**Träna det här.** `GET /session?errorKind=<klass>` (eget valfritt fält; `collection` och `focus` oförändrade, kombination med dem ger `400`, liksom en okänd klass): luckorna där just det felet gjorts senaste 90 dagarna,
flest fel först, sedan senaste, högst `size`; bara kort användaren har, aldrig avstängda eller dolda luckor; oberoende av förfallodatum och dagens gränser (som `focus=hard`), och svaren räknas som vanliga.
Implementerat som en egen metod (`SessionService.BuildErrorPracticeAsync`, i en egen fil, klassen gjord `partial`) och en gren som returnerar tidigt i endpointen, så att "Smart runda" (E15-05) och den här inte delar kod.
Klienten bär fältet i adressen `?errorKind=`, i förhämtningsnyckeln och i den sparade rundans nyckel (en avbruten felträning återupptas inte som en vanlig runda och tvärtom).
Läge: accent och stavfel startar alltid i **Skriv** (Flerval visar rätt stavning, så de kan inte tränas där); övriga klasser följer användarens läge, utom Lyssna/Översätt/Diktamen som ersätts av Skriv (de fångar inte felet).
Efter rundan: "Mer träning på det här" (samma luckor igen: felen ligger kvar i loggen i 90 dagar, så det är avsiktligt tills nya rätta svar gör att felet blir ovanligare).

## Konsekvenser

* En migrering (`ErrorKinds`, en nullbar kolumn). Äldre loggrader har `NULL` och räknas inte; ingen databearbetning.
* `ErrorKind` ingår inte i dataexporten (`/me/export`): den är härledd ur `Answer` och facit, och kontraktet ändras inte. Går att lägga till om användare önskar det.
* Mocken (`web/dev-mock`) har samma klassificerare (`classifyError`); delade fall i `tests/shared/error-cases.json` körs mot servern (`ErrorClassifierTests`) och mocken (`mock-errors.test.ts`).
* Ingen språkmodell, ingen extern tjänst, ingen ny kostnad. Uppslaget vid `wrong` är två små indexfrågor.
* `/session` fick ett fält till (`errorKind`), `SessionService` blev `partial`, `roundQuery`, `api.session`, `sessionCacheKey` och `RoundKey` fick ett valfritt fält. Äldre klienter påverkas inte.

## Mätt och inte mätt

* **Inte mätt** på riktiga användarsvar: det finns inga loggade svar att mäta fördelningen mot (E14-12). Särskilt oklart är hur ofta `tense`/`person` faller tillbaka på `inflection` eller `other-word`
  för att den skrivna formen inte finns som lucka i `Words`/`Cloze.Morph` (ordtabellen har bara former som blivit luckor, ADR 0009). Det är avsiktligt säkra riktningen (ingen gissning), men det kan göra
  `tense`/`person` ovanligare än de egentligen är. En mätning bör göras när det finns riktiga svar; en möjlig förbättring är att slå upp lemma ur `KnownForms` med en lemmatisering i importen.
* Klassificeringsreglerna är testade med 49 delade fall (svenska och spanska ord, accenter, ñ, versaler, blanksteg, NFD, alla klasser, och att Översätt/Diktamen aldrig klassas) och ytterligare enhetstester;
  det är mitt val av gränsfall, inte en granskning av en språkkunnig.

## Valdes bort

* **Räkna om ur `Answer` vid varje läsning:** dyrt (join per rad) och instabilt (siffrorna ändras av en ny import). Se ovan.
* **Räkna om gamla rader:** underlaget (vilken lucka, vilket spår, vilken ordlista) är inte det som gällde då; en omräkning vore falsk precision. Tomt läge förklarar.
* **LLM-klassificering:** kostnad, icke-determinism och ingen nytta: reglerna ovan täcker det en nybörjare behöver se.
* **Klass för Översätt och Diktamen:** svaret är en hel mening; vilket ord som var "felet" är oklart. Diktamen har redan ordvis markering. Kan komma senare.
* **En egen tabell för felmönster:** onödig, `ReviewLog.ErrorKind` räcker och raderas med kontot som övrig logg.
* **Fält i `GET /stats`:** Hem anropar den och ska inte få en gruppering och exempel som bara Statistik visar.
* **Skicka alla klasser, inte bara fem:** fem ryms på 320 px och räcker för att peka ut vad som ska tränas; resten är "svans" med få fel.
* **`focus=errors` som värde på `focus`:** `focus` bär redan `hard` och skulle krocka med "Smart runda"; ett eget fält är fristående.
