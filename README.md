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
| **Status** | MVP byggd med konton, versionerat API och PWA. Provad mot riktig Postgres. Importkedjan är körd på 133 861 riktiga Tatoeba-par (via GitHub-utdraget, 10 000 luckor utan LLM-granskning) och API:et håller under 100 ms (p95) på den datamängden. Ännu inte provad med LLM-granskade luckor eller riktigt ljud (ljud är valfritt). |
| **Nästa steg** | Sprint 0 är nästan klar (konton, `/api/v1`, plattformsadapter). Kvar: typer från OpenAPI, CI på GitHub, hosting (filer för server med HTTPS finns, se `docs/DEPLOY.md`, men de är inte provkörda med Docker). Sedan riktig data (sprint 1). Se [`docs/BACKLOG.md`](docs/BACKLOG.md). |

## Dokument

| Dokument | Innehåll |
|---|---|
| [`docs/BACKLOG.md`](docs/BACKLOG.md) | **Arbetslistan.** Alla Clozemaster-funktioner som epics med acceptanskriterier, prioritet, storlek och status. Börja här. |
| [`docs/API.md`](docs/API.md) | API-kontraktet (v1) mellan PWA och server: inloggning, konto, kurser och övning. |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | **Köra på en egen server med HTTPS** (Caddy, Docker Compose): VPS och NAS steg för steg, mejl, import, backup och återställning, uppdatering, rökprov. |
| [`docs/DRIFT.md`](docs/DRIFT.md) | **Drift:** uppsättning, proxy och TLS, backup och återställning (provad), uppgradering, felsökning och checklista innan registrering öppnas. |
| [`docs/adr/`](docs/adr/) | Arkitekturbeslut: varför .NET, Capacitor, FSRS och mastery, konton och kontrakt-först. |
| [`docs/openapi.json`](docs/openapi.json) | Maskinläsbar spec, genererad ur servern (`scripts/gen-openapi.sh`). Klientens typer genereras ur den. |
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
| Lyssna | ✔ | ✅ fungerar för **alla** meningar utan ljudfiler genom enhetens talsyntes (gratis, spanska röster på iOS/Android); förgenererat ljud används om det finns. Provad med låtsassyntes i Chromium, **inte med riktiga röster**. Kan stängas av | E3-01, E3-07 |
| Översätt till spanska (skriv hela meningen) | ? (ej verifierat) | 🟡 Läget `translate`, deterministiskt utan LLM: du ser den engelska meningen och skriver hela meningen på spanska. Betyget gäller målordet (minst hälften av referensens olika ord måste skrivas, annars högst "nästan"); resten är en ordvis jämförelse mot exemplet. Provat i Chromium mot mocken, ingen LLM-feedback på grammatik | E14-06 |
| Diktamen (lyssna och skriv hela meningen) | ? (ej verifierat) | 🟡 Läget `dictate`: meningen läses upp (ljudfil eller enhetens talsyntes), du skriver ner den, rättning ordvis med accentmarkering. Provat i Chromium med låtsassyntes, **inte med riktiga röster eller på riktig iOS** | E14-05 |
| Förlåtande rättning | ? (ej verifierat) | 🟡 Stavfel (Damerau-Levenshtein, tolerans efter ordets längd) ger "nästan" och Svårt, aldrig missad, men ett annat riktigt ord är fel; saknad accent förlåts (inställningen Accenter, utom när den ändrar betydelsen: esta/está); andra ord som passar (alternativ) räknas som rätt; "Mitt svar borde ha godkänts" skickar svaret till en administratör. Importen hittar alternativ för **0,74 %** av luckorna (hög precision, låg täckning); resten växer via rapporterna. Provat i Chromium mot mocken, inte på riktig enhet | E15 (ADR 0009) |
| Ordslagning (tryck på ett ord) | ✔ | 🟡 Efter svaret kan varje ord i meningen tryckas: grundform, ordklass, genus, upp till tre engelska översättningar per ordklass, "vanligaste ord nr N" och länk till Wiktionary, ur en inbyggd ordbok (Wiktionary via doozan/spanish_data, **CC BY-SA 3.0**) som bara har de ord som behövs. Böjda former slås upp via grundformen (`vive` → `vivir`). **Före svaret är inget ord tryckbart.** Läget "Slå upp ord" ger tryckytor på minst 44 px. Kräver nät. Provat i Chromium mot mocken och mot riktig backend (direkt API-prov på riktig data); **luckans ord ger gloss i 90,7 %, orden i luckornas meningar i 95,0 %**, stickprov 74 av 80 användbara. Svagheter: spaCys lemmafel (böjda verbformer), namn, ett lemma per form. Share-alike för ordbokdatat ska granskas i E11-06 | E3-08 (ADR 0012) |
| Ordförrådstäckning ("du känner igen ca 62 % av orden") | ✔ (flytprocent) | 🟡 Statistik: andel av orden i vanlig talad spanska som tillhör dina inlärda ord (frekvenser ur undertexter, topp 20 000 lemman), kurva, avstånd till 80/90/95 %. **En uppskattning, inte ett test**, och det står så i appen. Provad mot riktig data (täckningen ökar med inlärda ord och stämmer med en oberoende uträkning). Inget på Hem | E3-09, E14-03 (ADR 0012) |
| Läsa (hela stycken med luckor) | ✔ | ⬜ | E3-02 |
| Tala | ✔ (iOS, 2026) | ⬜ | E3-03 |
| Rundor om 5–50 meningar, "oändligt" läge | ✔ | 🟡 5–50 ✅, oändligt läge saknas | E1-01, E1-02 |
| Ledtråd | ✔ | ✅ | E1-05 |
| Fluency Fast Track (nivåer om 1 000) | ✔ | 🟡 frekvensband | E2-01 |
| Most Common Words | ✔ | ⬜ | E2-02 |
| Grammar Challenges | ✔ (Pro) | 🟡 Tio grammatikspår som egna samlingar `gram-*` (pretérito indefinido, imperfecto, perfecto, futuro, condicional, presente de subjuntivo, imperativo, gerundio, ser/estar, por/para) med 7 700 luckor ur Tatoeba, **bedömd** taggprecision 38–40 av 40 per spår på stickprov (min egen bedömning, se ADR 0011; ingen LLM-granskning), distraktorer som är andra former av *samma verb*, förklaring av formen ur morfologin på feedbackkortet och en kort regel för ser/estar och por/para, svagpunkter i Statistik. Provat i Chromium (mock och riktig backend/Postgres), inte med riktiga användare | E2-03, E14-07 (ADR 0011) |
| Egna samlingar, uppladdning, delning | ✔ | ⬜ | E2-06 – E2-08 |
| Spaced repetition | ✔ fasta intervall | ✅ **FSRS** (annan motor, medvetet) | D1, E5 |
| % mastered per mening | ✔ | ✅ | E5-02 |
| Poäng | ✔ | ✅ enligt Clozemasters formel | E6-01 |
| Streak, dagligt mål | ✔ | ✅ streak och dagligt mål i poäng | E6-02 |
| Streak med förlåtelse (streakskydd), nivåer, prestationer, veckomål | – (egen riktning: spelet ska vara förlåtande) | ✅ härlett ur historiken, inga topplistor. Se `docs/adr/0010-streakskydd.md`. **Mätt i webbläsare mot mocken och backend, ej med riktiga användare** | E6-03, E6-06, E14-02 |
| Statistik | ✔ (mer i Pro) | 🟡 grundnivå | E6-04 |
| Explain (AI-förklaring) | ✔ | ✅ valfri (av som standard), delad cache och dagsgräns. **Ej provad mot Anthropics riktiga API** | E4-01 |
| Anteckningar, dölj och rapportera mening | ✔ (redigering i Pro) | ✅ privata anteckningar, dölj, rapportera + adminvy. Redigera översättning saknas | E4-03 – E4-05, E11-10 |
| Export till Anki | (inte hos Clozemaster) | ✅ textfil som Ankis egen import läser (Cloze-kort med översättning, ordets grundform och källa/författare), fyra omfång, strömmad. **Provad mot Ankis eget importbibliotek** (pip-paketet `anki`), men inte i skrivbordsprogrammets gränssnitt eller AnkiDroid/AnkiMobile | E2-12 |
| Offline | ✔ (Pro, mobil) | 🟡 bara kö och förhämtad runda | E8-02 |
| Leaderboards | ✔ | ⬜ efter konton | E6-05 |
| Flera språk | ✔ 50+ | 🟡 bara spanska, modellen görs språkneutral | E9, E11-09 |
| Konton | ✔ | ⬜ nästa steg | E11 |
| Pro-prenumeration | ✔ | ⬜ förbereds, byggs senare | E12 |
| Mobilapp (iOS/Android) | ✔ | ⬜ PWA nu, Capacitor sedan | E13 |
| **Lärandeeffekt**: placeringstest, startrang, extra övning på svåra ord | (utöver Clozemaster) | ✅ placeringstest och svåra ord. Mätning över tid, egen produktion (skriva hela meningar, tala) saknas | E14 |

✅ klar · 🟡 delvis · ⬜ ej påbörjad

## Produktval

**Beslutade** (2026-11-29):

* **Repetition:** FSRS behålls som motor. Clozemasters "% mastered" visas som en härledd siffra (D1, E5-02).
* **Flera användare:** ja, från början. Användarmodell, bearer-auth och språkneutral modell görs **före** riktig data (epic 11).
* **Mobil:** PWA nu, **Capacitor** runt samma kod sedan (D4, epic 13).
* **Betalning:** förbereds (entitlements, användningsmätning), byggs inte (D5, epic 12).
* **Inställningar är indelade i hopfällbara avsnitt** (Övning, Utseende och ljud, Konto, Mina data, Övrigt). Övning och Utseende och ljud är öppna från start; valet minns per enhet, och länkar som `/installningar#konto` öppnar rätt avsnitt. Om-sidan visar byggdatum (UTC) för appen och servern, så att du ser vilken version som körs (`version` i `GET /api/v1/about`).
* **Ljud är valfritt** (D12). **Inställningar → Ljud → Av** döljer Lyssna-läget och alla ljudknappar. Med ljud på läser enhetens egen talsyntes upp meningar som saknar ljudfil, så Lyssna fungerar utan någon TTS-tjänst; `audio`-steget i importen ger bättre och jämnare röster när du vill ha det.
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
| `Cloze.Core` | `FsrsScheduler` (FSRS-5), rättning (NFC, accenter, Damerau-Levenshtein, ordlista och alternativ via `IWordList`), betygshärledning | `src/Cloze.Core` |
| `Cloze.Data` | EF Core-modell och migrationer för Postgres | `src/Cloze.Data` |
| `Cloze.Api` | ASP.NET Core Minimal API (v1), JWT-inloggning, serverar PWA och ljud | `src/Cloze.Api` |
| `Cloze.Importer` | Konsolapp i sju steg som bygger korten | `src/Cloze.Importer` |
| PWA | React + Vite + TypeScript, offline-kö i IndexedDB | `web/` |

## Kom igång

Krav: .NET 10 SDK, Node 22, Postgres 16.

```bash
# 1. Databas (eller använd docker compose, se nedan)
docker run -d --name hueco-db -e POSTGRES_USER=cloze -e POSTGRES_PASSWORD=cloze -e POSTGRES_DB=cloze -p 5432:5432 postgres:16
```

```bash
# 2. API (migrerar databasen vid uppstart). Port 5080.
#    Utan Auth__SigningKey används en tillfällig nyckel i utveckling, så inloggningar gäller tills API:t startas om.
dotnet run --project src/Cloze.Api
```

```bash
# 3. PWA i utvecklingsläge (proxar /api och /audio till 5080)
cd web && npm ci && npm run dev
```

Öppna appen och **skapa ett konto**. Har du data från tiden före konton att behålla, se *Övertagande av gammal data* under *Konton och säkerhet* nedan (avstängt som standard). Databasen har inget innehåll förrän du importerat:

```bash
# Demo-innehåll (74 meningar, ingen spaCy eller nätverk behövs)
dotnet run --project src/Cloze.Importer -- load --work seed/demo \
  --connection "Host=localhost;Database=cloze;Username=cloze;Password=cloze"
```

Vill du bara se gränssnittet utan backend: `cd web && npm run mock`.

### Allt i en container

```bash
cp .env.example .env     # fyll i POSTGRES_PASSWORD (openssl rand -hex 24) och HUECO_SIGNING_KEY (openssl rand -base64 48)
                         # båda är tomma i exemplet med flit: compose startar inte förrän du fyllt i egna värden
docker compose up -d --build
```

Appen svarar då på `http://localhost:8080`. Det här är utvecklingsuppsättningen (ingen HTTPS, så den kan inte sparas på hemskärmen från en telefon).

### Köra på en egen server

Vill du prova appen på telefonen (en PWA kräver HTTPS) eller låta andra använda den: kör den på en egen Linux-server (billig VPS, eller en NAS) med
`docker-compose.prod.yml`. **Caddy** står framför och skaffar och förnyar certifikatet från Let's Encrypt; bara port 80 och 443 är öppna, API:t och Postgres nås inte utifrån;
en tjänst tar en säkerhetskopia av databasen varje natt. `scripts/smoke.sh https://din.domän` är ett rökprov efteråt.
Steg för steg (Ubuntu 24.04 och NAS), import, mejl, administratör, uppdatering, återställning och **vad som är provat och inte** står i [`docs/DEPLOY.md`](docs/DEPLOY.md).
Kort: `cp .env.example .env`, fyll i `HUECO_DOMAIN`, hemligheterna och e-post, `COMPOSE_FILE=docker-compose.prod.yml`, `docker compose up -d --build`.
Filerna är **inte provkörda med Docker** (ingen Docker-daemon fanns där de skrevs): räkna med att prova och rätta första gången.

## Importera

**På en server behövs ingen manuell import:** Docker-bilden innehåller ett färdigt innehållspaket som servern läser in själv vid första uppstarten (`docs/CONTENT.md`). Det här avsnittet gäller att bygga eget eller nytt innehåll.

Importen är sju steg (plus `gloss` för ordslagningen) och varje steg läser och skriver filer i `--work`, så du kan köra om ett enskilt steg.

```bash
dotnet run --project src/Cloze.Importer -- --help
```

| Steg | Gör | Behöver |
|---|---|---|
| `fetch` | Hämtar Tatoebas exporter och frekvenslista (`--source doozan`: se nedan) | nätåtkomst, `bzip2`, `tar` |
| `pair` | Parar spanska meningar med den kortaste engelska översättningen, 3–20 ord (`--source doozan`: se nedan) | |
| `lemmatize` | Lemma och ordklass med spaCy | `pip install spacy` och `python -m spacy download es_core_news_md` |
| `rank` | Rankar lemman mot en undertextfrekvenslista (OpenSubtitles). Skriver också `lemma_counts.json` (antal förekomster per lemma, summerat över formerna): nämnaren i ordförrådstäckningen | |
| `gloss` | **Ordboken för ordslagning (E3).** Läser `raw/es-en.data` (hämtas med `fetch --source wiktionary`: doozan/spanish_data, Wiktionary, CC BY-SA 3.0; bara https och `raw.githubusercontent.com`, max 30 MB) och bygger `glosses.jsonl`, **begränsad till ord som behövs** (frekvenslistans 50 000 vanligaste former, orden i luckornas meningar och de grundformer de pekar på): ordklass, genus, högst tre korta översättningar per ordklass (wikimarkup rensat), och för böjda former en pekare till grundformen (lemmat enligt lemmatiseringen, eller ordbokens egen "plural av …"). Se ADR 0012 | `raw/es-en.data` |
| `cloze` | Väljer det mest sällsynta gissbara innehållsordet och tre distraktorer, sätter samling och gör **urval**: högst 2 meningar per ord, längd nära 8 ord, vanligaste orden först, max 10 000 (`--max`, `--per-lemma`). Alla möjliga sparas i `clozes.all.jsonl`. **Distraktorkontroll:** en distraktor avvisas (nästa kandidat tar platsen) om trigrammet föregående ord + distraktor + nästa ord finns i korpusen (`pairs.jsonl`); `--distractor-check trigram\|bigrams\|sentence\|off` och `--distractor-min-count`. **Alternativ:** ord som också passar i luckan (`alternatives` i `clozes.jsonl`): en annan mening i korpusen som är identisk utom i luckan och har samma engelska översättning, med samma ordklass och böjning (`AlternativeFinder`, ADR 0009); ett alternativ är aldrig en distraktor. | |
| `grammar` | Grammatikspår (ADR 0011): luckor för pretérito, imperfecto, perfecto (participio), futuro, condicional, presente de subjuntivo, imperativo, gerundio, ser/estar och por/para i egna samlingar `gram-*`, lagda till `clozes.jsonl` (gamla `gram-`-luckor ersätts; frekvenssamlingarna rörs inte). Taggen kräver både spaCys morfologi och en ändelsekontroll mot lemmat; distraktorerna är andra former av samma verb. `--max-per-collection 1500`, `--per-lemma 3`. Alla möjliga luckor före urvalet i `clozes.grammar.jsonl`. Körs efter `cloze` (och ingår i `all`). | |
| `filter` | LLM-betyg 0–3 via Anthropic batch-API, allt under 2 slängs. `--no-llm` ger i stället betyg 0–2 med enkla regler (se nedan). **Spärr:** fler än 20 000 meningar kräver `--limit` eller `--force`, så att en körning utan urval inte blir en dyr överraskning. | `ANTHROPIC_API_KEY` |
| `audio` | **Valfritt.** En MP3 per mening med Azure Neural TTS, es-ES och es-MX växelvis | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` |
| `load` | Skriver till Postgres, matchar på Tatoeba-id. Läser också in `Word.FrequencyCount` och `LemmaFrequencies` (täckningen) samt `WordGlosses` (ordboken), alla idempotenta och valfria (en arbetskatalog från före E3 laddas som förut). Läser också in alternativen (`ClozeAlternatives`, bara importens egna rader ersätts, nollställer inga kort) och ordlistan `KnownForms` (former ur korpusen och frekvenslistan, för att skilja stavfel från andra ord) | `ConnectionStrings__Cloze` eller `--connection` |

Börja litet: `filter --limit 2000` och `audio --limit 2000` ger de första 2 000 meningarna.

**Köra om importen** (Tatoeba uppdateras varje lördag) är säkert: `load` matchar på Tatoeba-id och samling, så din
FSRS-historik följer med. Ändras luckordet för en mening nollställs bara det kortet. `ReviewLog` rörs aldrig.

**Ljud** sparas i `<work>/audio` och serveras av API:t under `/audio` (sätt `Audio__Directory`). För Blob Storage bakom
en CDN: sätt `AZURE_STORAGE_CONNECTION_STRING` och ange `--blob-container` och `--audio-base-url`.

**Prova kedjan utan nätverk:** `scripts/e2e-fixture.sh` kör steg 2–5 och `load` på en liten syntetisk fixture
(`tests/fixtures/tatoeba`, 74 egenskrivna meningar i Tatoebas filformat) med `filter --no-llm --no-heuristics`, som ger alla meningar
betyg 2 utan granskning och bara är till för att prova kedjan.

**Riktiga meningar när tatoeba.org inte går att nå:** [doozan/spanish_data](https://github.com/doozan/spanish_data) på GitHub har ett
utdrag av Tatoeba (cirka 160 000 engelska–spanska par, CC BY 2.0 FR, med Tatoeba-id och författare). Importern kan hämta och konvertera det själv
med `--source doozan`; resten av kedjan är densamma:

```bash
imp() { dotnet run --project src/Cloze.Importer -c Release -- "$@" --work work; }
imp fetch --source doozan    # sentences.tsv och frekvenslistan från raw.githubusercontent.com (bara den värden, https, max 200 MB)
imp pair --source doozan     # behåller spanska författare med nivå >= 5 (--min-level), 3–20 ord, utan dubbletter
imp lemmatize && imp rank && imp cloze && imp grammar && imp filter --no-llm
imp fetch --source wiktionary && imp gloss    # ordboken för ordslagning (valfri; utan den ger /lookup 404 för alla ord)
imp load --connection "..."
```

`fetch --source doozan` följer inga omdirigeringar till andra värdar och avbryter vid storleksgränsen. `pair --source doozan` skriver ut hur många rader
som föll bort och varför (trasiga, saknad attribution, för låg nivå, fel längd, dubbletter). På hela filen (160 945 rader) blir det 133 861 par.

**Filter utan LLM (`filter --no-llm`):** betyg 0–2 med regler som går att förklara, så att det inte är "allt får 2". Standard: URL/e-post/markup,
andra skriftsystem än latinska och oöversatt text ger 0; ett orimligt längdförhållande mot översättningen (spanska/engelska ordkvot under 0,4 eller
över 2,5) ger 0 och ett ovanligt (under 0,55 eller över 1,9) ger 1; under 4 eller över 18 ord och bara versaler ger 1. Betyg under 2 slängs. `--strict`
lägger till siffror (1) och fler än två egennamn (0); `--no-heuristics` ger tillbaka "allt är 2". **Mätt på de 133 861 doozan-paren** får 0,05 % betyg 0 och
0,7 % betyg 1 (standard), och regeln som visade sig hitta något verkligt är längdförhållandet (fria översättningar och idiom); de andra träffar sällan eller
bara hela, bra meningar. Reglerna ersätter alltså inte LLM-granskningen av naturlighet och översättning.

`cloze` väljer ut de bästa 10 000 luckorna (högst två per ord, korta meningar, vanligaste orden först). Utan LLM-granskning (`--no-llm`)
är kvaliteten sämre än med den; kör `filter` med en Anthropic-nyckel när du vill ha granskade luckor.

## Konfiguration

Allt sätts som miljövariabler (`Avsnitt__Nyckel`) eller i `appsettings.json`. Viktigast:

| Variabel | Standard | Betydelse |
|---|---|---|
| `ConnectionStrings__Cloze` | lokal Postgres | Databasen |
| `Auth__SigningKey` | tillfällig i utveckling | Signerar inloggningar. Minst 32 tecken, slumpad (`openssl rand -base64 48`). **Krävs utanför Development.** Kända platshållare (`byt-mig…`, `change-me…`, `secret…`) och nycklar med låg entropi vägras. |
| `Auth__PublicUrl` | `http://localhost:5080` | Appens publika adress (länkar i mejl) |
| `Auth__RequireVerifiedEmail` | `false` | Kräv bekräftad e-post. **Slå på innan registrering öppnas för andra.** |
| `Auth__RateLimitPerMinute` | `10` | Anrop mot `/auth/*` (utom förnyelse) per minut och IP. IPv6 räknas per /64. |
| `Auth__RefreshRateLimitPerMinute` | `60` | Förnyelser (`/auth/refresh`) per minut och IP, egen budget |
| `Auth__RateLimitPerEmail` | `10` | Försök mot `/login` respektive `/forgot-password` per e-postadress och 15 min (`Auth__RateLimitEmailWindowMinutes`), oavsett IP. Svar 429 med `Retry-After`. |
| `Auth__RegistrationMode` | `open` i Development, annars `invite` | Vem som får skapa konto: `open` (alla), `invite` (kräver inbjudningskod) eller `closed` (ingen ny registrering). Ogiltigt värde: API:t startar inte. Se ADR 0008. |
| `Auth__InviteCodes__0`, `__1` … | tomt | Giltiga inbjudningskoder i läget `invite` (hemligheter: aldrig i repot eller loggar, minst 12 tecken och inga platshållare utanför Development, annars startar API:t inte). Byte kräver omstart. |
| `Auth__AdminEmails__0` | tomt | Adresser som är admin. Kräver **verifierad** e-post, räknas ut vid varje anrop (kräver omstart vid ändring). Dessa adresser får också alltid registrera sig utan inbjudningskod (så skapas den första administratören). |
| `Auth__AdoptLegacyData` | `false` | **Engångsåtgärd vid uppgradering:** första kontot övertar data från före konton. Se nedan. |
| `Email__Provider` | `log` i utveckling | `smtp` eller `log`. **Krävs i produktion, och där startar bara `smtp`** (`log` skriver länkar för verifiering och återställning i loggen). |
| `Email__AllowLogProviderInProduction` | `false` | Tillåter `log` i produktion, uttryckligen och bara för prov |
| `Email__SmtpHost/Port/User/Password`, `Email__From` | | SMTP |
| `Security__TrustForwardedHeaders` | `false` | Använd klient-IP från `X-Forwarded-For`. Bara bakom en proxy du kontrollerar. |
| `Security__ConnectSources`, `Security__MediaSources` | tomt | Extra källor i CSP (API på annan adress, ljud-CDN) |
| `Explain__Provider` | tomt (av) | `anthropic` slår på AI-förklaringar |
| `Explain__ApiKey` | | Anthropic-nyckel. Sätt aldrig i koden. |
| `Explain__DailyLimitPerUser` | `30` | Nya förklaringar per användare och dygn |
| `Explain__GlobalDailyLimit` | `1000` | Nya förklaringar totalt för alla användare per 24 timmar (kostnadstak) |
| `Explain__MaxConcurrent` | `4` | Samtidiga anrop till leverantören totalt (fler får `429 busy`) |
| `Security__UserRateLimitPerMinute` | `120` | Skrivande anrop per minut och inloggad användare (svar, anteckning, dölj, rapportera, ångra) |
| `Security__LookupRateLimitPerMinute` | `60` | Ordslagningar (`GET /lookup`) per minut och användare (okända ord räknas också; `429` med `Retry-After`) |
| `Security__ExportRateLimitPerMinute` | `1` | Dataexporter per minut och användare (gäller både `/me/export` och Anki-exporten, som delar gränsen) |
| `Security__ReadRateLimitPerMinute` | `240` | Läsande anrop per minut och användare (`/session`, `/stats*`, `/me/words`, `/me/achievements`, `/collections`); `0` = av |
| `Security__AnkiExportMaxRows` | `20000` | Högst så många rader i en Anki-export (fler ger `422 export_too_large`) |
| `Audio__Directory`, `Web__Directory` | tomt | Mappar för ljud och byggd PWA |
| `Demo__Enabled`, `Demo__Email`, `Demo__Password` | av, tomma | **Tillfälligt demokonto.** Se *Demo-konto (tillfälligt)* nedan. Inga standardvärden. |
| `Demo__ResetOnStartup`, `Demo__ResetDaily` | `true`, `true` | Återställ demokontots data vid varje start respektive kl. 04:00 Europe/Stockholm varje dygn |

## Konton och säkerhet

* **Inloggning:** e-post och lösenord (minst 10 tecken, hashas med ASP.NET Identity). Access-token (JWT, 60 min) och en **roterande
  refresh-token** (30 dagar). Återanvänds en gammal refresh-token, tolkas det som stöld och hela sessionsfamiljen återkallas.
  Samma flöde fungerar för PWA och en framtida native-app (inga cookies).
* **Registrering:** i produktion är den **stängd med inbjudningskod som standard** (`Auth__RegistrationMode=invite`; i Development `open`). Koderna ligger i miljövariabler, jämförs i konstant tid, och kontrollen sker
  före kontrollen av om e-postadressen finns, så att ingen kan ta reda på vilka adresser som är registrerade. `closed` stänger helt. Adresser i `Auth__AdminEmails` får alltid registrera sig (utan kod). Se ADR 0008 och
  `docs/DEPLOY.md` (hur du skapar första administratören och delar ut koder).
* **Isolering:** `Card`, `ReviewLog` och inställningar filtreras automatiskt på den inloggade användaren i databaslagret, så en
  glömd `Where` kan inte läcka någon annans data. Det testas för varje endpoint.
* **Verifierat end-to-end:** riktig Chromium mot det riktiga API:t och Postgres: registrera, spela, statistik, radera med fel och rätt lösenord, utan konsolfel eller serverfel.
* **Din data:** `GET /me/export` hämtar allt (och `GET /me/export/anki` ger dina kort som en Anki-fil, se *Exportera till Anki*), `DELETE /me` raderar kontot och all data (cascade i databasen), `logout-all` återkallar alla sessioner.
* **Övertagande av gammal data (engångsåtgärd):** databaser från tiden före konton migreras så att allt hamnar hos en oövertagen "legacy"-användare.
  Den som registrerar sig först kan ta över den (atomärt, bara en kan lyckas), men det är **avstängt som standard**: annars hinner en främling före ägaren.
  Vid uppgradering av en databas med egen data: sätt `Auth__AdoptLegacyData=true`, starta, registrera DITT konto, och **stäng av flaggan igen** (ta bort den och starta om).
  Ny databas eller ingen gammal data: rör inte flaggan.
* **Signeringsnyckel och hemligheter:** utanför Development vägrar API:t att starta med en platshållarnyckel (`byt-mig…`, `change-me…`, `test-signing-key…`, `secret…`) eller en
  nyckel med låg entropi, och med ett databaslösenord som är en platshållare eller standardvärde (`cloze`, `postgres`, `byt-mig…`). `.env.example` har tomma värden med flit så att
  `docker compose` stoppar tills du fyllt i egna. Den som känner nyckeln kan signera en admin-token.
* **Sessioner:** access-token (60 min) bär bara användaren och utfärdandetid (`iat`). Varje anrop kontrollerar mot databasen att kontot finns och att token utfärdades efter kontots
  `SessionsValidFrom`. Det sätts vid *Logga ut överallt*, lösenordsbyte och lösenordsåterställning, så att en stulen access-token slutar gälla direkt (inte först efter en timme).
  En vanlig *Logga ut* återkallar bara den enhetens refresh-token. `iat` har sekundupplösning: en token som utfärdats tidigare under samma sekund som återkallelsen överlever den sekunden.
* **Roller:** `admin` kräver att adressen står i `Auth__AdminEmails` **och är verifierad**. Rollen står inte i token utan räknas ut vid varje anrop: borttagen adress förlorar admin vid
  nästa omstart, och en nyss verifierad får admin utan ny inloggning.
* **Hastighetsgränser:** per IP (IPv6 per /64) mot `/auth/*`, per normaliserad e-postadress mot `/login` och `/forgot-password` (10 per 15 min, 429 med `Retry-After`), och en egen, högre
  budget för `/auth/refresh`. Per-adress-gränsen ligger i minnet (en instans); den kan användas för att tillfälligt blockera inloggning för en känd adress (avvägning, se ADR 0005).
* **Mejl i bakgrunden:** verifierings- och återställningsmejl köas (begränsad kö) och skickas av en bakgrundstjänst, så att svarstiden på `forgot-password` inte avslöjar om kontot finns.
  Kön är i minnet: mejl som väntar när processen stoppas går förlorade (användaren kan begära ett nytt). Fel loggas utan adress och länk.
* **Utloggning (klient):** *Logga ut* och *Logga ut överallt* rensar cachade rundor, sparad halvfärdig runda och vald samling på enheten. **Osynkade svar i offline-kön behålls** (de är användarens
  och får inte gå förlorade): appen skickar dem först om nätet finns, annars ligger de kvar och skickas när samma konto loggar in igen (och aldrig under ett annat konto). Appen säger hur många som väntar.
  Utseende och API-adress är enhetens inställningar och rensas inte. En session som går ut av sig själv (refresh nekas) rensar inte cachen.
* **E-post:** verifiering, glömt lösenord, byte av lösenord och e-post. Engångslänkar lagras som hash, bara den senaste gäller, samma mejl skickas
  högst en gång per minut och `forgot-password` svarar alltid likadant (inget går att lista). Återställning loggar ut alla enheter.
  **Innan du öppnar registreringen:** sätt `Email__Provider=smtp` och `Auth__RequireVerifiedEmail=true` (mejlflödet är aldrig provat mot en riktig SMTP-server).
* **Säkerhetsrubriker:** `nosniff`, `X-Frame-Options`, strikt CSP på PWA:n, `Cache-Control: no-store` på API:t, HSTS i produktion, begränsad body-storlek.
* **Samtidighet:** kort har optimistisk versionskontroll, så samtidiga repetitioner (offline-kön, dubbeltryck) aldrig skriver över varandra.
* **Inte byggt än** (se backloggen): extern inloggningsleverantör (E11-12) och kvoter för TTS.
* **AI-förklaringar** (valfria, `Explain__Provider=anthropic`): cachas per mening, delas av alla och skickar aldrig något om användaren till modellen.
  Kostnaden är skyddad i flera led (ADR 0006): kvoten **reserveras före anropet** (samtidiga anrop kan inte köra om gränsen), dagsgräns per användare,
  global gräns över alla användare, tak för samtidiga leverantörsanrop, och funktionen **kräver bekräftad e-post** även när `Auth__RequireVerifiedEmail=false`.
  Misslyckade anrop frigör sin reservation. Anropet mot Anthropic är bara testat mot ett fejkat svar, inte mot riktiga API:t.
* **Mejl innehåller aldrig visningsnamnet** (hälsningen är "Hej!"), eftersom de går till en adress som kan tillhöra någon annan. Visningsnamn får vara högst 50
  tecken utan radbrytningar, styrtecken eller osynliga tecken, och blanksteg normaliseras.
* **Hastighetsgränser:** `/auth/*` per IP, skrivande endpoints per användare (generös gräns, offlinekön väntar `Retry-After` vid 429 och tappar inget svar) och
  `/me/export` högst en per minut och användare. Alla 429 har `Retry-After` och en svensk text.
* **Container:** körs som icke-privilegierad användare (`app`), inte root. OpenAPI-specen (`/openapi/v1.json`) serveras bara i utveckling. Okända `/api/*`-vägar ger JSON-404.

## Exportera till Anki

I **Inställningar, Exportera till Anki** laddar du ner dina kort som en textfil som Ankis egen import läser direkt (`GET /api/v1/me/export/anki`).
Du väljer omfång: **inlärda ord** (samma som Statistik räknar: Review-tillstånd och stabilitet ≥ 60 dagar), **alla kort jag övat**, **svåra ord**
(de 200 svåraste) eller **en hel samling** (alla meningar, även sådana du inte övat). Dolda och avstängda meningar tas aldrig med. Taggar är valfria:
`hueco::top-1000` (samling), `pos::verb` (ordklass) och `mastery::50` (nivå).

**Importera i Anki (skrivbordsprogrammet):**

1. Välj **Arkiv, Importera** (File, Import) och peka på `hueco-anki-<datum>.txt`.
2. Kontrollera i importfönstret att korttypen är **Cloze** och leken **Hueco** (de står redan i filens huvud, så Anki föreslår dem själv), och klicka på **Importera**.
3. Importerar du filen igen senare uppdateras korten i stället för att dubbleras: varje kort har en fast GUID (`hueco:<id>`).

**Vad som följer med och inte.** Varje kort är en Cloze-anteckning med fälten **Text** (meningen med luckan som `{{c1::ordet}}`, ordet exakt som i
meningen) och **Back Extra** (den engelska översättningen, grundformen med ordklass, dina egna anteckningar när du exporterar dina egna kort, och
**källa och författare**). **Ingen schemaläggning följer med**: Anki planerar repetitionerna själv, och det du lärt dig i Hueco räknas inte över.

**Attribution är ett licenskrav.** Meningarna kommer från Tatoeba (CC BY 2.0 FR), så varje kort har i Back Extra raden
*Tatoeba, CC BY 2.0 FR (länk till licensen), es: <författare> · en: <författare>* och en länk till meningen på tatoeba.org. Behåll den om du delar korten.
Frekvenslistan (CC BY-SA 4.0) som ordnar korten följer inte med som innehåll; den står som källa på Om-sidan och i *Licens och attribution* nedan.

**Varför en textfil och inte .apkg.** Ett `.apkg`-paket är en zip med en SQLite-databas i Ankis eget schema; det går inte att skriva rad för rad och vi skulle
behöva följa Ankis schemaändringar. Textimporten är ren text, strömmas från servern (en samling om 20 000 rader bygger aldrig hela filen i minnet) och
Anki mappar den själv till notetypen Cloze. Det vi tappar är schemaläggningen, som vi inte vill föra över ändå.

**Gränser.** Exporten delar gränsen med dataexporten (en per minut och användare, `429` med `Retry-After`), högst 20 000 rader (`422` annars), och ett tomt omfång
ger `404` ("Inga kort att exportera"). Fel kommer alltid före filen. Obekräftad e-post spärrar inte exporten (den ligger under `/me`, som all kontohantering).

**Hur kompatibiliteten är provad.** `AnkiCompatibilityTests` importerar en riktig exportfil (med citattecken, tabbar, radbrytningar, HTML, falska `{{`, flera förekomster
av samma ord och spanska tecken) i en tom samling med **Ankis eget importbibliotek**, pip-paketet [`anki`](https://pypi.org/project/anki/), alltså samma Rust-kod som skrivbordsprogrammet
använder, och kontrollerar notetyp, fält, taggar, lek, antal och att en andra import inte ger dubbletter. Det testet hoppas över om `HUECO_ANKI_PYTHON` inte pekar på en Python med paketet:

```bash
python3 -m venv /tmp/ankienv && /tmp/ankienv/bin/pip install anki
HUECO_ANKI_PYTHON=/tmp/ankienv/bin/python dotnet test --filter AnkiCompatibilityTests
/tmp/ankienv/bin/python -I scripts/anki-import-check.py hueco-anki-2026-11-30.txt --twice   # egen fil
```

Inte provat: skrivbordsprogrammets gränssnitt (importfönstret), AnkiDroid och AnkiMobile (som har egna importvägar), och Ankis äldre versioner (före 2.1.54 saknar
stöd för filhuvudets `#guid column` och `#notetype`).

## Demo-konto (tillfälligt)

Ett **hemligt demokonto** så att appen kan prövas och visas utan registrering. Det är en vanlig inloggning (ingen länk eller text om det finns i appen eller API:t), men
med levande exempeldata, några spärrar och ett dagligt nollställande. **Det är en medveten, tillfällig bakdörr och ska stängas av (`Demo__Enabled=false`) före publik lansering.**
Avvägningen och de kända riskerna står i [ADR 0007](docs/adr/0007-demokonto.md).

**Slå på** (miljövariabler, aldrig i repot; inga standardvärden):

```bash
Demo__Enabled=true
Demo__Email=<adressen kontot ska ha>
Demo__Password=$(openssl rand -base64 18)     # slumpat, minst 16 tecken
```

Med `docker compose` heter de `DEMO_ENABLED`, `DEMO_EMAIL` och `DEMO_PASSWORD` i `.env` (tomma, utkommenterade rader finns i `.env.example`). Spara lösenordet själv: det visas ingenstans.

* **Startkrav:** påslaget utan adress eller lösenord startar inte API:t (felet säger vad som saknas). Utanför Development vägras ett svagt lösenord (under 16 tecken, platshållare, upprepning, talföljd, adressen)
  med instruktionen `openssl rand -base64 18`. I Development får lösenordet vara enkelt. Lösenordet loggas aldrig.
* **Vid uppstart** (efter migreringarna) skapas kontot om det saknas: verifierad e-post, visningsnamn "Demo", roll `user`, inskrivet i kurserna. Finns det redan uppdateras lösenordshashen om lösenordet ändrats
  (gamla sessioner slutar då gälla); övrig data bevaras om `Demo__ResetOnStartup=false`. **Demokontot kan aldrig bli admin**, inte ens om adressen står i `Auth__AdminEmails` (den tas bort därifrån i minnet vid uppstart).
* **Innehåll:** ~150 kort (de vanligaste luckorna; färre om importen är liten, och några luckor lämnas alltid orörda som nya ord) i inlärning, granskning och inlärda, en streak på exakt 12 dagar som alltid slutar idag,
  100 dagars historik, poäng, ett placeringstest, fyra anteckningar och några svåra ord. Datan är en simulering med de riktiga delarna (`FsrsScheduler`, betygshärledningen, poängformeln): varje korts tillstånd
  stämmer med dess `ReviewLog` (ett test spelar upp loggen och jämför). Deterministisk, med tider räknade bakåt från "nu". Saknas luckor i databasen hoppas datan över utan fel (importera och starta om, eller vänta på nästa återställning).
* **Återställning:** `Demo__ResetOnStartup` (standard `true`) och `Demo__ResetDaily` (standard `true`, kl. 04:00 Europe/Stockholm) raderar demokontots data och sår om, så att besökare inte ärver varandras ändringar. Bara
  demokontots rader berörs. AI-förklaringarnas användningsrader (kostnadsräkningen) raderas **inte**.
* **Spärrar** (avgörs av att inloggad e-post är `Demo__Email`): radera konto, byta lösenord, byta e-post och *Logga ut överallt* ger `403` med "Det här är ett demokonto…". Glömt lösenord skickar inget mejl för kontot. Allt annat fungerar
  (öva, inställningar, anteckningar, export, vanlig utloggning). Appen har inga API-nycklar att skapa. AI-förklaringar fungerar som för andra verifierade konton och räknas mot den globala gränsen.
* **Hemligt:** fel lösenord ger exakt samma svar som för vilket konto som helst, och hastighetsgränserna (per IP och per adress) gäller som vanligt. Den som vet adressen kan alltså, som för alla konton, stänga inloggningen en stund med felförsök (ADR 0005).
* **Stänga av:** sätt `Demo__Enabled=false` och **låt `Demo__Email` stå kvar**: vid nästa start görs ett tidigare demokonto obrukbart (lösenordet tas bort, sessioner återkallas). Kontrollera att inloggningen ger 401. Se checklistan i [`docs/DRIFT.md`](docs/DRIFT.md).

## Teknikval och prestanda

Backenden är ASP.NET Core och byttes **inte** ut mot något annat (beslut D13). Underlag, mätt 2026-11-29 med 10 000 luckor i riktig Postgres
på en **delad 4-kärnig sandlåda** (lastgenerator, API och databas på samma kärnor, så absoluta tal är nedtryckta):

| | Före | Efter |
|---|---|---|
| Ramverkets egen kostnad (`/healthz`, ett anrop i taget) | ~3 ms | ~3 ms |
| `/session`, ett anrop i taget | ~25 ms | ~24 ms |
| `/session`, 32 samtidiga | 81 anrop/s | 137–210 anrop/s |
| `/stats`, 32 samtidiga | 94 anrop/s | 276 anrop/s |
| `/reviews` samma kort, 32 samtidiga | **31 fel (500)** | 0 fel |
| Minne i vila | 827 MB | 142 MB |

* **Flaskhalsen var min kod och databasen, inte plattformen.** Ramverket står för ~3 ms av ~25 ms. Resten är cirka tolv databasfrågor.
  Ett språkbyte skulle inte ändra det.
* **Buggarna jag hittade under arbetet var mina egna**, inte plattformens: en kapplöpning vid övertagande av gammal data (flera
  samtidiga registreringar delade ett konto), en kapplöpning vid första repetitionen av ett kort, en kapplöpning när en ny användares första laddning skapade inställningsraden (hittad först
  i webbläsartest mot riktig databas: varje nytt konto fick ett 500 vid första laddningen), en `DELETE` som inte läste sin body,
  en sortering EF inte kunde översätta, konfiguration som lästes för tidigt och en felstavad GC-inställning. Alla fångades av tester
  eller belastningstest och har regressionstester.
* **Versionen:** .NET 10 (LTS), uppgraderat från 8 den 2026-11-30 (E10-10). Alla tester och helhetskontrollerna mot riktig Postgres gick igenom.
  Docker-bygget med `10.0`-avbildningarna och CI på GitHub är ännu inte provkörda.
* **Byte senare är möjligt:** API:t är kontrakt-först (`docs/openapi.json` plus tester), och appen pratar bara med kontraktet.
* Skalan: en runda är ungefär 10–20 anrop. Tusen dagliga användare med 30 anrop var är ~0,35 anrop/s i snitt.
  Det är långt under vad den här servern klarar. Mobilnätets latens (50–200 ms) är större än serverns.
* Kvar att förbättra: färre frågor per anrop (E10-09) och förlorade uppdateringar på kort vid samtidiga repetitioner (E11-15).

## Hur appen räknar

* **Betyg härleds, du betygsätter aldrig själv.** Fel eller "visa svaret" → Again. Rätt men med ledtråd, efter mer än 15 s,
  stavfel (`almost`, aldrig Again) eller en saknad accent som inte förlåts → Hard. Rätt, ett godtaget alternativ eller en förlåten accent → Good.
  Rätt i skriv/lyssna på under 4 s → Easy (inte för alternativ och förlåten accent). Flervalsläget ger aldrig Easy.
  Hela tabellen verdict × läge × tid × ledtråd → betyg står i `docs/API.md`.
* **Stavfel och andra ord (`almost`/`wrong`):** felet räknas med Damerau-Levenshtein (två ombytta grannbokstäver är ett fel). Ord på ≤ 3 bokstäver tål inget fel,
  4–7 bokstäver ett, ≥ 8 bokstäver två. Men skrev du själv ett riktigt spanskt ord (*pero* för *perro*, *caza* för *casa*) är det ett annat ord och räknas som fel:
  importen bygger en ordlista (`KnownForms`) ur korpusen och frekvenslistan. Utan ordlista är alla nära svar "nästan".
* **Alternativ:** andra ord som också passar i luckan (*zumo*/*jugo*) räknas som rätt i Skriv, Lyssna och Översätt (Good, aldrig Easy, full poäng) men är aldrig valbara i Flerval och
  skickas aldrig till klienten före svar. Importen kräver belägg: en annan mening i korpusen som är identisk utom i luckan och har samma engelska översättning, och ordet har samma ordklass och böjning.
  Trigramkontrollen räckte inte som belägg (mätt, se ADR 0009). Efter ett fel i Skriv/Lyssna kan du trycka "Mitt svar borde ha godkänts"; en administratör godkänner i adminvyn.
* **Översätt (`translate`):** du skriver hela meningen på spanska utifrån den engelska. Bara **målordet** (luckans ord) avgör betyget,
  eftersom en mening har flera riktiga översättningar; jämförelsen mot Tatoebas exempel är bara information. Svaret måste vara en
  mening: minst ceil(referensens olika ord ÷ 2) olika ord (frågevyn visar "minst N ord"), annars blir det högst "nästan" utan poäng.
  Tidsgränserna för Easy och Hard växer med antalet skrivna ord. Poäng som Skriv.
* **Diktamen (`dictate`):** du hör hela meningen och skriver ner den. Rättningen är ordvis mot meningen: `correct` om alla ord är exakta, `accent` om alla är rätta men något bara med fel accent, `almost` om minst 80 % är rätta, annars `wrong`. Kortets schemaläggning gäller målordet: en felaktig mening ger Again, ett felaktigt målord aldrig mer än Hard. Poäng som Skriv. Detaljer i `docs/API.md`.
* **Accenter (inställningen Accenter):** *Förlåtande* (standard): rätt ord med saknad accent räknas som rätt (full poäng, betyget Good, aldrig Easy) och feedbacken
  visar hur ordet skrivs. *Strikt*: som förut, "nästan" och Hard. **Undantag i båda lägena** är par där accenten byter ord: esta/está, si/sí, el/él, tu/tú, mas/más, solo/sólo,
  se/sé, de/dé, te/té, mi/mí, aun/aún: "Accenten ändrar betydelsen", Hard. `ñ` räknas inte som accent: *ano* är inte *año*.
* **Dagliga gränser:** 20 nya och 200 repetitioner (justerbart). Förfallna kort kommer före nya, de mest försenade först.
  Dygnet byter vid lokal midnatt i vald tidszon (standard Europe/Stockholm).
* **"Kan redan"** ger en startstabilitet på 60 dagar, så kortet dyker upp igen först om ett par månader.
* **Inlärt ord** = lemma med ett kort i Review och stabilitet ≥ 21 dagar. (Ska bytas mot Clozemasters "100 % mastered", se E5-03.)
* **Offline:** PWA:n hämtar en runda i förväg, köar svar i IndexedDB med `clientId` och `answeredAt` och skickar dem när nätet
  är tillbaka. Servern är idempotent på `clientId`, och rättningen sker på servern så att `ReviewLog` är sanningen.

## Tester

```bash
dotnet test                 # 1184 tester (med Postgres och Anki): FSRS, rättning, konton, isolering mellan användare, API, importsteg, ordslagning och täckning
cd web && npm test          # 600 klienttester (rättning, betyg, auth, offline-kö, plattformskontroll, mock mot OpenAPI-specen, ordslagning och täckning)
node web/scripts/e2e-lookup.cjs         # ordslagning och täckning i Chromium mot mocken (tangentbord, fokus, tryckytor på 320 px, offline, aria-snapshot); ingår i `npm run e2e`
node web/scripts/e2e-real.cjs api.log   # helhetskontroll i Chromium mot RIKTIG backend (konton, rundor, poäng), se skriptets huvud
node web/scripts/e2e-real-learning.cjs api.log  # samma för placeringstest, förklaring, anteckning, dölj, rapportera och admin (se huvudet)
DEMO_E2E_EMAIL=… DEMO_E2E_PASSWORD=… node web/scripts/e2e-demo.cjs   # demokontot i Chromium mot RIKTIG backend i Production-läge (se huvudet)

# Sju av .NET-testerna körs mot riktig Postgres (migrationer, uppgradering från gamla schemat, kapplöpningar).
# De hoppas över om HUECO_TEST_PG saknas:
HUECO_TEST_PG="Host=localhost;Port=5432;Username=postgres;Password=...;Database=postgres" dotnet test
```

## Verifierat och inte verifierat

Körts på riktigt i utvecklingsmiljön:

* Hela lösningen bygger utan varningar. `dotnet publish` av API:t fungerar.
* Importkedjan steg 2–5 och `load` på fixturen med **riktiga** spaCy `es_core_news_md`, den riktiga frekvenslistan och **riktig Postgres 16**.
* API:t mot Postgres (migrationen från tom databas, en runda över HTTP, idempotent omsändning, statistik).
* PWA:n i en riktig Chromium mot det riktiga API:t: en runda i skrivläget, rätt, fel och statistik, utan konsolfel.
* **Ordslagning och täckning (E3):** ordboken byggd av den riktiga `es-en.data` (hämtad från GitHub, 17,8 MB, 115 892 poster) och inläst i riktig Postgres; uppslag av `vive`, `casas`, `fue`,
  `hablo`, ett okänt ord, versaler och accenter direkt mot API:t i Production-läge; täckningen ökade med inlärda ord och stämde med en oberoende uträkning; `GET /stats` mätt före och efter på den stora
  databasen. `e2e-lookup.cjs` (mock), `e2e-real.cjs` och `e2e-real-learning.cjs` (riktig backend) gröna. **Sabotagekontroll** (åtta ändringar som skulle fällas gjorde det): bland annat ett tryckbart ord i
  frågefasen, nämnaren utan gräns, ett lemma som räknas flera gånger, ordslagning utan normalisering och glosser som inte kortas.

**Inte** verifierat, eftersom det kräver nycklar, nätverk eller verktyg som saknades:

* `fetch` mot tatoeba.org (blockerat härifrån). URL:erna följer Tatoebas exportlayout men är inte provkörda.
* `filter` mot Anthropic och `audio` mot Azure: testade mot fejkade HTTP-svar. **Lyssningsläget har aldrig spelat upp riktigt ljud.**
* `docker build` och `docker compose` (ingen Docker-daemon fanns).
* Offline-läget i en riktig webbläsare med service worker.
* LLM-granskning av luckorna (`filter` med Anthropic-nyckel) och ljud. Kedjan är körd på riktiga data utan dessa: stickprov på 16 kort såg bra ut, ordklassfördelningen är naturlig (Topp 1 000: 47 % substantiv, 28 % verb, 16 % adjektiv, 7 % adverb).
* Clozemasters funktionslista mot Clozemaster själv (epic V i backloggen).
* **Ordslagning på en riktig enhet och med en riktig skärmläsare** (bara aria-snapshot och mätningar i Chromium), och ordbokens kvalitet i stort (stickprov om 80 uppslag, 74 användbara; spaCys lemmafel
  på böjda verbformer och namn ger luckor). Share-alike för ordbokdatat (Wiktionary, CC BY-SA 3.0) är inte juridiskt bedömt (E11-06).

## Avvikelser från specen

* **Autentisering:** egen e-post/lösenord med JWT, inte Entra ID (extern leverantör: E11-12).
* **Ordslagning** är ett tryck på ett ord *efter* svaret (E3-08), inte en lång tryckning, och inte före svaret (då skulle facit kunna slås upp). Översättningarna är engelska.
* **Extra fält** utöver specens datamodell: `Cloze.CharStart/CharLength`, `ReviewLog.Verdict/HintUsed/WasNew/ClientId` och en
  enradstabell `AppSettings`.
* **Samlingar** är icke överlappande frekvensband (`top-1000` …), inte Clozemasters nivåer (E2-01).
* **Hosting är fortfarande en öppen fråga** (Azure Container Apps eller QNAP bakom Traefik, E10-03).

## Licens och attribution

Meningarna kommer från [Tatoeba](https://tatoeba.org) under **CC BY 2.0 FR**. Appen visar källa, licens och författarnamn
per mening (feedbackkortet och Om-sidan), och varje kort i en Anki-export har dem i Back Extra. Tatoebas egna ljudfiler används inte.

**Frekvenslistan** ([hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords), byggd på OpenSubtitles) har licensen
**CC BY-SA 4.0 för innehållet** (MIT gäller bara dess kod). Den används bara för att räkna fram varje ords rang, listan i sig
distribueras inte med appen, och den står som källa på Om-sidan. Share-alike kan i teorin sträcka sig till härledd data
(rangtalen i databasen); det är ingen juridisk bedömning utan något som ska granskas i E11-06 innan appen släpps offentligt. Vill du
slippa frågan kan en annan frekvenslista användas (byt `raw/es_50k.txt`). Se avsnittet *Licenser och attribution* i specen.

**Ordboken för ordslagning** ([doozan/spanish_data](https://github.com/doozan/spanish_data) `es-en.data`, som är **Wiktionary**) har licensen **CC BY-SA 3.0**. Appen visar källan i arket som öppnas när
man trycker på ett ord ("Wiktionary via doozan/spanish_data, CC BY-SA 3.0", båda länkade), har en länk "Visa på Wiktionary" till originalet, och listar den på Om-sidan (`/api/v1/about`). Tabellen
`WordGlosses` är ett urval, en omformning och en förkortning av Wiktionarys text. **Share-alike för härledd ordbokdata är en juridisk fråga** som inte är bedömd: vi påstår inte att den är
löst, och den ska granskas i E11-06 innan appen släpps offentligt. Det som gäller idag är att datat **inte distribueras som fil**: det ligger bara i databasen och når användaren som enskilda uppslag via API:t.
Det lilla tillägget för ord som saknas i källan (`GlossStep.Supplement`, idag bara `a`) är vår egen text. Se ADR 0012.
