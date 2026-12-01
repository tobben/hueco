# ADR 0017: Konjugationsträning, "Böj verbet"

Status: beslutad (E15-06, bygger på E14-07 och ADR 0011). Berör `Cloze.Core/Conjugation` (`FormBank`, `ConjugationRound`), `ConjugationService` och `ConjugationBank` (Api),
`GET /api/v1/conjugation`, klientens `/bojning` (`Conjugate.tsx`, `lib/conjugation.ts`), kortet i Samlingar, `web/dev-mock/conjugation.mjs` och `web/scripts/e2e-conjugate.cjs`.
Ingen migrering, ingen ny tabell, inga nya FSRS-kort.

## Sammanhang

Grammatikspåren (ADR 0011) tränar att *välja* rätt tempus i en mening. De tränar inte att *bilda* formen: en elev som ser `entrar` och får frågan "pretérito indefinido, 3:e person" måste själv komma på `entró`.
Backloggen (E15-06) vill ha "fyll i alla former av ett verb i ett tempus" med "verbtabeller ur `Morph`". Det finns ingen extern böjningstabell i projektet och ingen får laddas ned (licens, kostnad och att
ordlistan i `WordGlosses` bara har betydelser, inga böjningar), så formerna måste härledas ur det som redan finns.

## Beslut

### Övningen: ett verb, ett tempus och en person, skriv formen

Appen visar `hablar` (med engelsk betydelse ur `WordGlosses`, "to speak, to talk"), tempuset (`Pretérito indefinido`) och personen (`él / ella / usted (han / hon)`). Användaren skriver formen. En fråga i taget, inte hela tabellen
för ett verb (backlogtexten säger "alla former", men en tabell med sex fält på 320 px och med bara de former som finns bekräftade skulle ge hål i tabellen: se nedan). En runda är tio frågor.
Tempus: presente, pretérito indefinido, imperfecto, futuro, condicional, presente de subjuntivo, participio och gerundio. **Imperativ ingår inte**: formen är beroende av närvaron av `no` och av klitiska pronomen
(`dímelo`), och `Mood=Imp` är det mest osäkra spaCy ger (22 av 40 rätt före ändelsekontrollen, ADR 0011).

### Datakälla: bekräftade former ur de befintliga luckorna, ingen ny tabell

`FormBank.Build` läser `Cloze`-raderna som har `Morph` och en verbordklass (`Word.PartOfSpeech` VERB eller AUX, inte avstängda) och grupperar efter **(lemma, tempus, person)**. En kombination är *bekräftad* när
1. lemmat är en infinitiv (`-ar`, `-er`, `-ir`, `-ír`; också `ser`, `ir`, `dar`). spaCys lemma är ibland fel (`dame`, `levantarse`), och det filtrerar bort de flesta;
2. formen är ett enda ord av bokstäver (NFC, gemener; meningsbörjan `Entró` blir `entró`);
3. **alla** meningar som visar kombinationen är överens om formen. Två olika former för samma kombination (`hablas`/`hablás`, voseo, ett spaCy-fel) släpper kombinationen hellre än gissar;
4. presens kräver minst **två olika meningar** (de övriga tempusen en). Skälet: `Morph` på en frekvensfras kommer ur `GrammarTagger.Analyze`, vars ändelsekontroll för presens är svag (`PresentShape` släpper igenom nästan vilken
   form som slutar på -o, -as, -a …) och vars person kommer från spaCy. Pretéritum, imperfekt, futurum, condicional, konjunktiv, participio och gerundio kontrolleras mot lemmat (ADR 0011) och räcker med en mening.
   Två oberoende meningar som ger samma form för samma lemma och person är den billigaste kontrollen vi har för presens.

Personen tas ur `Morph`. **`Person=1/3`** (samma form för jag och han/hon: `hablaba`, `hable`, `hablaría`, ADR 0011) ger *båda* personerna: formen är densamma i alla verb, så det är sant för varje, även om bara en av dem
har setts. 1:a person plural i pretéritum och imperfekt finns inte i datat (taggas inte, samma form som presens) och frågas därför aldrig: **en kombination utan bekräftad form visas inte**. En runda kan alltså aldrig
ställa en fråga vars facit inte stöds av minst en riktig mening i appen.

Tabellen byggs per kurs vid första anropet och cachas i minnet i tio minuter (`ConjugationBank`, singleton som `WordLists`): frågan går över alla verbluckor, och datat ändras bara vid en import.
Ingen annan tabell, kolumn eller importsteg behövs, och en ny import (`load` skriver `Morph` vid varje körning) förbättrar övningen utan ändring.

**Mätt på riktiga spaCy-tokens, men litet:** 24 Tatoeba-meningar (fixturen i `tests/fixtures/grammar`) ger 22 bekräftade kombinationer för 10 verb (`ConjugationFromImporterTests`), varav presens bara två (`estar`, `haber`, de enda med ≥ 2 meningar).
**Täckningen på det riktiga korpuset (133 861 par) är inte mätt**: ingen import har körts i den här miljön (ingen nedladdning). Se *Inte verifierat*.

### Urval: vanliga verb först, tempus efter det användaren tränar

`ConjugationRound.Compose` är en ren, deterministisk funktion (som `SmartRound`, ADR 0016):
1. **Om-försök först**: id:n som enheten minns som fel de senaste 3 dagarna (`retry`, högst 10), högst hälften av rundan, ett per verb.
2. **Tempus**: valt tempus (`tense=`) eller **Anpassat** (utelämnat). I Anpassat delas rundan ut tur och ordning mellan de tempus som har former, i standardordning, men **svaga punkter kommer först och räknas dubbelt**: samma underlag som Statistik och
   Dagens runda (`/stats/grammar`: användarens svar de senaste 30 dagarna i grammatikspåren, minst 10 svar, träffsäkerhet under 80 %). Spårens slugs är samma som tempusens (`preteritum`, `futurum` …). Presente har inget spår och räknas som vilket annat.
   En användare utan svar får en jämn blandning; någon som tränar pretéritum och missar mycket får det oftare.
3. **Verb**: lemmats rang i frekvenslistan (`LemmaFrequencies`, annars ordets egen rang), vanligast först. Personen varierar per verb med en stabil blandning (`Mix`, inte `string.GetHashCode`).
4. **Ett verb en gång per runda** så länge det finns andra; räcker inte verben tillåts samma verb igen i en annan person eller ett annat tempus (aldrig samma kort två gånger).
5. **Nyligen rätt** (`skip`, högst 150 id:n, rätt de senaste 14 dagarna) tas sist. En runda blir aldrig tom bara för att allt var rätt nyligen.
6. Storlek 5–20 (standard 10). Ordningen i svaret blandas av servern; urvalet är deterministiskt.

### Rättning: exakt, med accent som krav, och ett svar på *vad som skilde*

Rättningen görs **i klienten** (`checkForm`): kortet bär facit (`answer`) som rundorna gör, och ingenting skrivs tillbaka (se nästa avsnitt), så servern har inget att avgöra. Samma princip som grammatikspåren (ADR 0011): `entro` för `entró` är en annan form.
Skiftläge och blanksteg spelar ingen roll; accent, `ñ` och alla bokstäver gör det. Allt utom exakt rätt är fel, men förklaringen skiljer fyra fall åt så att man ser vad man ska rätta:
* **en annan känd form av samma verb** (`otherForms`, de övriga bekräftade formerna, högst 30): "comió är Pretérito indefinido, 3:e person singular. Här ska det vara Pretérito indefinido, 1:a person singular: comí." Kontrolleras *före* accentfallet, så att `hablo` för `habló` (en riktig form: presens) förklaras som fel tempus och inte som "fel accent";
* **rätt bokstäver, fel accent**: "Accenten avgör formen. Rätt är comí, du skrev comi.";
* **ett tryckfel** (ett tecken, två för former på minst nio): "Nästan rätt: bokstav 4 ska vara í (du skrev é). Rätt form: comí." (eller "en bokstav saknas", "ombytta"). Det är fortfarande fel; texten styr bara hur det förklaras;
* **annat**: "Rätt form: hablé. Början stämmer (hab), ändelsen ska vara lé." Tomt svar ger "Du skrev inget", "Visa svaret" ger bara facit.
Ett fel kommer **igen sist i samma runda, en gång** (utan att räknas i resultatet). Sammanfattningen räknar första försöket, listar det som missades med rätt form och har "Öva de felen igen" (lokalt, utan nytt anrop).

### Poäng och FSRS: ingen koppling, en lättviktig lokal mekanism

Frågan var om svaren skulle gå via de befintliga korten och `ReviewLog` genom att koppla en kombination till en grammatiklucka. **Valdes bort**, av fyra skäl:
1. Ett kort är en *mening*: FSRS schemalägger "kan du välja `entró` i den här meningen". Att skriva `entró` ur ett verb och ett tempus utan mening är en annan färdighet; att låta den flytta intervallet för en mening man inte sett
   skulle göra schemat falskt åt båda hållen (rätt på formen utan meningen, eller fel för att man skrev `entro` fast man kunde välja rätt).
2. Det finns ingen entydig lucka: en kombination bekräftas ofta av flera meningar (presens kräver minst två) eller av en frekvensfras i en annan samling, och många kombinationer har ingen grammatiklucka alls.
3. `ReviewLog` driver Dagens mål, streak, nivåer, prestationer, `/stats/grammar` och `/stats/errors`. Skrivna böjningar skulle blåsa upp träffsäkerheten i spåren och ändra vad som kallas "svag punkt" (som övningen själv läser).
   Dessutom kräver `POST /reviews` ett kort, ett läge ur `PlayMode` och en klientgenererad nyckel som offlinekön skickar om: skrivning, gränser och tenancy för något som inte behöver sparas på servern.
4. Det vore en bieffekt som ingen bett om: en användare som bara böjer verb skulle få streak utan att ha repeterat något kort.

**Det som gjordes:** servern skriver ingenting (`GET /conjugation`, ingen skrivgräns, inga nya tabeller). Enheten minns per användare (`kv`, nyckel `hueco.conj:<användare>`, högst 400 kort) senaste utfallet per kort-id och skickar tillbaka två listor som
urvalet använder (`skip`, `retry`, se ovan). Ett kort räknas som "nyligen rätt" i 14 dagar och "nyligen fel" i 3. Det är *inte* ett schema med växande intervall: det är ett lätt ryggsäcksminne, medvetet enkelt. Följder: det följer inte med mellan
enheter, rensas om webbläsaren rensar data (Safari efter ~7 dagar utan besök, om appen inte ligger på hemskärmen, se `docs/IOS.md`), och räknas inte i Dagens mål, streak, poäng eller Statistik. Skärmen säger det rakt ut ("räknas inte i dagens mål eller i streaken").
Vill produktägaren att böjning ska räknas, är det ett eget beslut (egen tabell med ett utfall per (användare, kombination) och en egen räknare i streak/mål), inte något som kan läggas till tyst.

### Hur det visas: egen väg, inte på Hem

`/bojning` (en egen skärm, `Conjugate.tsx`), nåbar från **Samlingar**: ett eget avsnitt "Böj verbet" efter Grammatik (inte ett spår bland spåren: det är en övning, inte en samling). Inte på Hem (Dagens runda ska förbli ett tryck), inte i Statistik, inte i Inställningar.
* **Val av tempus**: en radiogrupp (`Anpassat` + de åtta tempusen) med antal former och verb per tempus, svaga punkter märkta "Svag punkt". Tempus utan former är avstängda. Valet minns enheten.
* **Frågan**: verb (`lang="es"`), betydelse (engelska, `lang="en"`), tempus och person som piller, fält med etikett "Skriv formen", accentknappar (á é í ó ú ñ ü, som i Skriv), "Visa svaret" och "Svara". Ingen hint.
* **iOS** (`docs/IOS.md`): tryckytor minst 44 px (tempusraderna är hela raden, radioknappen ligger osynlig över den), ingen hover, fältet 16 px med `autocapitalize`, `autocorrect`, `spellcheck` och `autocomplete` av och `enterkeyhint=send`,
  `useKeyboardReveal`, safe areas via `.screen`, VoiceOver: etikett på fältet, `progressbar` med värdetext, "Specialtecken"-grupp, uppgiften som en `group` med namn, fokus flyttas till svarsrubriken, Enter går vidare. Provat på 390×844 och 320×568 i Chromium (inte på en iPhone).
* **Tomt läge**: när inga former finns ("Inga verbformer att öva än": bara bekräftade former visas, en länk till Samlingar, ingen startknapp). Ett tempus utan former är avstängt, och en runda utan kort ger ett besked i stället för en tom skärm. Kräver nät (rundan hämtas, köas aldrig).

### API: `GET /api/v1/conjugation`

`?tense=` (utelämnad = Anpassat; okänt tempus, inklusive `imperativ`, är `400 invalid_tense`), `?size=` (5–20), `?skip=` och `?retry=` (kommaseparerade id:n `lemma|tempus|person`, högst 150 respektive 10 och högst 48 tecken styck, annars `400 invalid_list`), `?course=` (som övriga; ej inskriven kurs är `404`).
Svar: `items` (id, lemma, `gloss` eller null, tempus och tempusnamn, person `1s|2s|3s|1p|2p|3p` eller null, `answer`, `otherForms`) och `tenses` (alla åtta med antal former, antal verb och `weak`), alltid, så att tempusvalet och det tomma läget kommer ur samma anrop.
Tenancy: innehållet är globalt; det enda användarspecifika är de svaga tempusen, som läses genom de användarfiltrerade `ReviewLog` (testat: en annan användares svar ändrar varken min runda eller mina markeringar). Ingen skrivning.
Mocken (`web/dev-mock/conjugation.mjs`) har en liten fast verbtabell och samma urval i JS (utan blandning, så att e2e kan läsa uppgiften ur sidan); `MOCK_NO_CONJ=1` ger tomt läge. Kontraktstestet validerar svaren mot schemat.

## Konsekvenser

* En ny kodväg (Core, Api, klient). Befintliga endpoints, tabeller och rättningen är oförändrade. `docs/openapi.json` och `web/src/api/schema.d.ts` är omgenererade (bara tillägg).
* Första anropet per kurs efter uppstart (och var tionde minut) kör en fråga över alla verbluckor med `Morph`. Inte mätt mot ett riktigt korpus (se *Inte verifierat*). Frågan är läsande och blockerar inget; `_gate` hindrar att flera bygger samtidigt.
* Kvaliteten följer taggaren: en förbättrad regel i `GrammarTagger` (och en ny `load`) ger bättre former utan ändring här. Ett fel som både spaCy och ändelsekontrollen släpper igenom syns som en felaktig fråga.

## Valdes bort

* **Hela tabellen för ett verb (alla personer i ett tempus) som en skärm.** Backlogtexten säger så, men bara bekräftade former får visas, och tabeller med hål (ingen 1:a person plural i pretéritum) är sämre än en fråga i taget; sex fält på 320 px är dessutom för mycket.
* **Generera formerna med regler** (konjugera `hablar` fram till `hablé`). Kunde ge fullständiga tabeller, men det är *vår* kod som påstår vad som är rätt, utan facit, och oregelbundna verb (de vanligaste!) blir fel. Datat är bevisat av meningar.
* **Extern böjningstabell** (Wiktionary-dumpar, verbecc …): ingen nedladdning tillåten, och licensen för `WordGlosses` (CC BY-SA 3.0) gäller redan uppslag, inte nya delade filer.
* **En tabell `VerbForms` fylld av importen.** Snabbare vid körning, men en migrering och ett importsteg för något som går att härleda ur `Cloze` och cachas. Kan bli ett beslut om frågan visar sig dyr (se *Inte verifierat*).
* **FSRS-kort eller `ReviewLog` för böjningar**: se *Poäng och FSRS*.
* **Svenska betydelser**: `WordGlosses` har bara engelska. Visas som engelska (`lang="en"`); svenska glosser är E14-13.
* **Imperativ**: se ovan.

## Inte verifierat

* **Täckningen på riktigt data.** Hur många kombinationer, verb och tempus som blir bekräftade av hela korpuset är inte mätt (ingen import kan köras här); bara fixturen på 24 meningar (22 kombinationer, 10 verb). Förväntan är att de vanligaste 200–300 verben
  får de flesta personer i pretéritum, imperfekt och presens, men det är en gissning. Tabellen är medvetet snål: hellre en fråga för lite än en felaktig. Uppföljning: kör `load` på riktigt data och räkna `GET /conjugation` per tempus.
* **Prestanda mot ett riktigt korpus.** Frågan över verbluckor (tiotusentals rader) kördes mot SQLite och en tom Postgres med några rader (`ConjugationPostgresTests`), inte mot 18 000+ grammatikluckor och frekvensluckor. Cachen gör att den körs sällan, men första anropet efter uppstart
  kan vara märkbart långsammare.
* **Rättheten av formerna.** Ingen människa har läst tabellen. Precisionen för taggade former är en egen bedömning (ADR 0011, 38–40 av 40 per spår); presens har en svagare kontroll och en mildare tröskel (två meningar) och är **inte** granskat alls.
  `Person=1/3` påstår att formen gäller båda personerna, vilket stämmer för alla regelbundna och för de flesta oregelbundna verb men inte är kontrollerat verb för verb (t.ex. `ser`/`ir` har `era`/`iba` för båda).
* **Förklaringstexterna** ("Accenten avgör formen", "Början stämmer …") är mina och inte granskade av en lärare i spanska.
* **Inte provat på en riktig iPhone eller med VoiceOver**; tryckytor, fältattribut och att allt ryms på 320 × 568 är mätta i Chromium (`e2e-conjugate`). Inte provat mot en riktig backend i en webbläsare (mocken), men `GET /conjugation` är provad mot riktig Postgres med API-tester.
* **Minnet per enhet** är provat i enhetstester och i e2e (nästa runda skickar `skip` och `retry`), inte vid rensad lagring eller flera enheter.
