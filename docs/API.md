# Hueco – API-kontrakt

**Version 1.** Alla vägar ligger under `/api/v1`. JSON är camelCase. Tider är ISO 8601 i UTC.
Ljudfiler serveras som statiska filer under `/audio/...` (eller en CDN-URL) och kräver ingen token.

## Autentisering

Alla vägar utom `/auth/*`, `/healthz` och `/openapi/v1.json` kräver `Authorization: Bearer <accessToken>`.
Utan giltig token svarar servern `401 { "error": "..." }`. Samma flöde gäller för PWA och en framtida native-app (inga cookies).

* Access-token gäller 60 minuter. **Refresh-token** gäller 30 dagar och **roteras** vid varje användning: den gamla blir ogiltig.
  Återanvänds en redan använd refresh-token återkallas hela dess familj och användaren måste logga in igen.
* Klienten bör förnya vid `401` (en gång) och sedan göra om anropet.

### POST /api/v1/auth/register

`{ "email": "a@b.se", "password": "minst 10 tecken", "displayName": "Tobias" }` → `201`

```json
{ "accessToken": "...", "expiresAt": "2026-11-29T21:00:00Z", "refreshToken": "...",
  "user": { "id": "guid", "email": "a@b.se", "displayName": "Tobias", "role": "user" } }
```

`400` vid ogiltig e-post eller lösenord kortare än 10 tecken. `409` om e-posten redan finns.
Den första registreringen på en databas med data från före konton **övertar** den datan (migrering från en användare).

### POST /api/v1/auth/login
`{ "email", "password" }` → `200` samma svar som register. `401` vid fel uppgifter (samma svar oavsett om e-posten finns).

### POST /api/v1/auth/refresh
`{ "refreshToken" }` → `200` nytt par (access + refresh). `401` om ogiltig, utgången eller redan använd.

### POST /api/v1/auth/logout
`{ "refreshToken" }` → `204`. Återkallar den refresh-token (idempotent).

### POST /api/v1/auth/logout-all  (kräver token)
→ `204`. Återkallar alla användarens refresh-tokens.

## Konto

### GET /api/v1/me
```json
{ "id": "guid", "email": "a@b.se", "displayName": "Tobias", "role": "user",
  "courses": [ { "id": 1, "name": "Spanska från engelska", "targetLanguage": "es", "supportLanguage": "en" } ],
  "activeCourseId": 1 }
```

### PUT /api/v1/me
`{ "displayName": "Tobias" }` → `200` samma som GET.

### GET /api/v1/me/export
→ `200` en JSON-fil med allt som hör till användaren: profil, inställningar, kort och alla repetitioner.

### DELETE /api/v1/me
`{ "password": "..." }` → `204`. Raderar kontot och **all** användardata oåterkalleligt. **`403`** vid fel lösenord (`401` betyder alltid ogiltig eller utgången token, så klienten kan skilja på dem).

## Kurser

En kurs är ett målspråk med ett stödspråk (idag bara `es←en`, id 1). Alla innehållsvägar (`session`, `collections`, `stats`)
tar `?course=<id>`. Utelämnas den används `activeCourseId`. Okänd eller icke-inskriven kurs ger `404`.

## Hälsa och spec

* `GET /healthz` → `200 { "status": "ok" }` (ingen token). Kontrollerar databasen.
* `GET /openapi/v1.json` → OpenAPI 3-spec (ingen token). Checkas in som `docs/openapi.json`.

## GET /api/v1/session?mode=choice|type|listen&size=10&collection=<slug>

Nästa runda. Förfallna kort först (mest försenade först), sedan nya kort efter `rank`,
inom dagens gränser. `collection` är valfri.

```json
{
  "cards": [
    {
      "clozeId": 123,
      "sentenceId": 456,
      "mode": "choice",
      "collection": "top-1000",
      "isNew": true,
      "before": "Mañana tengo que ",
      "answer": "levantarme",
      "after": " temprano para el tren.",
      "translation": "Tomorrow I have to get up early for the train.",
      "options": ["acostarme", "levantarme", "quedarme", "despertarse"],
      "audioUrl": "/audio/456.mp3",
      "voice": "es-ES-ElviraNeural",
      "lemma": "levantar",
      "partOfSpeech": "VERB",
      "frequencyRank": 812,
      "seenCount": 0,
      "authorEs": "someone",
      "authorEn": "someone"
    }
  ],
  "today": { "dueRemaining": 23, "newRemaining": 20 }
}
```

* `options` är bara satt när `mode == "choice"` (4 alternativ, blandade, inklusive `answer`), annars `null`.
* `answer` skickas med så att PWA:n kan ge direkt återkoppling och fungera offline.
  Servern rättar ändå om vid `POST /api/reviews`, och `ReviewLog` är sanningen.
* `audioUrl` kan vara `null`.

## POST /api/v1/reviews

```json
{ "clozeId": 123, "mode": "type", "answer": "esta", "elapsedMs": 5200, "hintUsed": false,
  "clientId": "uuid", "answeredAt": "2026-11-29T20:15:00Z" }
```

`clientId` (valfri) gör anropet idempotent **per användare** så att offline-kön kan skicka om utan dubbletter.
`answeredAt` (valfri) är tidpunkten då svaret gavs offline. `answer` kan vara `null` eller tom
sträng för "Visa svaret".

```json
{
  "verdict": "accent",
  "rating": "hard",
  "correctAnswer": "está",
  "nextDueAt": "2026-12-01T20:15:00Z",
  "intervalDays": 2
}
```

* `verdict`: `correct` | `accent` (saknad accent) | `almost` (Levenshtein 1) | `wrong` | `shown`
* `rating`: `again` | `hard` | `good` | `easy`

Betyg: `wrong`/`shown` → again. `accent`/`almost` → hard. `correct` → hard om ledtråd användes eller
`elapsedMs > 15000`, easy om läge `type`/`listen`, utan ledtråd och `elapsedMs < 4000`, annars good.
`choice` ger aldrig easy.

## POST /api/v1/cards/{clozeId}/known

Markerar "kan redan". Tom body. Svar: `{ "nextDueAt": "...", "intervalDays": 60 }`.

## GET /api/v1/stats

```json
{
  "streak": 12,
  "learnedLemmas": 1248,
  "learnedThisWeek": 18,
  "retentionPct": 91,
  "targetRetentionPct": 90,
  "perDay": [ { "date": "2026-11-29", "count": 86 } ],
  "today": { "reviewed": 14, "dueRemaining": 23, "newRemaining": 20 },
  "tomorrow": { "due": 41, "new": 20 },
  "hardest": [ "por / para", "quedarse" ]
}
```

* `perDay` har exakt 30 poster, äldst först, sista är idag (0 för dagar utan repetitioner).
* `retentionPct` är `null` tills det finns minst en repetition av ett redan sett kort de senaste 30 dagarna
  (andel som inte blev Again). Visa då "–".
* `learnedThisWeek` = lemman vars första repetition skedde de senaste 7 dagarna.
* `learnedLemmas` = distinkta lemman med ett kort i Review-tillstånd och stabilitet ≥ 21 dagar.
* `hardest` = upp till 4 lemman med högst svårighet bland nyligen sedda kort.

## GET /api/v1/collections

```json
[ { "slug": "top-1000", "name": "Topp 1 000 ord", "total": 1000, "seen": 640 } ]
```

## GET /api/v1/settings · PUT /api/v1/settings

```json
{ "newPerDay": 20, "maxReviewsPerDay": 200, "targetRetention": 0.9,
  "preferredVoice": "es-ES-ElviraNeural", "timeZone": "Europe/Stockholm" }
```

## GET /api/v1/about

Licens och attribution för Om-sidan:
`{ "sources": [ { "name": "Tatoeba", "url": "https://tatoeba.org", "license": "CC BY 2.0 FR", "licenseUrl": "https://creativecommons.org/licenses/by/2.0/fr/" } ] }`

## Fel

`401` utan giltig token, `400` med `{ "error": "..." }` vid ogiltig indata, `404` om cloze saknas.
