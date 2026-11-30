# 0008 – Registrering och inbjudningskoder

**Status:** beslutad 2026-11-30.

## Sammanhang
Driftsgranskningen visade att registreringen var öppen för alla som hittar adressen och att det inte fanns någon inställning för att stänga den. Vem som helst kunde då skapa konton som förbrukar
AI-budget (förklaringar, ADR 0006), fyller databasen och skickar verifieringsmejl via vår domän. Produktägaren beslutade: registreringen ska kunna begränsas, och i produktion ska den vara stängd
med inbjudningskod som standard.

## Beslut
* **Läge via konfiguration:** `Auth__RegistrationMode` är `open`, `invite` eller `closed`. Tomt värde ger **`open` i Development och `invite` i alla andra miljöer** (Production, Staging …).
  Ett ogiltigt värde gör att API:t inte startar (svenskt felmeddelande som listar de giltiga värdena).
* **`invite`:** registrering kräver en giltig kod ur listan `Auth__InviteCodes__0`, `__1` … (miljövariabler, aldrig i repot). Koderna hashas (SHA-256) vid uppstart och jämförs med
  `CryptographicOperations.FixedTimeEquals` mot **alla** koder utan att avbryta vid första träffen, så varken innehåll eller längd påverkar svarstiden. Utanför Development måste en kod vara minst 12 tecken, inte innehålla en känd
  platshållare (samma lista som signeringsnyckeln, `SecretPolicy`) och ha minst 6 olika tecken och inget upprepat mönster, annars startar API:t inte. Tomma platser ignoreras (compose skickar tomma variabler vidare).
* **`closed`:** ingen ny registrering, `403` med koden `registration_closed`, även med en giltig kod.
* **Adresser i `Auth__AdminEmails` får alltid registrera sig**, utan kod, i alla lägen, så att den första administratören kan skapas. Rollen kräver fortfarande verifierad e-post (ADR 0005, oförändrat).
* **API:** `POST /auth/register` får det valfria fältet `inviteCode`. Fel eller saknad kod i `invite` ger `403 invite_required`, stängt läge `403 registration_closed`. `GET /auth/registration` (anonymt, utan `/auth`-gränsen)
  svarar `{ "mode": ... }` så att inloggningssidan kan visa fältet *Inbjudningskod* eller dölja *Skapa konto*. Svaret innehåller aldrig koder eller adresser.
* **Ingen kontouppräkning:** läget och koden kontrolleras **först av allt** i `RegisterAsync`, före validering av namn, e-post och lösenord och före kontrollen av om adressen redan finns. Därför ger en befintlig
  adress med fel kod exakt samma svar (status och kropp) som en ny adress med fel kod, och eftersom ingen databasåtkomst sker före kontrollen skiljer sig inte heller svarstiden. Den som saknar kod får inte veta något om vilka adresser som finns. Detta är testat, och testet fälls om kontrollen flyttas efter uppslaget. Den som har rätt kod får `409` för en befintlig adress, som förut.
* **Hastighetsgränser:** IP-gränsen mot `/auth/*` (10 per minut) räknar alla anrop, även misslyckade försök mot koden, och är det som hindrar gissning. Någon särskild gräns per e-postadress för registrering infördes inte: den
  skulle inte hindra en angripare som byter adress i varje försök.
* **Koden loggas aldrig** och finns inte i svar, felmeddelanden (de anger bara plats, till exempel `Auth:InviteCodes:1`), OpenAPI (fältet saknar exempel och standardvärde) eller klientens loggar.
* **Drift:** `docker-compose.prod.yml` sätter `HUECO_REGISTRATION_MODE` (standard `invite`) och `HUECO_INVITE_CODE` / `HUECO_INVITE_CODE_2`. Compose kan inte dela upp en kommaseparerad lista, så det är två platser; den andra finns för
  att kunna byta kod utan att någon stängs ute. Utvecklingsfilen `docker-compose.yml` kör också som Production men sätter `open` som standard (port 8080, lokal användning).

## Varför konfigurationskoder och inte en databastabell
En tabell med koder (med engångsbruk, giltighetstid, spårning av vem som använde vilken) vore bättre på sikt, men kräver migrering, adminvyer och fler delar som kan misslyckas, och det som behövs nu är att stoppa
främlingar. Konfiguration är enkelt, går att granska, kräver ingen databasåtkomst för att byta, och ger samma skydd mot det hotet. Ska Hueco ha många användare och inbjudningar per person bör det bytas mot en tabell
(nytt beslut, ny ADR).

## Konsekvenser och kända begränsningar
* **Koderna kan läcka via den som fått dem.** En kod som delats vidare ger alla som får den tillgång tills den byts. Det finns ingen spärr per mottagare.
* **Inget engångsbruk:** samma kod fungerar för många personer. Vill man hålla isär grupper ger man dem varsin kod (flera platser i listan).
* **Byte kräver omstart** av API:t (koderna läses vid uppstart). Redan skapade konton påverkas inte, och det går inte att se vilken kod ett konto skapades med.
* **Admin-adressen går att registrera i förväg av en främling** (adressen släpps in utan kod). Främlingen får ett konto som aldrig blir admin (kräver bekräftad e-post, och mejlet går till den riktiga ägaren). Ägaren kommer in via
  *Glömt lösenord*, som också bekräftar adressen. Svaret `409` mot `403` avslöjar dessutom om en admin-adress redan är registrerad, men inget om andra adresser. Det är priset för att kunna skapa första administratören utan databasingrepp.
* **Svarstiden kan skilja** mellan lyckad och misslyckad registrering med rätt kod (som innan: konto skapas), men inte för någon som saknar rätt kod. Den som har koden är redan betrodd.
* **Gissning** av en kod på 12+ slumpade tecken är opraktisk bakom IP-gränsen, men IP-gränsen delas av en NAT-adress (många användare bakom en IP kan blockera varandra under en minut, som för inloggning).
* Klienten (`GET /auth/registration`) döljer och visar bara fält: skyddet ligger i servern. Går läget inte att läsa visar klienten formuläret som öppet och rättar sig efter serverns `403`.

## Valdes bort
* **Databastabell med koder** (se ovan). **Engångskoder:** kräver tillstånd per kod. **Per-mottagare-inbjudningslänkar:** samma sak plus utskick.
* **Stänga bara via brandvägg eller proxy (till exempel en lösenordsskyddad ingång):** hjälper inte appens egna anrop och går inte att kombinera med att vissa ska få skapa konto själva.
