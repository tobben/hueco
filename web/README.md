# Hueco – webb (PWA)

React + Vite + TypeScript. Implementerar designen mot API-kontraktet i `../docs/API.md` (**v1**, `/api/v1`).
Fas 2 (berättelser/läsvy) ingår inte.

Appen kräver inloggning. Första gången skapar du ett konto, sedan loggar du in. Du förblir inloggad efter omstart.

## Kommandon

```bash
npm install
npm run dev        # Vite på :5173, proxar /api och /audio till http://localhost:5080
npm run mock       # mock-API v1 på :5080 med hårdkodade meningar (ingen backend behövs)
npm test           # plattformskontroll + vitest (97 tester): rättning, betyg, format, offline-kö, auth, plattformsadapter, mock mot OpenAPI
npm run check:platform  # bara plattformskontrollen (se Plattformsadapter)
npm run gen:api    # genererar src/api/schema.d.ts ur ../docs/openapi.json (se Typer ur OpenAPI)
npm run check:api  # failar om den incheckade schema.d.ts inte är aktuell (för CI)
npm run build      # typkontroll + produktionsbygge i dist/ (inkl. service worker)
npm run preview    # serverar dist/ på :4173 med samma proxy
```

Mocken: `PORT=5080`, `MOCK_NO_RETENTION=1` (retentionPct = null), `MOCK_ACCESS_TTL_MS=2000` (access-token gäller 2 s, för att
se förnyelsen i praktiken). Den implementerar hela v1 (auth med rotation, `/me`, kurs, export, radering). Inget konto finns från
start och allt ligger i minnet. `src/mock-contract.test.ts` validerar varje mocksvar mot `docs/openapi.json` (alla fält, `nullable`,
inga extra fält) och kräver att varje endpoint i schemat anropas, så mocken kan inte glida från kontraktet.

Skärmdumpar: `node scripts/screens.cjs` (kräver Playwright och körande mock + preview), ligger i `docs/screens/`.

Helhetstest av inloggning, förnyelse och kontohantering i riktig Chromium (20 kontroller):

```bash
MOCK_ACCESS_TTL_MS=2000 npm run mock &     # :5080
npm run build && npm run preview &         # :4173
node scripts/e2e-auth.cjs --shots          # --shots sparar skärmdumpar i docs/screens/
```

## Miljövariabler och inställningar

| Namn | Vad |
|---|---|
| `VITE_API_URL` | API-bas-URL vid bygge. Tom = samma ursprung. Kan åsidosättas i appen under Inställningar. |
| `API_TARGET` | Proxymål för `dev`/`preview` (standard `http://localhost:5080`). |

API-adressen kan åsidosättas i appen under Inställningar → Avancerat (för hosting eller native). Det finns ingen API-nyckel längre.

## Offline

Service worker (vite-plugin-pwa) precachar appskalet och typsnitt och cachar `/audio/` vid körning.
Startsidan hämtar rundan i förväg; svar och "kan redan" köas i IndexedDB med `clientId` och `answeredAt` och
skickas när nätet är tillbaka (`online`-event och vid start).

## Inloggning

* Bearer-token i `Authorization` (inga cookies), så samma flöde fungerar i PWA och i en framtida native-app.
* Access-token gäller 60 min, refresh-token 30 dagar och **roteras** av servern. Vid `401` förnyas tokens **en** gång och anropet görs om.
  Samtidiga anrop delar *samma* förnyelse (`refreshTokens()` i `src/api.ts`), annars skulle en refresh-token användas två gånger och
  servern återkalla hela token-familjen. Nekar servern förnyelsen loggas man ut; ett nätverksfel loggar inte ut.
* Utgången session ger tillbaka dig dit du var efter inloggning. Ett medvetet *Logga ut* eller *Radera konto* börjar på Hem (`signOut()`).
* **Offline-kön är per användare.** Varje köpost har `userId`. Kön skickas bara med den inloggades token och bara hennes egna poster,
  utloggad skickas inget, och andras poster ligger kvar orörda. Poster utan `userId` (från före konton) kastas hellre än att gissa ägare.
* Förhämtade rundor cachas under nyckeln `<userId>:<kurs>:session:<läge>`. Kontoradering rensar användarens kö och cache.
* Tokens sparas via plattformsadaptern. På web är det `localStorage`; i en native-app byts det mot Keychain/Keystore utan att koden ändras.

## Typer ur OpenAPI

Kontraktstyperna kommer ur `src/api/schema.d.ts`, som genereras ur `../docs/openapi.json` med `openapi-typescript` och **checkas in**.
`src/lib/types.ts` är bara tunna alias plus de klientbegrepp schemat inte uttrycker (`Mode`, `Verdict`, `Rating`: schemat har dem som
vanliga strängar utan enum).

* `npm run gen:api` genererar om. `npm run check:api` genererar till en temporär fil och failar om den incheckade skiljer sig (CI).
  Ändras API:t: uppdatera `docs/openapi.json`, kör `gen:api`, och låt `tsc` peka ut var klienten ska följa med.
* Schemat listar inga `required`, så generatorn körs med `--properties-required-by-default`: alla fält finns, och de som kan vara `null`
  är markerade `nullable` i schemat och blir `T | null`.
* **Generatorn ligger i ett eget paket, `tools/gen-api/`** (exakt `openapi-typescript@7.13.0` + `typescript@5.9.3`, egen lockfil).
  Skälet: `openapi-typescript` kräver TypeScript 5 och använder dess kompilator-API (`ts.factory`), som saknas i TypeScript 7 som appen
  byggs med (provat: `TypeError: Cannot read properties of undefined (reading 'createKeywordTypeNode')`). Beroendena installeras
  automatiskt vid första `gen:api`/`check:api` (`npm ci --prefix tools/gen-api`). I CI körs `npm ci` i `web/` och sedan `npm run check:api`.

## Plattformsadapter

All plattformsspecifik kod ligger i `src/platform/` (`storage`, `audio`, `notifications`, `speech`, `share`, `files`, `env`).
Webbimplementation nu, Capacitor-plugin senare. Resten av koden importerar bara `../platform`.

`scripts/check-platform.mjs` kör i `npm test` och failar om `localStorage`, `sessionStorage`, `indexedDB`, `idb-keyval`, `new Audio`,
`Notification`, `SpeechRecognition` eller `navigator.share` används utanför `src/platform/` (testfiler är undantagna, kommentarer ignoreras).
`notifications` och `speech` är stubbar tills E13-06 respektive E13-11 byggs.

## Struktur

`src/lib/grading.ts` (rättning/betyg, port av serverlogiken), `src/lib/queue.ts` (offline-kö per användare),
`src/lib/auth.ts` (tokens, användare, profil, aktiv kurs), `src/lib/session.ts` (hämtar `/me`),
`src/api.ts` (klient med förnyelse), `src/api/schema.d.ts` (genererad), `tools/gen-api/` (generatorn), `src/platform/*` (adapter), `src/screens/*` (inkl. `Login`, `Settings` med Konto),
`dev-mock/server.mjs`.
