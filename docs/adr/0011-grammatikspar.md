# ADR 0011: Grammatikspår

Status: beslutad (E2-03, E14-04, E14-07). Berör importkedjan (`grammar`, `load`, `filter`, `audio`), `Cloze`-tabellen (migreringen `GrammarTracks`), `SessionService`,
`StatsService`, `/collections`, `GET /stats/grammar`, rättningen (`GradingContext.AccentsMatter`) och klientens Samlingar, feedbackkort och Statistik.

## Sammanhang

Det svåraste för en svensk nybörjare i spanska är böjningen och de grammatiska valen: pretérito mot imperfecto, konjunktiv, ser mot estar, por mot para. Frekvenssamlingarna tränar
ordförråd, och distraktorerna där är frekvensgrannar av samma ordklass. Det tränar inte en elev att välja *tempus*. Produktägaren (med Clozemaster, Grammar Challenges, som förebild) beslutade
att grammatikspår ska finnas som egna samlingar, att distraktorerna ska vara andra former av samma verb, att feedbacken ska förklara formen, och att Statistik ska peka ut svagpunkter.

## Beslut

**Morfologi in i datat.** `Cloze` får två nullable kolumner (en migrering, `GrammarTracks`, ingen default, befintliga rader oförändrade): `GrammarTag` (spårets slug, bara på luckor i en `gram-`-samling)
och `Morph` (böjningen som en liten sträng, `Mood=Ind|Tense=Past|Person=3|Number=Sing`). Frekvensluckor som är verb får `Morph` men ingen tagg. `load` skriver båda vid varje körning (matchning på
(Tatoeba-id, samling) som förut), så en förbättrad regel rättar en gammal tagg utan att kort nollställs eller `ReviewLog` rörs.

**Taggen kräver både spaCy och en ändelsekontroll.** spaCy har ofta fel på morfologin (`Atiendan` och `Haga` får Ind/Fut, `aran` får Sub/Imp, `Visité` får Mood=Imp, lemman som `dame`, `duermes`, `llamaste` för imperativ).
`GrammarTagger.Analyze` godtar en form bara om spaCys Mood/Tense/VerbForm *och* en regelbaserad kontroll mot lemmat går ihop:
pretéritum måste sluta på en regelbunden ändelse som passar lemmats konjugation (hablé hör till -ar, viví till -er/-ir; `sé` slutar på -é men är presens) eller vara en av de starka formerna (hizo, dijeron, fue …);
imperfekt är lemmats stam + -aba/-ía (så `tendría` är inte imperfekt av *tener*, och `abría` inte villkorsform av *abrir*); futurum och condicional har -r- före ändelsen och infinitiv eller en känd oregelbunden stam;
presens konjunktiv har -ar-verbens e-ändelser och -er/-ir-verbens a-ändelser (som aldrig blandas med presens indikativ) och kräver ett utlösande ord (que, ojalá, quizás, cuando …) före, annars är det en imperativ;
imperativ kräver att verbet inleder satsen (efter ¡/¿, no, y, por favor) och att formen är en imperativ av lemmat efter att klitiska pronomen tagits bort (quítate, dímelo, dame → *dar*);
participio är bara ett participium efter en form av *haber* (he, ha, había, hayas, eventuellt med ya/nunca emellan); gerundio är -ando/-iendo/-yendo.
Personen tas ur ändelsen, inte ur spaCy, när ändelsen avgör den: `hablaba`, `hable` och `hablaría` är lika för 1:a och 3:e person och lagras som `Person=1/3` (feedbacken säger "1:a eller 3:e person singular"
i stället för att gissa). Det som inte går att avgöra utan sammanhang tas inte med: 1:a person plural (hablamos, vivimos, samma form som presens), `fue`/`fui` i ser/estar (samma form som *ir*),
hjälpverb i sammansatta former (`había comido`: hjälpverbet är varken imperfekt eller något annat spår) och perifrasen `ir a` + infinitiv (`iba a comer`).

**Tio spår, egna samlingar `gram-<spår>`.** En mening får ligga i flera (och i en frekvenssamling) med olika luckor: det unika indexet är fortfarande (mening, samling). Per mening och spår väljs det mest sällsynta
tillåtna verbet (rang ≤ 6 000; ovanför det är spaCys lemma och morfologi för opålitliga). Urvalet per spår: högst 3 meningar per verb (taket släpps stegvis till minst 400 luckor om spåret annars blir för litet:
imperativ, där *mira* ensam är en femtedel), de med längd nära åtta ord först, de vanligaste verben först, högst 1 500. Ser/estar tar högst 40 per form och por/para 500 per preposition och
läggs i *rund-robin* mellan formerna (annars kommer alla *ser* före alla *estar*). Luckor som bara fick reservdistraktorer (se nedan) tas bara med om spåret annars blir för litet.
**Por/para** är funktionsord som frekvensurvalet aldrig väljer som lucka, så de har ett eget urval (ordet är en preposition `por`/`para`, inte i stelnade uttryck som *por favor*, *por qué*, *para que*, *para siempre*, *como para*).
**Ser/estar** gäller presens och imperfekt (12 + 10 former); pretérito utelämnas (*fue* är lika ofta *ir*, och *fue*/*estuvo* passar ofta båda), likaså progressiv (*está comiendo*), *es decir* och *es que*.

**Distraktorer som tränar rätt sak.** För verbspåren: andra former av *samma lemma* som korpusen belägger (och som själva klarar ändelsekontrollen), helst med samma person och tal så att tempuset är det enda som skiljer,
högst en per tempus/modus i en ordning per spår (pretéritum: imperfekt, presens, futurum, konjunktiv, condicional; imperfekt: pretéritum, presens, condicional …; imperativ utan konjunktiv, eftersom usted-imperativen *är* konjunktivformer och
också vore rätt). 1:a person plural är ingen distraktor i pretéritum-spåret. Räcker inte formerna används frekvensgrannar med samma ordklass och böjning (som förut), men inte vilket verb som helst (spaCy taggar ibland substantiv som verb).
Ser/estar: det andra verbet i samma tempus och person, samma verb i det andra tempuset, och det andra verbet i det andra tempuset (alla med samma person); avvisas det andra verbet i samma tempus av korpuskontrollen utgår luckan, eftersom den då inte är ett rent val.
Por/para: den andra prepositionen plus två av en, de, con (rotation på meningens id). `DistractorFilter` (trigramkontrollen) och `AlternativeFinder` används oförändrade på alla spår.

**Feedback.** Efter svar visar kortet en ruta "Grammatik" med raden `Pretérito indefinido · 3:e person singular · entrar → entró` (tempus och verb är märkta `lang="es"`, resten `lang="sv"`) och, för
ser/estar och por/para, en kort regel. Före svar visas bara "Verb: entrar" i verbspåren (aldrig i ser/estar och por/para, där lemmat skulle avslöja svaret) och ingenting ur `Morph`.

**Svagpunkter.** `GET /api/v1/stats/grammar`: träffsäkerhet per spår senaste 30 dagarna, `ReviewLog` joinad mot `Cloze.GrammarTag`, minst 10 svar, svagast först. Ingen ny tabell. Egen endpoint (inte `?progress=true`) eftersom
Statistik är den enda skärm som behöver dem och `GET /stats`, som Hem anropar, då får ingen extra fråga. En träff är `correct`, `alternative` eller `almost`; `accent`, `wrong` och `shown` är missar. *(Träffdefinitionen är ersatt av ADR 0020: rätt = `correct`/`alternative`, stavfel och saknad accent är "nästan", resten fel.)*

**Rättvisa i betygen.** Grammatikluckor förlåter aldrig en saknad accent, i något accentläge (`GradingContext.AccentsMatter`, klientens `accentsMatter`, delade fall i `tests/shared/grading-cases.json`):
`entro` (jag) för `entró` (hon) är en annan form, `hable`/`hablé` ett annat tempus. Verdict `accent`, betyg Hard, och feedbacken säger "Accenten avgör formen". Alternativet var att lägga *entró/entro* i betydelsepar-listan, men listan är ord för ord och
hör till de få diakritiska parens, medan en grammatiklucka har tusentals sådana par; en egenskap hos luckan är rätt nivå. Ett annat tempus eller en annan person är `wrong` även om det bara skiljer ett tecken (formen är ett känt ord och därmed inte ett stavfel).
Diktamen rättar hela meningen och är oförändrad.

**Sessionen.** Nya grammatikkort serveras bara när en grammatiksamling är vald. Den vanliga rundan, "Idag/Imorgon", placeringstestet och demokontot använder bara frekvenskort; förfallna grammatikkort repeteras som alla kort.
Startrangen (placeringstestet) gäller inte grammatik: att man kan ordet *entrar* betyder inte att man kan pretérito. Verbspår väljer först ett kort per verb och fyller annars upp med fler kort av samma verb; ser/estar och por/para tillåter samma lemma flera
gånger. `filter` och `audio` hanterar att en mening har flera luckor (betyget och ljudet gäller meningen, en gång).

## Mätt

Importkedjan kördes på de 133 861 riktiga paren (spaCy `es_core_news_md`, lemmatisering ~2 min, grammatiksteget ~17 s). `filter` kördes med reglerna utan LLM (`--no-llm`); ingen LLM-granskning är körd.

| Spår | Luckor möjliga | Valda och laddade | Trigramkontrollen avvisade | Bedömd taggprecision (n = 40) |
|---|---|---|---|---|
| gram-preteritum | 27 058 | 1 244 | 30,8 % av 121 672 | 40 av 40 |
| gram-imperfekt | 10 402 | 747 | 31,5 % av 46 055 | 40 av 40 |
| gram-participio | 6 654 | 1 006 | 0,0 % av 20 032 | 40 av 40 |
| gram-futurum | 3 609 | 688 | 39,2 % av 18 048 | 40 av 40 |
| gram-konditionalis | 3 401 | 559 | 31,5 % av 14 997 | 40 av 40 |
| gram-presens-konjunktiv | 4 457 | 622 | 43,0 % av 23 647 | 40 av 40 |
| gram-imperativ | 372 | 372 | 43,5 % av 2 015 | 38 av 40 |
| gram-gerundio | 5 838 | 934 | 2,4 % av 18 045 | 40 av 40 |
| gram-ser-estar | 11 747 | 552 | 11,1 % av 52 862 | 40 av 40 |
| gram-por-para | 9 541 | 1 000 | 8,9 % av 32 578 | 40 av 40 |

*Luckor möjliga* är luckor som fick tre distraktorer (före urvalets tak). Alla tio spår har mer än 300 luckor, så inget spår utelämnades. Av kandidaterna föll 2 318 i ser/estar (det andra verbet i samma sammanhang avvisades),
730 i por/para, 15 i pretéritum och 8 i imperativ bort för att de saknade distraktorer. Trigramkontrollen avvisar alltså 30–43 % av kandidaterna i tempus- och modusspåren (där flera former ofta passar i samma sammanhang) men nästan inga i
participio och gerundio (där formerna är lätt att skilja). Efter urvalet har inget spår luckor med reservdistraktorer (före: pretéritum 21 %, imperfekt 7 %, konjunktiv 7 % av de valda).

**Taggprecisionen är min egen bedömning (en språkmodell), inte oberoende, och inte en mätning mot en facit.** Jag granskade 40 slumpade luckor per samling (olika frön än de jag justerade reglerna på; se nedan) och bedömde om ordet i luckan är
en form som spåret säger. Med 40 av 40 rätt är den statistiska nedre gränsen (95 %) ungefär 91 %, så "40 av 40" betyder *inte* 100 %. Stickprovet gjordes före den sista ändringen av urvalet (reservluckor bort); den ändringen rör distraktorerna, inte taggarna.
Vad granskningen hittade och regeln som rättade det: första stickprovet av imperativ gav **22 av 40** (spaCy sätter Mood=Imp på `llamaste`, `viste`, `duermes`, `vas` mitt i meningar) och kravet på satsinledande läge och imperativändelse höjde det till 39 av 40 och, på ett nytt prov, 38 av 40
(kvarvarande fel: `Quieran o no` är konjunktiv, och `Visité` som slank igenom för att accenten togs bort vid jämförelsen; det senare är rättat och har ett test, men proven är inte gjorda om). Första provet av por/para gav 38 av 40 (`como para no saberlo`, och `para` som verbform i
*El bus para en frente*); regeln för *como para* lades till, verbformen kan inte skiljas av spaCy här. Gerundio: tre av de 40 meningarna har fel i själva Tatoeba-texten (`tendiendo`, `está sentando`, `fue lanzando`); taggen är rätt men meningen är det inte, och inget i kedjan fångar det.
**Distraktorerna** (bedömda på 40 per spår för pretéritum, imperfekt och konjunktiv, före den sista ändringen): 33, 36 respektive 39 av 40 hade bara former av samma verb; resten hade en reservdistraktor från ett annat verb. Ambiguiteten pretéritum mot imperfekt
(båda passar ofta grammatiskt) går inte att utesluta med korpuskontrollen; hur ofta svaret *inte* är det enda rimliga mättes inte.

Mot riktig Postgres och riktigt importerad data (`load` av 18 012 luckor på 19 s, andra körningen: 0 nya, 18 012 uppdaterade, 0 kort nollställda) provades `/collections`, `/session?collection=gram-…`, `/reviews` och `/stats/grammar` direkt via API:t (alla tio samlingar, 10 kort per runda med
fyra unika alternativ, strikt accent, svagpunktsordning, annan användares data): p95 `/stats` 25 ms (en tidigare körning 46 ms), `/stats/grammar` 8 ms, `/collections` 25 ms, grammatikrunda 18 ms (varma anrop, 30 var, efter `ANALYZE`).
De allra första anropen efter uppstart tog 0,2–0,9 s (kall start, ordlistan och EF-planerna). **På en alldeles nyladdad databas utan `ANALYZE`** var `/stats` p50 86 ms och p95 113–133 ms (Postgres planerare saknar statistik tills autovacuum hunnit);
samma anrop efter `ANALYZE` 20 ms. Det är inte grammatikspårens fel (`/stats` fick bara ett extra villkor, `GrammarTag IS NULL`), men en driftsättning bör köra `ANALYZE` efter en stor import.

## Granskning av förklaringstexterna

Texterna i `web/src/lib/grammar.ts` och `src/Cloze.Api/GrammarTracks.cs` är skrivna av mig och **inte granskade av en lärare i spanska**. Jag har hållit dem till tumregler och undvikit det jag inte är säker på:
*estar* "för tillstånd som kan ändras, för var något befinner sig och för pågående handlingar", *ser* "för vad någon eller något är: identitet, yrke, ursprung, material, klockslag och egenskaper som ses som varaktiga",
med den uttryckliga varningen "det är en tumregel: vissa adjektiv byter betydelse" (*ser aburrido* tråkig, *estar aburrido* uttråkad). Regeln är en förenkling med kända undantag (*estar muerto* och *estar casado* är varaktiga tillstånd,
*la fiesta es en mi casa* använder *ser* för en plats); därför står "tumregel" i texten. *Por*: orsak, väg, tid, byte och "åt någon"; *para*: syfte, mål och riktning, mottagare och tidsgräns; med tillägget att båda ofta
passar grammatiskt och att översättningen avgör. Undvikit: "ser = permanent, estar = tillfälligt", regler om *por* för "genom/via" utöver *pasar por*, och allt om subjuntivo utöver att spåret finns.

## Konsekvenser

* En migrering (`GrammarTracks`, två nullable kolumner). Befintliga databaser fungerar oförändrade; ingen import behövs för att appen ska fungera.
* `GET /collections` får `kind` och `description` (alla fält krävs i schemat, `description` kan vara null), `CardDto` får `grammarTag` och `morph`, nytt `GET /stats/grammar`. Klienten har `web/src/lib/grammar.ts` med förklaringstexterna.
* Importen får steget `grammar` (körs efter `cloze`, ersätter gamla `gram-`-luckor i `clozes.jsonl`, skriver också `clozes.grammar.jsonl` med alla möjliga luckor före urvalet).
* En grammatiklucka förlåter aldrig accenten; den som kan formen men skriver utan tilde får Hard och ser förklaringen.

## Valdes bort

* **LLM-taggning av luckorna** (BACKLOG E2-03 föreslog det): kostar, och ger inget facit vi kan testa. Kvar som uppföljning: LLM-granskning av de valda luckorna (naturlighet, att svaret är det enda rimliga).
* **Bara spaCy utan ändelsekontroll**: mätt till 22 av 40 för imperativ och uppenbart fel för futurum (`Haga`).
* **`entro/entró` i betydelsepar-listan**: se *Rättvisa i betygen*.
* **Svagpunkter i `/stats?progress=true`**: Hem hade fått en extra fråga för något bara Statistik visar.
* **Grammatikkort i den vanliga rundan**: en elev som inte valt ett spår skulle få pretéritum-luckor insprängda i ordförrådet, utan förklaring av varför.
* **Lemma-förklaring före svar för ser/estar och por/para** (som "Verb: entrar"): skulle avslöja svaret.

## Inte verifierat

Ingen människa har läst meningarna eller förklaringstexterna; ingen LLM-granskning är körd; taggprecisionen är min egen bedömning på 40 per spår. Inget är provat på en riktig enhet eller med skärmläsare (kontrast, `lang` och tryckytor är mätta i Chromium på 320 och 390 px). Offlinekön, Anki-exporten och
Diktamen med grammatikluckor är inte provade särskilt. Importen av grammatikluckor är inte körd med riktig Azure-TTS (ljud är valfritt). Ingen riktig användare har tränat ett spår; att spåren faktiskt förbättrar elevernas böjning är en hypotes, inte ett resultat.
