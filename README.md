# Hueco

**En personlig cloze-app för spanska, inspirerad av Clozemaster.** Du fyller i det saknade ordet i en riktig mening och
lär dig ord genom att se dem i sammanhang, tusentals gånger, i tre lägen: **flerval**, **skriv** och **lyssna**.
Repetitionen schemaläggs med **FSRS**, den moderna minnesalgoritmen. Appen är en PWA som installeras på hemskärmen.

|  |  |
|---|---|
| **Mål** | Användaren ska bli *betydligt* bättre i spanska. Funktioner värderas efter lärandeeffekt, inte bara efter vad Clozemaster har. |
| **Användare** | Först Tobias, men byggd som en seriös språkapp för flera användare (konton, egen data, integritet). |
| **Plattform** | PWA som installeras på hemskärmen. Byggs så att den kan paketeras som iOS/Android-app (Capacitor) utan omskrivning. |
| **Betalning** | Ingen nu. Arkitekturen förbereds för en betalmodell senare (epic 12). |
| **Språk** | Spanska (es) med engelska (en) som stödspråk. Datamodellen görs språkneutral. |
| **Status** | MVP byggd och provad med syntetisk data. Ännu inte körd på riktig Tatoeba-data eller med riktigt ljud. |
| **Nästa steg** | Sprint 0 i [`docs/BACKLOG.md`](docs/BACKLOG.md): grunder som är dyra att ändra senare (användare, versionerat API, språkneutral modell). Sedan riktig data. Ljud kan vänta (se nedan). |

## Dokument

| Dokument | Innehåll |
|---|---|
| [`docs/BACKLOG.md`](docs/BACKLOG.md) | **Arbetslistan.** Alla Clozemaster-funktioner som epics med acceptanskriterier, prioritet, storlek och status. Börja här. |
| [`docs/API.md`](docs/API.md) | API-kontraktet mellan PWA och server. |
| Den här filen | Vad appen är, hur man kör den och vad som är verifierat. |

Specen (*Clozemaster-klon för spanska – MVP-spec*) och designen (*Cloze-appen för spanska – designer*) ligger i Claude.

## Funktioner jämfört med Clozemaster

Fullständig lista med acceptanskriterier finns i backloggen. Det här är överblicken.

**Källan till Clozemasters funktioner är sekundär.** Deras egna sidor gick inte att nå när listan skrevs, så den bygger på
deras hjälpcenter via sökträffar, forumet och recensioner. Att verifiera den mot en riktig session är första uppgiften (epic V).

| Område | Clozemaster | Hueco nu | Backlog |
|---|---|---|---|
| Cloze-meningar med översättning | ✔ | ✅ | |
| Flerval och skriv | ✔ | ✅ | |
| Lyssna | ✔ | 🟡 kod klar men **valfri**: ljud kan stängas av. Aldrig provad med riktigt ljud | E3-01, E3-07 |
| Läsa (hela stycken med luckor) | ✔ | ⬜ | E3-02 |
| Tala | ✔ (iOS, 2026) | ⬜ | E3-03 |
| Rundor om 5–50 meningar, "oändligt" läge | ✔ | 🟡 fast 10 | E1-01, E1-02 |
| Ledtråd | ✔ | ✅ | E1-05 |
| Fluency Fast Track (nivåer om 1 000) | ✔ | 🟡 frekvensband | E2-01 |
| Most Common Words | ✔ | ⬜ | E2-02 |
| Grammar Challenges | ✔ | ⬜ | E2-03 |
| Egna samlingar, uppladdning, delning | ✔ | ⬜ | E2-06 – E2-08 |
| Spaced repetition | ✔ fasta intervall | ✅ **FSRS** (annan motor, medvetet) | D1, E5 |
| % mastered per mening | ✔ | ⬜ | E5-02 |
| Poäng | ✔ | ⬜ | E6-01 |
| Streak, dagligt mål | ✔ | 🟡 streak | E6-02, E6-03 |
| Statistik | ✔ (mer i Pro) | 🟡 grundnivå | E6-04 |
| Explain (AI-förklaring) | ✔ | ⬜ | E4-01 |
| Redigera mening, anteckningar | ✔ (Pro) | ⬜ | E4-03 |
| Offline | ✔ (Pro, mobil) | 🟡 bara kö och förhämtad runda | E8-02 |
| Leaderboards | ✔ | ⬜ efter konton | E6-05 |
| Flera språk | ✔ 50+ | 🟡 bara spanska, modellen görs språkneutral | E9, E11-09 |
| Konton | ✔ | ⬜ nästa steg | E11 |
| Pro-prenumeration | ✔ | ⬜ förbereds, byggs senare | E12 |
| Mobilapp (iOS/Android) | ✔ | ⬜ PWA nu, Capacitor sedan | E13 |
| **Lärandeeffekt**: placeringstest, mål, mätning, egen produktion | (utöver Clozemaster) | ⬜ | E14 |

✅ klar · 🟡 delvis · ⬜ ej påbörjad

## Produktval

**Beslutade** (2026-11-29):

* **Repetition:** FSRS behålls som motor. Clozemasters "% mastered" visas som en härledd siffra (D1, E5-02).
* **Flera användare:** ja, från början. Användarmodell, bearer-auth och språkneutral modell görs **före** riktig data (epic 11).
* **Mobil:** PWA nu, **Capacitor** runt samma kod sedan (D4, epic 13).
* **Betalning:** förbereds (entitlements, användningsmätning), byggs inte (D5, epic 12).
* **Ljud är valfritt** och skjuts upp (D12). Appen fungerar fullt ut utan det: **Inställningar → Ljud → Av** döljer Lyssna-läget och alla ljudknappar. `audio`-steget i importen körs först när du vill ha lyssning.
* **Poäng** byggs nu, **leaderboards** efter konton (D2).

**Öppna** (se backloggen): inloggningsleverantör (D7), betalmodell och leverantörer (D8), **innehållsrättigheter vid kommersiell
användning** (D9, blockerande före första externa användare), svenska som stödspråk (D10) och uttalsträning (D11).

**Om lärandeeffekten.** Cloze-övningar bygger framför allt ordförråd och läsigenkänning. För att bli *betydligt* bättre behövs också
hörförståelse i tempo, egen produktion, grammatik, mycket läsning och lyssning, och mätning. Det är epic 14, och det är där
Hueco kan bli mer än en Clozemaster-kopia.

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

Öppna appen, gå till **Inställningar** och ange API-nyckeln. Databasen är tom tills du importerat, se nedan.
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
| `audio` | **Valfritt.** En MP3 per mening med Azure Neural TTS, es-ES och es-MX växelvis | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` |
| `load` | Skriver till Postgres, matchar på Tatoeba-id | `ConnectionStrings__Cloze` eller `--connection` |

Börja litet: `filter --limit 2000` och `audio --limit 2000` ger de första 2 000 meningarna.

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
* **Accenter:** *esta* för *está* räknas som rätt men markeras som "nästan" och betygsätts Hard. `ñ` räknas inte som accent:
  *ano* är inte *año*.
* **Dagliga gränser:** 20 nya och 200 repetitioner (justerbart). Förfallna kort kommer före nya, de mest försenade först.
  Dygnet byter vid lokal midnatt i vald tidszon (standard Europe/Stockholm).
* **"Kan redan"** ger en startstabilitet på 60 dagar, så kortet dyker upp igen först om ett par månader.
* **Inlärt ord** = lemma med ett kort i Review och stabilitet ≥ 21 dagar. (Ska bytas mot Clozemasters "100 % mastered", se E5-03.)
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
* `filter` mot Anthropic och `audio` mot Azure: testade mot fejkade HTTP-svar. **Lyssningsläget har aldrig spelat upp riktigt ljud.**
* `docker build` och `docker compose` (ingen Docker-daemon fanns).
* Offline-läget i en riktig webbläsare med service worker.
* FSRS mot officiella referensvektorer. Algoritmen är FSRS-5 med standardvikterna och testas mot handräknade värden och
  invarianter (E5-07).
* Appen på riktiga Tatoeba-data i full skala. Kvaliteten på luckor och distraktorer är bedömd på 74 fixturmeningar.
* Clozemasters funktionslista mot Clozemaster själv (epic V i backloggen).

## Avvikelser från specen

* **.NET 8, inte "senaste LTS".** Det var den SDK som gick att installera där appen byggdes (E10-08).
* **Autentisering:** idag en enda delad API-nyckel (header `X-Api-Key`), vilket bara fungerar för en användare. Ersätts av bearer-token och konton i E11-01 och E11-02.
* **Lång tryckning på ett ord** för lemma och frekvensrang är inte gjort (E4-02).
* **Extra fält** utöver specens datamodell: `Cloze.CharStart/CharLength`, `ReviewLog.Verdict/HintUsed/WasNew/ClientId` och en
  enradstabell `AppSettings`.
* **Samlingar** är icke överlappande frekvensband (`top-1000` …), inte Clozemasters nivåer (E2-01).
* **Hosting är fortfarande en öppen fråga** (Azure Container Apps eller QNAP bakom Traefik, E10-03).

## Licens och attribution

Meningarna kommer från [Tatoeba](https://tatoeba.org) under **CC BY 2.0 FR**. Appen visar källa, licens och författarnamn
per mening (feedbackkortet och Om-sidan). Tatoebas egna ljudfiler används inte. Kontrollera licensen på frekvenslistan du väljer innan
du släpper appen offentligt (E7-06). Se avsnittet *Licenser och attribution* i specen.
