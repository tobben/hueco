# ADR 0027: Ordförrådet över tid och produktmått

Status: beslutad (E14-03 och E14-12, bygger på ADR 0010, 0012, 0018). Berör `ProgressSnapshot` (tabellen `ProgressSnapshots`), `ProgressService`, `CoverageService.MeasureAsync`,
`ProductMetricsService`, `GET /stats/progress`, `GET /admin/metrics`, klientens kort "Ord du kan" i Statistik > Framsteg (`VocabProgress`, `lib/vocabProgress.ts`) och adminfliken Mått (`/admin/matt`).

## Sammanhang

Man stannar när man ser sig bli bättre. Statistik visade inlärda ord per vecka (rekonstruerat ur svarsloggen, ADR 0010) och täckningen i nuläget, men ingen historik för täckningen och ingen uppskattning av
ordförrådet över tid. Produktägaren saknade siffror om hur appen används: aktiva användare, om nya användare kommer tillbaka och hur länge man studerar.

## Beslut

### En ögonblicksbild per dag

`ProgressSnapshots`, nyckel (`UserId`, `CourseId`, `Date`), där `Date` är användarens lokala dag. Fält: `KnownLemmas`, `EstimatedVocab`, `CoveragePct`, `RetentionPct`, `StudyMinutes`, `UpdatedAt`.
Bara antal och procent, inga ord. Frågefiltret per användare gäller; raderas med kontot (kaskad) och ingår i `GET /me/export` (`progress`).

**Skrivs lätt, inget bakgrundsjobb.** `ProgressService.EnsureTodayAsync` körs efter varje sparat svar (ett primärnyckelsuppslag; klart om dagens rad är yngre än 30 minuter) och när `GET /stats/progress` anropas.
Första svaret en dag skapar raden, därefter uppdateras den högst var 30:e minut, så dagens bild slutar på dagens sista uppdatering. Ett konto utan kort får ingen bild. Ett fel i skrivningen sväljs: ett sparat svar eller
en sida får aldrig falla för att bilden misslyckades; en kapplöpning (två anrop skapar samma rad) löses av nyckeln, den andras rad gäller.

### Definitioner (deterministiska)

* **`KnownLemmas`** = antal lemman med minst ett kort i tillstånd Review och stabilitet minst `Mastery.LearnedStabilityDays` (60 dagar). Samma definition som "Inlärda ord" i Statistik och som täckningen (ADR 0012),
  så att det inte finns två olika "ord du kan". Ett kort i Learning räknas aldrig, hur hög stabiliteten än är. Stabiliteten 60 räknas (gränsen är "minst"), 59,9 gör det inte.
* **`CoveragePct`** = andelen av löpande text som de inlärda lemmana täcker (samma beräkning som `coverage` i `/stats?progress=true`: summan av `Word.FrequencyCount` över de inlärda lemman inom topp 20 000, delat med
  summan över hela listan). Null om kursen saknar frekvensdata (`LemmaFrequencies` tom).
* **`EstimatedVocab`** = `max(KnownLemmas, StartRank + antal inlärda lemman med frekvensrang över StartRank)`. `StartRank` (`UserCourse.StartRank`) är där nya kort börjar: placeringstestet (E14-01) och
  användaren har valt att hoppa över de vanligaste orden eftersom de redan kan dem, så de räknas som kända utan att ha övats. Utan placering är `StartRank` 0 och uppskattningen är bara de inlärda lemmana.
  Det är en uppskattning med två kända fel åt olika håll: ord man kan men aldrig övat (utanför det överhoppade huvudet) saknas, och ett för optimistiskt placeringstest ger för många. Klienten avrundar till närmaste
  tiotal (från 100) och kallar det "uppskattning".
* **`RetentionPct`** = andelen svar på redan sedda kort (inte nya) de senaste 30 dagarna som inte var Again, avrundat. Samma som `retentionPct` i `/stats`. Null utan sådana svar.
* **`StudyMinutes`** = summan av svarstiderna (`ReviewLog.ElapsedMs`) för den lokala dagen i minuter, med en decimal. Varje svar räknas högst 120 sekunder, så en uppslagen flik inte ger timmar. Det är tiden man tittar på
  frågor, inte klocktid i appen.

### `GET /stats/progress?days=90`

`days` 1-730 (standard 90), annars `400`. Svar: `{ points: [{ date, knownLemmas, estimatedVocab, coveragePct, retentionPct, studyMinutes }] }`, äldst först, bara dagar med aktivitet. Tomt för ett nytt konto.
Läsgränsen (`UserReads`) gäller. `?course=` som övriga stats.

### Klienten

Kortet "Ord du kan" i Statistik > Framsteg (på bred skärm i samma rutnät): rubriken `~1 450 ord du kan · +120 senaste månaden`, en linje i ren SVG (x efter datum, y efter uppskattningen, skalan börjar inte på noll
så att ändringar syns), meningen "Om texten du läser: du förstår ungefär X % av orden i vanlig text" om täckning finns, en tabell och "Så räknar vi". Ändringen jämförs med bilden som är minst 30 dagar gammal,
annars med den första om det är minst en vecka emellan, och visas annars inte. Ett nytt konto får en inbjudan utan graf; med en enda bild visas siffran men ingen linje. Inga nya paket.

### Produktmått för ägaren: `GET /admin/metrics` (admin)

Bara aggregat. Allt räknas ur `ReviewLogs` och `Users.CreatedAt` (som redan finns); ingen ny insamling, ingen tredje part, ingen cookie, ingen enhetsidentitet. Svaret innehåller varken e-post, namn eller id.
Läsningen förbi användarfiltret (`IgnoreQueryFilters`) finns bara i `ProductMetricsService`, bakom `admin`-policyn. Demokontot och gammal-data-användaren räknas inte. Dagar och veckor är UTC (veckan börjar måndag).

* **Aktiva användare** 1/7/30 dagar: användare med minst ett svar de senaste 24 timmarna / 7 / 30 dagarna.
* **Retention dag 1/7/30**: för de som registrerat sig de senaste 90 dagarna, andelen som svarade *just* dag N efter registreringsdagen, av dem vars dag N redan tagit slut (en pågående dag räknas inte).
  Totalt och per registreringsvecka (de åtta senaste). Null när ingen hunnit så långt.
* **Studietid per vecka**: de fyra senaste veckorna (UTC), antal aktiva och medianen över aktiva av summerad svarstid (varje svar högst 120 s).

Vyn är fliken Mått (`/admin/matt`) bredvid Rapporter och Feedback.

## Konsekvenser

* En rad per aktiv dag och användare (några hundra byte): högst 365 rader om året för den som övar varje dag.
* Historiska dagar från före funktionen saknas; kurvan börjar den dag man först är aktiv efter uppgraderingen. Veckodiagrammet "Inlärda ord" (rekonstruerat) finns kvar och kompletterar.
* Dagens bild slutar på dagens sista uppdatering: svar efter den sista uppdateringen men före midnatt syns först i nästa dags bild (och i veckodiagrammet).
* Måtten för ägaren mäter aktivitet i svarsloggen, inte besök: någon som öppnar appen utan att svara räknas inte som aktiv. Det är avsikten (aktiv = övat).
