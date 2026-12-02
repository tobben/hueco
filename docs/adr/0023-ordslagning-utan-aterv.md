# ADR 0023: Ordslagning utan återvändsgränd (fallback-kedja)

Status: beslutad (D7). Bygger på ADR 0012. Berör `Cloze.Core/Lexicon` (`SpanishText`, `WordRules`, `VerbForms`, `LookupResolver`), `Cloze.Data/EfLexicon`, `LookupService`, `GET /lookup`,
rapportorsaken `unknown-word`, klientens `WordSheet`, `lib/lookup.ts` (`sheetView`), `lib/words.ts`, importerns `lookup-coverage` och `scripts/lookup-coverage.sh`.

## Sammanhang

Produktägaren slog upp "dijo" och "peros" och fick "Det här ordet finns inte i ordboken." Orsaken var att live saknade ordbokdata, men även med full ordbok finns luckor: böjda former som ordboken
inte har pekare för, enklitiska pronomen (`dímelo`, `dárselo`), `-mente`-adverb, diminutiv, sammandragningar (`del`), egennamn, siffror, ovanliga former, en versal där ordboken har gemener och
accenter som saknas. Ett uppslag som tar slut i "finns inte" är en återvändsgränd för ord som appen själv visar i sina meningar.

## Mätning (före beslutet)

`scripts/lookup-coverage.sh` (importerns `lookup-coverage`) delar alla meningar som är inlästa i databasen i ord som klienten (`chunkSentence`, versal bara mitt i meningen) och kör
`LookupResolver` direkt i minnet (ingen HTTP, så gränsen på 60/min spelar ingen roll). Innehållspaket v1 (15 032 meningar, 37 764 ordboksrader, 19 959 kända former):

| | ordförekomster | unika former |
|---|---|---|
| Före (bara exakt form och pekare) | 113 039 av 118 331 (**95,53 %**) | 13 440 av 16 003 (83,98 %) |
| Efter (hela kedjan) | 117 918 av 118 331 (**99,65 %**) | 15 625 av 16 003 (**97,64 %**) |

Före: 2 563 olösta former, störst orsaker: egennamn (`Tom`, `Mary`: 2 386 förekomster), böjda verbformer som ordboken saknar pekare för (`crees`, `estabas`, `terminaremos`, `dijiste`),
enklitiska former, particip, plural. Efter, per regel (förekomster): exakt form 111 815, namn 1 816, sammandragning 1 224, verbform 1 334, enklitiskt 554, plural 399, accent 290, particip 258,
femininum 121 (+49 plural+femininum), gerundium 19, förlängd stavning 16, diminutiv 13, `-mente` 9, superlativ 1. De 413 förekomsterna (0,35 %) som återstår är ord som varken ordboken eller en regel
känner (`lingotes`, `esfingomanómetro`, `bizcochuelos`), ett fåtal ovanliga böjningar och utländska namn först i en mening; de får ett vänligt svar med förslag (nedan).

## Beslut

### Kedjan (deterministisk, i den här ordningen; första träff vinner)

Allt utom databasläsningen är rena funktioner i `Cloze.Core.Lexicon` (samma ord ger alltid samma kandidater i samma ordning). `WordRules.Generate` ger kandidater; `LookupResolver` slår upp dem i en
omgång (`WHERE Form = ANY(...)`) och godtar den första som har en ordbokspost **av rätt slag** (`Need`: ett verb för verbregler, inte bara verb för pluralis, femininum, diminutiv och `-mente`,
så `comes` aldrig blir "plural av come").

1. **Normalisera:** NFC, gemener, utan skiljetecken i kanterna (¿ ¡ « » " , . …). Bara skiljetecken ger "Det där ser inte ut som ett ord" (200, inte fel).
2. **Exakt form** (och dess pekare till grundformen, som förut). Ett ord med stor bokstav mitt i meningen som ändå har en post får en anmärkning ("kan vara ett namn").
3. **Sammandragning:** `del` = `de` + `el`, `al` = `a` + `el` visar båda delarna (`parts`), också när ordboken har en egen post.
4. **Tal:** siffror, tal med skiljetecken (1.000, 3,5), datum, klockslag, procent, belopp, ordningstal (1º) och `1980s`/`mp3` blir `kind: "number"` med en förklaring. Aldrig före exakt form (`lemma3` i testdata är ett ord).
5. **Egennamn:** en stor bokstav mitt i meningen (klienten skickar versalen med, och `start=true` för ordet som börjar meningen) som ordboken inte har en post för är `kind: "name"`, inget fel.
   Ord med bara versaler (`EEUU`) är förkortning eller namn. Först i meningen säger versalen ingenting: där provas reglerna först, och en känd form i korpusen (minst två meningar) utan post och utan regel
   (`Tom`) blir "troligen ett namn". Namn och tal kan inte sparas i Mina ord.
6. **Regler** (`WordRules`), i ordning:
   1. **accent:** ordet med och utan accent (`dijo`/`dijó`, `nacion`/`nación`; ordet utan accent plus en akut på varje vokal, sista först). `ñ` rörs aldrig.
   2. **förlängd stavning:** `holaaa` -> `hola`, `noooo` -> `no`.
   3. **-mente:** `rápidamente` -> `rápida` -> `rápido` (adjektivet, med accentvarianter), `felizmente`, `fácilmente`.
   4. **pluralis och femininum:** `-s`, `-es` (`ciudades`), `-ces` -> `-z` (`luces`), accent tillagd eller borttagen (`naciones` -> `nación`, `jóvenes` -> `joven`), `-a` -> `-o` eller bortfallen (`niñas`, `española`), `-esa`, `-isa`.
   5. **enklitiska pronomen:** upp till tre av `se, te/os, me/nos, lo/la/los/las/le/les` skalas från höger i giltig ordning, accenten som pronomenen gav tas bort (`dímelo` -> `di` + `me` + `lo`,
      `dárselo` -> `dar` + `se` + `lo`, `hablándole` -> `hablando` + `le`, `dile`, `dámelas`); `vámonos` återfår `-s`, `sentaos` `-d`. Stammen måste vara ett verb (en form med pekare eller en böjd
      verbform, via `VerbForms`).
   6. **diminutiv och superlativ:** `-ito/-ita/-cito/-ecito/-illo/-ico` + plural och `-ísimo` -> grundordet med ändelsen `o/a/e/` ingenting och växlingarna `qu`->`c`, `gu`->`g`, `c`->`z`
      (`casitas`, `perrito`, `cochecito`, `florecita`, `poquito`, `amiguito`, `lucecita`, `buenísimo`, `facilísimo`), även av pluralformer.
   7. **particip och gerundium:** `-ado/-ido/-ído/-ando/-iendo/-yendo` -> infinitiv (`hablado`, `leído`, `leyendo`), oregelbundna particip (`vuelto`, `puesto`, `hecho`, `escrito`).
   8. **böjd verbform** (`VerbForms`, omvänd konjugation): regelbundna ändelser för -ar/-er/-ir i alla tempus inklusive vos (`querés`), futurum och konditionalis (infinitiv + ändelse:
      `terminaremos`, `deberíamos`), stamväxlingar (`ie`, `ue`, `i`, `u`), stavningsväxlingar (`qu`, `gu`, `c`/`z`, `zc`, `j`/`g`, `y`, `ü`) och oregelbundna stammar (`tendr-`, `dij-`, `tuv-`, `fu-`).
      Kandidaterna är gissningar: en infinitiv godtas bara om ordboken har den som verb.
7. **Okänt ord:** `200` med `found: false`, `hint` ("Prova grundformen ”pero”." eller "Kontrollera stavningen …") och `suggestions`: grundformen (första regelkandidaten som är en känd form) plus de tre
   närmaste kända orden enligt Damerau-Levenshtein (avstånd ≤ 1 för ord på högst 4 tecken, ≤ 2 till 8, annars ≤ 3, mätt utan accenter, kända former ur `KnownForms` med längd ± avståndet).

`form_lemmas.json` och spaCy-lemmat ligger redan i ordboken som pekare (ADR 0012), så kedjans "KnownForms/form_lemmas"-steg är dels pekarna i steg 2, dels `KnownForms` som underlag för förslagen.

### Kontrakt (additivt)

`GET /lookup?word=&start=` (`start` är ny och valfri). Äldre fält är oförändrade. Nya fält i `LookupDto`: `found` (bool), `kind` (`entry`, `contraction`, `number`, `name`, `unknown`), `rule`
(regelns namn, `null` = ordets egen form), `note` (förklaring på svenska), `parts` (`LookupPartDto`: form, roll, grundform, ordklass, översättningar), `hint`, `suggestions`.
**Ändrat beteende:** ett okänt ord är `200` med `found: false` (äldre fält tomma) i stället för `404 unknown_word`; `400 invalid_word` (tomt eller över 64 tecken), `401`, `404` för okänd kurs och `429` (60 per
minut och användare, okända ord räknas) är oförändrade. Mina ord sparar bara riktiga ordboksord (`PUT /me/words/{word}` är fortfarande `404 unknown_word` för tal, namn och okända ord).

`POST /cards/{id}/report` har en ny orsak, `unknown-word` (`comment` = ordet), som till skillnad från de andra inte döljer meningen.

### Klient

`WordSheet` visar aldrig bara "finns inte": **"Hittar inte ”X”."**, serverns tips, **"Menade du:"** med förslagen som knappar (≥ 44 px; ett tryck slår upp förslaget i samma ark),
**"Rapportera ordet"** när uppslaget hör till en mening (skickar `unknown-word`; i Mina ord, som saknar mening, finns bara länken) och "Visa på Wiktionary" (ny flik, `rel="noopener noreferrer"`) alltid.
Tal och namn visas som "Tal" och "Namn" med en förklaring; sammansatta ord (`dímelo`, `del`) visar sina delar med översättningar. Vyn är en ren funktion (`sheetView`) som vitest provar.
`SentenceWords` räknar ut vilka ord som börjar en mening (`sentenceStarts`) och skickar `start`.

## Konsekvenser

* En äldre klient mot den nya servern får 200 i stället för 404 för okända ord; den visar då ett tomt uppslag. Klient och server levereras ihop (den installerade appen uppdaterar sig själv, ADR 0022).
  En ny klient mot en äldre server hanterar 404 `unknown_word` som förut (standardtips utan förslag).
* Regler kan ge ett fel ord (en okänd form som råkar likna en annan). Det hålls nere av att kandidaten måste finnas som ordboksord av rätt slag, och av att tolkningen alltid visas med sin relation
  ("plural av pero", "dímelo = di + me + lo"), så användaren ser hur ordet tolkats. `Tomás` mitt i en mening är ett namn (steg 5), inte en accentvariant av `tomas`.
* Förslag kostar en läsning av `KnownForms` (längd ± 3, ca 5 000 rader) per okänt ord; det går under uppslagsgränsen och kräver ingen cache.
* Tillägg av en regel är en ren funktion plus ett test (`LookupRulesTests`); före/efter mäts om med `scripts/lookup-coverage.sh <anslutning>` (kräver ett inläst innehållspaket).

## Valda bort

* **En stor tabell med alla böjningar i databasen:** hade krävt en ny import och fler rader; reglerna är små, deterministiska och går att granska.
* **Fuzzy-sökning före reglerna:** ger fel ord ("peros" -> "perros" i stället för "plural av pero"). Förslag används bara när allt annat misslyckats.
* **Gissa namn utan versal:** en gemen okänd form kan lika gärna vara en ovanlig böjning; den får förslag, inte en etikett.
