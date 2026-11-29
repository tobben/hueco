# Hueco – webb (PWA)

React + Vite + TypeScript. Implementerar designen mot API-kontraktet i `../docs/API.md`.
Fas 2 (berättelser/läsvy) ingår inte.

## Kommandon

```bash
npm install
npm run dev        # Vite på :5173, proxar /api och /audio till http://localhost:5080
npm run mock       # mock-API på :5080 med hårdkodade meningar (ingen backend behövs)
npm test           # vitest: rättning, betyg, format, offline-kö
npm run build      # typkontroll + produktionsbygge i dist/ (inkl. service worker)
npm run preview    # serverar dist/ på :4173 med samma proxy
```

Mocken: `PORT=5080`, `API_KEY=hemlig` (kräver headern `X-Api-Key`), `MOCK_NO_RETENTION=1` (retentionPct = null).
Skärmdumpar: `node scripts/screens.cjs` (kräver Playwright och körande mock + preview), ligger i `docs/screens/`.

## Miljövariabler och inställningar

| Namn | Vad |
|---|---|
| `VITE_API_URL` | API-bas-URL vid bygge. Tom = samma ursprung. Kan åsidosättas i appen under Inställningar. |
| `API_TARGET` | Proxymål för `dev`/`preview` (standard `http://localhost:5080`). |

API-adress och API-nyckel anges i appen (Inställningar) och sparas i `localStorage`.

## Offline

Service worker (vite-plugin-pwa) precachar appskalet och typsnitt och cachar `/audio/` vid körning.
Startsidan hämtar rundan i förväg; svar och "kan redan" köas i IndexedDB med `clientId` och `answeredAt` och
skickas när nätet är tillbaka (`online`-event och vid start).

## Struktur

`src/lib/grading.ts` (rättning/betyg, port av serverlogiken), `src/lib/queue.ts` (offline-kö),
`src/api.ts` (klient), `src/screens/*`, `dev-mock/server.mjs`.
