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
| Rörelse | Global `prefers-reduced-motion: reduce` stänger av animationer och övergångar; belöningsbaren och bottenarket har egna skydd. | `styles.css` |
| Textstorlek | Alla `font-size` är `rem` med rem-basen 17 px (= iOS "Large"). På iOS sätts `html { font: -apple-system-body }`, så Dynamic Type följer med i Safari och hemskärms-PWA (men Safari-appens "Textstorlek"/aA-menyn och systemets storlek styr). Kontroller har `min-height`, inte `height`; hemsidans rubrikrad bryter rad. | `styles.css` |
| VoiceOver | Rundan är ett `main`-landmärke; luckan är `img "lucka"` (facit läcker aldrig); fokus flyttas efter svar/Fortsätt/Ångra; framstegsfältet är `progressbar` med värdetext; specialtecken har `aria-label`. | `Round.tsx` (testas av `e2e-a11y.cjs`) |
| Tema | `theme-color` i två metataggar (mörkt `#111315`, ljust `#FAF8F4`, = `--bg`). Väljer användaren tema i appen sätter `applyTheme` båda till det valda. Kontrast låses av `contrast.test.ts`. | `index.html`, `settings.ts` |
| Gester | Ingen egen horisontell swipe, inga `touch*`/`pointermove`-hanterare och ingen horisontell scroll-container (testas statiskt), så iOS kantgest för "bakåt" aldrig krockar. | `ios.test.ts` |
| Hemskärm | `apple-mobile-web-app-capable`, `status-bar-style=default` (statusfältet följer systemets mörkt/ljust; `black-translucent` ger vit text på det ljusa temat), titel, `apple-touch-icon` 120/152/167/180, 22 startskärmsbilder (11 iPhone-storlekar × mörkt/ljust, ~400 kB). Startbilderna ligger i `public/splash/` och är undantagna från service workerns förhandscache. | `index.html`, `web/public/` |

Skapa om ikoner och startbilder (efter ändrad `public/icon.svg`): `node scripts/make-ios-assets.cjs` i `web/` (skriver även `<link>`-raderna i `index.html`). iPad har ingen startbild (faller tillbaka på ikon och bakgrundsfärg).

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

Rapportera avvikelser med iOS-version, enhet, Safari/hemskärm och en skärminspelning.
