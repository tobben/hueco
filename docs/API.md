# Hueco – API-kontrakt

Alla anrop kräver headern `X-Api-Key: <nyckel>` när `ApiKey` är satt i serverns konfiguration
(tom nyckel = öppet, endast för utveckling). JSON är camelCase. Tider är ISO 8601 i UTC.
Ljudfiler serveras som statiska filer under `/audio/...` (eller en CDN-URL) och kräver ingen nyckel.

## GET /api/session?mode=choice|type|listen&size=10&collection=<slug>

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

## POST /api/reviews

```json
{ "clozeId": 123, "mode": "type", "answer": "esta", "elapsedMs": 5200, "hintUsed": false,
  "clientId": "uuid", "answeredAt": "2026-11-29T20:15:00Z" }
```

`clientId` (valfri) gör anropet idempotent så att offline-kön kan skicka om utan dubbletter.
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

## POST /api/cards/{clozeId}/known

Markerar "kan redan". Tom body. Svar: `{ "nextDueAt": "...", "intervalDays": 60 }`.

## GET /api/stats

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

## GET /api/collections

```json
[ { "slug": "top-1000", "name": "Topp 1 000 ord", "total": 1000, "seen": 640 } ]
```

## GET /api/settings · PUT /api/settings

```json
{ "newPerDay": 20, "maxReviewsPerDay": 200, "targetRetention": 0.9,
  "preferredVoice": "es-ES-ElviraNeural", "timeZone": "Europe/Stockholm" }
```

## GET /api/about

Licens och attribution för Om-sidan:
`{ "sources": [ { "name": "Tatoeba", "url": "https://tatoeba.org", "license": "CC BY 2.0 FR", "licenseUrl": "https://creativecommons.org/licenses/by/2.0/fr/" } ] }`

## Fel

`401` utan giltig nyckel, `400` med `{ "error": "..." }` vid ogiltig indata, `404` om cloze saknas.
