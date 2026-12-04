# Innehållspaketet: vad det är, varifrån det kommer och hur det laddas

Appen är tom utan innehåll (meningar, luckor, ordbok, grammatikspår). Innehållet levereras som **ett paket i Docker-bilden**, `content/hueco-content-v1.tar.gz` (10 MB),
och servern **läser in det själv vid uppstart** när databasen saknar det. Ingen manuell import behövs för en ny installation. Manuell import (`Cloze.Importer load`) behövs bara
för en ny innehållsversion som inte byggts in i bilden eller för att köra enskilda steg.

## Hur det fungerar vid uppstart

`ContentSeeder` (`src/Cloze.Api/Content/`) är en bakgrundstjänst. API:t öppnar porten och svarar på `/healthz` direkt (mätt: 2 s efter processtart); allt nedan sker i bakgrunden.

1. **Beslut** (`ContentSeedDecision`). Kursen räknas sakna innehåll om *ordboken (`WordGlosses`) är tom*, *aktiva frekvensluckor (samlingar utan `gram-`) är färre än 1 000* eller *inga grammatikluckor finns*.
   Standard: på i **Production**, av i övriga miljöer. `Content__AutoSeed=false` stänger av helt, `=true` slår på även utanför Production. Finns innehållet redan görs ingenting.
2. **Lås.** Ett Postgres *advisory lock* (sessionslås på en egen anslutning) ser till att bara en instans läser in åt gången. En andra instans väntar (högst `Content__LockWaitMinutes`, 30) och kontrollerar
   efteråt om den första blev klar; då laddar den inget. Låset släpps också om processen dör.
3. **Uppackning** till en temporär katalog (`Content__WorkDirectory` om du vill välja själv). Bara de sju filer laddningen läser packas upp (inte `clozes.grammar.jsonl` och `form_lemmas.json`), och bara under sina egna namn, så ett konstigt arkiv kan inte skriva utanför katalogen. Katalogen tas bort efteråt.
4. **Laddning** med *samma kod som `Cloze.Importer load`* (`LoadStep.LoadWorkDirAsync` i `src/Cloze.Content`, delat projekt: ingen kopia). Den är idempotent (matchar på Tatoeba-id och samling) och rör aldrig kort, `ReviewLog` eller statistik.
   **Seedern drar aldrig tillbaka luckor** (`RetireOptions(Retire: false)`, ADR 0021): luckor som redan finns men inte ingår i paketet lämnas som de är. Luckor som någon dragit tillbaka och som finns i paketet återställs, precis som i `load`.
5. **Efteråt:** `ANALYZE` på de sju stora tabellerna, och cacharna för ordlistan, täckningen och böjningsbanken töms så att nya former syns direkt.
6. **Fel** (paketet saknas eller är trasigt, databasen svarar inte, för lite minne) loggas som `Innehållsinläsningen misslyckades` med orsaken. API:t fortsätter att köra; en omstart försöker igen.

`GET /api/v1/about` har fältet `content`: `{ ready, seeding, clozes }`. Klienten visar "Innehållet laddas in" i Samlingar och i ordbladet medan `seeding` är sant och hämtar om när det blivit klart.

### Mätt (publicerad build, Production, tom Postgres 16, 2 kärnor)

| Händelse | Tid från processtart |
|---|---|
| `/healthz` svarar 200 | ca 2 s |
| `content.seeding = true` | direkt (första `/about`) |
| Innehållet klart (`ready = true`) | ca 16-20 s (uppackning och laddning ca 15 s, `ANALYZE` ett par sekunder) |
| Uppslag `dijo` → `decir`, `peros` → `pero`, `casa`, `fue` → `ser`, `hablaba` → `hablar`; `/collections` | efter det: 14 samlingar, alla uppslag under 0,5 s |

Resultat: 15 032 meningar, 17 126 luckor (10 000 i fyra frekvenssamlingar, 7 126 i tio grammatikspår), 37 764 ordboksrader, 19 959 kända former, 20 000 frekvensrader.
Minne: toppen låg på ca 760 MB (RSS) med en obegränsad .NET-heap och ca 420 MB med en 256 MB-heap (`DOTNET_GCHeapHardLimit`), så inläsningen ryms i en container på 512 MB (`docker-compose.prod.yml` har 768 MB).
Laddningen läser därför bara de par och betyg som luckorna pekar på (resten av korpusen strömmas förbi för de kända formerna).

## Inställningar (`Content__*`)

| Variabel | Standard | Betydelse |
|---|---|---|
| `Content__AutoSeed` | tom (= true i Production, annars false) | `false` = aldrig, inte ens med `ForceSeed`. |
| `Content__ForceSeed` | `false` | Ladda om paketet **en gång** även om innehållet finns (ny innehållsversion). Ta bort inställningen efteråt. |
| `Content__Path` | `<app>/content/hueco-content-v1.tar.gz` (`/app/content/...` i bilden) | Annat paket. |
| `Content__WorkDirectory` | tom (temporär katalog) | Var paketet packas upp. |
| `Content__MinFrequencyClozes` | `1000` | Under det räknas innehållet som saknat. |
| `Content__LockWaitMinutes` | `30` | Hur länge en andra instans väntar på den första. |

Drift (följa förloppet, tvinga omimport, stänga av): `docs/DRIFT.md`, avsnitt 2.

## Varifrån innehållet kommer (provenance)

| Del | Källa | Licens | Hur det används |
|---|---|---|---|
| Meningar och översättningar (`pairs.jsonl`) | [Tatoeba](https://tatoeba.org), via utdraget i [doozan/spanish_data](https://github.com/doozan/spanish_data) (`sentences.tsv`, ca 160 000 par, Tatoeba-id och författare) | **CC BY 2.0 FR** | Texten och upphovspersonerna (`authorEs`, `authorEn`) följer med i datat och visas på varje kort, på Om-sidan och i Anki-exporten. |
| Ordbok för ordslagning (`glosses.jsonl` → `WordGlosses`) | **Wiktionary** via doozan/spanish_data (`es-en.data`) | **CC BY-SA 3.0** | Urval, omformning och förkortning (ordklass, genus, högst tre översättningar per ordklass, pekare från böjda former). Visas som enskilda uppslag med källa och länk till originalet; ordboken delas inte som fil. |
| Frekvensrang och antal (`lemma_ranks.json`, `lemma_counts.json`, kända former) | [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (Hermit Dave), byggd på OpenSubtitles; hämtas av `fetch --source doozan` som `raw/es_50k.txt` | **CC BY-SA 4.0** (innehållet; MIT gäller bara dess kod) | Bara rang och antal per lemma (och formerna som "känt ord") i databasen; själva listan följer inte med paketet. |
| Lemman, ordklass, böjning | spaCy (`es_core_news_*`, via `lemmatize.py`) | spaCy MIT; modellerna har egna villkor (se deras kort) | Härledd data i `clozes.jsonl` och `form_lemmas.json`. |
| Ljud | Inget i paketet. Ljud (Azure Neural TTS) är ett eget, valfritt steg (`audio`) | Azure-villkoren (D9, ej kontrollerade) | Utan ljud använder Lyssna enhetens talsyntes. |

### Hur paketet byggdes

Importerns steg, i ordning (README, "Importera", och `scripts/build-content.sh`):

1. `fetch --source doozan`: Tatoeba-utdraget och frekvenslistan från `raw.githubusercontent.com` (bara den värden, https).
2. `pair --source doozan`: behåller spanska författare med nivå >= 5, 3-20 ord, utan dubbletter: **133 861 par** av 160 945 rader.
3. `lemmatize` (spaCy), `rank` (frekvens, `lemma_counts.json`).
4. `cloze`: urval av luckor med **innehållsreglerna** (E16, Q3): blocklista för svordomar, sex och självmord, egennamn, siffror, stelnade uttryck, funktionsord som lucka, distraktorkrav, nästan-dubbletter.
   Regler, före/efter-siffror och stickprov: `docs/CONTENT-QUALITY.md` (`src/Cloze.Content/Steps/ContentRules.cs`, `ContentFilters.cs`). Resultat: 10 000 frekvensluckor.
5. `grammar`: tolv grammatikspår (preteritum, imperfekt, presens-konjunktiv, futurum, konditionalis, imperativ, participio, gerundio, ser/estar, por/para samt imperfekt-konjunktiv och preteritum-imperfekt, ADR 0026): 85 299 kandidatrader i `clozes.grammar.jsonl`, varav 2 606 i de två nya spåren (+772 luckor i urvalet).
6. `filter`: betyg per mening (`quality.jsonl`); betyg under 2 slängs vid laddningen.
7. `fetch --source wiktionary` och `gloss`: ordboken, begränsad till de ord som behövs (frekvenslistans 50 000 vanligaste former, orden i luckornas meningar och deras grundformer).

Paketet är en `tar.gz` av arbetskatalogens filer (`pairs.jsonl`, `quality.jsonl`, `clozes.jsonl`, `clozes.grammar.jsonl`, `form_lemmas.json`, `lemma_counts.json`, `lemma_ranks.json`, `glosses.jsonl`) och laddas av samma `load`-steg som den manuella importen.
Kontrollsumma för v1 (sha256): `ad03fa85ee569286cd6e6799b54ef314e0b34971f9e1e64375f6acb2a226004c`.

**Revision av v1 (ADR 0026, E14-07):** paketet är omgjort additivt med två nya grammatikspår (`gram-imperfekt-konjunktiv`, `gram-preteritum-imperfekt`) i `clozes.grammar.jsonl`; övriga filer och de tio gamla spårens rader är oförändrade. Förra kontrollsumman var `0d49261dcac880e28d8b774ac709decbbbf0fd43bf92eab98f74e5b834b9e209`. En server som redan laddat v1 behåller de gamla spåren tills den startas en gång med `Content__ForceSeed=true` (laddningen är idempotent).

**Inte nedtecknat:** de exakta kommandoraderna och datumet för bygget av v1 (vilket `filter`-läge som gav `quality.jsonl`, spaCy-modellens version) finns inte i repot. Anteckna dem här när nästa paket byggs.

### Bygga ett nytt paket

```bash
scripts/build-content.sh --version 2        # kräver nätverk, .NET 10 SDK, bzip2/tar och spaCy; skriver content/hueco-content-v2.tar.gz
```

Skriptet kör stegen ovan i en egen arbetskatalog (`work-content`) och packar filerna. **Det är inte provkört i sin helhet** (bara syntaxkontrollerat); läs utskriften av varje steg. Därefter:

1. Prova laddningen mot en tom Postgres: `dotnet run --project src/Cloze.Importer -c Release -- load --work <uppackad katalog> --connection "<anslutning>"` (ca 20 s), eller starta API:t i Production-läge mot en tom databas och se `seeding` bli `ready` i `/api/v1/about`.
2. Byt filnamnet i `ContentSeedOptions.DefaultFileName` och i `Dockerfile` (eller sätt `Content__Path`), committa paketet och deploya.
3. På en server med innehåll av en äldre version: sätt `Content__ForceSeed=true` en gång (`docs/DRIFT.md`). Luckor som försvunnit ur urvalet dras *inte* tillbaka automatiskt; det görs medvetet med `retire` (ADR 0021).

## Licens: vad som är avgjort och inte

**Avgjort (i koden och på Om-sidan):**
* Källor, licenser och länkar visas i appen (`GET /api/v1/about`, Om-sidan) och författare till varje mening på kortet. Tatoeba (CC BY 2.0 FR) kräver bara attribution, som ges.
* Ordboken och frekvensdatat distribueras **inte som filer** till användare. Ordboken når användaren som enskilda uppslag med källa, licens och länk till Wiktionary.

**Inte avgjort (öppen fråga E11-06, blockerande för publik lansering, se BACKLOG D9 och E7-06):**
* **Share-alike.** Wiktionary är CC BY-SA 3.0 och frekvenslistan CC BY-SA 4.0. Om `WordGlosses` (urval, omformning och förkortning av Wiktionarys text) och rangtalen är *bearbetningar* som share-alike gäller för, och vad det i så fall kräver av appens egen licens eller av hur datat görs tillgängligt, är **inte bedömt**. Det här dokumentet är ingen juridisk bedömning.
* **Paketet i repot.** Att `content/hueco-content-v1.tar.gz` ligger i ett (eventuellt publikt) repo och i en publik Docker-avbildning *är* en distribution av ordbokdatat som fil, något appen annars undviker. Gör repot och avbildningen privata tills E11-06 är klar, eller avgör med jurist om det räcker med attribution och licensnotis. Valet påverkar hur paketet ska levereras (privat avbildning, eller hämtas vid uppstart från en privat plats).
* **Ljud** (Azure TTS) och **spaCy-modellernas** villkor vid vidaredistribution är inte kontrollerade (D9).
* **Tatoeba-författarna** följer med i datat; om en författare begär borttagning av sina meningar finns ingen rutin ännu (E11).

Vill man slippa share-alike-frågan kan ordboken bytas mot en annan källa (ADR 0012) eller tas bort ur paketet (utan `glosses.jsonl` fungerar allt utom ordslagningen; seedern varnar men laddar resten, och räknar innehållet som saknat tills ordboken finns).
