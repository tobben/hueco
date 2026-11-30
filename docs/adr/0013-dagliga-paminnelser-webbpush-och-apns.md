# ADR 0013: Dagliga påminnelser, webbpush nu och APNs via Capacitor sedan

Status: beslutad som design (E13-06). **Byggt:** prenumerationstabell, påminnelseval, endpoints, klientens opt-in bakom funktionsflagga, service-worker-hanterare.
**Inte byggt:** själva utskicket (schemaläggaren och VAPID-signeringen). Berör `Cloze.Data` (`PushSubscriptions`, `ReminderPreferences`), `PushService`, `GET/PUT /reminders`,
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
* Konfiguration: `Push__Enabled`, `Push__VapidPublicKey`, `Push__VapidPrivateKey` (används bara av utskicket, lämnas aldrig ut), `Push__Subject` (`mailto:`). Av som standard.

### Klienten (bakom funktionsflaggan `push`)

`VITE_FEATURE_PUSH=true` i bygget, eller per enhet `localStorage hueco.flag.push = 1` (`lib/flags.ts`). Flödet i `lib/reminders.ts` följer iOS ordning: (1) hämta `GET /reminders` (nyckeln),
(2) `Notification.requestPermission()` direkt ur trycket, (3) `pushManager.subscribe` med serverns VAPID-nyckel, (4) `PUT /push/subscription`, (5) `PUT /reminders`. Misslyckas något steg
ändras inget på servern (ingen halv prenumeration). Lägen i Inställningar: dolt (flagga av eller servern av), *lägg på hemskärmen först* (iPhone i flik), *stöds inte*, *nekat i systeminställningarna*,
*redo*, *på*. `public/push-sw.js` (importeras av den genererade service workern) visar alltid en notis och öppnar appen vid tryck; `tag: hueco-daily` gör att en ny push ersätter den förra.

### Utskicket (ej byggt, designen)

1. **Schemaläggare** som en `BackgroundService` (samma mönster som `BackgroundJobs`) och en vaktpost per minut. Urval: `Enabled`, `PausedUntil < idag`, lokal tid (`AppSettings.TimeZone`) >= `LocalMinute` och
   `LastSentOn != idag`. Sommartid hanteras av tidszonen: en lokal tid som inte finns (vårens hopp) skickas vid första möjliga minut, en som finns två gånger (höstens) skickas en gång tack vare `LastSentOn`.
2. **Högst ett meddelande per dag:** `LastSentOn = lokalt datum` sätts i samma transaktion som utskicket tas (`UPDATE ... WHERE LastSentOn IS DISTINCT FROM idag` och kontrollera antal rader), så att två serverinstanser
   eller en omstart inte skickar dubbelt. Ett misslyckat utskick försöks inte om samma dag (hellre inget än två).
3. **Tyst läge:** `PausedUntil`, dessutom ingen push om användaren **redan övat idag** (finns `ReviewLog` sedan lokalt dygnsskifte), och ingen push om inget förfaller (inget att repetera): då är en påminnelse bara brus.
   Lugna timmar utanför vald tid behövs inte eftersom användaren väljer tiden; ett fönster 07-21 begränsar ändå ett felaktigt tidsval.
4. **Avsändning:** webbpush enligt RFC 8030/8291 med VAPID (RFC 8292), `TTL` 6 timmar (en påminnelse som levereras nästa dag är fel), `Urgency: low`. Bibliotek: ett etablerat (till exempel `WebPush` på NuGet);
   vi skriver inte egen krypto. Innehållet är fast text på svenska ("Dags för dagens repetition"), **inga personuppgifter eller antal kort** i nyttolasten (den passerar Apples/Googles servrar).
5. **Städning:** `404`/`410` från push-tjänsten tar bort prenumerationen direkt; andra fel ökar `FailureCount` och vid 5 i följd tas den bort. Prenumerationer som inte setts på 90 dagar tas bort.
6. **Observerbarhet:** räknare för skickade, avvisade och borttagna; ingen endpoint i loggar (den är en hemlighet i praktiken).

### Capacitor och APNs (senare)

* I skalet byts `platform/notifications.ts` mot `@capacitor/push-notifications`; `supported()` är falskt för webbimplementationen när `Capacitor.getPlatform() !== 'web'` (redan så).
  Klienten skickar `kind: "apns"` och enhetstoken som `endpoint`. Samma tabell och samma `reminders`-endpoints.
* Servern får en andra avsändare bakom ett gränssnitt (`IPushSender` per `Kind`): APNs med token-baserad autentisering (`.p8`-nyckel, `apns-topic` = bundle-id, `apns-push-type: alert`, `apns-collapse-id: hueco-daily`), och FCM (HTTP v1) för Android.
  Nycklarna ligger i hemlighetslagret (aldrig i repot). Schemaläggaren och reglerna ovan är gemensamma.
* Webbpush och APNs får inte båda skicka till samma enhet: i Capacitor registreras bara den nativa prenumerationen, och en användare med både en webb- och en appenhet får en påminnelse per enhet (ett meddelande per dag och enhet, inte per konto; valet "per enhet" i sektionen ovan blir då aktuellt).

## Konsekvenser

* Allt som behövs för att slå på påminnelser finns utom utskicket; klienten kan provas end-to-end mot mocken (`/__mock/push`) och i en riktig installerad iPhone-app så fort utskicket byggs.
* Inget ändras för den som inte slår på funktionen: flaggan är av, servern har `Push:Enabled=false`, och inga prenumerationer lagras.
* **Ej provat på riktig enhet:** prenumeration och notis på iOS 16.4+ i en hemskärmsapp (Safari-specifikt beteende kan inte emuleras i Chromium).

## Valda bort

* **E-postpåminnelser:** kräver bekräftad adress, avanmälningslänkar och räknas lätt som skräppost. Kan komma senare som komplement.
* **Lokala notiser utan server** (`showTrigger`/Notification Triggers): finns inte i Safari.
* **Per-användare-tidszon i egen kolumn:** se ovan, `AppSettings.TimeZone` räcker.
* **Flera påminnelser per dag eller "streak i fara"-pushar:** hotar förtroendet för aviseringarna. Kan prövas med ett eget val, men standard är ett om dagen.
