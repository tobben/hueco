# ADR 0014: Mina ord, egna ordlistor från ordslagningen

Status: beslutad. Berör `Cloze.Data` (`UserWord`, migreringen `UserWords`), `MyWordsService`, `SessionService`, `AnkiExportService`, `GET /me/export`, `GET /collections`,
`GET/PUT/DELETE /me/words`, samt klientens `WordSheet`, `SaveWord`, `MyWords` och `Collections`. Bygger på ADR 0012 (ordslagning) och ADR 0004 (konton och datamodell).

## Sammanhang

Efter ett svar kan man trycka på ett ord och få ordboken (ADR 0012). Den som slår upp ett ord vill ofta också *träna* det. Clozemasters motsvarighet är egna ordlistor.
Vi har redan allt som behövs: frekvensluckor med lemma (`Word.Lemma`), en ordbok med grundform (`WordGlosses`) och en rundmotor som kan välja kort ur en samling.
Det som saknas är en personlig lista och en samling som följer den.

## Beslut

### Vad ett sparat ord är: ett lemma

`UserWords(UserId, CourseId, Lemma, Form, SavedAt, SourceClozeId)`, primärnyckel `(UserId, CourseId, Lemma)`.

* **Lemmat** är grundformen som ordboken ger (`LookupDto.lemma`, med ordbokens skrivning). `PUT /me/words/vives` slår upp ordet och sparar `vivir`. Därför blir `vive`, `vives` och `vivir`
  *samma* rad, och dubbletter är omöjliga (ett andra `PUT` är ett no-op som svarar `200` med den befintliga raden, `SavedAt` ändras inte). Två samtidiga `PUT` hanteras (unik nyckel, den andra läser raden).
* **`Form`** är formen användaren tryckte på (gemener, NFC), bara för visning. **`SourceClozeId`** är meningen ordet slogs upp i, om klienten skickade `?clozeId=` och luckan finns i kursen; annars `null`.
  Ingen främmande nyckel: en lucka som importen byter ut ska inte stoppa något eller radera användarens ord. Källan används inte för något annat än att finnas kvar i exporten.
* **Ingen anteckning.** Användaren har redan anteckningar per mening (`CardNote`); en andra anteckningstyp ger mer gränssnitt än värde. Kan läggas till som en kolumn senare.
* **Ordet måste finnas i ordboken** (`LookupService`): okänt ord ger `404 unknown_word`, ogiltigt (tomt eller över 64 tecken) `400 invalid_word`. Det ger ett lemma att matcha mot och hindrar att
  listan fylls med skräp. Klienten visar bara "Spara ord" när uppslaget lyckades.

### Hur samlingen väljer meningar

Samlingen **`mina-ord`** är *virtuell*: den har inga egna `Cloze`-rader. Den är de luckor (`GrammarTag IS NULL`, alltså frekvenssamlingarna, inte grammatikspåren) vars `Word.Lemma` är ett sparat lemma:

```sql
Clozes WHERE GrammarTag IS NULL AND EXISTS (UserWords WHERE CourseId = @kurs AND Lemma = Cloze.Word.Lemma)   -- UserWords filtreras redan på inloggad användare
```

* **Matchning mot lemma, inte mot formen.** `Word.Lemma` kommer ur samma lemmatisering som ordboken använder för pekare (ADR 0012, regel 3 och 4), så `vivir` träffar luckor på `vive`, `vivía`, `vivió`.
  `KnownForms` används inte: den är till för rättningen (stavfel mot andra ord), inte för att välja kort.
* **Meningarna.** Nya kort väljs så här: korta meningar först (`Sentence.Text` kortast, därefter lägst rang), högst 2 000 kandidater, samma mening aldrig två gånger (den kan ligga i flera frekvenssamlingar:
  dubbletter på `(SentenceId, WordId)` tas bort), och en *runda över orden* (ett kort per ord, sedan nästa kort per ord) så att ett vanligt ord med hundratals meningar inte tränger undan de andra.
  Ett ord får alltså flera meningar i samma runda om rundan är längre än antalet sparade ord. Luckan är alltid det sparade ordet (formen i meningen).
  Förfallna kort på de sparade orden repeteras som vanligt (`DueQuery`), och repetitionerna är vanliga repetitioner (FSRS, statistik, streak).
* **Placeringstestets startrang gäller inte** i `mina-ord`: man sparade ordet för att man vill träna det. Dagens gräns för nya kort (`NewPerDay`) gäller som vanligt.
* **Utan meningar.** Ett sparat ord kan sakna luckor (ordboken har ord som aldrig blivit en lucka, t.ex. `dónde` som lemma). Då: `GET /me/words` ger `sentences: 0`, listan säger
  "Inga meningar än (öppna ordboken för att läsa om ordet)" och öppnar ordboken vid tryck; om *inget* ord har meningar ersätts "Träna dessa ord" av en förklaring, och samlingen i Samlingar har knappen avstängd med
  texten "Inga meningar med dina ord än". Servern svarar `200` med tom kortlista för en sådan runda (som för vilken tom samling som helst). Ordet sparas ändå: kommer en importkörning med fler meningar syns de.
* **Samlingens siffror** (`GET /collections`): `total` räknar varje `(mening, ord)` en gång, `seen` och `learned` på samma sätt över användarens kort. Samlingen listas först och bara när minst ett ord är sparat
  (`kind: "personal"`); den ligger i samma endpoint som övriga så att klienter, Anki-exporten och rundan inte behöver veta något särskilt.

### Tak, gränser och integritet

* **Högst 500 ord per användare och kurs** (`MyWordsService.MaxWords`). Fler ger `409 words_limit` med svensk text. Ett redan sparat ord ger fortfarande `200` vid taket (idempotent), och att ta bort ett ord ger plats.
  500 är mycket mer än någon tränar (den vanligaste användningen är tiotal) men håller `UserWords` till ett par kilobyte per användare och uppslagen till en liten `IN`-lista.
* **Hastighetsgräns:** `PUT` och `DELETE` delar skrivgränsen per användare (`Security:UserRateLimitPerMinute`, 120 per minut). `PUT` gör ett uppslag internt men räknas som en skrivning, inte som ett uppslag mot `LookupRateLimitPerMinute`:
  man kan bara spara det man just slagit upp, och uppslaget i klienten har redan betalat den gränsen. `GET /me/words` är billig (en indexerad läsning, en `IN`-fråga mot `WordGlosses` och en mot `Clozes`) och har ingen egen gräns.
* **Ägande:** sparade ord är användarens egna data. Samma automatiska användarfilter som `Card` och `CardNote` (`HasQueryFilter` på `UserId`), så en glömd `Where` kan inte läcka dem. De ingår i
  **`GET /me/export`** (`words`: kurs, lemma, form, tid, källa) och **raderas med kontot** (främmande nyckel med cascade; testat).
* **Borttagning:** `DELETE /me/words/{lemma}` är idempotent (`204` även om ordet inte fanns). I klienten är det en vanlig knapp ("Ta bort", 44 px, `aria-label="Ta bort vivir"`) i listan, och i ordbladet
  blir "Spara ord" till "Sparat. Tryck för att ta bort". Ingen svepgest (iOS-kantgesten för "bakåt" och våra regler mot horisontella gester, se `docs/IOS.md`).
* **Demokontot** får spara ord som vilket konto som helst (det har egen data som raderas med kontot).
* **Anki:** exporten tar samlingen gratis: `GET /me/export/anki?scope=collection&collection=mina-ord` använder samma urval som rundan (utan kortordningen). Samlingsväljaren i exporten visar den som vilken samling som helst.
  Egna anteckningar tas inte med för `scope=collection` (som tidigare).

### API

| Anrop | Svar |
|---|---|
| `GET /me/words` | `{ words: [{ lemma, form, partOfSpeech, glosses, savedAt, sentences, sourceClozeId }], max }`, nyast först. `partOfSpeech` och `glosses` ur ordboken (grundformens första ordklass). |
| `PUT /me/words/{word}?clozeId=` | `200` det sparade ordet; `400 invalid_word`; `404 unknown_word`; `409 words_limit`; `429`. Idempotent. `{word}` är en form eller grundformen. |
| `DELETE /me/words/{lemma}` | `204` alltid (om kursen finns). |
| `GET /collections` | listar `mina-ord` (`kind: "personal"`) först när ord finns. |
| `GET /session?collection=mina-ord` | meningar enligt ovan. |

`PUT` har *ingen kropp*: källan är en frågeparameter. (En valfri JSON-kropp på ett `PUT` utan `Content-Type` gav `404` från fallback-vägen i ASP.NET Core 10 eftersom `Accepts`-metadatan inte matchade; en frågeparameter är enklare och lika uttrycksfull.)

### Klienten

* **Ordbladet** (`WordSheet`) får `SaveWord` under posten: en knapp "Spara ord" (primärknapp, 52 px), tillståndet läses från `GET /me/words` när arket öppnas (okänt tills svaret kommer; knappen är då avstängd),
  bekräftelse i en `role="status"`-region ("vivir är sparat i Mina ord."), fel som `role="alert"` i klartext (nät, taket, gränsen). Sparandet kräver nät och köas aldrig (som anteckningar och rapporter).
  `Round` skickar med luckans id som källa. Frågefasen har fortfarande ingen ordbok, alltså ingen sparaknapp (ADR 0012).
* **Vyn Mina ord** (`/mina-ord`) nås från Samlingar (kortet "Mina ord": "Träna dessa ord" och "Visa och ta bort ord"; ett tomt kort med "Så sparar du ord" tills ett ord är sparat). Den visar antal ("2 av 500 ord sparade"),
  "Träna dessa ord", och en lista med lemma (en knapp som öppnar ordboken), ordklass och översättning, antal meningar, och "Ta bort". Tomt-läget förklarar i tre steg hur man sparar.
  Den ligger inte under Inställningar: den är innehåll man tränar, inte en inställning.
* **iOS:** alla tryckytor minst 44 px (mätta i e2e på 320 px), ingen hover, inga fält (ingen zoom-risk), `padding` följer safe areas via `Shell`/bottenarket, `aria-label` med ordet på varje knapp, statusregion för bekräftelser, ingen horisontell scroll.

## Alternativ som förkastades

* **Egna `Cloze`-rader per användare** (en riktig samling): dyrt (kopior av meningar), kräver synk när innehållet ändras, och rundmotorn behöver ändå en filtrering. Den virtuella samlingen är en `EXISTS`.
* **Spara formen i stället för lemmat:** `vive` och `vives` blev två rader och ett ord som `fue` (ser/ir) skulle matcha fel. Lemmat är det ordboken och rundorna redan talar.
* **Fri text (användaren skriver egna ord):** öppnar för skräp och ordlösa poster utan meningar; sparandet sker ur ordboken, så ordet har alltid en post.
* **Köa sparandet offline:** ordet är bara meningsfullt efter ett uppslag, som ändå kräver nät. Köhantering för ett enda knapptryck är inte värd komplexiteten.

## Konsekvenser

* Migreringen `UserWords` är ny och oberoende av de tidigare. Utan ord ändras ingenting för någon användare (ingen samling visas, ingen fråga ändrar sig: `mina-ord` används bara när den begärs).
* `SessionService` har en gren för `mina-ord` (`InCollection`, `MyWordCandidatesAsync`); övriga samlingar går samma väg som förut.
* Ordförrådstäckning och statistik berörs inte: repetitioner på sparade ord är vanliga kort.
* **Öppet:** (1) om ett sparat ord ska kunna väga tyngre i vanliga rundor ("blanda in mina ord"); (2) förloppsindikator per ord; (3) att slå upp ett ord som inte kommit ur en mening (sökruta) och spara det; (4) om importen får fler luckor per lemma (prioritera korta meningar där lemmat är det enda ovanliga ordet).
