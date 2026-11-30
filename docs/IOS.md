<!-- Avsnitten nedan är plattformslagrets (utvecklare T). Layout, tangentbord och gester (utvecklare S) ligger ovanför. Behåll rubrikerna sist. -->

## Plattformslagret: kända iOS-begränsningar och hur de hanteras

Allt som är plattformsspecifikt ligger i `web/src/platform/` (lagring, ljud, talsyntes, haptik, delning, filer, livscykel, notiser, uppdatering). `npm run check:platform` stoppar direkt
användning av `localStorage`, `indexedDB`, `new Audio`, `AudioContext`, `speechSynthesis`, `navigator.vibrate`/`share`/`storage`, `PushManager` och `visibilitychange`/`pageshow` utanför katalogen, så att en
Capacitor-implementation kan bytas in på ett ställe.

| Begränsning på iOS | Vad Hueco gör | Var |
|---|---|---|
| **Safari rensar all webbdata (IndexedDB, localStorage, cache) för sajter som inte besökts på ~7 dagar.** Gäller inte appar på hemskärmen. | Begär `navigator.storage.persist()` när något värt att skydda finns (första köade svaret, eller när appen är installerad), högst en gång per dygn. Upptäcker hemskärmsläge (`navigator.standalone`, `display-mode`). Installationstipset och Inställningar → Mina data förklarar varför hemskärmen skyddar. Framstegen finns också på servern; det som bara finns lokalt är svar som väntar på synk. | `platform/persistence.ts`, `lib/storageStatus.ts`, `InstallHint`, `DeviceStorage` |
| **Privat läge / full lagring:** `setItem` och IndexedDB-skrivningar kastar `QuotaExceededError`. | `kv` faller tillbaka på minnet och läser alltid det nyaste värdet. `asyncStore` öppnar om databasen en gång (Safari tappar anslutningen efter suspendering), frigör vid full lagring först de cachade rundorna (aldrig kön) och försöker igen, och håller annars posten i minnet. `storageHealth` driver en varning ("din enhet kan inte spara data just nu") så att inget tappas tyst. | `platform/storage.ts`, `StorageWarning` |
| **Appen suspenderas helt i bakgrunden;** `online` och `load` kommer inte vid återupptagning, tokens hinner gå ut. | `visibilitychange` och `pageshow` (bfcache) samlas i `lifecycle`. Vid återupptagning: förnya token om den går ut inom en minut (delar löfte med övriga anrop, så refresh-token roteras aldrig två gånger), hämta om kontoprofilen efter 15 min frånvaro, töm offline-kön, kolla efter ny version. Är refresh-token ogiltig loggas man ut men kön ligger kvar. | `lib/resume.ts`, `platform/lifecycle.ts` |
| **En fetch som hänger när appen fryses.** | Tömningen är enkelspårig; en som hängt i 2 min ersätts av en ny. Varje svar har ett `clientId` som servern gör idempotent (`ReviewLogs` unik på användare + clientId), så ett omförsök ger aldrig dubbelt svar. | `lib/queue.ts` |
| **Service worker uppdateras sällan av sig själv i en hemskärmsapp, och en cachad `sw.js` kan fastna.** | `registerType: 'prompt'`: ny version laddas ned men tas i bruk först när användaren trycker "Uppdatera nu" (aldrig en omladdning mitt i en runda; halvfärdig runda sparas efter varje svar). Kollar efter ny version vid återupptagning och var 30:e minut. Servern skickar `Cache-Control: no-cache` för `index.html`, `sw.js`, `push-sw.js` och manifestet och `immutable` för hashade filer. | `main.tsx`, `platform/updates.ts`, `UpdateBanner`, `Cloze.Api/PwaCache.cs` |
| **Offline-start från hemskärmen.** | Appskalet förhämtas (precache + `navigateFallback: index.html`); `/api` och `/audio` cachas inte som sidor. Ljud cachas som CacheFirst med range-stöd. Inloggningen och kön ligger lokalt. | `vite.config.ts` |
| **Ljud kräver en användargest;** WebAudio tystas av ringsignalsknappen, HTMLAudio inte; röster laddas asynkront. | `audioGate` låser upp vid första tryck (`touchend`/`click`): tyst ljudfil på det delade `Audio`-elementet, `AudioContext.resume()` och en tom uppläsning. Före första trycket spelas inget (inga tysta fel). Spelaren använder HTMLAudio. Under uppspelning sätts `navigator.audioSession.type = 'playback'` (iOS 16.4+) så att ljudet hörs trots tysta-läget, därefter `auto`. Ljud stoppas när appen går till bakgrunden. Ljud är fortfarande av/på i Inställningar och spelas aldrig av sig självt utan gest. | `platform/audioGate.ts`, `audio.ts`, `tts.ts`, `lib/resume.ts` |
| **Talsyntes:** `getVoices()` är tom tills `voiceschanged`; iOS har nyhetsröster även på spanska. | Väntar upp till 1,2 s på `voiceschanged`. Väljer es-ES före andra varianter och inom varianten Premium, Enhanced, Siri, naturliga, lokala; nyhetsröster (Eddy, Flo, Grandma, Reed, Rocko, Sandy, Shelley m.fl.) utesluts. Ger upp efter 6 s om iOS tappar uppläsningen. | `platform/tts.ts` |
| **Filnedladdning via blob fungerar dåligt i hemskärmsläge.** | På iPhone/iPad används Web Share med fil (`navigator.share({ files })`, "Spara i Filer"). "Avbryt" ger "Exporten avbröts", inte "Klart". Saknas stöd (iOS < 15, okänd filtyp): nedladdning, i hemskärmsläge öppnas filen i en ny vy. Delningen måste anropas i samma tryck. | `platform/files.ts` |
| **Haptik:** Safari saknar `navigator.vibrate`. | `haptics` är ett tyst no-op på webben på iPhone och använder Capacitor Haptics i skalet. | `platform/haptics.ts` |
| **Push:** kräver iOS/iPadOS 16.4+ och hemskärmsapp; frågan måste komma ur ett tryck. | Se ADR 0013. Klientens opt-in ligger bakom funktionsflaggan `push` och visar "lägg på hemskärmen först" för iPhone i flik. Själva utskicket är inte byggt. | `docs/adr/0013-*.md`, `ReminderSettings` |

### Capacitor-beredskap

`platform/` täcker lagring (`kv`, `asyncStore`, `persistence`), ljud (`player`, `audioGate`, `tts`), haptik, delning, filexport, notiser, taligenkänning (stub), livscykel och uppdatering. Utanför `platform/`
finns inga direkta anrop till de API:erna (kontrolleras av `check:platform`). Det som återstår för Capacitor är implementationerna (Preferences/SQLite, Haptics, Share/Filesystem, Push, `@capacitor/app` för
`appStateChange` i stället för `visibilitychange`) och att `updates` blir ett no-op i skalet (appen uppdateras via butiken). Mönstret finns redan i `platformName()`/`isStandalone()`, `haptics` och `notifications`.

### Så här provas det

* `npm test` (vitest): lagring (kvot, privat läge, omöppning), livscykel, återupptagning och token, kön vid frysning och dubbelskick, ljud-grind, röstval, filer, uppdatering, notiser, påminnelseflöde.
* `node scripts/e2e-ios.cjs` (Chromium med iPhone 13-emulering: UA, viewport, touch): privat läge, offline-start, uppdateringsprompt och ny version, Web Share-export, push-flaggan. Kräver `npm run build`.
* `dotnet test`: prenumerationer och påminnelser (`PushReminderTests`), cache-huvuden (`PwaCache`).

### Ej provat i riktig WebKit (kräver en iPhone)

Chromium-emulering ger rätt användaragent, skärm och touch men **inte** Safaris beteenden. Prova på en riktig enhet:

1. 7-dagarsrensningen (kan inte påskyndas; kontrollera att `persist()` svarar `true` i hemskärmsläge på iOS 17+).
2. Att `touchend`-upplåsningen räcker för både `<audio>`, `speechSynthesis` och `AudioContext`; ljudet hörs med ringsignalsknappen på tyst (`audioSession.type = 'playback'`); bakgrundsstopp vid låst skärm.
3. Röstlistan: vilka es-röster som faktiskt visas (Premium/Enhanced måste hämtas under Inställningar → Hjälpmedel → Talat innehåll) och att nyhetsrösterna aldrig väljs.
4. Uppdateringsflödet i en hemskärmsapp: ny `sw.js` upptäcks efter återupptagning, "Uppdatera nu" laddar om utan fastnad.
5. Offline-start från hemskärmen i flygplansläge, samt köat svar som skickas när nätet kommer tillbaka efter en natt i bakgrunden (token har gått ut).
6. Delningsrutan för Anki-exporten ("Spara i Filer") och att filen går att importera i Anki.
7. Push (när utskicket byggts): tillståndsfråga, prenumeration, notis och tryck på notisen i en installerad app.
