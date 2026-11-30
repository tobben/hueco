# Hueco – webb (PWA)

React + Vite + TypeScript. Implementerar designen mot API-kontraktet i `../docs/API.md` (**v1**, `/api/v1`).
Fas 2 (berättelser/läsvy) ingår inte.

Appen kräver inloggning. Första gången skapar du ett konto, sedan loggar du in. Du förblir inloggad efter omstart.

## Kommandon

```bash
npm install
npm run dev        # Vite på :5173, proxar /api och /audio till http://localhost:5080
npm run mock       # mock-API v1 på :5080 med hårdkodade meningar (ingen backend behövs)
npm test           # plattformskontroll + vitest (146 tester): rättning, betyg, format, offline-kö, auth, spärr, formulär, aktiv samling, rundresultat, plattformsadapter, mock mot OpenAPI
npm run check:platform  # bara plattformskontrollen (se Plattformsadapter)
npm run gen:api    # genererar src/api/schema.d.ts ur ../docs/openapi.json (se Typer ur OpenAPI)
npm run check:api  # failar om den incheckade schema.d.ts inte är aktuell (för CI)
npm run build      # typkontroll + produktionsbygge i dist/ (inkl. service worker)
npm run preview    # serverar dist/ på :4173 med samma proxy
```

Mocken: `PORT=5080`, `MOCK_NO_RETENTION=1` (retentionPct = null), `MOCK_ACCESS_TTL_MS=2000` (access-token gäller 2 s, för att
se förnyelsen i praktiken), `MOCK_REQUIRE_VERIFIED=1` (obekräftad e-post får bara `GET /me`, `/auth/*` och `/me/change-*`, annars
`403 email_not_verified`), `MOCK_EMAIL_THROTTLE_MS` (standard 60 000, som servern) och `MOCK_PUBLIC_URL` (bas för länkarna i mejlen).
Den implementerar hela v1: auth med rotation, `/me`, kurs, export, radering, **e-postflöden** (engångstoken som bara senaste länken
gäller, utgång, throttling, `forgot-password` svarar alltid 204, återställning återkallar alla sessioner), **mastery och poäng enligt
formeln i API.md**, rundinställningar, `learned` per samling, och **placeringstest och startrang** (bara i mocken, inget UI än).
Mejl skrivs i konsolen och finns dev-only på `GET /__mock/mails?to=<epost>` (JSON med `link` och `token`; `DELETE` rensar), och
`POST /__mock/advance {ms}` flyttar mockens klocka (för token-utgång). Inget konto finns från start och allt ligger i minnet. `src/mock-contract.test.ts` validerar varje mocksvar mot `docs/openapi.json` (alla fält, `nullable`,
inga extra fält) och kräver att varje endpoint i schemat anropas, så mocken kan inte glida från kontraktet.

Skärmdumpar: `node scripts/screens.cjs` (kräver Playwright och körande mock + preview), ligger i `docs/screens/`.

Helhetstest av inloggning, förnyelse och kontohantering i riktig Chromium (23 kontroller):

```bash
MOCK_ACCESS_TTL_MS=2000 npm run mock &     # :5080
npm run build && npm run preview &         # :4173
node scripts/e2e-auth.cjs --shots          # --shots sparar skärmdumpar i docs/screens/
```

Helhetstest av e-postflöden, kontohantering, rundinställningar, behärskning, poäng och aktiv samling (54 kontroller). Skriptet startar
själv två mock-/preview-par (A vanlig, B med `MOCK_REQUIRE_VERIFIED=1`), så det räcker med ett bygge:

```bash
npm run build && node scripts/e2e-account.cjs --shots     # E2E_DEBUG=1 visar processernas fel
```

Det täcker: registrera → verifieringsmejl → bekräfta (engångs) → glömt lösenord (samma svar för okänd adress) → återställ → byt
lösenord (ny session, kvar inloggad) → byt e-post (länk till nya adressen) → rundinställningar (stepper, "Starta runda · 7 kort") →
spela med behärskning före → efter och poäng → rundans sammanfattning → Statistik/Hem-poäng → aktiv samling → offline utan gissade
poäng, samt spärren för obekräftad e-post (spärrskärm, "Jag har bekräftat", bekräfta i annan flik).

## Konto och e-post

* **Publika sidor** (utan bottennav): `/glomt-losenord`, `/aterstall-losenord?token=`, `/verifiera-epost?token=`, `/bekrafta-epost?token=`.
  Länkarna ur mejlen öppnar dem och sidan anropar API:t. Token är engångs: sidorna som "öppnar" en länk (`EmailLink.tsx`) anropar en gång
  (ref-vakt mot dubbelkörning i StrictMode). Återställningssidan kontrollerar länken först när formuläret skickas (det finns ingen
  endpoint för att förhandsvalidera), och `400 invalid_token` ger "Länken fungerar inte" med väg till en ny länk.
* **Glömt lösenord** svarar alltid likadant, så skärmen avslöjar inte vilka adresser som har konto.
* **Spärr för obekräftad e-post** (`src/lib/gate.ts`): API-klienten sätter spärren när servern svarar `403` med `code: "email_not_verified"`
  och `RequireAuth` skickar då till `/bekrafta-din-epost` tills `GET /me` visar `emailVerified`. `ApiError.code` bär serverns felkod.
  Köade offline-svar kastas **inte** bort av spärren; de väntar. `DELETE /me` och byt lösenord/e-post skiljer fel lösenord (403) från spärren (403 + kod).
* **Byt lösenord** ersätter lagrade tokens med den nya sessionen servern ger (övriga enheter loggas ut, den här inte).
* **Byt e-post** skickar länken till den NYA adressen; adressen byts först när länken öppnats (`409` om någon hunnit före).
* Formulärvalidering i klienten (`src/lib/forms.ts`) ger snabb återkoppling; servern är alltid sanningen.

## Övning: rundinställningar, behärskning, poäng och samlingar

* **Rundinställningar** (Inställningar → Övning): meningar per runda (5–50) och högst så många repetitioner per runda (0–50, 0 = bara nya).
  Rundan anropar `GET /session` **utan `size`**, så servern använder inställningen; Hem-knappen visar `Starta runda · N kort`.
* **Behärskning** (`MasteryMeter`): fyra steg (25/50/75/100 %) som skiljs åt med form och inte bara färg (fylld = tidigare nådd, fylld med
  accent och "+" = uppnådd nu, streckad = ej nådd) plus ett textalternativ. Visar nivå före (kortet) → efter (svaret).
* **Poäng** kommer från serverns svar (`points`) och visas som "+N poäng" i banderollen, i rundans slutskärm och i Statistik/Hem.
* **Offline gissas ingenting.** Klientens egen rättning känner varken poäng eller nivå efter svaret. Köade svar visar bara nivån före, och
  slutskärmen räknar dem som "väntar på synk" (`src/lib/roundResult.ts`).
* **Aktiv samling** (`src/lib/activeCollection.ts`): att trycka på en samling gör den aktiv ("Övar: …", med val "Alla samlingar").
  Sparas per **användare och kurs** via plattformsadaptern. Starta runda skickar `?collection=`, och förhämtningen och cache-nyckeln
  (`<userId>:<kurs>:session:<läge>:<samling>`) tar hänsyn till vald samling.
* Samlingar visar "inlärda X av Y" med en tvåfärgad stapel: inlärda (fylld) och sedda (randig).

## Lärfunktioner: placeringstest, dagligt mål, svåra ord, AI-förklaring, anteckning/dölj/rapportera, admin

Allt nedan följer `docs/API.md` / `docs/openapi.json` och är testat mot mocken (kontraktstestet validerar varje svar mot schemat och
`NOT_MOCKED_YET` är tom: alla endpoints täcks). Bara det som kräver nät är nätberoende, och **inget av det köas offline**.

| Funktion | Var | Anteckning |
|---|---|---|
| Placeringstest | `/placering` (`screens/Placement.tsx`) | ~20 flervalsfrågor i Flerval-stilen men utan rätt/fel. "Vet inte" skickas som `answer: null`. Inget går att ändra efter svar. Resultat: `≈ 3 500 ord`, CEFR, stapel per frekvensband (med `role="img"` + textalternativ och procent som text), varning vid `partial`/tunt band, förklaring av osäkerheten. Val: "Börja på min nivå" (`PUT /courses/{id}/start-rank` med `suggestedStartRank`) eller "Börja från början" (0). Offline: tydligt "kräver nät". |
| Ingångar | Hem, Inställningar → Nivå, Statistik | Hem visar "Hitta din nivå" som primärt kort högst upp tills ett test är gjort eller avfärdat ("Hoppa över för nu", sparas per användare på enheten), sedan en rad med senaste uppskattningen (ur `me.courses[]`). Statistik listar historiken (`GET /placement/results`). Inställningar visar startrang och "Börja från början". |
| Dagligt mål | Hem + Inställningar → Träning | Förlopp "Dagens mål: 80 av 100 poäng" (progressbar med `aria-valuetext`), "Målet är nått" vid `goal.reached`, dolt helt vid mål 0. |
| Svåra ord | Hem "Träna mina svåra ord" | `GET /session?focus=hard` (`/runda/<läge>?focus=hard`). Sammanfattningen säger "Extra övning"; tom lista ger ett vänligt meddelande. Egen cache-nyckel. |
| AI-förklaring | Efter svar (`components/CardTools.tsx`) | Knappen "Förklara" visas bara om `GET /explain/status` säger `enabled`. Kortet är märkt "Förklaring skriven av AI. Den kan innehålla fel." och visar "kvar idag: N". 429/501/502/offline har egna svenska meddelanden. Språk Svenska/English väljs lokalt i Inställningar (`explainLanguage`, standard sv). |
| Anteckning | Efter svar + diskret rad på kortet | Textarea, max 500 tecken med räknare, sparas vid blur eller med knapp, tom text raderar. |
| Dölj / rapportera | Efter svar → "Mer" | "Dölj den här meningen", "Rapportera meningen…" (riktiga radioknappar, kommentar max 300). Rundan går vidare. Inställningar → "Dolda meningar" med "Visa igen". |
| Admin | `/admin/rapporter` (`screens/AdminReports.tsx`) | Länk i Inställningar bara om `me.role === 'admin'`. Rapporter per mening med orsaker och kommentarer, "Markera som hanterad", "Stäng av meningen för alla"/"Slå på igen", flik Hanterade. Andra får ett vänligt 403-meddelande utan att klienten ens frågar servern. |

Ren logik (texter, procent, gränser, felmeddelanden) ligger i `src/lib/learning.ts` och är enhetstestad i `src/lib/learning.test.ts`.

### Mocken och lärfunktionerna

* Admin: registrera dig som `MOCK_ADMIN_EMAIL` (standard `admin@example.com`) för rollen `admin`.
* AI-förklaring: `POST /__mock/explain` med `{ "enabled": bool, "fail": bool, "dailyLimit": n }` styr av/på, 502 och dagsgränsen (429).
  `MOCK_EXPLAIN=off` startar mocken med funktionen avstängd.
* Rapport döljer meningen för den som rapporterade (som servern), 20 rapporter per dygn, `focus=hard` ger kort sedda minst två gånger.

### E2E för lärfunktionerna

```bash
npm run build && node scripts/e2e-learning.cjs --shots     # startar eget mock-/preview-par på 5292/4292
```

Riktig Chromium (390×844, `serviceWorkers: 'block'`) som kör placeringstestet (inkl. offline och `answer: null`), startrang, dagligt mål
(nått, noll), svåra ord, förklaring (sv/en, 429, 502, offline, av), anteckning (500-gräns, radera, offline), dölj/visa igen, rapport,
samt att adminvyn är stängd för vanliga användare och fungerar för admin. Misslyckas på alla konsolfel.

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
* Förhämtade rundor cachas under nyckeln `<userId>:<kurs>:session:<läge>[:<samling>]`. Kontoradering rensar användarens kö och cache.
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
`src/lib/auth.ts` (tokens, användare, profil, aktiv kurs), `src/lib/session.ts` (hämtar `/me`), `src/lib/gate.ts` (spärr för obekräftad e-post),
`src/lib/forms.ts`, `src/lib/activeCollection.ts`, `src/lib/roundResult.ts`, `src/lib/learning.ts`, `src/components/CardTools.tsx`, `src/components/HiddenList.tsx`,
`src/api.ts` (klient med förnyelse), `src/api/schema.d.ts` (genererad), `tools/gen-api/` (generatorn), `src/platform/*` (adapter), `src/screens/*` (inkl. `Login`, `Settings` med Konto),
`dev-mock/server.mjs`.
