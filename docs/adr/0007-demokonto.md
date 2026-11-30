# 0007 – Tillfälligt demokonto

**Status:** beslutad 2026-11-30. Ska ses över (stängas av) före publik lansering.

## Sammanhang
Produktägaren vill kunna visa och prova appen utan att registrera sig, tills vidare. Ett demokonto är en inloggning som alla som får uppgifterna delar, och det är därför en medveten bakdörr: kontot
har ett lösenord som många känner, och alla som loggar in ser och kan ändra samma data. Säkerhetsgranskningen i [0005](0005-sessioner-och-nycklar.md) visade vad ett slarvigt hemligt värde i en exempelfil kostar,
så poängen här är att göra det på ett sätt som inte går att ärva av misstag.

## Beslut
* **Konfiguration, ingen hårdkodad inloggning.** Kontot finns bara om `Demo__Enabled=true` och adress (`Demo__Email`) och lösenord (`Demo__Password`) kommer från miljön. Inga standardvärden, ingen exempelinloggning i kod,
  docs, tester (utom påhittade testdata i testfabriken) eller `.env.example` (tomma, utkommenterade rader). Påslaget utan adress eller lösenord startar inte API:t.
* **Starkt lösenord utanför Development.** Samma princip som `SecretPolicy`: minst 16 tecken, ingen platshållare, inget vanligt lösenord eller talföljd, inte adressen, inte låg entropi; annars vägrar API:t starta med
  instruktionen `openssl rand -base64 18`. I Development får det vara enkelt.
* **Vanlig användare, ingen schemaändring.** Kontot är en rad i `Users` skapad vid uppstart (verifierad e-post, roll `user`, inskriven i kurserna). Att något är demokontot avgörs av att inloggad e-post är `Demo__Email`: ingen
  kolumn, ingen migrering, och inloggningen går samma väg (och ger samma svar och samma svarstid) som för alla andra. Fel lösenord skiljer sig inte från något annat konto.
* **Aldrig admin.** Adressen tas bort ur `Auth:AdminEmails` i minnet när demot är på, och kontots roll sätts till `user` vid varje start. Admin skulle annars ge besökare tillgång till rapporter och att stänga av meningar.
* **Spärrar.** Radera konto, byta lösenord, byta e-post och *Logga ut överallt* ger 403 ("Det här är ett demokonto"), via ett endpoint-filter. Spärren läggs inte i OpenAPI-kontraktet (inget ska avslöja demot).
  Glömt lösenord skickar inget mejl för kontot. Allt annat fungerar, så att en besökare får prova hela appen. Appen har inga API-nycklar att spärra.
* **Levande, konsekvent data.** Datan byggs av en simulering med de riktiga delarna (FSRS, betygshärledning, poäng) i stället för handskrivna värden eller SQL, så att varje korts tillstånd stämmer med sin `ReviewLog`.
  Tider räknas bakåt från "nu" så att streaken alltid är färsk.
* **Återställning** vid uppstart och kl. 04:00 Europe/Stockholm, så att besökare inte ärver varandras ändringar. Allt är avgränsat till demoanvändarens id; andra användare rörs aldrig (testat). `LlmUsage` raderas inte,
  så att AI-förklaringar som kontot beställt fortsätter räknas mot den globala gränsen (kostnadsskydd, ADR 0006). Förklaringar fungerar annars som för andra verifierade konton.
* **Avstängning.** `Demo__Enabled=false` med `Demo__Email` kvar gör ett tidigare demokonto obrukbart vid nästa start (lösenordet tas bort, sessioner återkallas, bara om visningsnamnet är "Demo"), så att ett stängt demo inte lämnar
  ett inloggningsbart konto med känt lösenord efter sig.

## Kända risker (accepterade, tillfälligt)
* Alla som får lösenordet kan logga in, och lösenordet läcker lätt (skärmdelning, chatt). Det byts genom att ändra `Demo__Password` och starta om; gamla sessioner slutar då gälla.
* Besökare kan, tills nästa återställning, se och ändra varandras ändringar i samma konto.
* Förklaringar kostar pengar. Det globala taket (`Explain__GlobalDailyLimit`) gäller, men ett demo som delas brett kan förbruka det för alla andra användare.
* Per-adress-gränsen (ADR 0005) låter den som känner adressen stänga demoinloggningen en stund med felförsök.
* Någon som registrerat adressen före första start övertas: kontot får då demolösenordet och dess data nollställs.
* Det finns ingen automatisk påminnelse om att stänga av demot: det står i checklistan i `docs/DRIFT.md`.

## Valdes bort
* Ett hårdkodat konto eller lösenord i kod, seed eller migrering: blir publikt känt och följer med varje miljö.
* En kolumn eller roll `demo` i databasen: kräver migrering och gör kontot urskiljbart i fler lager; adressjämförelsen räcker.
* En egen demo-endpoint eller en knapp på inloggningssidan: avslöjar demot och är en ny angreppsyta.
* Handskriven SQL för demodatan: blir lätt inkonsekvent mot FSRS-tillståndet.
