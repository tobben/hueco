# iOS (iPhone Safari och hemskärms-PWA)

iPhone är primär plattform. Capacitor kommer senare; allt här ska fungera oförändrat i WKWebView.

## Vad som finns och var

| Område | Lösning | Fil |
|---|---|---|
| Safe areas | `viewport-fit=cover`; variablerna `--sat/--sab/--sal/--sar` (= `env(safe-area-inset-*)`) används av `.page`, `.screen`, `.nav`, `.sticky-next`, `.sheet`. Sidomarginalen `--gl/--gr` är minst 20 px och minst hacket vid liggande läge. | `web/src/styles.css`, `web/index.html` |
| Höjd | `100vh` som reserv, sedan `100dvh`. `.sheet` har `80dvh`. Bottenmenyn är `sticky` i `.app` (som är `min-height: 100dvh`) och följer med när Safari-verktygsfältet fälls. | `styles.css` |
| Tangentbord | Alla fält är minst 16 px (`max(16px, …)`), annars zoomar iOS in. `useKeyboardReveal` läser `visualViewport`, sätter `--kb` och rullar bara om fältet eller Svara-knappen är skymd. Fältens attribut per läge: Skriv/Lyssna `autocapitalize=off autocorrect=off spellcheck=false autocomplete=off enterkeyhint=send`; Översätt/Diktamen samma men `autocapitalize=sentences` (hel mening); e-post `inputmode=email`; siffror `inputmode=numeric`. | `web/src/lib/keyboard.ts`, `Round.tsx`, `Login.tsx` |
| Tryck | Tryckytor minst 44 px (`min-height`, så att text kan växa). `touch-action: manipulation` (ingen dubbeltryckszoom), `-webkit-tap-highlight-color: transparent`, `:active`-återkoppling, `:hover` bara bakom `(hover: hover)`. `.screen` har `user-select: none` och `-webkit-touch-callout: none`; `input`/`textarea` har `user-select: text` (annars går det inte att skriva i Safari). Ordslagning är riktiga knappar och påverkas inte. | `styles.css` |
| Bounce | `overscroll-behavior-y: none` på `html/body`; bottenarket har `overscroll-behavior: contain`. | `styles.css` |
| Haptik | `platform/haptics.ts`: `haptics.impact/notification/selection`. No-op på iOS-webben (där `navigator.vibrate` saknas), korta vibrationer på Android-webben, `Capacitor.Plugins.Haptics` när appen är paketerad (installera `@capacitor/haptics`, ingen annan ändring behövs). Stängs av vid `prefers-reduced-motion`. Används vid val av alternativ och vid rätt/nästan/fel. `check-platform` förbjuder direkt `navigator.vibrate`. | `web/src/platform/haptics.ts` |
| Rörelse | Global `prefers-reduced-motion: reduce` stänger av animationer och övergångar; belöningsbaren och bottenarket har egna skydd. Konfetti och alla animationer bor bakom `no-preference` (se docs/DESIGN.md, "Rörelse"). | `styles.css`, `web/src/ui/Confetti.tsx` |
| Textstorlek | Alla `font-size` är `rem` med rem-basen 17 px (= iOS "Large"). På iOS sätts `html { font: -apple-system-body }`, så Dynamic Type följer med i Safari och hemskärms-PWA (men Safari-appens "Textstorlek"/aA-menyn och systemets storlek styr). Kontroller har `min-height`, inte `height`; hemsidans rubrikrad bryter rad. | `styles.css` |
| VoiceOver | Rundan är ett `main`-landmärke; luckan är `img "lucka"` (facit läcker aldrig); fokus flyttas efter svar/Fortsätt/Ångra; framstegsfältet är `progressbar` med värdetext; specialtecken har `aria-label`. | `Round.tsx`, `RoundQuestions.tsx`, `RoundFeedback.tsx` (testas av `e2e-a11y.cjs`). Feedbacken är en lugn huvudvy; resten ligger i Mer-arket (`Sheet`, modal dialog med fokusfälla; fokus tillbaka till Mer när det stängs). Specialtecknen är en tangentrad (`.keyrow`, rutnät utan horisontell scroll, 44 × 48 px) |
| Tema | `theme-color` i två metataggar (mörkt `#111315`, ljust `#FAF8F4`, = `--bg`). Väljer användaren tema i appen sätter `applyTheme` båda till det valda. Kontrast låses av `contrast.test.ts`. | `index.html`, `settings.ts` |
| Gester | Ingen egen horisontell swipe, inga `touch*`/`pointermove`-hanterare och ingen horisontell scroll-container (testas statiskt), så iOS kantgest för "bakåt" aldrig krockar. | `ios.test.ts` |
| Hemskärm | `apple-mobile-web-app-capable`, `status-bar-style=default` (statusfältet följer systemets mörkt/ljust; `black-translucent` ger vit text på det ljusa temat), titel, `apple-touch-icon` 120/152/167/180, 22 startskärmsbilder (11 iPhone-storlekar × mörkt/ljust, 15 till 33 kB, ordmärket med ofyllt spår; samma bild som laddningsbilden i index.html). Startbilderna ligger i `public/splash/` och är undantagna från service workerns förhandscache. | `index.html`, `web/public/` |

Skapa om ikoner, startbilder, OG-bild och laddningsbild (efter ändrad identitet i `scripts/brand-art.cjs`, se DESIGN.md "Varv 4A"): `node scripts/make-ios-assets.cjs` i `web/` (skriver även `<link>`-raderna i `index.html`). iPad har ingen startbild (faller tillbaka på ikon och bakgrundsfärg).

## Tester

- `npm test`: `src/lib/ios.test.ts` (CSS/HTML-regler, ikonmått, startbilder), `src/platform/haptics.test.ts`.
- `npm run e2e`: ingår `scripts/e2e-ios.cjs` (Chromium med `devices['iPhone 15']`).

**Det som INTE kan provas utan riktig iOS:** miljön har ingen `playwright-webkit`, och inget laddas ner. Chromium-emuleringen kan inte visa Safari-verktygsfältet, hemindikatorn (safe areas är 0; testet sätter variablerna för hand och kontrollerar att allt kopplas rätt), det riktiga skärmtangentbordet (testet använder en falsk `visualViewport`), `-apple-system-body` (testet ändrar rot-storleken), kantgesten, iOS-zoom på fält, långtryck/förstoringsglas, VoiceOver, startskärmsbilder eller installation på hemskärmen. Använd listan nedan.

## Checklista för test på riktig iPhone

Gör varje punkt både i Safari och i appen installerad på hemskärmen (Dela, Lägg till på hemskärmen). Testa en iPhone med hacket/Dynamic Island och gärna en äldre med hemknapp (SE).

1. **Installation:** ikonen på hemskärmen är skarp och fyller hela rutan (ingen svart kant). Appnamnet är "Hueco". Starta från hemskärmen: startbilden har rätt bakgrund (mörk/ljus efter systemet) och ikonen centrerad. Stäng och starta igen (iOS cachar startbilden, ta bort och installera om om den är gammal).
2. **Statusfält:** texten är läsbar i både mörkt och ljust system. Innehållet börjar under Dynamic Island/hacket. Byt tema i Inställningar och kontrollera att fältet i Safari byter färg.
3. **Hemindikatorn:** bottenmenyn, "Fortsätt" och bottenarket (Slå upp ord) ligger ovanför indikatorn, utan att skäras av. Vrid till liggande: inget hamnar under hacket.
4. **Verktygsfältet i Safari:** scrolla på Hem/Statistik så att fältet fälls och visas. Bottenmenyn ska följa med utan hopp; i en runda (Skriv) får meningen inte hoppa.
5. **Tangentbord, per läge (Skriv, Lyssna, Översätt, Diktamen):** tryck i fältet. Sidan zoomar inte in. Fältet och Svara syns ovanför tangentbordet; inga versaler eller autokorrigering i Skriv/Lyssna, versal först i Översätt/Diktamen; ingen lösenordsförslagsrad. Returtangenten säger "Skicka" och skickar. Tryck på specialtecknen (á é ñ ¿ ¡): tangentbordet försvinner inte, markören hamnar rätt. Fäll ner tangentbordet: utrymmet försvinner. Inloggningen: e-posttangentbord, "Nästa"/"Gå".
6. **Zoom och tryck:** dubbeltryck på tom yta och på knappar zoomar inte; nyp-zoom fungerar fortfarande. Ingen grå rektangel vid tryck. Tryckytorna känns tillräckligt stora med tummen (särskilt specialtecknen, Ångra, ordknapparna).
7. **Långtryck:** på meningen och alternativen i rundan markeras ingen text och ingen kopiera-/slå upp-ruta visas. I feedbacken: tryck på ett ord öppnar ordboken (inte iOS egen ordbok). Facit-/förklaringstexter går att markera.
8. **Bounce:** dra nedåt i toppen och uppåt i botten på rundan: ingen gummibandsstuds som flyttar innehållet. Bottenarket: scrolla till slutet, sidan bakom rör sig inte.
9. **Bakåt-gest:** svep från vänsterkanten (i Safari och i hemskärmsappen): går tillbaka en sida, utan att något i appen reagerar. Gör det mitt i en runda och kontrollera att appen inte fastnar (rundan sparas och kan återupptas).
10. **Haptik:** inget ska hända (och inget felmeddelande) på iOS-webben. (I Capacitor-appen: lätt tryck vid val, success/fel-puls vid svar.)
11. **Rörelse:** Inställningar, Hjälpmedel, Minska rörelse: belöningsbaren och bottenarket animeras inte.
12. **Textstorlek:** Inställningar, Skärm och ljusstyrka, Textstorlek: dra till största, och Hjälpmedel, Visning och textstorlek, Större text (till AX3 eller mer). Starta om appen. Texten ska växa i hela appen; inga avklippta knappar, ingen horisontell scroll, "Svara" går att nå. Notera vilka skärmar som brister.
13. **VoiceOver (trippelklick/Inställningar):** rundan läses i ordningen stäng-knapp, förlopp ("Kort 3 av 10"), meningen (luckan som "lucka", aldrig facit), översättning, fältet "Ditt svar", specialtecken ("Infoga á"), Svara. Efter svar läses resultatet upp och fokus ligger på det; Fortsätt flyttar fokus till nästa mening. Ordknapparna läses som knappar. Rotorn "Landmärken" hittar huvudområdet och menyn.
14. **Kontrast:** läs hela appen i starkt solljus/låg ljusstyrka i både mörkt och ljust läge; testa Hjälpmedel, Öka kontrast och Inverterade färger.
15. **Offline:** flygplansläge, öppna appen från hemskärmen: startar och spelar en hämtad runda.
16. **Mina ord (ADR 0014):** tryck på ett ord efter ett svar, "Spara ord" syns ovanför hemindikatorn och går att nå med tummen; VoiceOver läser upp "vivir är sparat i Mina ord". Samlingar, Mina ord: "Träna dessa ord" och "Ta bort vivir" läses som knappar, inget kräver svep, och listan ryms utan sidscroll på en iPhone SE.

17. **Dina vanligaste fel (ADR 0015):** Statistik, "Dina vanligaste fel". Perioden (30 dagar, 90 dagar) och "Träna det här" går att nå med tummen och är minst 44 px höga; "Visa exempel" fälls ut och in med ett tryck (VoiceOver: "Visa exempel (3), hopfälld/utfälld"). VoiceOver läser varje klass som rubrik, "12 fel · 34 % av dina fel", förklaringen, och knappen som "Träna det här: Accent" (stapeln läses inte, siffrorna står i texten). Exemplen läses med spansk röst för det spanska. På iPhone SE (320 px) ryms allt utan sidscroll, även med utfällda exempel. Tomt läge (under 10 fel) läses upp som status. "Träna det här" för accent och stavfel öppnar Skriv med tangentbordet uppe och specialtecken ovanför det.
18. **Så gick din vecka (ADR 0018):** Statistik, "Framsteg", knappen "Så gick din vecka" (minst 44 px). Veckoväljaren (Den här, Förra, Veckan före) går att nå med tummen och läses som en grupp "Välj vecka" med valt läge. VoiceOver läser veckans dagar som en mening ("Måndag: spelad. Tisdag: inte spelad …"), varje jämförelse i ord ("16 fler än förra veckan", "87 procentenheter ner från förra veckan"; pilen läses inte), varje sektion som rubrik och förslaget som en mening med en knapp. Tomt läge läses som status. "Så räknar vi" fälls ut med ett tryck. Allt ryms utan sidscroll på iPhone SE (320 px) och under hemindikatorn.

18. **Böj verbet (ADR 0017):** Samlingar, Böj verbet, "Öva böjning". Tempusvalet är en radiogrupp: varje rad går att trycka på hela vägen och är minst 44 px hög; VoiceOver läser "Pretérito indefinido, 412 former, 87 verb, markerad, 3 av 9". Starta en runda: fältet "Skriv formen" får fokus, tangentbordet visar "Skicka" och inga versaler eller autokorrigering; accentknapparna (á é í ó ú ñ ü) ligger ovanför tangentbordet och infogar tecknet utan att tangentbordet försvinner. VoiceOver läser uppgiften som "Uppgift: Pretérito indefinido, 3:e person singular" (verbet med spansk röst, betydelsen med engelsk). Efter svar ligger fokus på rubriken ("Rätt!", "Fel form", "Rätt bokstäver, fel accent"), följt av rätt form och förklaringen. På iPhone SE (320 × 568) ryms fält, accentknappar och "Svara" utan att rulla, och "Fortsätt" syns utan att rulla.

Rapportera avvikelser med iOS-version, enhet, Safari/hemskärm och en skärminspelning.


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
| **Offline-start från hemskärmen.** | Appskalet förhämtas (precache + `navigateFallback: index.html`; alla skärmars chunkar ingår, se docs/DESIGN.md Varv 3C; saknas en chunk visas "Sidan kunde inte hämtas" med "Ladda om", aldrig en vit skärm); `/api` och `/audio` cachas inte som sidor. Ljud cachas som CacheFirst med range-stöd. Inloggningen och kön ligger lokalt. | `vite.config.ts` |
| **Ljud kräver en användargest;** WebAudio tystas av ringsignalsknappen, HTMLAudio inte; röster laddas asynkront. | `audioGate` låser upp vid första tryck (`touchend`/`click`): tyst ljudfil på det delade `Audio`-elementet, `AudioContext.resume()` och en tom uppläsning. Före första trycket spelas inget (inga tysta fel). Spelaren använder HTMLAudio. Under uppspelning sätts `navigator.audioSession.type = 'playback'` (iOS 16.4+) så att ljudet hörs trots tysta-läget, därefter `auto`. Ljud stoppas när appen går till bakgrunden. Ljud är fortfarande av/på i Inställningar och spelas aldrig av sig självt utan gest. | `platform/audioGate.ts`, `audio.ts`, `tts.ts`, `lib/resume.ts` |
| **Talsyntes:** `getVoices()` är tom tills `voiceschanged`; iOS har nyhetsröster även på spanska. | Väntar upp till 1,2 s på `voiceschanged`. Väljer es-ES före andra varianter och inom varianten Premium, Enhanced, Siri, naturliga, lokala; nyhetsröster (Eddy, Flo, Grandma, Reed, Rocko, Sandy, Shelley m.fl.) utesluts. Ger upp efter 6 s om iOS tappar uppläsningen. | `platform/tts.ts` |
| **Filnedladdning via blob fungerar dåligt i hemskärmsläge.** | På iPhone/iPad används Web Share med fil (`navigator.share({ files })`, "Spara i Filer"). "Avbryt" ger "Exporten avbröts", inte "Klart". Saknas stöd (iOS < 15, okänd filtyp): nedladdning, i hemskärmsläge öppnas filen i en ny vy. Delningen måste anropas i samma tryck. | `platform/files.ts` |
| **Haptik:** Safari saknar `navigator.vibrate`. | `haptics` är ett tyst no-op på webben på iPhone och använder Capacitor Haptics i skalet. | `platform/haptics.ts` |
| **Push:** kräver iOS/iPadOS 16.4+ och hemskärmsapp; frågan måste komma ur ett tryck. | Se ADR 0013. Klientens opt-in (funktionsflaggan `push`, på som standard men synlig bara när servern har push på) visar "lägg på hemskärmen först" för iPhone i flik. Utskicket (schemaläggare, RFC 8291-kryptering, VAPID) är byggt och provat mot en falsk push-tjänst; **leverans via Apples push-tjänst är inte provad på en riktig iPhone**. | `docs/adr/0013-*.md`, `ReminderSettings` |

### Capacitor-beredskap

`platform/` täcker lagring (`kv`, `asyncStore`, `persistence`), ljud (`player`, `audioGate`, `tts`), haptik, delning, filexport, notiser, taligenkänning (stub), livscykel och uppdatering. Utanför `platform/`
finns inga direkta anrop till de API:erna (kontrolleras av `check:platform`). Det som återstår för Capacitor är implementationerna (Preferences/SQLite, Haptics, Share/Filesystem, Push, `@capacitor/app` för
`appStateChange` i stället för `visibilitychange`) och att `updates` blir ett no-op i skalet (appen uppdateras via butiken). Mönstret finns redan i `platformName()`/`isStandalone()`, `haptics` och `notifications`.

### Så här provas det

* `npm test` (vitest): lagring (kvot, privat läge, omöppning), livscykel, återupptagning och token, kön vid frysning och dubbelskick, ljud-grind, röstval, filer, uppdatering, notiser, påminnelseflöde.
* `node scripts/e2e-ios-pwa.cjs` (Chromium med iPhone 13-emulering: UA, viewport, touch): privat läge, offline-start, uppdateringsprompt och ny version, Web Share-export, push-flaggan. Kräver `npm run build`.
* `dotnet test`: prenumerationer och påminnelser (`PushReminderTests`), utskicket (`tests/Cloze.Tests/Push`: RFC 8291-vektor, VAPID, schemaläggning, 410/429, falsk push-tjänst), cache-huvuden (`PwaCache`).

### Ej provat i riktig WebKit (kräver en iPhone)

Chromium-emulering ger rätt användaragent, skärm och touch men **inte** Safaris beteenden. Prova på en riktig enhet:

1. 7-dagarsrensningen (kan inte påskyndas; kontrollera att `persist()` svarar `true` i hemskärmsläge på iOS 17+).
2. Att `touchend`-upplåsningen räcker för både `<audio>`, `speechSynthesis` och `AudioContext`; ljudet hörs med ringsignalsknappen på tyst (`audioSession.type = 'playback'`); bakgrundsstopp vid låst skärm.
3. Röstlistan: vilka es-röster som faktiskt visas (Premium/Enhanced måste hämtas under Inställningar → Hjälpmedel → Talat innehåll) och att nyhetsrösterna aldrig väljs.
4. Uppdateringsflödet i en hemskärmsapp: ny `sw.js` upptäcks efter återupptagning, "Uppdatera nu" laddar om utan fastnad.
5. Offline-start från hemskärmen i flygplansläge, samt köat svar som skickas när nätet kommer tillbaka efter en natt i bakgrunden (token har gått ut).
6. Delningsrutan för Anki-exporten ("Spara i Filer") och att filen går att importera i Anki.
7. Push (kräver riktiga VAPID-nycklar på servern, `docs/DEPLOY.md` avsnitt 3.1): tillståndsfråga, prenumeration, notis (sätt tiden till om två minuter och lås skärmen) och tryck på notisen i en installerad app: Hueco ska öppnas på startsidan.
