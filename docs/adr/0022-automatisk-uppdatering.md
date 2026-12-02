# ADR 0022: Automatisk uppdatering av den installerade appen

Status: beslutad (U3). Ersätter den manuella uppdateringsprompten ("prompt"-flödet) i `docs/IOS.md`.
Berör `web/src/platform/updates.ts`, `platform/updatePolicy.ts`, `lib/appUpdate.ts`, `lib/resume.ts`, `components/UpdateBanner.tsx`, `components/ErrorBoundary.tsx`, `main.tsx`, `vite.config.ts` och Om-sidan.
API-kontraktet är oförändrat (`GET /about` har redan `version.buildTimeUtc`).

## Sammanhang

Med `registerType: 'prompt'` väntade en ny service worker tills användaren tryckte "Uppdatera nu" i en banner som ofta aldrig sågs. En riktig iPhone körde en flera varv gammal version trots flera deployer om dagen. För en app som ändras snabbt och har få användare är det oacceptabelt: uppdateringar ska nå användaren av sig själva, snabbt, utan att tappa en pågående runda eller offline-kön.

## Beslut

1. **Behåll `prompt`-läget i bygget, men styr aktiveringen själva.** Workern aktiverar sig inte vid install (annars skulle en omladdning kunna ske mitt i en runda). Klienten registrerar den själv (`injectRegister: false`, `updateViaCache: 'none'`) och skickar `SKIP_WAITING` när `shouldActivateNow` säger att det är säkert, men först när sidan inte har några fetch-anrop på väg (Chromium fastnade annars: gamla workern väntade på anropen och anropen på workern), och laddar om först när den nya workern tagit över (`controllerchange` eller `activated`). Sker det inte inom 4 s skjuts det upp utan omladdning, så en låsning aldrig lämnar en hängande sida.
2. **Kontrollera ofta.** Vid kallstart, vid varje återupptagning efter minst 30 s och var 15:e minut medan appen är synlig. `sw.js` hämtas aldrig ur HTTP-cachen (servern skickar `no-cache`, klienten `updateViaCache: 'none'`).
3. **Säkert tillfälle, ren funktion.** `shouldActivateNow({route, roundActive, dirty, hiddenMs, lastReloadAt})`: aldrig med osparad text eller inom 20 s efter förra omladdningen; i en runda (`/runda`, `/placering`, `/bojning`) först efter att den lämnats, eller vid återupptagning efter minst 30 s för `/runda` (som sparas efter varje svar och tas upp igen). Bannern visas bara i en runda.
4. **Versionskoll som reserv.** Serverns `version.buildTimeUtc` jämförs med appens byggtid. Servern nyare med mer än 30 min (toleransen täcker att webb- och API-bygget skiljer minuter) och ingen ny worker inom 10 s: hård uppdatering (rensa Cache Storage utom ljud, avregistrera, ladda om). Högst en gång per 10 min och aldrig två gånger för samma serverbygge. Mer än 7 dygn äldre än servern är nödutgången, med samma funktion och spärrar, så en trasig eller låst worker aldrig kan hålla kvar användaren.
5. **Chunkfel** (lazy skärm som saknas efter deploy) ger "Ladda om" som tar en väntande version i bruk eller gör en hård uppdatering om servern svarar.
6. **Synlighet:** Om-sidan visar byggnummer och har "Sök efter uppdatering".

## Konsekvenser

- Offline-kön (IndexedDB) och rundans sparade tillstånd (`roundResume`) rörs inte av en omladdning eller hård uppdatering; tömningen är enkelspårig och servern avvisar redan skickade `clientId`, så inget svar tappas eller skickas dubbelt.
- En hård uppdatering avregistrerar workern, vilket tar bort push-prenumerationen i webbläsaren; `renewReminderSubscription` skapar den igen vid nästa start.
- Versionskollen jämför två olika byggtider. Byggs bara API:t om (eller bara webben, med cachat Docker-lager för det andra) kan tiderna skilja mer än toleransen utan att något nytt finns att hämta; spärren "samma serverbygge högst en gång" gör att det blir en engångsrensning, inte en loop. Ett versionsfält som båda lagren delar vore robustare men kräver en kontraktsändring.
- Fler omladdningar sker (utan tryck). De sker bara på Hem och liknande, aldrig mitt i en runda eller med text i ett fält.

## Valda bort

- `registerType: 'autoUpdate'` (`skipWaiting` + `clientsClaim`): laddar om mitt i en runda utan kontroll.
- Bara en banner (förra läget): syns inte, trycks inte.
- Tvinga omladdning vid varje återupptagning: onödiga omladdningar och ljud som avbryts.
