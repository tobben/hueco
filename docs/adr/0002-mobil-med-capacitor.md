# 0002 – PWA nu, mobilapp via Capacitor sedan

**Status:** beslutad 2026-11-29. **Verifierad:** nej. Ingen enhet eller emulator fanns tillgänglig. Backlog E13-01 kräver en teknisk spik.

## Sammanhang
Målet är att appen i dag ska fungera på telefonen och sparas på hemskärmen (PWA), och sedan enkelt kunna bli en riktig mobilapp, med en betalmodell
möjlig i framtiden.

## Beslut
Paketera den befintliga React-PWA:n i **Capacitor** när det är dags. En kodbas, snabbast till butik, och inga UI-omskrivningar.

## Det som gör det möjligt (redan byggt)
* **Plattformsadapter** (`web/src/platform/`) för lagring, ljud, notiser, tal, delning och miljö. En kontroll i CI (`check:platform`) förbjuder direkt
  användning av webbläsar-API:er utanför adaptern, så byte till Capacitor-plugin blir ett enda ställe.
* **API-first:** versionerat (`/api/v1`), bearer-token utan cookies, OpenAPI-spec och genererade klienttyper.
* **Offline-first kö** med idempotens (`clientId`) och optimistisk samtidighet på kort, så att synk från flera enheter inte tappar svar.
* Tokenlagring bakom adaptern. På webben ligger den i `localStorage`; i en native-app ska den flyttas till Keychain/Keystore via adaptern.

## Känd risk
* **Tala/mikrofon:** Web Speech API är opålitligt på iOS Safari (backlog E13-11, E3-03).
* **Ljud på iOS:** begränsningar för autoplay och tyst-läge (E13-05).
* **Köp i appen:** butikernas regler för digitala prenumerationer. Verifiera aktuella villkor innan betalning byggs (backlog E12-03).
* **Push på iOS** kräver installerad PWA (webbpush) eller APNs i native-appen (E13-06).

## Valdes bort (för nu)
React Native/Expo (mer native-känsla men UI skrivs om) och Flutter (allt skrivs om). Omprövas om Capacitor-spiken visar att talträning eller ljud inte
fungerar tillräckligt bra.
