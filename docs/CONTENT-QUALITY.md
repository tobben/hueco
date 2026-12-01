# Innehållskvalitet (E16)

Övningarna är det enda eleven får ut av Hueco, så de granskades som en spansklärare skulle göra det: är meningen naturlig, är luckan ett ord värt att öva, finns det
fler rätta svar än det som är registrerat, är distraktorerna fel på rätt sätt? Det här dokumentet beskriver mätmetoden, vad den hittade, vad importen nu gör åt det
deterministiskt, och vad som fortfarande kräver en människa.

**Läs det här först.** Granskaren är en språkmodell (Claude), inte en språklärare, och samma granskare gjorde både "före" och "efter". Siffrorna visar var felen finns och
hur reglerna flyttar dem, men de ersätter inte en riktig språkgranskning (se [Kräver människa](#kräver-människa)). De automatiska kontrollerna (`audit scan`) är däremot
objektiva och upprepbara.

## Metod

**Stickprov.** `Cloze.Importer audit sample` drar ett upprepbart stickprov ur `clozes.jsonl`: SHA-256 över (frö, mening, samling) ger ordningen, så samma data och frö ger
samma stickprov, ett större stickprov med samma frö innehåller det mindre, och en mening som finns kvar efter en ändrad import hamnar i stickprovet igen. Första stickprovet
(frö `q3-2026`): 75 luckor per frekvenssamling (top-1000, 2000, 5000, 20000 = 300) och 20 per grammatikspår (10 spår = 200), 500 luckor ur den riktiga importen (133 861
Tatoeba-par, spaCy `es_core_news_md`). Varje lucka bedöms på meningen, luckan, översättningen och alla tre distraktorerna. Flervalsfrågor: alla 500 (300 + 200) har tre distraktorer
som bedömts.

**Standard.** Översättningen visas som standard (`showTranslation`), så den räknas som en del av frågan. En distraktor är därför *också rätt* bara om meningen med den är
korrekt spanska **och** stämmer med den engelska översättningen (en närvarande tid som motsäger "she spoke" räknas inte). Att `hablaba` passar i "Ella ___ en inglés solamente por
presumir" när översättningen är "She spoke English to me just to show off" räknas däremot: pretéritum och imperfekt är samma engelska.

**Koder** (en lucka kan ha flera; `ok` = ingen anmärkning), definierade i `ContentAudit.Codes`:

| Kod | Betyder |
|---|---|
| PROPN, NUM, INTJ, FUNC | luckan är ett egennamn, en siffra/ett räkneord, en interjektion/hälsning, ett funktionsord utan eget värde |
| PHRASE | luckan är en del av ett stelnat uttryck som kräver resten ("a toda ___") |
| MULTI | fler än ett rimligt rätt svar utan registrerat alternativ (synonym, regional variant, tilltalsform) |
| UNNAT, CTX, TRANS | onaturlig/dialektal/trasig spanska, kräver sammanhang, översättningen fel eller för fri |
| OFFEND, LEN, CHAR, DUP | olämpligt, för kort/lång, avvikande tecken, dubblett |
| D_ALSO, D_POS, D_EASY | en distraktor är också rätt, har fel ordklass/böjning, är uppenbart fel |
| TAG | grammatiktaggen stämmer inte med luckan |

**Verktyg** (inget engångsskript; körs med `Cloze.Importer audit`, tester i `tests/Cloze.Tests/Importer/ContentRulesTests.cs`):

```bash
dotnet run --project src/Cloze.Importer -c Release -- audit sample  --work work --out stickprov.tsv           # dra stickprovet, en rad per lucka att bedöma
dotnet run --project src/Cloze.Importer -c Release -- audit report  --work work --verdicts docs/content-quality/verdicts-q3-2026.tsv   # felandel per kategori
dotnet run --project src/Cloze.Importer -c Release -- audit compare --work work --verdicts ... --after nytt/clozes.jsonl           # vad hände med de bedömda luckorna
dotnet run --project src/Cloze.Importer -c Release -- audit scan    --work work                                 # de automatiska reglerna över hela urvalet
./scripts/content-audit.sh work                                                                                 # före (--legacy) och efter, båda med scan
```

`--legacy` på `cloze` och `grammar` ger byte för byte samma utdata som före E16 (kontrollerat mot main: `cmp` identiskt för alla 17 724 luckor), så före/efter jämför
samma korpus. Bedömningsfilerna ligger i `docs/content-quality/`.

## Före: vad stickprovet (500) visade

Andel luckor med minst ett fel (95 % Wilson-intervall står i rapporten från `audit report`):

| Samling | Före | | Spår | Före |
|---|---|---|---|---|
| top-1000 | 28,0 % (21/75) | | gram-imperativ | 80 % (16/20) |
| top-2000 | 20,0 % (15/75) | | gram-preteritum | 65 % (13/20) |
| top-5000 | 42,7 % (32/75) | | gram-imperfekt | 65 % (13/20) |
| top-20000 | 28,0 % (21/75) | | gram-konditionalis | 55 % (11/20) |
| **Frekvens totalt** | **29,7 % (89/300)** | | gram-futurum | 40 % (8/20) |
| | | | gram-por-para | 30 % (6/20) |
| | | | gram-ser-estar, gram-participio | 15 % (3/20 vardera) |
| | | | gram-gerundio, gram-presens-konjunktiv | 10 % (2/20 vardera) |
| | | | **Grammatik totalt** | **38,5 % (77/200)** |

Per kategori över alla 500 (andel av alla bedömda luckor):

| Kod | Antal | Andel | Exempel ur datat |
|---|---|---|---|
| MULTI | 60 | 12,0 % | "Él interpretó un ___ menor en la obra" (*rol*; *papel* är lika vanligt), "Por favor, ___ la página noventa y cuatro" (*lea*; *lee*/*lean* är lika rätt, översättningen "Please read" skiljer inte tú/usted/ustedes), "A mi teléfono se le ___ la batería" (*agotó*; *acabó*) |
| D_ALSO | 58 | 11,6 % | "Ella me ___ en inglés solamente por presumir" (*habló*; distraktorn *hablaba* är lika rätt), "El avión ___ en dirección a Hong Kong" (*volaba*; *voló*), "Papá dijo que no ___" (*comería*; *comía*, *comerá*), "Él ___ muy ocupado el mes que viene" (*estará*; *está*), "Él se quitó el ___ porque hacía calor" (*abrigo*; *saco*) |
| D_POS | 21 | 4,2 % | "Yo no había vuelto aquí desde el ___" (*incidente*; *llover* är ett verb), "Por favor ___ por hacer una pregunta tan personal" (*perdóneme*; distraktorerna *transformar, pisar, apretar* är infinitiver), "¡Tom tiene tanta suerte de ___, María!" (*tenerte*; distraktorerna *conjunto, maquillaje, elefante* är substantiv) |
| PHRASE | 17 | 3,4 % | "Mañana me vengaré de él a toda ___" (*costa*), "Siento de ___ haber vuelto tan tarde" (*veras*), "Dimos vueltas sin ___" (*rumbo*), "Ella lo sabía a través de su ___ sentido" (*sexto*) |
| D_EASY | 8 | 1,6 % | "Nos ___ de nuevo en tres horas" (*reunimos*; *quité, reconocí* är fel person), "Gracias por ___ de mí" (*preocuparte*; tre substantiv) |
| TRANS | 9 | 1,8 % | "Apenas logramos un ___ ... " ("teeny bit of progress"), "Quien ama a María ___ a María" ("would love") |
| OFFEND | 5 | 1,0 % | "Alguien se tiró un ___ en el ascensor" (*pedo*), "¿Tendrías ___ conmigo por un millón de dólares?" (*sexo*), "Puta que me fastidias" |
| FUNC | 3 | 0,6 % | "___ no sé como se ve Tom" (*Aun*), "No le dije a Tom ___ deberíamos ir" (*porqué*, dessutom felstavat i korpusen) |
| UNNAT | 4 | 0,8 % | voseo ("¿Por qué no se lo ___ a Tom?" *decís*), chilenska "me dio lata", "Kaoru se *fué* a América" (stavfel som svar; `audit scan` hittar ett) |
| INTJ, NUM, CHAR, CTX | 1–2 st | ≤ 0,4 % | "*Perdone*, no sé su nombre" (samtalsmarkör), "Esta es la ___ número 66.666 en español" (siffra och meta), *unico* utan accent som distraktor |
| PROPN, LEN, DUP | 0 | 0 % | egennamn och siffror i luckan fångas redan av spaCy-filtret; längderna ligger mellan 4 och 18 ord |
| TAG | 0 | 0 % (0/200) | grammatiktaggarna stämde i alla 200 (ADR 0011 mätte 38–40 av 40 per spår) |

**Tre huvudfynd.**

1. **Tempusspåren var inte rena val.** I pretéritum-spåret hade 13 av 20 en distraktor som också är rätt (imperfektformen), i imperfekt 13 av 20 (pretéritumformen), i konditionalis
   10 av 20 (presens, futurum eller imperfekt är lika rätt i indirekt tal: "dijo que ___"), i futurum 6 av 20 (presens med tidsangivelse: "mañana te llamo"). Det är spårets *poäng*
   att eleven ska välja tempus, men utan tidsangivelse går det inte att avgöra, och eleven kan bara ha fel.
2. **Imperativ-spåret: 16 av 20 hade ett registrerat svar men flera rätta.** `Mira` / `mire` / `miren` ("Look!") skiljs inte av översättningen, och inget alternativ var registrerat.
3. **I frekvenssamlingarna är problemet inte egennamn eller siffror** (spaCy-filtret och rangfiltret fångar dem; 0 av 500) **utan synonymer och regionala varianter** (coche/auto/carro,
   papel/rol), **stelnade uttryck**, och **distraktorer av fel ordklass** (spaCy taggar `llover`, `dedicas`, `brandy` som substantiv/adjektiv).

## Vad importen gör nu

Allt nedan är på som standard i `cloze` och `grammar`; `--legacy` stänger av det. Allt är deterministiskt (inga LLM-anrop, ingen slump, inget nätverk), har tester, och ändrar inte hur
`load` matchar luckor, så en ny import är fortfarande idempotent och rör aldrig `ReviewLog`.

| Regel | Var | Mot vad |
|---|---|---|
| Blocklista för svordomar, könsord, slurs, våldtäkt, porr (hela ord, spanska och engelska översättningen) och en lista för känsligt innehåll (sex, nakenhet, självmord) som också hålls utanför om inte `--allow-sensitive`. Distraktorer och luckord som är blockerade ord utesluts också. | `ContentRules.Assess`, `ContentFilters` | OFFEND |
| Avvikande tecken: styrtecken, nollbreddstecken, hårt blanksteg, ersättningstecken, andra skriftsystem, emoji, dubbla/kantställda blanksteg, trasig kodning | `ContentRules.HasOddCharacters` | CHAR |
| Luckan får inte vara egennamn (stor bokstav mitt i meningen, ordformen oftast PROPN eller versal mitt i meningen i korpusen), interjektion/hälsning/samtalsmarkör ("Perdone,"), funktionsadverb (aquí/ahí/ya/más/encima …), känt stavfel (*fué*, *vió*), ordform med fel ordklass enligt korpusen eller ordboken, ett verb som spaCy och ändelsekontrollen inte är överens om, eller en del av ett stelnat uttryck (lista om 94 uttryck) | `ContentFilters.GapWordOk` | PROPN, INTJ, FUNC, PHRASE |
| Distraktorer: ordformen ska vara känd (minst två förekomster), sällan egennamn, ha rätt ordklass i **mer än hälften** av förekomsterna, finnas i ordboken (Wiktionary, `raw/es-en.data` om den finns) med rätt ordklass, och för verb vara en form som ändelsekontrollen godkänner. Reservdistraktorer väljs med samma `VerbForm|Mood|Tense` (och klitik eller inte), aldrig vilket verb som helst. | `BuildPools`, `PickDistractors`, `ContentFilters.DistractorTokenOk` | D_POS, D_EASY |
| Distraktorn får inte tillhöra samma slutna mängd som svaret (ordningstal, räkneord, färger, veckodagar, månader, språk, släkt) eller vara synonym | `ContentRules.SameClosedSet/AreSynonyms` | D_ALSO |
| Synonymer och regionala varianter med samma form blir **registrerade alternativ** (coche → auto, automóvil, carro; empezar → comenzar; obvio → evidente, bonitas → lindas; nunca → jamás; zumo/jugo; 33 grupper, bara oböjda former och regelbunden plural/genus) och -ra/-se i imperfekt konjunktiv (*ahogase* ↔ *ahogara*; inte quisiera/pudiera/debiera) | `ContentRules.SynonymForms/RaSeVariant`, `ClozeStep.WithContentAlternatives` | MULTI |
| Imperativ utan tilltalsform i meningen (tú/te/tu/usted/ustedes/os) får tú-, usted- och ustedes-formen som alternativ (Mira → mire, miren; no suba → subas, suban), och dessa formas aldrig som distraktorer. Oregelbundna verb, klitiska former och stavningsväxlande verb (lanzar/lance) får inget. | `ContentRules.ImperativeAlternatives` | MULTI |
| Tempusspåren: pretéritum utan tidsangivelse får inte imperfekt som distraktor och tvärtom (ayer, de repente, hace dos años / siempre, mientras, todos los días …), futurum får inte presens när det finns en framtida tidsangivelse, konditionalis får inte presens/futurum/imperfekt utan en villkorssats med "si" | `GrammarStep.ExcludedKinds` | D_ALSO |
| Urvalet: ordet väljs bland meningarna med lägst **kvalitetspoäng** (avstånd från åtta ord + 2 per egennamn + 3 för siffror + 3 om översättningen inte följer längden + 2 för många utropstecken) i stället för bara längd; meningar med nästan samma ord som en redan vald (minst 80 % av den kortares innehållsord) tas bort per samling | `ContentRules.QualityPenalty`, `DuplicateIndex`, `ClozeStep.CurateClean` | DUP, LEN, NUM |
| `filter --no-llm`: svordomar och trasiga tecken är hårda varningar (betyg 0), känsligt innehåll en mjuk (betyg 1) | `HeuristicScorer` | OFFEND |
| `load` skriver ut hur många redan inlästa luckor som inte längre ingår i urvalet och drar tillbaka dem (`RetiredAt`, ADR 0021; tas inte bort) | `LoadStep` (`StaleClozes`), `RetireStep` | – |

Tre saker som **inte** är alternativ, med flit: ser/estar-par (*es*/*está* betyder olika), tempus (*habló*/*hablaba*), och pronomen som él/ella (inte luckord i frekvenssamlingarna).
Alternativen är medvetet konservativa: ett alternativ som är fel godkänns som rätt svar, så listorna är korta.

## Efter

**Automatiska kontroller över hela urvalet** (de visar att reglerna gör det de ska, inte att de hittar allt: en regel som tar bort luckor med en viss egenskap ger 0 träffar på just den egenskapen, så det oberoende beviset är stickprovet längre ned; `audit scan`, 17 724 luckor före, 17 126 efter; samma korpus, före = `--legacy`):

| Kontroll | Före | Efter |
|---|---|---|
| Olämplig mening (svordom, sex, självmord) | 125 | 0 |
| Luckord: interjektion/hälsning | 15 | 0 |
| Luckord: funktionsadverb | 87 | 0 |
| Luckord: stavfel / stor bokstav mitt i meningen | 1 / 2 | 0 / 0 |
| Luckord i stelnat uttryck | 70 | 0 |
| Siffror i meningen | 214 | 53 (kvar i grammatikspåren: urvalet föredrar rena meningar men tar siffror när spåret annars blir för litet) |
| Översättningen följer inte meningen (kvot < 0,5 eller > 2) | 29 | 3 |
| Distraktor: olämpligt ord | 157 | 0 |
| Distraktor: samma slutna mängd / synonym till svaret | 23 / 6 | 0 / 0 |
| Pretéritum/imperfekt: motsatt tempus som distraktor utan tidsangivelse | 1 195 | 14 |
| Imperativ utan tilltalsform och utan alternativ | 340 | 107 (oregelbundna, klitiska och stavningsväxlande former) |
| Nästan-dubbletter inom samlingen | 487 | 0 |
| Luckor med registrerade alternativ | 140 | 452 |

(Före-kolumnen mättes på main:s nuvarande utdata; det första stickprovet drogs ur en äldre körning av samma kedja i arbetskatalogen, där 430 av de 500 bedömda luckorna är
oförändrade mot main och 70 skiljer i distraktorerna.)

**Storlek.** Frekvenssamlingarna är fortfarande 10 000 luckor (top-1000 1735 → 1519, top-2000 1660 → 1516, top-5000 4071 → 3686, top-20000 2534 → 3279: de strängare reglerna
tar bort meningar och urvalet fyller på längre ned i frekvensen). Grammatikspåren: pretéritum 1244 → 1138, imperfekt 747 → 670, konditionalis 559 → 441, futurum 688 → 658,
imperativ 372 → 331, ser/estar 552 → 523, por/para 1000 → 942, participio 1006 → 951, gerundio 934 → 894, presens-konjunktiv 622 → 578. Alla spår utom imperativ
ligger över 400 (konditionalis närmast med 441); imperativ har 331 av 371 kandidater och var redan det minsta spåret (underlaget räcker inte till 400).

**Nytt stickprov efter ändringarna** (frö `q3-after`, 40 per frekvenssamling och 12 per spår = 280 luckor, bedömt med samma standard av samma granskare):

| Samling | Före | Efter | | Spår | Före | Efter |
|---|---|---|---|---|---|---|
| top-1000 | 28,0 % | 10,0 % (4/40) | | gram-imperativ | 80 % | 16,7 % (2/12) |
| top-2000 | 20,0 % | 15,0 % (6/40) | | gram-preteritum | 65 % | 0 % (0/12) |
| top-5000 | 42,7 % | 2,5 % (1/40) | | gram-imperfekt | 65 % | 0 % (0/12) |
| top-20000 | 28,0 % | 2,5 % (1/40) | | gram-konditionalis | 55 % | 0 % (0/12) |
| **Frekvens totalt** | **29,7 %** | **7,5 % (12/160)** | | gram-futurum | 40 % | 25 % (3/12) |
| | | | | gram-por-para | 30 % | 8,3 % (1/12) |
| | | | | **Grammatik totalt** | **38,5 %** | **5,8 % (7/120)** |

Per kategori efter (alla 280): MULTI 3,9 % (11; före 12,0 %), D_ALSO 1,8 % (5; före 11,6 %), PHRASE 1,1 % (3; före 3,4 %), alla andra 0 av 280 (D_POS och D_EASY från 4,2 % och 1,6 %).

**Hur mycket ska man lita på det?** Stickprovet efter är litet (intervallen är breda: 7,5 % har ungefär 4–12 % som 95 %-intervall, grammatik 5,8 % ungefär 3–11 %), granskaren är
densamma och visste vilka regler som införts, och en kategori som TRANS (1,8 % före, 0 efter) är en bedömning som drev: jag var mindre kritisk den andra gången. Under bedömningen märktes
också att jag blev strängare mot synonymer (MULTI) längre in i första stickprovet (top-5000 fick 16 MULTI mot 6–10 i de andra frekvenssamlingarna, efter att jag gått tillbaka och bedömt om
de andra på samma sätt); efterstickprovet använder den strängare gränsen, så den redovisade förbättringen för MULTI är snarare en undre än en övre gräns. De objektiva siffrorna är scan-tabellen; felandelarna ska läsas som "ungefär en tredjedel före, under en tiondel efter",
inte som exakta tal.

## Det som inte går att göra deterministiskt

**Kräver människa** (språklärare, förläggare eller produktägare):

1. **Är tempusspåret rätt övning?** I pretéritum/imperfekt tar reglerna nu bort den andra tempusformen som distraktor när meningen saknar tidsangivelse, så eleven tränar
   kontrasten mot presens/futurum/konditionalis i de flesta kort och pretéritum mot imperfekt bara där meningen avgör det (ca 10 % av kandidaterna). Förslag: förläggaren avgör om ett
   eget spår "Pretéritum eller imperfekt" med enbart handplockade meningar (ca 300) ska finnas, eftersom det är det som en svensk elev faktiskt sliter med. Konditionalis har 441 luckor; utan "si" i meningen får den bara pretéritum och konjunktiv som distraktorer
   (indirekt tal: "dijo que ___"), så fler bra luckor kräver handplockade meningar.
2. **Synonymer och regionala varianter.** Listan över alternativ har 33 grupper; fler finns (bello/hermoso/bonito, difícil/complicado, aguantar/soportar, apuntar/anotar, mantequilla/manteca,
   centavo/céntimo, profesor/maestro). De är bara rätt i vissa sammanhang och ska ses som en ordlista som en lärare granskar rad för rad. Förslag: exportera de 40 vanligaste svaren
   i `MULTI`-luckor (`audit report` listar dem) och låt läraren fylla i `SynonymGroups` med sammanhangskrav.
3. **Dialekt.** Tatoeba blandar Spanien, Mexiko, Argentina (voseo: *decís*, *querés*, *sos*), Chile (*me dio lata*) och Karibien. `coger` är vardagligt i Spanien men vulgärt i Latinamerika
   (förekommer som gerundio-lucka: "siempre me estás *cogiendo* golosinas"). Förslag: ett beslut om kursens variant (Spanien eller Latinamerika), därefter en dialektmärkning av meningar
   (`Sentence.Variety`) och ett filter per kurs. Reglerna idag släpper igenom dem.
4. **Känsligt innehåll.** `--allow-sensitive` är av, så 187 meningar om sex, nakenhet och självmord hålls utanför. Är det för strängt (läkare och sjuksköterskor behöver ord som *sexo*) eller för löst
   (våld, krig, död och religion släpps igenom: "viajó hasta España solo para *matar* fascistas", "Alabado sea el dios del sol")? Det är ett produktbeslut, inte ett språkbeslut.
5. **Stelnade uttryck.** Listan i `ContentRules.FixedPhrases` (94 uttryck) täcker de vanligaste; "ahora mismo", "a toda costa" ligger kvar i datat som hela meningar men inte som luckor. Ett
   kollokationsmått (PMI) över Tatoebas 134 000 meningar prövades och gav för många falsklarm (4 av 17 träffar mot 19 falska av 283): korpusen är för liten. Förslag: en lista över
   idiom från en ordbok med personlig granskning.
6. **Meningar som är fel, flåsiga eller kräver sammanhang.** Det som återstår i stickprovet efter är vad en maskin inte hittar: översättningar som är för fria, fraser som bara är rätt i en
   bok eller ett citat ("El precio del pecado es la muerte", "El hombre es una caña pensante") och meningar där ordvalet är idiomatiskt men inte det man vill lära ut. Förslag: den riktiga
   LLM-granskningen (E7-02, `filter` utan `--no-llm`) som körs på urvalet efter de här reglerna (billigare, eftersom svordomar, trasiga tecken och nästan-dubbletter redan är borta), följd av en lärares
   stickprov på 100 luckor per samling.
7. **Dra tillbaka luckor som redan är inlästa.** Löst i ADR 0021: `Cloze.RetiredAt` (migreringen `ClozeRetired`) sätts av `load` för luckor som lämnat urvalet eller bryter mot blocklistan och nollställs om luckan kommer med igen. Indragna luckor
   serveras aldrig som nya, men kort, `ReviewLog`, statistik och export rörs inte. `retire --blocklist [--dry-run]` gör det mot en befintlig databas utan ny import (docs/DRIFT.md, avsnitt 2b); en körning som drar tillbaka mer än 30 % av kursens luckor kräver `--force-retire`.
8. **Distraktorernas svårighet.** Kvalitet är inte bara "fel": en distraktor kan vara så avlägsen att luckan blir en gissningslek ("Tom ___ en el festival" med tre substantiv). I participio och
   gerundio är infinitiv, participium och finit form de enda möjliga distraktorerna och eleven kan välja på formen utan att förstå tempus. Förslag: testa med elever (träffsäkerhet per
   lucka finns i `ReviewLog`) och lyft de luckor där 100 % svarar rätt första gången.
9. **Rest från tempusfilter.** Futurum har kvar 25 % (3/12): presens är ett lika naturligt svar när meningen har en framtida eller generell tidsangivelse som inte finns i listan
   (*hoy se discuten*, *con el paso del tiempo*, *con respecto al mes anterior*). Listan är lätt att utöka, men en lärare bör bestämma vilka tidsuttryck som räknas.

## Underhåll

- Reglerna ligger i `src/Cloze.Importer/Steps/ContentRules.cs` (listor och rena funktioner) och `ContentFilters.cs` (det som behöver korpusen eller ordboken). Varje lista har ett test.
- En ny bedömning: `audit sample` med ett nytt frö, bedöm raderna, spara som `docs/content-quality/verdicts-<frö>.tsv` (format: `mening|samling<TAB>koder`), kör `audit report`.
- `filter --no-llm` använder nu blocklistan; med LLM-filtret (`ANTHROPIC_API_KEY`) bedöms meningarna efter de här reglerna, som tar bort det en LLM inte behöver slösas på.
