# ADR 0024: Mål och plan

Status: beslutad (E11-04 onboarding, E14-02 mål och plan). Berör `GET/PUT /settings`, `SmartRoundService`, klientens första-rundan-skärm och Hem. En migrering (`GoalTheme`: två nullbara kolumner).

## Sammanhang

Appen ska anpassa sig till användarens mål från första minuten, utan att förlänga den (ADR 0019: två tryck till första rättade svar). De inställningar som behövs fanns redan (dagligt poängmål, veckodagar, rundstorlek), men ingen frågade, så alla fick samma standardvärden och samma ordning på nya ord.

## Beslut

* **Två lätta frågor, efter första rundan.** På första rundans slutskärm (ADR 0019) ligger ett kort under resultatet: *Vad vill du med spanskan?* (Resa, Jobb eller studier, Prata med familj och vänner, Bara för skojs skull) och sedan *Hur mycket tid har du per dag?* (5 min, 10 min, 20 min eller mer). Ett val går direkt vidare, utan bekräftelseknapp. **Senare** hoppar över med ett tryck och blockerar aldrig: "Dagens runda" ligger kvar som primär knapp. Frågorna visas en gång per konto och enhet (`hueco.goalPlan.<userId>` i kv), oavsett om de besvarats eller hoppats över. De ligger aldrig före första rundan.
* **Tiden sätter de befintliga inställningarna** (ingen ny inställningsrad, e2e-settings-budgeten är orörd). Siffrorna räknar med ca 10 poäng och en halv minut per kort; kortare pass oftare, längre pass färre dagar:

  | Tid | `dailyGoalPoints` | `roundSize` | `weeklyDays` |
  |---|---|---|---|
  | 5 min | 60 | 8 | 5 |
  | 10 min | 100 | 10 | 4 |
  | 20 min eller mer | 200 | 20 | 3 |

  10 minuter är exakt dagens standardvärden. Mappningen ligger i klienten (`web/src/lib/goalPlan.ts`, testad i vitest) och skickas som vanliga fält i `PUT /settings`; servern validerar dem som förut. Bara målet valt (tiden överhoppad) sparar bara temat.
* **Mål-temat sparas på servern** i `AppSettings.GoalTheme` (`resa`, `jobb`, `vanner`, `skoj`; null = ej valt) och `AppSettings.DailyMinutes` (5, 10, 20; null = ej valt), additivt i `SettingsDto`. I `PUT` betyder utelämnat/null **oförändrat** (som `weeklyDays` och `accents`), så äldre klienter rör dem inte; tom sträng respektive `0` rensar. Gamla konton får null. Lokalt (kv) ligger bara om frågorna är besvarade och, om anropet misslyckades offline, svaren som väntar på att skickas (`syncPending` när Hem läser inställningarna).
* **Temat styr vad Dagens runda föreslår först, milt** (`Cloze.Core.Game.GoalThemes`, `SmartRoundService`). Kvoten 60/20/20, tröskeln för svaga punkter, dagsgränser och rättning är oförändrade. Mappningen är enkel och ärlig: det finns inga samlingar för "fraser" eller "jobb", så temat pekar på de samlingar som finns.

  | Tema | Lyfta nya ord | Lyfta grammatikspår |
  |---|---|---|
  | Resa | `top-1000` (börjar redan där frekvensordningen börjar, så ingen skillnad i ordningen) | konditionalis, imperativ (artiga önskemål, uppmaningar) |
  | Jobb eller studier | `top-2000` | imperfekt, pretérito |
  | Prata med familj och vänner | | ser/estar, por/para |
  | Bara för skojs skull | | (ingenting: Dagens runda som vanligt) |

  Två effekter: (1) bland de svaga grammatikpunkterna (under 80 %, högst två spår) kommer temats spår först; (2) av de nya korten kommer vartannat ur temats band/spår (högst hälften av nya-kvoten, alltså 10 % av rundan). Temats grammatikspår tillkommer som nya kort först efter 30 besvarade kort, så att en nybörjare inte möter pretérito i första veckan. Resa lyfter alltså inga nya *ord* (de kommer redan först); den som vill ha fraser får dem i den takt innehållet har dem. Startrangen (placeringstestet) rörs aldrig av temat.
* **"Din plan" på Hem.** En rad längst ner i målkortet (veteranvyn, under Dagens runda och Välj själv): *Plan: 10 min/dag · 4 dagar/vecka · mål: Resa*, med **Ändra** (länk till `/installningar#ovning`, där poängmålet och veckomålet redan finns) och, när inget mål valts, **Välj mål** (samma kort i ett ark). Utan vald tid visas poängmålet ("100 poäng/dag"). Raden är en textrad; tryckytan på länkarna är 44 px via ett osynligt pseudo-element. Hem mäts i `e2e-design` (högst 2,5 skärmhöjder, planen ryms) och `e2e-plan`.
* **Veckoförslaget** i Statistik/Vecka nämner inte målet (valfritt i uppdraget; uteblev för att hålla ändringen liten).

## Mått

Två tryck från Hem till första rättade svar består (`e2e-first`, `e2e-plan`). Frågorna kostar två tryck (ett val, ett val) eller ett (Senare) efter rundan.

## Följder och gränser

* Planen ändras i Inställningar (poängmål, veckomål, rundstorlek), men mål-temat går inte att ändra där (ingen ny rad, budgeten): *Välj mål* på Hem öppnar frågorna igen. Att välja "För skojs skull" tar bort lyftet.
* Migreringen `GoalTheme` är additiv (två nullbara kolumner). Om en annan migrering tillkommit parallellt slår den som mergas sist ihop modellsnapshoten.
* Provat i Chromium-emulering mot mocken och i API-tester, inte på riktig iPhone (se docs/IOS.md).
