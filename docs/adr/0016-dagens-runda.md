# ADR 0016: Dagens runda, en rekommenderad blandning med ett tryck

Status: beslutad (E15-05, bygger på E14-02 och E14-04). Berör `SmartRound` (`Cloze.Core/Game`), `SmartRoundService` och `SessionService`, `GET /session?smart=true`, `CardDto.Reason` och
`ReasonLabel`, klientens Hem, Runda och Inställningar (`showReason`), `web/dev-mock/server.mjs` och `web/scripts/e2e-smart.cjs`. Bygger på ADR 0010 (dagligt mål och streak), ADR 0011
(grammatikspår och `GET /stats/grammar`) och ADR 0014 (Mina ord). Ingen migrering, ingen ny tabell.

## Sammanhang

Hem kräver tre val innan man kan börja: läge, samling och rundtyp (vanlig, "Träna mina svåra ord"). För den som bara vill öva är det tre beslut för många, och ingen vet
vad som är bäst *just idag*. Vi har redan allt som behövs för att svara: FSRS vet vad som är förfallet, `/stats/grammar` vet vilket grammatikspår som är svagast, startrangen vet var nya ord
börjar och Mina ord vet vad användaren själv bett om att få öva. Det som saknades var en regel som sätter ihop dem, och en förklaring till användaren om *varför* korten kom.

## Beslut

### Blandningen är en ren, deterministisk funktion (`SmartRound.Compose`)

Tre kandidatlistor in (förfallna, svaga punkter, nya), gränserna in, en ordnad runda ut. Ingen slump: samma data ger samma runda, vilket gör den förklarbar och testbar utan databas.

* **Kvot 60 / 20 / 20** av rundstorleken (förfallna / svaga punkter / nya), avrundat med *största rest-metoden* så att summan alltid blir rundstorleken (10 kort: 6 / 2 / 2, 7: 4 / 2 / 1, 8: 5 / 2 / 1, 50: 30 / 10 / 10;
  lika rester går till den tidigare källan). Förfallna får mest eftersom en försenad repetition är det som kostar mest att skjuta upp (ADR 0003); resten är medvetet små men märkbara.
* **Omfördelning.** Tar en källa slut eller hindrar en gräns den fylls det som blev över i prioritetsordningen *förfallna, svaga punkter, nya*. Ingen svag punkt (de flesta nya användare): 6 / 0 / 4. Inget förfallet:
  hela rundan blir svaga punkter och nya ord. En användare som har allt att repetera får alltså aldrig fler nya ord än kvoten *förrän* repetitionerna är slut, och en som inte har något att repetera får en runda av nya ord, inte en tom.
* **Rundstorlek** är användarens (`roundSize`, eller `size`), inte en egen.
* **Samma kort aldrig två gånger.** Varken samma lucka, samma *mening* (två luckor i en mening avslöjar varandra och är samma övning) eller, för nya frekvensord, samma lemma (som vanliga rundan). Grammatikspåren är undantagna lemmaregeln
  (ser/estar har två lemman; verbspåren fyller upp som i ADR 0011).
* **Ordning i rundan:** förfallna (mest försenade först), svaga punkter, nya. Inom nya omväxlande ett sparat ord och ett frekvensord, sparade först.
* **Dagens gränser gäller allt.** Repetitioner (förfallna och sedda kort ur en svag punkt) tas högst `MaxReviewsPerDay` minus dagens, och högst `MaxReviewsPerRound` (0 = bara nya). Nya kort, *även nya kort i en svag punkt*, räknas mot `NewPerDay`.
  Rundan blir hellre kort än att tänja en gräns som användaren satt (en tom runda säger "Klart för idag", som vanligt).

### Källorna (samma underlag som övriga endpoints)

1. **Förfallna:** `DueQuery` över alla samlingar och grammatikkort, mest försenade först. Ett förfallet kort på ett sparat ord (lemma i Mina ord, ej grammatikkort) får skälet `mine` i stället för `due`.
2. **Svaga punkter:** `StatsService.WeakPointsAsync`, alltså exakt underlaget för "Dina svagaste grammatikpunkter" i Statistik (30 dagar, minst `GrammarTracks.MinAnswers` = 10 svar, träff = correct, alternative eller almost). Ett spår är en *svag punkt* när träffsäkerheten är **under 80 %**
   (`SmartRoundService.WeakBelowPct`), och högst de **två svagaste** spåren används. Spåret ger i ordning: dess förfallna kort, sedan kort som setts förut men inte är förfallna (svårast och mest missade först, men inte de man redan svarat på idag), sist nya kort i spåret.
   Har användaren inte tillräckligt med svar i något spår, eller är allt över 80 %, är källan tom och dess andel går till de andra. Rundan tränar alltså grammatik *för att* det är svagt, aldrig av princip.
3. **Nya ord:** frekvensluckor (`GrammarTag IS NULL`) i rangordning från användarens startrang (placeringstestet gäller som i vanliga rundan), och, om användaren sparat ord, ett sparat ord (`MyWordCandidatesAsync`, ADR 0014) omväxlande med ett frekvensord.
   Mina ord har ingen egen kvot: de ligger *inom* de nya (varannat nytt kort, sparade först) och bland de förfallna (där de märks "mina ord"). Ett sparat ord tränas därför i takt med att det blir förfallet, och trycker aldrig undan resten.
   Det finns ingen "aktuell frekvenssamling" på servern (den valda samlingen är ett klientval); frekvenssamlingarna överlappar och är rangordnade, så "ur nivån man är på" är rangordningen från startrangen.

### API: `GET /session?smart=true` (inte `collection=smart`)

* En egen parameter i stället för en pseudosamling. `collection` är en slug ur `Cloze.Collection` som klienten också använder för att välja, sammanfatta och spara vald samling; `smart` som slug hade kolliderat med en riktig samling och tvingat varje ställe som läser `collection` att känna till ett specialvärde.
  (`mina-ord` är ett medvetet undantag för att den *är* en samling för användaren; Dagens runda är ett sätt att välja, inte en samling.)
* **Bakåtkompatibelt:** utan `smart` är svaret byte för byte det gamla, med två nya nullbara fält sist i `CardDto`. `smart=false` är samma som utelämnat. `smart=true` ihop med `collection` eller `focus` är `400` med `code: "invalid_smart"`
  (servern väljer, så samlingen skulle tyst ignoreras; ett fel är ärligare). Okänt läge ger `400` som förut, okänd kurs `404`. Läge (`mode`), `size`, `tts` och `course` fungerar som i vanliga rundor.
* **`reason` per kort** (`due` | `weak` | `new` | `mine`, annars `null`) och **`reasonLabel`**, texten på svenska som kortet kan visa: `repetition`, `svag punkt: Pretérito indefinido`, `nytt ord`, `mina ord`. Texten byggs på servern (spårets namn finns där, och
  klienten behöver inget om `reason`s värden; en ny version av texterna kräver ingen ny klient). `reason` är maskinläsbart, `reasonLabel` är för människor.
* **Dagens mål-status** får ingen ny endpoint. Hem hämtar redan `GET /stats` (`goal`: poäng, mål, nått) och förhämtar redan nästa runda; med `smart=true` i förhämtningen har Hem både "Dagens runda: 12 kort" (antalet kort) och vad den innehåller (räknat ur `reason` och `isNew`),
  och målet ur `stats.goal`. Då kostar den inget extra anrop och funkar offline med den cachade rundan. Alternativen (ett fält i `/stats`, en ny `/me/today`) hade lagt en rundberäkning i det anrop som varje Hem-visning gör, eller ett tredje anrop med samma underlag.
  Dagens mål är poängmålet (`DailyGoalPoints`); är det 0 räknas dagen som klar när minst en rundstorlek svar getts idag.
* **Tenancy och gränser som övriga endpoints:** all läsning går genom de användarfiltrerade uppsättningarna (`Card`, `ReviewLog`, `UserWord`, `Settings` har `HasQueryFilter` på användaren), så en annan användares kort, svar och sparade ord kan inte komma med (testat).
  Inga skrivningar, så ingen skrivgräns; läsning av rundor har ingen egen gräns heller. Svaren går som vanligt till `POST /reviews` (samma rättning, FSRS, poäng, streak, offlinekö).
  En Dagens runda kostar fyra till tio frågor (dagens räknare, sparade ord, förfallna, `/stats/grammar`-underlaget, per svagt spår tre, nya, sparade) som alla är indexerade och begränsade av `Take`. Inte mätt mot riktig Postgres (se *Inte verifierat*).

### Klient

* **Hem:** en stor primärknapp överst i huvudkortet, "Dagens runda · 12 kort" (60 px hög), under den en rad som säger vad rundan innehåller ("Appen har valt åt dig: 6 repetitioner, 2 svaga punkter, 2 nya ord."; grupperna är ömsesidigt uteslutande och summerar till antalet).
  Kortrubriken heter nu "Idag" (annars hade två saker hetat "Dagens runda"). Läge, vald samling, "Starta runda" och "Träna mina svåra ord" ligger kvar, oförändrade, under rubriken **"Välj själv"**; "Starta runda" är sekundär (`btn-ghost`) i stället för primär.
  Knappen är sekundär så länge "Hitta din nivå" är det primära kortet (en primär knapp åt gången, som förut).
* **Läge:** det senast valda läget (`mode` i de lokala inställningarna, samma värde som lägesväljaren under "Välj själv" ändrar). Det finns ingen separat "favoritläge" att ställa in: ett ställe att välja är enklare, och väljer man Skriv en gång gäller det Dagens runda också.
  Ljud av och enheter utan talsyntes faller tillbaka på Flerval som förut.
* **Sparad runda återupptas som idag** (`roundResume`): nyckeln har fått `smart`, så en avbruten Dagens runda inte kan återupptas som vanlig runda eller tvärtom, och en vanlig runda aldrig av Dagens runda. Hem *tittar* på den (`peekRound`, som inte rensar något; `loadRound`
  rensar en sparad runda av annan typ, och att Hem gjorde det vore ett fel) och byter knappen till "Fortsätt dagens runda · 7 kvar".
* **Dagens mål klart:** knappen blir "En runda till · N kort" och raden säger "Bra jobbat, dagens mål är klart. Vill du köra en till?". Man hindras aldrig från att öva mer; dagens gränser (nya per dag, repetitioner per dag) är det som till slut tömmer rundan.
* **Förklaringsraden på kortet:** `Därför: svag punkt: Pretérito indefinido`, under pillerraden, 12 px, dämpad färg, bryts på 320 px. Före svar, aldrig i en form som röjer facit. Kan döljas: Inställningar, "Varför kortet kom med", Visa/Dölj (`showReason`, lokal inställning, standard Visa).
* **iOS (docs/IOS.md):** tryckytor minst 44 px (provat på 320×568, 375×667 och 390×844), ingen hover, ingen sidscroll på 320 px, knappen ovanför navigeringen på 320×568 och 375×667 (e2e-smart), `aria-describedby` binder knappen till sin förklaring, inga nya fält (16 px gäller inte), inget nytt som ligger i safe area.
* **Mocken** (`web/dev-mock/server.mjs`) gör samma blandning i JS (kvot, omfördelning, gränser, dubbletter) och mock-kontraktstestet validerar svaret mot schemat. `docs/openapi.json` och `web/src/api/schema.d.ts` är omgenererade.

## Konsekvenser

* En ny kodväg i `SessionService` (interna hjälpare: `DueQuery`, `NewQuery`, `CardRows`, `NewRows`, `ToDtosAsync`, `DailyCapsAsync`) men ingen ändring av beteendet i övriga rundor. `TodayCountsAsync` använder samma räknare som Dagens runda, så Hems siffror och rundan kan inte glida isär.
* `CardDto` får `reason` och `reasonLabel` (nullable, sist; schemats egenskaper är obligatoriska, `null` utanför Dagens runda).
* Befintliga e2e-skript fick ändra: Hems primärknapp är nu "Dagens runda", inte "Starta runda" (e2e-game och e2e-a11y kollar "ovanför navigeringen" och "primär" på den nya knappen; rubriken "Dagens runda" heter "Idag").
* Skälet `mine` på ett förfallet kort betyder "ett kort på ett av dina sparade ord", inte "nytt": `isNew` skiljer.

## Valdes bort

* **Slump i urvalet.** Gör rundan omöjlig att förklara och att testa.
* **Egen kvot för Mina ord.** Ett sparat ord tränas redan när det är förfallet och när nya ord delas ut; en egen kvot hade tagit från förfallna för de användare som sparat många ord.
* **Kvoter som användaren ställer in.** Fler inställningar för ett val som skulle tas bort. Konstanterna ligger på ett ställe och kan bli en inställning om någon ber om det.
* **Svaga punkter från första svaret.** Med få svar är träffsäkerheten brus (samma gräns som Statistik, minst tio svar).
* **`collection=smart`** och **ett fält i `/stats` eller en ny `/me/today`**: se ovan.
* **Att ersätta "Starta runda".** Manuella val är en del av appen (grammatikspår, en vald samling, Mina ord, svåra ord) och finns kvar.

## Inte verifierat

Blandningen är min bedömning (60/20/20, 80 %, två spår, "inte svarat idag"): den är inte testad på riktiga elever, och att den ger bättre inlärning än den vanliga rundan är en hypotes, inte ett resultat. Ingen mätning mot riktig Postgres med riktig data (frågorna provades mot SQLite i API-testerna
och mot mocken i webbläsaren); `/session?smart=true` bör mätas efter nästa import. Ingen provning på en riktig iPhone eller med VoiceOver (tryckytor, scroll och ordning är mätta i Chromium; etiketterna är skrivna för skärmläsare men inte lyssnade på).
Svaga punkter tar inte hänsyn till vad man *nyss* svarat i spåret förrän loggen når `/stats/grammar`: en användare som tränar ett spår hela dagen lämnar det först när träffsäkerheten över 30 dagar passerat 80 %.
