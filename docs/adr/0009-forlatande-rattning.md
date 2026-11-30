# ADR 0009: Förlåtande rättning

Status: beslutad (E15). Berör `Cloze.Core.Grading`, importkedjan (`cloze`, `load`), `ReviewService`, `SessionService` och klientens `grading.ts`.

## Sammanhang

Rättningen var enkel: exakt träff, saknad accent (`accent`, Hard), ett fel på Levenshtein-avstånd 1 för ord på minst 4 tecken (`almost`, Hard), annars fel.
Tre problem:

1. Ett tryckfel på ett mobiltangentbord (`hbalar`) är två Levenshtein-steg och blev `wrong` → Again → en lapse för något man kunde.
   Samtidigt blev `pero` för `perro` ett `almost` (Hard), fast `pero` är ett annat riktigt ord (och just det man behöver lära sig skilja).
2. Saknad accent gav Hard även när man kunde ordet, vilket gör betyget missvisande för alla som skriver på tangentbord utan spanska tecken.
3. Ett annat ord som passar i luckan (`tengo`/`necesito`) var `wrong`.

Produktägarens riktning: förlåtande *på rätt sätt*: rimligt mot stavfel, tangentbord och andra ord som passar, utan att godkänna fel som en nybörjare behöver lära sig.

## Beslut

**Stavfel (`almost`, Hard).** Damerau-Levenshtein (optimal string alignment: infogning, borttagning, ersättning och ombytta grannbokstäver kostar ett fel var).
Tolerans efter målordets längd (utan accenter): ≤ 3 bokstäver 0 fel, 4–7 bokstäver 1, ≥ 8 bokstäver 2. Betyget är aldrig Again: ett tryckfel är ingen lapse.

**Ett annat riktigt ord är inte ett stavfel.** Är det som skrevs i sig ett känt spanskt ord är verdict `wrong`. Ordlistan injiceras i `Cloze.Core` via `IWordList` (kärnan förblir ren och
enhetstestbar; testerna ger en handskriven lista). Servern implementerar den med tabellen **`KnownForms`**, som importen bygger (`KnownFormsStep`) av
(a) alla former som förekommer i minst två meningar i korpusen och (b) de 50 000 vanligaste orden i frekvenslistan: 51 582 former för de 133 861 meningarna.
Valet av *formerna i databasen från importen* i stället för bara `Words`-tabellen: den har bara de ord som någon gång blivit lucka (innehållsord), alltså inte `pero`, `casa` i alla former eller
funktionsord, och det är just dem man förväxlar. Frekvenslistan ensam saknar böjningarna som korpusen har. Kombinationen täcker båda.
Tom lista (en databas som inte importerats) ger bara `almost` för nära svar, som före: den säkra riktningen.

*Mätt* (uppmätt på de 10 000 verkliga luckorna, ordlistan ovan, modell: alla tänkbara tryckfel av typen utelämnad, dubblerad eller ombytt bokstav i svaret):
**3,15 % av dessa tryckfel är i själva verket ett annat känt ord** (6 577 av 208 511; 0,94 % om alla enkla redigeringar räknas). Det är en låg andel per tryckfel men
den är koncentrerad: **8 595 av 9 856 luckor (87 %)** har minst ett känt ord på redigeringsavstånd 1 (oftast singular/plural och böjningsvarianter), alltså är fallet vanligt nog att
spela roll. Mediantalet sådana ord per lucka är 3 (95:e percentilen 16, max 53). Siffran är modellbaserad (alla redigeringar lika sannolika) och beror på ordlistans storlek:
med en mindre lista (korpus ≥ 2 plus 30 000 ord) blir den 2,6 %, med korpus ≥ 1 plus 50 000 ord 3,3 %. En mätning på riktiga användarsvar kräver loggade svar och görs i E14-12.

Klienten har ingen ordlista (51 000 ord är för mycket att skicka), så kortet bär **`confusable`**: de kända orden inom stavfelsmarginalen från svaret (`pero`, `perra`, `perros` för `perro`). Det räcker för att klienten ska
avgöra `almost` mot `wrong` exakt som servern, även offline. Servern avgör ändå, och dess verdict ersätter klientens.

**Accenter.** Inställningen `accents` (`forgiving` standard, `strict`), sparad på servern i `AppSettings` och buren med varje runda.
*Förlåtande*: rätt förutom accent = `accent`, räknas som rätt (Good, aldrig Easy, full poäng) och feedbacken säger hur ordet skrivs. *Strikt*: som före E15, bevarat exakt (`accent`, Hard).
**Betydelsepar** förlåts aldrig, i båda lägena: esta/está, si/sí, el/él, tu/tú, mas/más, solo/sólo, se/sé, de/dé, te/té, mi/mí, aun/aún; `accent`, Hard och "Accenten ändrar betydelsen".
Listan är medvetet kort (`AccentPairs`), kommenterad och testad. *Solo*/*sólo* ingår enligt produktbeslutet fast RAE sedan 2010 avråder från tilden; avvikelsen är kostnadsfri (Hard i stället för Good i ett undantagsfall).
Frågeord (qué/que, cómo/como) ingår inte. Befintliga användare får standarden (förlåtande) via migreringens default: det är en ändring av deras betyg, men i riktning mot rättvisare.
`PUT /settings` utan `accents` lämnar valet oförändrat så att en äldre klient inte skriver över det.

**Alternativ (`alternative`, Good).** Tabellen **`ClozeAlternatives`** (en rad per lucka och form, med `Source` = `import` eller `admin`), inte en kolumn på `Cloze`: `load` ersätter bara sina egna rader utan att röra
administratörens, ett alternativ kan bära sitt ursprung, och radvis godkännande är en enkel `INSERT`. Servern godtar ett alternativ som `alternative`: Good (aldrig Easy), full poäng, `alternative` i svaret.
Aldrig i Flerval och aldrig i Diktamen (där ett annat ord än det som sades är fel). Alternativen skickas aldrig i `CardDto`, och är aldrig distraktorer för samma lucka (importen håller dem utanför, adminverktyget tar bort ordet bland distraktorerna, `SessionService` filtrerar som sista spärr).

*Belägg ur korpusen: ett avsteg från förslaget.* Förslaget var att vända på trigramkontrollen i `DistractorFilter` (ord med samma ordklass och böjning som förekommer mellan samma föregående och nästa ord). Det **mättes och förkastades**:
79 % av luckorna fick alternativ (63 % hade fem), och vid handgranskning av 40 slumpade luckor var nästan inga betydelsebevarande: trigrammet visar att ordet *passar grammatiskt*, inte att det betyder samma sak.
För `terraza` i "Solo puedes fumar en la ___" gav det *escuela, ciudad, cama, noche, verdad*; för `silencio` ("paz y ___") *mary, negro, francés*. Av de 40 hade (bedömt) 28 luckor minst ett alternativ som var rimligt i isolering, men som
motsvarar den engelska översättningen var det (bedömt) i högst ungefär 4 av 40. Ett felaktigt godkänt svar är värre än ett saknat alternativ (det lär ut fel), så trigramkontrollen räckte inte som belägg. (Med kravet på minst två förekomster: 68 %, samma problem.)

I stället (`AlternativeFinder`): ett ord *c* är alternativ för luckan i mening *S* om korpusen har en **annan mening som är identisk med *S* utom i luckan, där den har *c*, och som har samma engelska översättning**
(jämförd utan skiftläge och skiljetecken), och *c* har samma ordklass och böjning som svaret. Två skribenter har då översatt samma engelska mening med bara det ordet olika: synonymer och regionala varianter
(*zumo/jugo, sos/eres, cerrara/cerrase, mostró/enseñó*). Det är en delmängd av trigrambeläggen, så ett alternativ är aldrig en distraktor som trigramkontrollen släpper igenom. Syskonord av annan böjning (*zumos*) blir varken alternativ eller distraktor.

*Mätt:* **74 av 10 000 luckor (0,74 %) får minst ett alternativ** (76 alternativ; 1 275 av 132 751 möjliga luckor, 0,96 %). Täckningen är alltså låg: det är priset för precisionen. *Bedömt* (av mig, en språkmodell, alltså inte oberoende):
**av 40 slumpade luckor med alternativ bedömde jag 37 som riktiga alternativ** (meningsbevarande i just den meningen); tre var tveksamma (*bat/murciélago*, *terrestre/mundial*, *fenomenal/impactante*). Resten av täckningen ska komma från användarna (nästa punkt) och adminverktyget.
En lösare regel (samma översättning och samma grannord, utan krav på identisk mening) gav 288 luckor men släppte in *cordero/oveja* och *pollos/gallinas*, så den valdes bort.

**"Mitt svar borde ha godkänts".** På feedbackkortet efter ett `wrong`/`almost` med ett enda ord i Skriv och Lyssna (inte Översätt, där svaret är en hel mening, och inte Diktamen) skickas svaret som en rapport med orsaken `alternative-answer`
(det befintliga `SentenceReport`/adminvyn; svaret ligger i kommentaren, normaliserat). Rapporten döljer inte meningen (till skillnad från övriga orsaker). En rapport per användare, lucka och svar (unikt filtrerat index plus
tyst `204` för dubbletter), och den räknas mot samma gräns på 20 rapporter per dygn. Adminvyn visar förslagen med antal och knappen "Godkänn som alternativ", som validerar som rapporten (ett ord, normaliserat, inte målordet eller målordet utan accent),
lägger till raden med `Source = admin`, tar bort ordet bland distraktorerna och markerar just de rapporterna som hanterade. Användaren ser "Tack, vi tittar på det.".

**Betyg.** Tabellen verdict × läge × tid × ledtråd → betyg står i `docs/API.md` och är kodad i `RatingDeriver.Derive` (klienten `deriveRating`); båda testas mot `tests/shared/grading-cases.json`.
`almost` (stavfel) → Hard; `alternative` → Good; förlåten `accent` → Good; ostrikt eller betydelsebärande `accent` → Hard; inget av de nya verdicts ger Easy.

## Konsekvenser

* En migrering: `Settings.Accents` (default `forgiving`), `ClozeAlternatives`, `KnownForms` och ett filtrerat unikt index på `SentenceReports`.
* `load` är fortfarande säker att köra om: den nollställer inga kort på grund av alternativ eller ordlista.
* Importen behöver tabellen `KnownForms` fylld för att skilja stavfel från andra ord. Utan den beter sig rättningen som före E15 (nära svar är `almost`).
* Klienten och servern delar rättningsfall (`tests/shared/grading-cases.json`, 81 fall), och mocken körs mot samma fall så att e2e testar rätt sak.
* `Verdict` fick värdet `alternative` mellan `accent` och `almost`; verdict lagras som text, så ingen data påverkas.
* Rättningen i klienten har inte alternativen (de skickas aldrig före svar): ett alternativ visas först som `wrong` i klientens snabbfeedback och rättas av servern till `alternative` när svaret kommer. Offline-kön rättas av servern när den skickas.

## Valdes bort

* **Trigramkontrollen som belägg för alternativ**, se ovan: mätt och förkastad på precision.
* **Skicka alternativen till klienten** för snabbare feedback: skulle avslöja facit för andra ord och bryta kravet att inget läcker före svar.
* **Ordlista i klienten:** för stor. `confusable` per kort ger samma utfall med några ord.
* **LLM-bedömning av om ett svar passar:** kostnad och ej deterministiskt; kan prövas senare som komplement för förslagen i adminkön (E7-02).
* **Fria stavfel i Diktamen:** Diktamen tränar stavning och hörförståelse; där är stavfel fel och bara accentläget gäller.
* **Alternativ i Översätt via knappen:** svaret är en hel mening, så vilket ord som avses är oklart; Översätt godtar däremot redan importerade och godkända alternativ för målordet.
