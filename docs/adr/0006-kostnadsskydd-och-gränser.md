# 0006 – Kostnadsskydd och gränser

**Status:** beslutad 2026-11-30.

## Sammanhang
En oberoende säkerhetsgranskning bevisade att kostnadsbärande och utåtriktade delar var för öppna: 15 samtidiga `POST /explain` med dagsgräns 3 gav 15 anrop till
leverantören (kontrollen och räkningen var åtskilda från skrivningen), registreringen är öppen och e-postverifiering är av som standard, visningsnamnet (fritext) låg
i mejl till valfri adress, containern körde som root, `log`-mejl var standard i compose, och `/reviews` och `/me/export` saknade gräns.

## Beslut
* **Kvoten reserveras före anropet.** Användningsraden (`LlmUsage`) skrivs *innan* leverantörsanropet och uppdateras med tokens efteråt. Kontroll och skrivning sker under ett
  processlokalt lås (`ExplainGate`), och efter skrivningen räknas kvoten om (optimistisk kontroll): hamnar vi över gränsen, till exempel för att en annan instans hann före,
  tas raden bort och anropet nekas. Det kan över-neka vid äkta samtidighet mellan instanser, men aldrig under-neka. Portabelt: bara vanliga frågor, fungerar mot både
  Postgres och SQLite utan advisory locks eller serialiserbara transaktioner och kräver ingen migrering.
* **Misslyckade anrop äter inte kvoten:** raden tas bort om leverantören felar, timar ut eller anropet avbryts (även vid avbrutet HTTP-anrop). En rad som blir kvar efter en
  krasch mitt i ett anrop räknas som använd (försiktigt, kostnaden kan ha uppstått).
* **Global gräns** (`Explain:GlobalDailyLimit`, standard 1000 per rullande 24 timmar, över alla användare) som tak för kostnaden även om någon skapar många konton.
  `429 global_limit_reached`. **Samtidighetsgräns** (`Explain:MaxConcurrent`, standard 4, ingen kö): fler får `429 busy` utan att använda kvot.
* **Förklaringar kräver bekräftad e-post** oavsett `Auth:RequireVerifiedEmail` (`403 email_not_verified`). Cachade förklaringar kräver det också, för enkelhetens skull.
* **Mejl innehåller aldrig visningsnamnet** (hälsning "Hej!"). Visningsnamn: högst 50 tecken, inga styrtecken, radbrytningar eller osynliga tecken (Unicode-kategorierna
  Cc, Cf, Zl, Zp, Co, Cn), blanksteg normaliseras. Valideras i API:t, inte i autentiseringstjänsterna. Mallarnas `name`-parameter är kvar men ignoreras, så anropen
  är oförändrade.
* **Hastighetsgränser per användare** (`Security:UserRateLimitPerMinute`, standard 120) på skrivande endpoints, och `/me/export` högst 1 per minut (Anki-exporten `/me/export/anki`, E2-12, delar den gränsen och har dessutom ett tak på 20 000 rader). Begränsaren ligger nu
  *efter* autentiseringen i pipelinen så att den vet vem som anropar (gränsen för `/auth/*` är fortfarande per IP). Alla 429 har `Retry-After` och svensk text.
  Klientens offlinekö behandlar 429 som "vänta och försök igen", aldrig som ett nekat svar (tidigare kastades alla 4xx).
* **Produktion:** `Email:Provider=log` nekas om inte `Email:AllowLogProviderInProduction=true`. Compose kräver att `EMAIL_PROVIDER` väljs. Containern körs som `app` (inte root).
  OpenAPI-specen serveras bara i Development/Testing. Okända `/api/*`-vägar ger JSON-404. CI har `permissions: contents: read`.

## Konsekvenser
* En pågående förklaring håller sin reservation: samtidiga anrop över gränsen får 429 även om det pågående anropet sedan misslyckas och frigör platsen. Användaren kan försöka igen.
* Gränsen räknas på användarens lokala dygn (tidszon i inställningarna), den globala på rullande 24 timmar (oberoende av tidszon).
* Det processlokala låset gäller en instans. Kör man flera instanser skyddar den optimistiska omräkningen mot över-användning, men samtidighetsgränsen är då per instans.
* Tester av parallellitet kör mot en SQLite-fil (WAL) i stället för den delade minnesanslutningen, som inte tål flera samtidiga kontexter. En motsvarande test körs mot riktig Postgres.

## Valdes bort
* *Postgres advisory lock per användare:* skulle inte fungera i SQLite-testerna.
* *Bara räkna efter anropet:* det var felet som granskningen visade.
* *Räkna in tidigare dygn i den globala gränsen:* rullande 24 timmar är enklare och tidszonsoberoende.
