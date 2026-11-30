# ADR 0012: Ordslagning och ordförrådstäckning

Status: beslutad (E3). Berör importkedjan (`fetch --source wiktionary`, `rank`, `gloss`, `load`), `Cloze.Data` (`WordGlosses`, `LemmaFrequencies`, `Word.FrequencyCount`),
`LookupService`, `CoverageService`, `StatsService`, `GET /lookup`, `coverage` i `GET /stats` samt klientens Round, Statistik, `words.ts`, `lookup.ts` och `coverage.ts`.

## Sammanhang

Produktägaren, med Clozemaster som förebild, ville ha två sammanhängande saker: **ordslagning** (tryck på ett ord i en mening och få grundform, ordklass och
översättningar) och **ordförrådstäckning** ("du känner igen ca 62 % av orden i vanlig spanska", vår motsvarighet till flytprocenten).
Båda bygger på samma sak: vi har bara de ord som blivit luckor (`Word`) och en rang per lemma, men varken en ordbok eller hur stor del av en text varje ord utgör.

## Beslut

### Ordboken

* **Källa:** [doozan/spanish_data](https://github.com/doozan/spanish_data) `es-en.data` (17,8 MB, Wiktionary-baserad spansk–engelsk ordbok, **CC BY-SA 3.0**), hämtad med
  `fetch --source wiktionary` med samma säkra nedladdning som övriga källor (bara https och `raw.githubusercontent.com`, inga omdirigeringar till andra värdar, storleksgräns 30 MB).
  Översättningarna är därför **engelska**; appens stödspråk är engelska och gränssnittet svenska.
* **Format och parser.** Poster skiljs av `_____`; ordet står på raden efter, `pos:` startar en ordklass, och i den ligger `gloss:` (med `q:` som kvalificerare), `g:` (genus),
  `meta:`, `etymology:`, `usage:`. Parsern (`DictionaryParser`) är förlåtande: poster utan giltigt ord, okända nycklar och rader utanför en ordklass hoppas över och en trasig post stoppar aldrig resten.
  Rensningen (`GlossText`) tar bort `{{mallar}}`, `[[länkar]]`, kursiv, HTML och hänvisningar till användningsnoter, släpper texter med obalanserade `{{`/`<<` (ortnamn som exporten
  lämnat trasiga) och förkortar vid en hel del (`;`, sedan `,`) till högst 80 tecken, aldrig mitt i en parentes. Högst **tre** översättningar per ordklass; vulgära betydelser sist.
* **Begränsad till ord som behövs.** `WordGlosses` får bara ordformer som kan tryckas på: frekvenslistans 50 000 vanligaste former, alla ord i de meningar som blivit luckor, och de
  grundformer dessa pekar på. Det håller databasen liten (mätt, se nedan) och gör att datat inte är hela ordboken.
* **Böjda former är det svåra.** Ordboken har egna poster för grundformer och några variantformer men inte för `vive`, `casas` eller `fue`. Därför har `WordGlosses` två slags rader:
  egna poster (med översättningar) och **pekare** (tom översättningslista, `Lemma` = grundformen, `Relation` = hur formen hänger ihop, `PartOfSpeech` = ordklassen formen oftast har i korpusen).
  Regler, i ordning:
  1. En form med egen post som *bara* säger "plural av casa", "femininum singular av alguno", "uttalsstavning av estamos" blir en pekare (relationen översatt till svenska, kedjor följs upp till tre steg).
  2. En rad där relationen följs av en riktig översättning ("inflection of "él": him, it") visar översättningen; härledda ord (diminutiv, superlativ, synonym, kortform) behåller sin text.
  3. En form utan post pekar på sitt **lemma enligt lemmatiseringen** (spaCy-lemmat i luckornas meningar, annars `form_lemmas.json`).
  4. Korpusen får rätta ordboken: säger posten själv "böjning av `haber`" och lemmatiseringen säger `haber` blir det en pekare (`había`, `sé`), och används ordet minst tre gånger så ofta
     som en ordklass lemmat har som någon av postens (`era` som verb, inte som substantiv) går lemmat före.
  5. Ordklassen som visas först är den korpusen oftast använder; resten visas som "övriga ordklasser".
  6. En versalpost (`Casas`, `A`) är bara ordets post om korpusen oftast använder ordet som egennamn; schackpjäsen `A` blir aldrig prepositionen `a`.
  7. **Tillägg:** `a` (nr 8 i frekvenslistan, ca 2,5 % av alla ord i luckornas meningar) saknas som gemen post i källan. Ett litet tillägg med vår egen text används bara när källan saknar posten.
* **Frekvens i uppslaget** ("vanligaste ord nr N") är det bästa av grundformens, lemmatiseringens och formens egen rang (högst 20 000, annars "ovanligt ord"). Utan det visades `un` (lemma `uno`)
  och `tan` (`tanto`) som ovanliga.

### API och gränser

`GET /api/v1/lookup?word=` (kontrakt-först, se `docs/API.md`): kräver token, ordet trimmas och normaliseras (NFC, gemener), `400 invalid_word` för tomt eller över 64 tecken,
`404 unknown_word` för okända ord (felet nämner aldrig ordet), `429` efter **60 uppslag per minut och användare** (egen gräns, `Security__LookupRateLimitPerMinute`; okända ord räknas också).
Svaret har `source` med namn, licens och adress, så att varje klient kan visa attributionen. `GET /about` har en ny källa (Wiktionary via doozan/spanish_data, CC BY-SA 3.0).

### Klienten

* **Före svaret är inget ord tryckbart.** Frågevyn renderar den vanliga `Sentence` (luckan är en bild med namnet "lucka"); tryckbara ord (`SentenceWords`) finns bara i feedbackvyn. Facit kan alltså inte slås
  upp via gränssnittet. **Servern kan inte enforcea det** (den vet inte vilken fas rundan är i), men det läcker inget nytt: kortet bär redan svaret (rättningen sker också offline). Beviset är ett
  e2e-test (`web/scripts/e2e-lookup.cjs`): frågefasen har inga knappar i meningen, inget svar i DOM:en eller tillgänglighetsträdet och skickar inga uppslag; efter svaret är orden knappar.
* **Tillgänglighet.** Orden är riktiga `<button>` med synlig fokusmarkering och `lang="es"`; skiljetecken (¿ ¡ , . ?) ligger bredvid knappen som vanlig text, så meningen läses som en mening med knappar i
  (aria-snapshot i Playwright: `paragraph: text ¿, button "Dónde", button "vives", button "ahora", text ?`). Tryckytor: i löptext är en knapp lika hög som raden (41 px, undantaget för inline-mål i WCAG 2.5.8);
  läget **"Slå upp ord"** (en knapp i feedbacken, sparad per enhet) gör varje ord till en egen knapp på minst 44 × 44 px med luft emellan, **mätt**: alla ord ≥ 44 × 44 px, utan överlapp och utan
  horisontell scroll på 390 och 320 px (en mening med åtta ord). Arket är en modal dialog (`aria-modal`, rubrik som namn), fokus flyttas in, Tab stannar i arket, resten av sidan är `inert`,
  Escape och tryck utanför stänger och fokus går tillbaka till ordet. Enter går inte vidare till nästa kort bakom arket.
* **Fel:** offline "Kan inte slå upp just nu. Ordslagning kräver nät." med "Försök igen"; gränsen "Du slår upp för snabbt"; okänt ord "finns inte i ordboken". Uppslag kommer ihåg under sessionen (nätfel cachas aldrig).
* **Attribution** står i arket ("Wiktionary via doozan/spanish_data, CC BY-SA 3.0", båda länkade), på Om-sidan och i README. "Visa på Wiktionary" öppnas i ny flik med `rel="noopener noreferrer"`.

### Täckningen

* **Definition.** *Täljare:* summan av `Word.FrequencyCount` (antal förekomster i frekvenslistan, summerat över lemmats former som `RankStep` redan räknar fram) över användarens **inlärda** lemman
  (samma definition som Statistik: Review och stabilitet ≥ 60 dagar; ett lemma en gång även om flera kort är inlärda), bara lemman inom topp 20 000. *Nämnare:* summan över alla lemman i topp 20 000.
  Nämnaren begränsas så att den långa svansen av sällsynta lemman (tillsammans en liten del av texten men tiotusentals till antalet) inte späder ut siffran. `pct` överstiger aldrig 100.
* **Var det räknas.** Täljaren är en SQL-aggregering över användarens kort (en `SELECT DISTINCT` per lemma och en summa; en `GROUP BY` med min/max per lemma blev korrelerade delfrågor i EF och 1,7 s för
  en användare med 3 000 lärda ord, mätt). Nämnaren och kurvan ligger i `LemmaFrequencies` (20 000 rader) och cachas i 10 minuter. Bara med `?progress=true`: Hem frågar utan och betalar ingenting.
* **Målen.** `goals` anger hur många av de vanligaste lemmana som *tillsammans* täcker 80, 90 och 95 % (heltalsräkning) och hur många av dem användaren saknar. Det är ett avstånd, inte en prognos:
  man kan nå målet med andra ord än de vanligaste.
* **Visning.** Statistik: stor siffra ("ca 62 %"), en logaritmisk kurva (antal vanligaste ord mot täckning) med användaren som en prick, målen, en tabell med samma data och förklaringen "Så här räknar vi".
  **Ärlig ton:** det är en uppskattning ur frekvenser, inte ett test; korpusen är undertexter (talad spanska) och lemmatiseringen har fel. Inget på Hem (Hem är redan trång på 320 × 568), ingen text om "flyt".

### Modell

En migrering (`WordGlossesAndCoverage`): kolumnen `Words.FrequencyCount` (bigint, standard 0), tabellen `LemmaFrequencies` (kurs, lemma, rang, antal; unikt på kurs och rang) och tabellen
`WordGlosses` (kurs, form, sense, grundform, ordklass, genus, översättningar som JSON-text, relation, rang). Befintliga rader fungerar (`FrequencyCount = 0` tills `rank` och `load` körts om).
`load` är idempotent: antal sätts på alla kursens ord, `LemmaFrequencies` synkas som en mängd, `WordGlosses` form för form (oförändrade former rörs inte).

## Juridik: share-alike (att granska i E11-06 före publik lansering)

Wiktionary är **CC BY-SA 3.0**. Share-alike för härledd ordbokdata (vår `WordGlosses`, som är ett urval, en omformning och en förkortning av Wiktionarys text) är en juridisk fråga. **Det här är ingen juridisk bedömning.**
Vad som gäller i dag: datat **distribueras inte som fil**; det finns bara i databasen och når användaren som enskilda uppslag via API:t, med källa, licens och länk till originalet. Källan står i arket, på
Om-sidan och i README. Det ska granskas i E11-06 (tillsammans med frekvenslistans CC BY-SA 4.0, D9) innan appen släpps offentligt. Vill man slippa frågan kan en annan ordbok användas (byt `raw/es-en.data` och parsern).
Tilläggen (`GlossStep.Supplement`) är vår egen text och inte härledda ur Wiktionary.

## Mätt

Allt på den stora testdatan (133 861 meningar, 10 000 luckor). Siffrorna är uppmätta, bedömningarna står som sådana.

* **Ordboken:** se README och BACKLOG E3 för siffror (antal poster, ord i databasen, databasstorlek, andel ord med översättning, stickprov om 40 + 40 uppslag).
* **Täckningen på riktig data:** 80 / 90 / 95 % av texten täcks av de 525 / 2 008 / 4 772 vanligaste lemmana; de 50 vanligaste ger 56,2 % och de 1 000 vanligaste 85,0 %. Att kunna `ser` ensamt ger 3,3 %.
  Provat direkt mot API:t: täckningen ökade med 1, 4, 15 och 30 inlärda lemman (3,3, 6,8, 13,5, 15,0 %) och stämde med en oberoende uträkning ur `lemma_counts.json`.
* **`GET /stats`** (1,1 M loggrader, användare med 3 134 lärda lemman, p50 på delad maskin): Hem 229 → 222 och 221 → 237 ms (oförändrat, täckningen räknas inte), Statistik (`progress=true`) 288 → 309 och 284 → 320 ms (+25–35 ms).

## Kända brister och vad som valdes bort

* **Lemmatiseringen.** Korpusens spaCy-lemman har fel på böjda verbformer (`crees` → `creser`, `deberías` → `deberiar`); sådana ord saknar uppslag, och täckningen räknar dem som egna "lemman".
  Den enda botemedlet vore en bättre lemmatiserare eller regelbaserad böjningsanalys (skjutet upp).
* **Ett lemma per form.** `fue` blir bara `ser` (inte `ir`); en form som både är ett eget ord och en böjning (`vino`) visar bara det ena.
* **Namn** (`Tom`, `Mary`) saknas i ordboken och ger "finns inte i ordboken".
* **Engelska översättningar** i en svensk app. En svensk ordbok (sv.wiktionary) vore ett senare val.
* **Täckningen är ingen färdighet.** Se ovan: undertexter, lemmatisering, och "inlärt" betyder inte "förstått i en mening".
* *Valdes bort:* lagra hela ordboken (18 MB, mest ord ingen trycker på), regelbaserad böjningsanalys (osäker, mer kod än nyttan i denna omgång), ett uppslag direkt mot Wiktionarys API från klienten
  (läcker vad användaren läser till tredje part och fungerar inte offline-cachat), täckning över alla lemman (den långa svansen späder ut), täljare via användarens kort i minnet (långsamt för stora användare).
