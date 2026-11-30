# ADR 0013: Dagliga påminnelser, webbpush nu och APNs via Capacitor sedan

Status: beslutad och byggd för webbpush (E13-06). **Byggt:** prenumerationstabell, påminnelseval, endpoints, klientens opt-in, service-worker-hanterare **och utskicket** (schemaläggare, kryptering, VAPID, städning; se "Utskicket" nedan).
**Inte byggt:** APNs och FCM (Capacitor-skalet). **Inte provat på riktig enhet:** leverans via de riktiga push-tjänsterna och notisen på iOS 16.4+ i en hemskärmsapp.
Berör `Cloze.Data` (`PushSubscriptions`, `ReminderPreferences`), `PushService`, `Cloze.Api/Push/*`, `GET/PUT /reminders`,
`PUT /push/subscription`, `POST /push/unsubscribe`, `web/src/platform/notifications.ts`, `web/public/push-sw.js`, `web/src/lib/reminders.ts` och `ReminderSettings`.

## Sammanhang

Produktägaren vill ha en daglig påminnelse att repetera. Appen är i första hand en PWA på iPhone (hemskärm), och Capacitor-skal kommer senare (ADR 0002). Villkor som styr designen:

* **iOS:** webbpush finns bara från iOS/iPadOS **16.4** och bara för en app som **lagts på hemskärmen** (i en Safari-flik finns inget `PushManager`). Tillståndsfrågan måste komma direkt ur ett tryck.
  Varje push måste visa en notis (`userVisibleOnly`): Safari stänger av prenumerationer som tar emot tysta push.
* **Integritet och irritation:** en påminnelse som kommer för ofta, för sent eller efter att man redan övat gör att man stänger av alla aviseringar. Valet ska vara lätt och avanmälan ska alltid fungera.
* **Samma servermodell för webb och native** (E13-06): APNs/FCM ska gå att lägga till utan att API:t eller tabellen ändras.

## Beslut

### Datamodell

| Tabell | Innehåll |
|---|---|
| `PushSubscriptions` | `Id`, `UserId` (cascade-delete), `Kind` (`webpush` \| `apns` \| `fcm`), `Endpoint` (**unik över alla användare**), `P256dh`, `Auth` (bara webbpush), `UserAgent`, `CreatedAt`, `LastSeenAt`, `FailureCount` |
| `ReminderPreferences` | `UserId` (PK, cascade-delete), `Enabled`, `LocalMinute` (0-1439, standard 19:00), `PausedUntil` (tyst läge), `LastSentOn` (lokalt datum), `UpdatedAt` |

* **Endpointen är unik globalt.** En delad enhet där en annan användare loggar in flyttar prenumerationen till den senaste användaren (`UserId` skrivs över), så att ingen får någon annans påminnelse.
* **Högst 10 enheter per användare;** vid fler tas den som setts längst tillbaka bort. Klienten förnyar prenumerationen (`PUT`) vid start, vilket uppdaterar `LastSeenAt`.
* **Tidszonen** hämtas från `AppSettings.TimeZone` (finns redan och styr dygnsgränsen i övrigt). En separat tidszon för påminnelser vore en andra sanning som kan glida isär.
* **Ett val per konto,** inte per enhet: stänger man av påminnelsen på ena enheten är den av för kontot. Valet per enhet kan läggas till senare (en kolumn `Enabled` på prenumerationen) utan att kontraktet bryts.
* `kind = apns|fcm`: `Endpoint` är enhetens token, nycklarna är null och kravet på https gäller inte. Tabellen och endpointen är alltså redan redo för Capacitor.

### API (kontrakt-först, `docs/API.md`)

* `GET /api/v1/reminders`: `{ enabled, time "HH:mm", timeZone, pausedUntil, pushAvailable, vapidPublicKey, devices }`. `pushAvailable=false` när servern har push avstängt (`Push:Enabled`): klienten döljer då valet.
* `PUT /api/v1/reminders` `{ enabled, time, pausedUntil? }`: validerar tid och datum (paus högst 365 dagar fram; ett passerat datum betyder ingen paus). `409 push_unavailable` om push är avstängt.
* `PUT /api/v1/push/subscription` `{ endpoint, p256dh, auth, kind? }`: upsert. `400` för icke-https webbpush-endpoint, saknade nycklar eller okänd `kind`.
* `POST /api/v1/push/unsubscribe` `{ endpoint }`: `204` alltid (avanmälan ska lyckas även för en okänd endpoint), rör bara användarens egna rader.
* Alla skrivande anrop delar skrivgränsen (`UserWrites`) och nekas för demokontot. Konto-radering tar bort allt (cascade).
* Konfiguration: `Push__Enabled`, `Push__VapidPublicKey`, `Push__VapidPrivateKey` (används bara av utskicket, lämnas aldrig ut), `Push__Subject` (`mailto:` eller https). Av som standard. Påslaget utan giltiga nycklar i Production startar inte API:t (`PushPolicy`, samma mönster som `SecretPolicy`). Nycklar skapas med `scripts/gen-vapid.sh`.

### Klienten (funktionsflaggan `push`, på som standard)

Flaggan är **på som standard** men valet visas bara när servern rapporterar `pushAvailable=true`; `VITE_FEATURE_PUSH=false` i bygget eller per enhet `localStorage hueco.flag.push = 0` stänger av det helt (`lib/flags.ts`). Flödet i `lib/reminders.ts` följer iOS ordning: (1) hämta `GET /reminders` (nyckeln),
(2) `Notification.requestPermission()` direkt ur trycket, (3) `pushManager.subscribe` med serverns VAPID-nyckel, (4) `PUT /push/subscription`, (5) `PUT /reminders`. Misslyckas något steg
ändras inget på servern (ingen halv prenumeration). Lägen i Inställningar: dolt (flagga av eller servern av), *lägg på hemskärmen först* (iPhone i flik), *stöds inte*, *nekat i systeminställningarna*,
*redo*, *på*. `public/push-sw.js` (importeras av den genererade service workern) visar alltid en notis och tar fram/öppnar appen på Hem vid tryck (bara sökvägar i appen godtas ur nyttolasten); `tag: hueco-daily` gör att en ny push ersätter den förra. Vid appstart förnyas prenumerationen på servern (`renewReminderSubscription`, så att den inte städas bort som övergiven) och byts om serverns VAPID-nyckel ändrats.

### Utskicket (byggt)

Kod: `src/Cloze.Api/Push/` (`ReminderScheduler`, `ReminderDispatcher`, `ReminderRules`, `WebPushCrypto`, `VapidSigner`, `WebPushSender`, `PushPolicy`).

1. **Schemaläggare:** en `BackgroundService` med en vaktpost per minut (`PeriodicTimer`). Urval: `Enabled`, bekräftad e-post, minst en webbpush-prenumeration, lokal tid (`AppSettings.TimeZone`) >= `LocalMinute` och `LastSentOn != idag`, ej pausad (`PausedUntil < idag`).
   Sommartid hanteras av tidszonen: en lokal tid som inte finns (vårens hopp) skickas första minuten efter hoppet, en som finns två gånger (höstens) skickas en gång tack vare `LastSentOn`. Reglerna ligger i en ren funktion (`ReminderRules.Evaluate`) som provas utan databas.
   **Uppehåll efter driftstopp:** en påminnelse skickas som mest tre timmar efter vald tid (`CatchUpMinutes`); därefter hoppas dagen över, eftersom en påminnelse klockan 23 för någon som valt 19 är värre än ingen.
2. **Högst ett meddelande per dag:** `LastSentOn = lokalt datum` sätts med ett villkorat `UPDATE ... WHERE LastSentOn IS DISTINCT FROM idag` och antalet rader kontrolleras **innan** något skickas, så att två instanser eller en omstart inte skickar dubbelt.
3. **Tyst läge:** `PausedUntil`, dessutom ingen push om användaren **redan övat idag** (finns `ReviewLog` sedan lokalt dygnsskifte); dagen räknas då som avgjord. Om inget kort förfaller skickas ändå ett vänligt meddelande utan siffra (produktägarens val, ändrat från den första designen som hoppade över dagen).
4. **Avsändning:** webbpush enligt RFC 8030/8291/8292, `TTL` 6 timmar, `Urgency: low`, `Topic: hueco-daily`. **Egen implementation på .NET:s inbyggda kryptografi** (ECDH P-256, HKDF-SHA-256, AES-128-GCM, ES256) i stället för ett NuGet-paket: det är ett par hundra rader utan beroenden att granska, och krypteringen provas byte för byte mot testvektorn i RFC 8291 bilaga A.
   Meddelandet är fast, kort svenska och nämner antalet förfallna kort när det finns ("12 kort väntar på repetition. Ta en kort runda?"), inget annat. Nyttolasten är krypterad end-to-end till enheten, så antalet syns inte för Apple/Google (ändrat från den första designen, som utelämnade antalet).
5. **Fel och städning:** `404`/`410` tar bort prenumerationen direkt. `429`, `5xx`, tidsgräns och nätfel är **övergående**: försök igen efter 1, 2, 4, 8, 16 och 30 minuter (och `Retry-After`, högst en timme) tills tre timmar gått, utan att dagens försök förloras och utan att räknas som fel på prenumerationen
   (efter sista försöket räknas det som ett fel). Väntande omförsök ligger i minnet: en omstart släpper dem (hellre inget än två). Övriga fel (`400/401/403/413`, trasiga nycklar) ökar `FailureCount` och vid 5 i följd tas prenumerationen bort; en lyckad sändning nollställer. Prenumerationer som inte setts på 90 dagar tas bort (en gång i timmen).
6. **Gränser:** tidsgräns per anrop (`Push__TimeoutSeconds`, 10 s) och högst `Push__MaxConcurrency` (8) samtidiga anrop.
7. **Säkerhet:** push-adressen kommer från användarens webbläsare, så servern får inte kunna användas för anrop mot interna adresser (SSRF): bara https, inga omdirigeringar och anslutning bara till publika adresser, kontrollerat vid själva anslutningen (loopback, privata nät, länklokala, CGNAT och molnets metadata-adress nekas). Ingen endpoint i loggar.
8. **Observerbarhet:** en loggrad per omgång som gjort något (antal, aldrig adresser) och räknare under mätaren `Hueco.Push` (levererade, avvisade, borttagna).

### Capacitor och APNs (senare)

* I skalet byts `platform/notifications.ts` mot `@capacitor/push-notifications`; `supported()` är falskt för webbimplementationen när `Capacitor.getPlatform() !== 'web'` (redan så).
  Klienten skickar `kind: "apns"` och enhetstoken som `endpoint`. Samma tabell och samma `reminders`-endpoints.
* Servern får en andra avsändare bakom ett gränssnitt (`IPushSender` per `Kind`): APNs med token-baserad autentisering (`.p8`-nyckel, `apns-topic` = bundle-id, `apns-push-type: alert`, `apns-collapse-id: hueco-daily`), och FCM (HTTP v1) för Android.
  Nycklarna ligger i hemlighetslagret (aldrig i repot). Schemaläggaren och reglerna ovan är gemensamma.
* Webbpush och APNs får inte båda skicka till samma enhet: i Capacitor registreras bara den nativa prenumerationen, och en användare med både en webb- och en appenhet får en påminnelse per enhet (ett meddelande per dag och enhet, inte per konto; valet "per enhet" i sektionen ovan blir då aktuellt).

## Konsekvenser

* Påminnelserna är kompletta för webbpush: slå på dem på servern enligt `docs/DEPLOY.md` avsnitt 3.1. Klienten kan provas mot mocken (`/__mock/push`) och utskicket mot en falsk push-tjänst i `dotnet test`.
* Inget ändras för den som inte slår på funktionen: flaggan är av, servern har `Push:Enabled=false`, och inga prenumerationer lagras.
* **Ej provat på riktig enhet:** prenumeration, leverans via Apples/Googles/Mozillas riktiga push-tjänster och notis på iOS 16.4+ i en hemskärmsapp (Safari-specifikt beteende kan inte emuleras i Chromium).
* Byte av VAPID-nyckelpar ogiltigförklarar befintliga prenumerationer; appen skapar nya vid nästa start.

## Valda bort

* **E-postpåminnelser:** kräver bekräftad adress, avanmälningslänkar och räknas lätt som skräppost. Kan komma senare som komplement.
* **Lokala notiser utan server** (`showTrigger`/Notification Triggers): finns inte i Safari.
* **Per-användare-tidszon i egen kolumn:** se ovan, `AppSettings.TimeZone` räcker.
* **Flera påminnelser per dag eller "streak i fara"-pushar:** hotar förtroendet för aviseringarna. Kan prövas med ett eget val, men standard är ett om dagen.
