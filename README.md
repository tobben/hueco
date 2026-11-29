# Hueco

En personlig cloze-app för spanska (från engelska) som tränar läsning och hörförståelse. Fyll i luckan i en mening,
i tre lägen: **flerval**, **skriv** och **lyssna**. Repetitionen schemaläggs med **FSRS**. Appen har en användare och är
en PWA som går att installera på hemskärmen.

Specen finns i dokumentet *Clozemaster-klon för spanska – MVP-spec* och designen i canvasen *Cloze-appen för spanska – designer*.
Det här repot implementerar MVP:n. Fas 2 (berättelser) ingår inte, se längst ned.

## Så hänger det ihop

Allt tungt arbete (lemmatisering, LLM-filtrering, TTS) sker i **importen**. När du spelar behövs bara Postgres och
statiska ljudfiler, så en runda kostar ingenting att köra.

```
Tatoeba ─► Cloze.Importer ─► Postgres ◄─ Cloze.Api ◄─ PWA (web/)
            (7 steg, spaCy,      ▲            │
             LLM, Azure TTS)     └────────────┘  serverar även PWA:n och /audio
```

| Del | Vad | Var |
|---|---|---|
| `Cloze.Core` | `FsrsScheduler` (FSRS-5), rättning (NFC, accenter, Levenshtein), betygshärledning | `src/Cloze.Core` |
| `Cloze.Data` | EF Core-modell och migrationer för Postgres | `src/Cloze.Data` |
| `Cloze.Api` | ASP.NET Core Minimal API, API-nyckel, serverar PWA och ljud | `src/Cloze.Api` |
| `Cloze.Importer` | Konsolapp i sju steg som bygger korten | `src/Cloze.Importer` |
| PWA | React + Vite + TypeScript, offline-kö i IndexedDB | `web/` |

API-kontraktet står i [`docs/API.md`](docs/API.md).

## Kom igång

Krav: .NET 8 SDK, Node 22, Postgres 16.

```bash
# 1. Databas (eller använd docker compose, se nedan)
docker run -d --name hueco-db -e POSTGRES_USER=cloze -e POSTGRES_PASSWORD=cloze -e POSTGRES_DB=cloze -p 5432:5432 postgres:16
```

```bash
# 2. API (migrerar databasen vid uppstart). Port 5080.
export Auth__ApiKey=devkey
dotnet run --project src/Cloze.Api
```

```bash
# 3. PWA i utvecklingsläge (proxar /api och /audio till 5080)
cd web && npm ci && npm run dev
```

Öppna appen, gå till **Inställningar** och ange API-nyckeln. Utan innehåll är databasen tom, så importera först.
Vill du bara se gränssnittet utan backend: `cd web && npm run mock`.

### Allt i en container

```bash
cp .env.example .env     # sätt lösenord och API-nyckel
docker compose up -d --build
```

Appen svarar då på `http://localhost:8080`.

## Importera

Importen är sju steg och varje steg läser och skriver filer i `--work`, så du kan köra om ett enskilt steg.

```bash
dotnet run --project src/Cloze.Importer -- --help
```

| Steg | Gör | Behöver |
|---|---|---|
| `fetch` | Hämtar Tatoebas exporter och frekvenslista | nätåtkomst, `bzip2`, `tar` |
| `pair` | Parar spanska meningar med den kortaste engelska översättningen, 3–20 ord | |
| `lemmatize` | Lemma och ordklass med spaCy | `pip install spacy` och `python -m spacy download es_core_news_md` |
| `rank` | Rankar lemman mot en undertextfrekvenslista (OpenSubtitles) | |
| `cloze` | Väljer det mest sällsynta gissbara innehållsordet och tre distraktorer, sätter samling | |
| `filter` | LLM-betyg 0–3 via Anthropic batch-API, allt under 2 slängs | `ANTHROPIC_API_KEY` |
| `audio` | En MP3 per mening med Azure Neural TTS, es-ES och es-MX växelvis | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` |
| `load` | Skriver till Postgres, matchar på Tatoeba-id | `ConnectionStrings__Cloze` eller `--connection` |

Börja litet: `filter --limit 2000` och `audio --limit 2000` ger de första 2 000 meningarna (helg 1–2 i specen).

**Köra om importen** (Tatoeba uppdateras varje lördag) är säkert: `load` matchar på Tatoeba-id och samling, så din
FSRS-historik följer med. Ändras luckordet för en mening nollställs bara det kortet. `ReviewLog` rörs aldrig.

**Ljud** sparas i `<work>/audio` och serveras av API:t under `/audio` (sätt `Audio__Directory`). För Blob Storage bakom
en CDN: sätt `AZURE_STORAGE_CONNECTION_STRING` och ange `--blob-container` och `--audio-base-url`.

**Prova kedjan utan nätverk:** `scripts/e2e-fixture.sh` kör steg 2–5 och `load` på en liten syntetisk fixture
(`tests/fixtures/tatoeba`, 74 egenskrivna meningar i Tatoebas filformat) med `filter --no-llm`. `--no-llm` ger alla meningar
betyg 2 utan granskning och är bara till för att prova kedjan, inte en kvalitetskontroll.

## Hur appen räknar

* **Betyg härleds, du betygsätter aldrig själv.** Fel eller "visa svaret" → Again. Rätt men med ledtråd, efter mer än 15 s,
  med saknad accent eller felstavad på Levenshtein-avstånd 1 → Hard. Rätt → Good. Rätt i skriv/lyssna på under 4 s → Easy.
  Flervalsläget ger aldrig Easy.
* **Accenter:** *esta* för *está* räknas som rätt men markeras som "nästan" och betygsätts Hard (så som designens
  efter-svaret-skärm visar). `ñ` räknas inte som accent: *ano* är inte *año*.
* **Dagliga gränser:** 20 nya och 200 repetitioner (justerbart). Förfallna kort kommer före nya, de mest försenade först.
  Dygnet byter vid lokal midnatt i vald tidszon (standard Europe/Stockholm).
* **"Kan redan"** ger en startstabilitet på 60 dagar, så kortet dyker upp igen först om ett par månader.
* **Inlärt ord** = lemma med ett kort i Review och stabilitet ≥ 21 dagar.
* **Offline:** PWA:n hämtar en runda i förväg, köar svar i IndexedDB med `clientId` och `answeredAt` och skickar dem när nätet
  är tillbaka. Servern är idempotent på `clientId`, och rättningen sker på servern så att `ReviewLog` är sanningen.

## Tester

```bash
dotnet test                 # 121 tester: FSRS, rättning, API (SQLite i minnet), importsteg
cd web && npm test          # 19 tester: rättning, betyg, offline-kö
```

## Verifierat och inte verifierat

Körts på riktigt i utvecklingsmiljön:

* Hela lösningen bygger utan varningar. `dotnet publish` av API:t fungerar.
* Importkedjan steg 2–5 och `load` på fixturen med **riktiga** spaCy `es_core_news_md`, den riktiga frekvenslistan och **riktig Postgres 16**.
* API:t mot Postgres (migrationen från tom databas, en runda över HTTP, idempotent omsändning, statistik).
* PWA:n i en riktig Chromium mot det riktiga API:t: en runda i skrivläget, rätt, fel och statistik, utan konsolfel.

**Inte** verifierat, eftersom det kräver nycklar, nätverk eller verktyg som saknades:

* `fetch` mot tatoeba.org (blockerat härifrån). URL:erna följer Tatoebas exportlayout men är inte provkörda.
* `filter` mot Anthropic och `audio` mot Azure: testade mot fejkade HTTP-svar, aldrig mot de riktiga tjänsterna.
  Det betyder att **lyssningsläget aldrig har spelat upp riktigt ljud**.
* `docker build` och `docker compose` (ingen Docker-daemon fanns). Dockerfilen är genomläst men inte byggd.
* Offline-läget i en riktig webbläsare med service worker (enhetstestat, inte körts end-to-end).
* FSRS mot officiella referensvektorer. Algoritmen är FSRS-5 med standardvikterna och testas mot handräknade värden och
  invarianter, inte mot den officiella implementationens utdata. Jämför gärna mot referensen innan du litar på intervallen
  (`FsrsParameters.Version` anger versionen).
* Hela appen med **riktiga** Tatoeba-data i full skala (10 000 meningar). Kvaliteten på luckor och distraktorer är bedömd
  på 74 fixturmeningar. Att fler distraktorer än tänkt passar i luckan (till exempel *hoy* för *mañana*) är precis vad LLM-filtret ska fånga.

## Avvikelser från specen

* **.NET 8, inte "senaste LTS".** Det var den SDK som gick att installera där appen byggdes. Att höja `TargetFramework` och
  EF-paketen till den senaste LTS-versionen är en mekanisk ändring men är inte provad.
* **Autentisering:** en enda API-nyckel (header `X-Api-Key`). Entra ID-alternativet är inte byggt.
* **Lång tryckning på ett ord** för lemma och frekvensrang är inte gjort: API:t skickar bara lemmadata för luckordet.
* **Extra fält** utöver specens datamodell: `Cloze.CharStart/CharLength` (exakt lucka med skiljetecken),
  `ReviewLog.Verdict/HintUsed/WasNew/ClientId` (statistik, dagliga gränser och idempotent offline-synk) och en
  enradstabell `AppSettings`.
* **Samlingar** är icke överlappande frekvensband (`top-1000`, `top-2000`, `top-5000`, `top-20000`), inte "Fast Track" och "CEFR A2".
  Namnen i designen är exempeldata. Samlingar har ingen egen design, så den vyn är min tolkning.
* **Hosting är fortfarande en öppen fråga** (Azure Container Apps eller QNAP bakom Traefik). Dockerfilen fungerar för båda.

## Fas 2 (inte byggt)

Designen innehåller också **Berättelser** och **Läsvy** (LLM-skrivna berättelser på din nivå med tryck-för-kort). Specen
placerar dem i fas 2, och de kräver en berättelsegenerator som inte finns än, så de ingår inte.

## Licens och attribution

Meningarna kommer från [Tatoeba](https://tatoeba.org) under **CC BY 2.0 FR**. Appen visar källa, licens och författarnamn
per mening (feedbackkortet och Om-sidan). Tatoebas egna ljudfiler används inte. Kontrollera licensen på frekvenslistan du väljer innan
du släpper appen offentligt. Se avsnittet *Licenser och attribution* i specen.
