# 0005 – Sessioner, roller, nycklar och hastighetsgränser

**Status:** beslutad 2026-11-30. Ersätter punkten om rollen i token i [0004](0004-konton-och-datamodell.md).

## Sammanhang
En oberoende säkerhetsgranskning hittade bevisade brister i autentisering och sessioner: en publikt känd signeringsnyckel (den i `.env.example`) fungerade i produktion och gav admin,
första registreringen kunde ta över gammal data, admin delades ut utan verifierad e-post, access-tokens överlevde utloggning i upp till en timme, hastighetsgränsen var bara per IP,
`forgot-password` avslöjade om ett konto finns via svarstiden, och klienten lämnade data kvar efter utloggning.

## Beslut
* **Hemligheter:** utanför Development vägrar API:t att starta med en känd platshållare eller låg entropi i `Auth:SigningKey` (färre än 16 unika tecken, ett upprepat block, eller ett av de kända orden), och med ett platshållar-
  eller standardlösenord i databasens anslutningssträng. Felmeddelandet säger hur man skapar en bra nyckel. `.env.example` har tomma värden, så att `docker compose` (`:?`) stoppar tidigt.
  Development och testerna får använda en känd testnyckel.
* **Övertagande av gammal data är av som standard** (`Auth:AdoptLegacyData=false`). Det är en engångsåtgärd vid uppgradering: slå på, registrera ägarkontot, slå av.
* **Admin kräver verifierad e-post och räknas ut vid varje anrop.** `role` finns inte längre i access-token, och en roll-claim i en äldre token skrivs över. Effektiv roll = adressen står i
  `Auth:AdminEmails` och `EmailVerifiedAt` är satt. Kolumnen `Users.Role` används inte för behörighet (den visas som den effektiva rollen i API-svaren).
  Konsekvens: en adress som tas bort ur listan förlorar admin vid nästa omstart (konfigurationen läses via `IOptions`), och verifiering ger admin utan ny inloggning.
* **Access-token ogiltigförklaras direkt.** `User.SessionsValidFrom` (en migrering) sätts vid *logga ut överallt*, lösenordsbyte och lösenordsåterställning. Token bär `iat` och jämförs mot värdet vid varje
  anrop (användaren läses redan, så ingen extra fråga). Jämförelsen sker på hela sekunder: en token utfärdad samma sekund *efter* återkallelsen (sessionen som lösenordsbytet ger) accepteras, till priset att en token utfärdad
  *tidigare under samma sekund* överlever den sekunden. Tokens utan `iat` (äldre version) avvisas en gång, och klienten förnyar. En vanlig enskild utloggning återkallar bara den enhetens refresh-token.
  Flera instanser med klockskevning större än en sekund kan ge motsvarande fönster: håll klockorna synkade (NTP). Radering av konto behöver ingen uppdatering: kontot (och därmed varje token) finns inte längre.
* **Hastighetsgränser:** IP-nyckeln aggregerar IPv6 per /64 och packar upp IPv4-mappade adresser. `/login` och `/forgot-password` har dessutom en gräns per normaliserad e-post (10 per 15 min, svar 429 med
  `Retry-After`), och `/auth/refresh` en egen, högre budget (60 per minut) så att förnyelser och inloggningar inte stryper varandra. Per-adress-gränsen är ett fast fönster i minnet (en instans) och räknar alla försök.
  **Avvägning:** den som vet en adress kan hålla inloggningen för den adressen stängd genom att fylla budgeten. Vi accepterade det eftersom alternativet är obegränsad gissning över många IP-adresser; IP-gränsen och
  starka lösenord kvarstår, och blockeringen släpper efter 15 minuter. En delad lagring (Redis) behövs först vid fler än en instans.
* **Mejl i bakgrunden.** En begränsad kö (`Channel`, 1 000 jobb) och en `BackgroundService` skickar verifierings- och återställningsmejl; `forgot-password` köar hela jobbet (uppslag, token, mejl) och svarar 204 direkt,
  så att varken SMTP-tid eller databasarbete skiljer känd från okänd adress. Fel loggas med typ och ämne men utan adress och länk. Full kö släpper jobbet (loggas). Mejl i kön när processen stoppas går förlorade.
* **Utloggning på klienten rensar enhetens data** (cachade rundor, sparad runda, vald samling) men **behåller osynkade svar** i offline-kön: de synkas först om nätet finns, annars ligger de kvar märkta med användarens id och
  skickas bara när det kontot loggar in igen. Användaren får veta hur många som väntar. Enhetsinställningar (tema, API-adress) rensas inte, och en session som går ut av sig själv rensar inte cachen.

## Konsekvenser
* Äldre access-tokens avvisas en gång vid uppgraderingen (saknar `iat`); klienten förnyar utan att användaren märker det.
* Testfabriken sätter nyckeln via `UseSetting` (Program.cs läser nyckeln före sena konfigurationskällor) och väntar in bakgrundskön när testet läser `Emails`.
* Inte gjort: delad hastighetsgräns mellan instanser, kontolåsning med eskalerande väntetid, mejlkö som överlever omstart (outbox i databasen), och rensning av klientdata vid ofrivillig sessionsutgång.

## Valdes bort
* Roll i token med kort livslängd: ger fortfarande ett fönster där en borttagen admin har kvar rollen.
* Per-användar-räknare i databasen för inloggningsförsök: robust över instanser men en skrivning per försök; ej motiverat för en instans.
* Rensa offline-kön vid utloggning: förlorar användarens svar.
