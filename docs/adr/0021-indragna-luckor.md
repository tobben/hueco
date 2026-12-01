# ADR 0021: Indragna luckor (`Cloze.RetiredAt`)

Status: beslutad (R3). Löser punkt 7 i `docs/CONTENT-QUALITY.md` ("Dra tillbaka luckor som redan är inlästa").
Berör `Cloze` (+ migreringen `ClozeRetired`), alla frågor som väljer luckor i `Cloze.Api`, `LoadStep`, `RetireStep` och kommandot `retire` i importern.
API-kontraktet är oförändrat (inget fält, ingen ny väg): indragning är internt.

## Sammanhang

`load` lägger till och uppdaterar men tar aldrig bort. Efter E16 (strängare importregler) ligger därför 125 meningar med svordomar och 4 003 luckor utanför urvalet kvar i databasen och serveras
fortfarande. Att radera dem går inte: kort, `ReviewLog` och statistik hänger på `ClozeId`, och historiken ska fortsätta räknas.

## Beslut

**En nullbar tidsstämpel, `Cloze.RetiredAt`.** Null = aktiv. Satt = luckan serveras aldrig som ny, i någon sessionstyp. Ingen radering, inga kortändringar. Kolumnen har ingen default (befintliga rader är aktiva).
Vi valde en tidsstämpel framför en bool för att kunna se *när* en körning drog tillbaka vad (felsökning, ångra en körning med `UPDATE … WHERE "RetiredAt" = '<tid>'`). Ingen orsakskolumn: orsaken räknas fram när det behövs (se `retire --dry-run`).
`Cloze.Disabled` (administratörens avstängning av en rapporterad mening) och `HiddenCloze` (användarens egen) är separata och ändras inte: en mening kan vara både avstängd och indragen, och importen rör aldrig `Disabled`.

**Ett filter per fråga, inte ett globalt frågefilter.** Dolda luckor (`HiddenCloze`) hanteras med ett villkor `!db.HiddenClozes.Any(…)` i varje frågeväg, och `Disabled` likadant. Ett globalt EF-filter på `Cloze` skulle också ta bort
kort på indragna luckor ur Statistik, Export och Anki-export (filtret slår igenom navigeringen `Card.Cloze`), vilket är precis det vi inte vill. Därför lägger vi `z.RetiredAt == null` bredvid varje `!z.Disabled` som väljer vad som *visas eller räknas som kommande*:

| Fråga | Indragna |
|---|---|
| Vanlig runda, alla lägen (Flerval, Skriv, Lyssna, Översätt, Diktamen), samling, grammatikspår, `mina-ord` (nya kort, `NewQuery`) | aldrig |
| Förfallna kort (`DueQuery`: rundor, Dagens runda, "väntar", påminnelsen) och svåra ord (`focus=hard`) | aldrig |
| Dagens runda (`SmartRoundService`: förfallna, svaga spår, sedda, nya, mina ord) | aldrig |
| Träna felmönster (`errorKind=`), "Böj verbet" (`ConjugationService`), nivåtestet (`PlacementService`) | aldrig |
| "Mina ord" (antal meningar, samlingens summa), samlingarnas `total` (för luckor utan kort), `stats.tomorrow` och `newRemaining`, "Dina vanligaste fel": exempelmeningarna | aldrig |
| Demokontots simulering | aldrig |
| Statistik som härleds ur `ReviewLog` och kort (ström, inlärda, träffsäkerhet, retention, poäng, veckorapport, svåraste ord, `learned`/`seen` per samling) | **räknas som förut** |
| `GET /me/export` (kort, repetitioner, anteckningar, dolda) | **oförändrad** |
| Anki-export, omfång `learned`/`seen`/`hard` | **behåller** indragna luckor man redan har kort på |
| Anki-export, omfång `collection` (hel samling, även osedda) | tar inte med indragna |
| Adminvyn för rapporter | visar allt (en indragen mening kan vara rapporterad) |

Motiveringarna: ett kort man redan övat är ens egen historik och ska finnas i exporten (annars försvinner en inlärd mening ur Anki utan att användaren gjort något). Indragna kort ska däremot inte dyka upp som förfallna eller
räknas som "väntar", så en användare med 200 förfallna kort på indragna luckor får inte en hög man aldrig kan tömma: de ligger kvar i databasen, men ingen fråga bygger en runda på dem. En runda som redan hämtats kan fortfarande
besvaras (`POST /reviews` kontrollerar inte indragning), så ingen förlorar ett svar. Samlingens `total` räknar en indragen lucka om användaren har ett kort på den, så att `seen` aldrig överstiger `total`.

Ett vaktprov (`RetiredClozeApiTests.Every_query_that_leaves_out_disabled_clozes_also_considers_retirement`) misslyckas om en rad i API-koden nämner `.Disabled` utan `RetiredAt`, så en ny frågeväg kan inte glömma indragningen.

**Importen drar tillbaka och återställer, idempotent.** `RetireStep` delas av `load` och kommandot `retire`.
- `load` jämför efter inläsningen databasens luckor i kursen med det inlästa urvalet, med samma nyckel som `load` redan matchar på (mening, samling; det är det unika indexet) och bara i de samlingar filen innehåller
  (kör man inte `grammar` rörs inte `gram-*`). Luckor som saknas i urvalet får `RetiredAt = nu`; en lucka som finns i urvalet igen får `RetiredAt = null`. En redan indragen lucka stämplas aldrig om och en körning utan ändringar skriver ingenting.
  Att en lucka byter svar nollställer kortet som förut, oberoende av indragning.
- **Blocklistan** (`ContentRules.Assess`: spanska och engelska, `Blocked`, samt `Sensitive` utan `--allow-sensitive`; `IsBlockedWord` på svar och distraktorer) drar tillbaka luckor även när de fortfarande ligger i urvalet (gammal fil, `--allow-sensitive` ändrad),
  och en blockerad lucka återställs aldrig bara för att den ingår i urvalet. Orsaker i rapporten: blockerad mening, blockerat ord (svar/distraktor), ingår inte längre i urvalet.
- **Skydd:** en körning som skulle dra tillbaka mer än 30 % av kursens aktiva luckor gör ingenting (och säger det), om inte `--force-retire` anges. Ett felaktigt tomt eller trunkerat urval ska inte tömma appen. Återställning (att luckor kommer tillbaka) är alltid tillåten.
  Skyddet gäller också `retire --blocklist`.
- **Flaggor:** `load --no-retire` drar inte tillbaka något (men återställer luckor som kommit med igen: de serveras ju förut). `load --legacy` (som i `cloze --legacy`: reglerna var av när filen byggdes) prövar inte blocklistan och drar inte tillbaka något.
  `--allow-sensitive` följer `cloze`.
- **Kommandot `retire`:** `retire --blocklist [--dry-run]` använder bara reglerna mot databasen och kräver inga arbetsfiler; `retire [--dry-run]` jämför också mot urvalet i `--work` (samma grindar som `load`: mening finns och kvalitet över gränsen).
  `--dry-run` skriver antal per orsak och antal som skulle återställas, och ändrar ingenting. Kommandot migrerar inte databasen: kolumnen måste finnas (starta API:t eller kör `load` en gång efter uppdateringen).
  `retire --blocklist` återställer aldrig något (urvalet är okänt); återställning sker via `load`.

**Admin:** ingen ändring av adminvyn och inget nytt fält (kontraktet rörs inte). Antalet indragna per orsak ser man med `retire --dry-run`, och det totala med `SELECT count(*) FROM "Clozes" WHERE "RetiredAt" IS NOT NULL`. En rad i adminvyn är en möjlig uppföljning om någon efterfrågar den.

## Konsekvenser

* Migreringen är en nullbar kolumn utan default: snabb på stora tabeller och återställbar (`Down` tar bort kolumnen). Kör `ANALYZE "Clozes";` efter en stor indragning (docs/DRIFT.md).
* Ingen index på `RetiredAt`: villkoret används tillsammans med kurs, samling och rang, och de flesta luckor är aktiva. Läggs till om en fråga visar sig långsam.
* En indragen lucka som fått ett kort kan fortfarande dyka upp i `GET /me/export` och i Anki-exporten av sedda kort. Det är avsiktligt (se tabellen), men betyder att en svordom man redan övat finns kvar i ens egen export.
* `StaleClozes` i `load`-sammanfattningen betyder fortfarande "ingår inte längre i urvalet" (oavsett om de nu dragits tillbaka).

## Öppna frågor

* Ska en användare få veta att ett kort dragits tillbaka (till exempel en rad i Statistik), eller räcker det att det slutar komma? Nu: tyst.
* Ska en indragen lucka som tidigare var rapporterad räknas som löst i adminvyn? Nu: oförändrat.
