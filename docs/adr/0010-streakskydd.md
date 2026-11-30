# 0010 – Streakskydd, nivåer och prestationer

**Status:** beslutad 2026-11-30.

## Sammanhang
Streaken nollställdes av en enda missad dag, vilket är det som får folk att sluta. Produktägaren vill att spelet ska kännas som något man vill fortsätta med och vara förlåtande:
en missad dag ska inte radera veckors arbete. Samtidigt ska ingenting skada integriteten (inga topplistor, inga jämförelser) och helst ska vi inte lagra mer.

## Beslut
**Allt härleds ur historiken (`ReviewLog` och korten). Ingen ny tabell.** Den enda migreringen är kolumnen `Settings.WeeklyDays` (standard 4) för veckomålet.

### Streak med streakskydd
Ren funktion `Streaks.Compute(speldagar, idag)` (`Cloze.Core/Game`). Dagar är lokala datum i användarens tidszon (`DayWindow`), så sommartid och zoner med halv- och kvartstimmar hanteras av databasen respektive `DayWindow`.
1. Gå igenom speldagarna i ordning. En spelad dag ger streak +1. Vid var 7:e spelad dag i streaken tjänas ett skydd, högst 2 sparade.
2. Mellan två spelade dagar (och fram till i går efter den sista) är varje dag utan svar missad. Missade dagar förbrukar ett skydd var och streaken fortsätter; dagarna räknas inte som spelade.
   Räcker skydden inte bryts streaken: streak 0, skydd 0, och nästa spelade dag startar en ny streak på 1.
3. Idag är aldrig missad. Har man inte spelat än väntar dagen, så streaken är oförändrad tills den är slut.
Resultatet är entydigt: samma historik ger alltid samma svar, och förbrukade skydd är en följd av historiken, inte ett lagrat tillstånd (inget kan hamna ur synk, ångra av en dags enda svar räknar bara om).
Skydd som skulle ha förbrukats men inte räckte räknas inte som använda (ingen "räddning" av en streak som ändå bröts).

Alternativ som valdes bort: lagrad räknare (kan hamna ur synk med ångra och återställning, kräver migrering och bakgrundsjobb), skydd som kan köpas eller fyllas på manuellt (mer yta, mer att förklara).

### Prestanda
Hem anropar `/stats` varje gång. Streaken räknas därför på **speldagar** (högst 400, `StreakHorizonDays`), inte loggrader. På Postgres grupperar databasen
(`date_trunc('day', ReviewedAt AT TIME ZONE tz)`, en rad per dag); på SQLite (tester) och som reserv grupperas i kvartar av UTC-tiden och läggs på lokal dag i appen
(alla zoner ligger på hela kvartar). En test mot Postgres kontrollerar att de två vägarna ger samma resultat över sommartidsbyten och zoner som Kolkata och Kathmandu.
En streak längre än 400 dagar räknas om från horisonten (skydd börjar om vid 0), vilket är medvetet och dokumenterat. Mätning står i slutrapporten och i BACKLOG.

### Nivåer
Nivå n nås vid `5 · avrunda(20 · (n−1)^1,5)` poäng (≈ 100·(n−1)^1,5): nivå 2 vid 100, 5 vid 800, 10 vid 2 700, 20 vid 8 280, 50 vid 34 300. Snabb tidig progression, allt långsammare senare. Namn:
Nybörjare (1–4), Resenär (5–9), Samtalspartner (10–19), Berättare (20–34), Mästare (35+). Servern är facit (`stats.level`); klienten har samma kurva för att räkna ut nivån före en runda
och testar mot samma vektorer (`tests/shared/levels.json`).

### Prestationer
15 stycken, definierade i `Cloze.Core/Game/Achievements.cs` och beräknade i `AchievementService` med billiga aggregeringar (se `docs/API.md`). Avvägningar: ordtrösklar följer nuläget
(ett glömt ord kan ta tillbaka en tröskel) och saknar datum; "perfekt runda" är tio rätta i följd eftersom rundor inte sparas; streakprestationer räknas inom horisonten.
**Firande** sker på klienten: enheten minns vilka prestationer som visats (`kv`, per användare och kurs, rensas vid utloggning). Första gången på en enhet sparas det redan uppnådda som sett utan firande
när en runda börjar, så ingen får en hel samling firad på en gång.

Baslinjen (vad som var uppnått när rundan började) sparas i den sparade rundan (`roundResume`, valfritt fält), så att en återupptagen runda firar det som uppnåddes före omladdningen.
Ordtrösklarna (`words-*`) har inget härledbart datum (kort byter tillstånd utan sparad tidpunkt; rekonstruktionen i `LearnedHistory` är dyr och ungefärlig), så de visas som "Uppnådd" utan datum: känd begränsning.

### Hem på smala eller låga skärmar
Under 360 px bredd eller 600 px höjd flyttas nivå, vecka och streakskydd till ett eget block under kortet, så att "Starta runda" ligger kvar där den låg före (mätt 488 px på 320×568, navigeringen börjar vid ca 500). På större skärmar ligger en kompakt rad i kortet.

### Samspel med förlåtande rättning (ADR 0009)
Spelkänslan bygger på loggrader och poäng. Ett svar med stavfel (`almost`) ger 0 poäng men är en loggrad, alltså en **spelad dag** för streak, veckoprickar och dagsdiagram. Prestationer och nivå bygger på poäng:
ett svar med poäng räknas som rätt (`first-correct`, `perfect-run`, poäng i nivån, 1 000 poäng/dag), så ett stavfel räknas inte som rätt och bryter en följd av tio. Saknad accent ger poäng i båda accentlägena (strikt ändrar bara betyget till Hard), så den räknas som rätt. Testat i `GameGradingInteractionTests`.

### Integritet
Inga topplistor och inga jämförelser. Allt räknas per användare med ordinarie query-filter (`UserId`) och lämnar aldrig kontot.

## Konsekvenser
* Ingen bakgrundsjobb- eller lagringsskuld; reglerna kan ändras genom att ändra en funktion (och då ändras även historiska värden).
* En prestation kan inte "förloras" i klientens firande (sett är sett) men kan försvinna ur listan om dess villkor slutar gälla (ordtrösklar).
* Veckomålet (`weeklyDays`) är en inställning, inte en del av streakregeln: en streak kräver inte att veckomålet nås.
