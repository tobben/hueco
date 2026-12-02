# Design: identitet, grund och primitiver

Det här dokumentet är grunden för allt frontendarbete i Hueco. Varv 1 (D1) la grunden och tillämpade den på **Hem** och **Rundan**; följande varv (Statistik, Vecka, Samlingar, Inställningar, mikrointeraktioner, onboarding, prestanda, tillgänglighet) bygger på den. Läs "Regler" och "Primitiver" innan du rör en skärm. Allt här är provat i Chromium med iPhone-emulering, inte i riktig WebKit (se docs/IOS.md för vad som kräver en riktig iPhone).

## 1. Ärlig granskning före (varv 1)

Underlag: skärmdumpar av alla skärmar, lägen och teman på 390 × 844 och 320 × 568 (se "Mått och skärmdumpar"). Granskningen är medvetet hård.

**Vad som fungerade (och behölls):**
* Typ: Source Serif 4 för spanska meningar och rubriker mot Inter för gränssnittet. Det är appens bästa idé: meningen känns som text i en bok, inte som ett formulär. Logotypen `hueco_` med understrecket som är luckan är den enda riktiga varumärkeshandlingen, och den är bra.
* Färg: en varm bärnstensaccent mot nästan svart respektive pappersvitt. Redan tillgänglighetstestad (3:1 på kontroller, ljus accentfärg för text).
* Fel och rätt skiljs med ikon och ord, inte bara färg. Skärmläsarordningen, safe areas och tangentbordshanteringen är genomtänkta.
* Förstagångsläget (ADR 0019) var rätt tänkt: ett val, en knapp.

**Vad som var fult, trångt, inkonsekvent eller tråkigt:**
1. **Hem var 2 816 px högt (3,34 skärmhöjder på 390 × 844; 5,3 på 320 × 568 inklusive menyn mitt i sidan).** Ett enda kort bar sex olika saker (siffror, streak, poäng, streakskydd, primärknapp, nivåremsa, veckoprickar, läge, samling, två sekundärknappar). Allt hade samma visuella vikt, så ögat hade inget att börja på.
2. **Ingen hierarki i huvudkortet.** "Dagens runda" var rätt primär, men låg inbäddad mellan statistik ovanför och "Välj själv" under. Streak, appens starkaste belöningsmekanism, var en liten pill i hörnet av ett kort.
3. **Samlingar på Hem: tretton nästan identiska rader** med en tom stapel och "0 %" (de flesta grammatikspår är orörda). Det är en lång, grå lista utan information, och den dubblerar Samlingar-fliken.
4. **Allt var platt.** Kort med 1 px ram i samma ton som bakgrunden, ingen elevation, ingen skillnad mellan "yta" och "upphöjd yta". Mörkt läge blev en hög grå vägg.
5. **Rundan: frågan flöt i tomrum.** Meningen låg ensam mitt på en svart sida mellan två stora tomrum, utan kort eller ram, och alternativen låg som fyra identiska ramade rutor med tunn ram. Inget i tryckytan sa "tryck mig" (ingen djupkänsla, ingen nedtryckt effekt). Pillerna överst ("Topp 1 000", "Repetition") såg ut som knappar men var inte det.
6. **Framstegsfältet var 8 px, tunt och livlöst**, och fylldes inte med någon rörelse mellan korten. Kortbyten var hårda klipp.
7. **Feedback: korrekt men tråkig.** Ett grönt eller rött band med liten ikon. Ingen belöningskänsla vid rätt svar, och felbandet (rött, utropstecken) kändes som en tillrättavisning. Dessutom: efter svaret hade sidan 10–14 element (Slå upp ord, Spela igen, 0,75×, Kan redan, ordkort, behärskning, Förklara, anteckning, Mer, Ångra) som alla konkurrerade. Meningen i facit bröts så att slutpunkten hamnade ensam på en egen rad (ordknappar i flex-wrap).
8. **Rundans slut: en tom rubrik och sex tabeller.** "Bra jobbat!" följt av ruta efter ruta utan fokus. Siffrorna var små och ingen firade något.
9. **Laddning = text.** "Hämtar kort…" och "Hämtar…" mitt på en tom yta. Ingen skelettyta, så innehållet hoppade in.
10. **Förstagångsläget saknade en bild av vad appen är.** En mening om att fylla i luckor är svårare att förstå än att se en lucka.
11. **Inkonsekvens:** sex olika radier (10, 12, 14, 16, 20 px) och 30+ hårdkodade `font-size`-värden i rem utan namn; färgen på samma sak (t.ex. "kort") varierade mellan skärmar; knapphöjder 44, 48, 52, 56, 60, 64 utan princip; tre olika sätt att skriva en rubrik.
12. **Navigeringen var en rad med ikon och text** där aktiv flik bara skilde sig i textvikt och -färg (svårt att se i solljus och beroende av färg).
13. **Små skärmar (320 × 568):** "Svara" i Skriv låg delvis under skärmbrädden, och Hem krävde fem skärmhöjders scroll.
14. **Övriga skärmar (inte åtgärdade i varv 1, men värda att veta):** Statistik är 4 726 px (5,6 skärmhöjder) med nio kort i samma stil, och "Prestationer" är en lång textlista utan ikoner i kraft; Inställningar är 3,2 skärmhöjder av formulärfält; Samlingar är 4,4 skärmhöjder med tretton "Träna bara den här"-knappar; Logga in är en korrekt men anonym formulärsida (ingen illustration, inget som säger vad appen är).

## 2. Designriktning: "papel y azafrán"

Hueco betyder *lucka*. Hela identiteten bygger på den luckan: **det du fyller i är det enda som är levande.** Resten är lugn, varm och tydlig.

* **Känsla:** seriös men glad. Papper och bläck (varm off-white, nästan svart), saffran som enda färg som får ropa. Allt annat är dämpat så att accenten betyder "gör detta".
* **Signaturelementet är luckan.** I rundan: en avrundad, accenttonad plats med en 3 px understrykning som andas (långsam puls) tills ordet fyller den. I förstagångsläget: en demomening med en ifylld lucka. Använd samma form (`--r-sm` upptill, understrykning i `--accent-ink`) överallt där "något saknas" ska visas (tomma lägen, framtida illustrationer).
* **Rätt är varmt, fel är mjukt.** Rätt: grönt kort, ikonen poppar med fjädrande rörelse, återhållen konfetti. Fel: mjuk korall (inte rött), ikonen är en "försök igen"-pil, ingen skakning, rätt svar visas lugnt. "Nästan": orange med ikonen ≈.
* **Tumzonen.** Allt viktigt ligger i nedre hälften: alternativ, svarsfält, "Svara", "Fortsätt", menyn. Överst bor bara det som är passivt (förlopp, stäng).
* **Luft före dekor.** Generösa mellanrum (4/8-skala), få element per vy, en primär handling per skärm.

## 3. Tokens (i `web/src/styles.css`, överst)

Alla värden nedan är CSS-variabler. **Hårdkoda aldrig färg, radie, avstånd eller textstorlek i en komponent; använd en token.** Nya tokens läggs i alla tre färgblocken (mörkt `:root`, `:root[data-theme='light']`, `:root[data-theme='auto']`) och testas i `contrast.test.ts` / `ui.test.ts`.

### Färg (mörkt / ljust)
| Token | Mörkt | Ljust | Användning |
|---|---|---|---|
| `--bg` | `#111315` | `#FAF8F4` | Sidans bakgrund (= `theme-color`; ändras inte utan att göra om startbilderna) |
| `--surface` | `#1B1E22` | `#FFFFFF` | Kort, alternativ, fält |
| `--surface-2` | `#23272C` | `#F3EFE8` | Infälld/upphöjd yta: pills, segmentspår, skelett, nedtryckt läge |
| `--text` / `--muted` | `#EDEAE4` / `#9A9DA3` | `#1A1C1F` / `#5F636A` | Text / dämpad text (4,5:1 mot bg, yta och yta-2) |
| `--border` / `--divider` | `#2A2E34` / `#22262B` | `#E4E0D8` / `#ECE8E1` | Dekorativa ramar (kräver ingen kontrast) |
| `--ctl-border` | `#6B717A` | `#8A867E` | Ram på **interaktiva** kontroller och spår (3:1, WCAG 1.4.11) |
| `--accent` | `#F2B544` | samma | Fyllnad: knappar, förlopp. **Användarvalbar** (4 färger i Inställningar) |
| `--accent-ink` | = accent | `#8F6200` (per accent) | **Text och tunna linjer** i accentfärg (4,5:1 mot ljus botten) |
| `--accent-soft` / `--accent-press` | 14 % accent på bg / 86 % accent mot svart | | Tonad yta (vald, lucka) / nedtryckt knapp |
| `--on-accent` | `#1A1408` | samma | Text på accentfyllning (10:1) |
| `--good` / `--warn` / `--bad` + `-bg` `-border` | se styles.css | | Rätt / nästan / fel. Text i färgen klarar 4,5:1 mot sin `-bg` och mot ytan i alla tre teman |
| `--focus` | = accent | = accent-ink | Fokusring (`:focus-visible`, 2 px) |
| `--hero` | accent 16 % → yta | accent 20 % → vit | Gradient för skärmens *en* hjältekort |

**Färg bär aldrig ensam en betydelse.** Rätt/nästan/fel har egen ikonform (bock, ≈, försök igen) + ord. Aktiv flik har en pill + fet text. Veckoprickar har form (ifylld/streckad/prickad), inte bara färg.

### Typografi
Typsnitt: `--font-ui` Inter (variabel, självhostad via `@fontsource-variable`; CSP tillåter bara samma ursprung), `--font-serif` Source Serif 4 (spanska meningar, ord, rubriker, tomlägesrubriker), `--font-num` `ui-rounded` (SF Rounded på iOS, annars Inter) för siffror och streak. SF Rounded är *inte provat* (ingen iOS här); på andra plattformar är det Inter med tabulära siffror.

Skala (rem med bas 17 px; samma som iOS "Large", följer Dynamic Type; **inga px för text**, se `ios.test.ts`):

| Token | rem (≈ px) | Roll |
|---|---|---|
| `--fs-micro` | 0,6471 (11) | Mikrotext i badge |
| `--fs-caption` | 0,7059 (12) | Flikar, etiketter |
| `--fs-small` | 0,7647 (13) | Hjälptext, räknare |
| `--fs-label` | 0,8235 (14) | Knappar i chip-storlek, listtext |
| `--fs-ui` | 0,8824 (15) | Standardgränssnittstext, knapptext |
| `--fs-body` | 0,9412 (16) | Brödtext (fält har golv på 16 px) |
| `--fs-lead` | 1,0588 (18) | Primärknapp, ledtext |
| `--fs-title` | 1,2941 (22) | Kortrubriker, siffror |
| `--fs-headline` | 1,5294 (26) | Hälsning |
| `--fs-display` | 2 (34) | Stora siffror, "Bra jobbat!" |
| `--fs-hero` | 2,5882 (44) | Reserverad |

Frågemeningen i rundan är 1,8235 rem (31 px) Source Serif 4, vikt 420, radavstånd 1,34, `letter-spacing: -0.012em`.

### Radier, avstånd, elevation
* Radier: `--r-sm` 10 (brickor, nycklar), `--r-md` 14 (fält, chip), `--r-lg` 20 (knappar, alternativ, rader), `--r-xl` 28 (kort, ark), `--r-pill`.
* Avstånd på 4/8-skala: `--sp-1` 4, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-8` 32, `-10` 40, `-12` 48. Sidomarginal 20 px (`--gl/--gr`, aldrig under hacket).
* Elevation: `--e1` (liten: brickor, segmentval), `--e2` (kort), `--e3` (bottenark). Ljust läge: varma, mjuka skuggor. Mörkt läge: en ljus 1 px kant överst plus djup skugga (skuggor syns inte på svart, kanten gör det).
* Tryckytor: alla ≥ 44 px; primär knapp ≥ 56 px; alternativ i rundan 72 px; `min-height`, aldrig `height` (text får växa).

### Rörelse
* Easing: `--ease-out` (utgång, standard), `--ease-spring` (belöning: lätt översläng), `--ease-in-out` (pulser).
* Tid: `--d-fast` 120 ms (tryck), `--d-base` 220 ms (kortbyte, ark), `--d-slow` 420 ms (förlopp).
* **Regel:** en animation som inte är en ren övergång läggs i `@media (prefers-reduced-motion: no-preference)`, och den globala regeln (`prefers-reduced-motion: reduce`) sätter ändå allt till 0,01 ms. Dekor som skulle blinka vid sin slutpunkt (konfetti) döljs dessutom (`display: none`) och renderas inte (`Confetti` kontrollerar `matchMedia`).
* Animera bara `transform` och `opacity` (inga layoutsprång, inga horisontella överflöd: använd `translateY`, aldrig `translateX`, för kortbyten, annars kan sidan få sidscroll mitt i animationen).
* Haptik: `haptics.impact('light')` på primärtryck och val av alternativ, `haptics.selection()` vid växlare (läge, samling), `haptics.notification(...)` vid rätt/nästan/fel (redan kopplat i Rundan). `Button haptic="light"` gör det åt dig. På iOS-webben är allt detta tyst (`navigator.vibrate` saknas); i Capacitor används Haptics-pluginet.

### Tillstånd (ingen hover på iOS)
* **Pressed** (`:active`): primärknapp sjunker 2 px och tappar sin "läpp"; alternativ sjunker 3 px och tonas med accent; rader krymper 1,5 %. Det är den enda återkopplingen som alltid syns på iPhone.
* **Fokus:** `:focus-visible` 2 px i `--focus` (ljust läge: `--accent-ink`, så att ringen når 3:1). Programmatiskt fokus (`tabindex=-1`) har ingen ring.
* **Avstängd:** 50 % opacitet, ingen skugga.
* **Hover:** bara bakom `(hover: hover) and (pointer: fine)`, på samma rad (testas statiskt).
* **Vald:** form + färg + ram (`aria-pressed`), aldrig bara färg.

## 4. Primitiver (`web/src/ui/`, import från `'../ui'`)

| Primitiv | Användning |
|---|---|
| `Button` | `variant`: `primary` (en per skärm, ≥ 56 px, 3D-läpp), `secondary` (ramad), `chip` (växlare, `aria-pressed`), `text` (understruken), `danger`. `to="/väg"` ger en länk med samma utseende. `iconLeft/iconRight`, `haptic`. |
| `Card` | `tone`: `default` (upphöjd), `hero` (accenttonad gradient, *en* per skärm, behåller yta som `background-color`), `flat` (utan skugga; kort i kort, listor). |
| `Chip` / `ToggleChip` | Statisk bricka (spansk serif) respektive växlare ≥ 48 px med haptik. |
| `ListRow` | Rad ≥ 56 px med ikonplatta, titel, undertext och pil. `to`, `onClick` eller statisk. |
| `Sheet` | Bottenark: modal dialog, fokusfälla, Escape/tryck utanför, `#root` inert, griphandtag, safe area. `children` kan vara en funktion `(close) => …` så att egna stängknappar återställer fokus. `WordSheet` är byggd på den. |
| `Badge` | Liten etikett (`neutral`, `accent`, `good`, `warn`, `bad`). Texten bär budskapet. |
| `ProgressBar` / `ProgressRing` | Stapel (10 px, 3:1-ram) / ring (SVG, animeras vid första visning). Ge `label` eller `labelledBy`; utan dem är ringen dekorativ. |
| `EmptyState` | Ikon i accentplatta, serifrubrik, en mening om vad man gör härnäst, högst en knapp. |
| `Skeleton` | Laddningsplats (skimrar bara om rörelse tillåts). **Ge den innehållets mått**, annars hoppar sidan (CLS). Följ med `role="status"` + `sr-only`-text. |
| `Toast` | Besked i flödet med `role="status"`; `tone`: `neutral`/`good`/`warn`. |
| `Confetti` | 14 små former, ~1 s, deterministisk, `aria-hidden`, renderas inte vid reducerad rörelse. Placeras i en `position: relative`-behållare. |
| `Icon` | `<Icon name="flame-fill" />`. Registret `ICONS` är enda källan; lägg nya ikoner i `components/Icons.tsx` (24-rutnät, stroke 1,8, `currentColor`, `aria-hidden`) och registrera dem. Inga externa ikonfonter. |

**Befintliga klassnamn lever kvar** (`btn-primary`, `card`, `.option`, `.banner`, `.seg`, …) och är primitivernas CSS. Äldre skärmar fick därför det nya utseendet utan ändring i markupen; nya skärmar bör använda komponenterna. DOM-struktur, `data-testid`, roller och aria-etiketter som e2e-skripten använder är oförändrade.

## 5. Regler för nya skärmar

1. En primär handling per skärm (`Button` primary, ≥ 56 px), i nedre hälften.
2. Max ett hjältekort (`Card tone="hero"`); resten `default` eller `flat`.
3. Skelett i stället för tomma ytor, med innehållets mått.
4. Inget som bär betydelse enbart med färg. Ikon + ord.
5. Inga animationer utan `no-preference`-skydd; ingen `translateX`; bara `transform`/`opacity`.
6. Inga hårdkodade färger, radier, avstånd eller px-typsnitt. Fält ≥ 16 px.
7. Inga `:hover` utan `(hover: hover)`.
8. Kör `npm test` (kontrast- och iOS-reglerna) och `npm run e2e` före commit.

## 6. Vad som gjordes på Hem och Rundan

**Hem**
* Streak flyttad till rubrikraden som en stor pill med ifylld låga: appens starkaste belöning syns först.
* Ett **hjältekort** med Idag-siffrorna (SF Rounded), poäng, och en 60 px primärknapp med 3D-läpp; nivå och veckoprickar som ett inbäddat tonat kort under.
* "Välj själv" är ett eget kort; lägena är ikonbrickor (Flerval, Skriv, Lyssna, Diktamen, Översätt) i ett segmentspår, samma `role="group"`/`aria-pressed` som förut.
* Dagens mål, Inlärda ord och Samlingar i `flat`-kort. **Samlingar på Hem visar tre (plus den valda) och en rad "Visa alla N samlingar"**; tidigare tretton.
* **Förstagångsläge:** en illustrerad demomening med en lucka och tre alternativ (dekorativ, `aria-hidden`), hälsning, ett stort "Börja", nivåfrågan lugn under.
* **Skelettladdning** med huvudkortets mått (inget hopp) i stället för "Hämtar…".
* Menyn: ikon i en pill (aktiv flik syns med form), glasaktig bakgrund (`backdrop-filter`).

**Rundan**
* Frågan i ett **kort** med luft; luckan är den tonade, pulsande "platsen". Alternativen är 72 px höga brickor med djup som sjunker vid tryck; Skriv-fältet är 60 px med mjuk gloria vid fokus.
* Förloppsfältet (14 px, accentgradient) glider från föregående till nuvarande kort; kortbyte med en 220 ms uppfade (`translateY`).
* **Feedback:** stort kort med ikon i cirkel (bock / ≈ / försök igen), poppar in med fjäder; vid rätt svar en återhållen konfetti och ordet "fylls i" i meningen. Fel: mjuk korall, "Inte riktigt", rätt svar i klartext, ingen skakning.
* **Slutet:** ring med andel rätt och bock (konfetti om minst hälften rätt), rubrik i `--fs-display`, tre brickor med ikon + färg + ord, sedan belöningskorten i ny stil.
* **Laddning:** skelett av frågekort och fyra alternativ.

## 7. Före / efter, mätt (Chromium, iPhone 15-emulering, mocken)

| Mått | Före | Efter |
|---|---|---|
| Hem, veteran, 390 × 844 (med e-postbanner och hemskärmstips) | 2 816 px = 3,34 skärmhöjder | 2 255 px = 2,67 (−20 %) |
| Hem, veteran, 320 × 568 | 2 994 px = 5,27 | 2 451 px = 4,32 (−18 %) |
| Samlingar på Hem | 12 rader | 3 + "Visa alla 12" |
| Statistik, 390 × 844 | 4 726 px | 4 766 px (+40, ej bearbetad; nästa varv) |
| Inställningar, 390 × 844 | 2 683 px | 2 706 px (+23; budgeten i `e2e-settings` höjd medvetet 2,5 → 2,6, se kommentar där) |
| JS (`index-*.js`), vite | 513,67 kB / 155,15 gzip | 520,62 kB / 157,59 gzip (+6,95 kB, +1,4 %: primitiver, ikoner, komponenter) |
| CSS (`index-*.css`) | 42,63 kB / 8,42 gzip | 56,92 kB / 11,44 gzip (+14,3 kB: tokens, primitiver, rörelse) |
| Förhämtning (precache) | 1 671,95 KiB | 1 692,70 KiB (+20,8 KiB) |
| CLS (PerformanceObserver, Hem och två rundkort) | 0 | 0 (headless + mock svarar direkt; skelettet har huvudkortets mått så att det håller också på långsamt nät) |
| Primärknapp / alternativ | 52 px / 64 px | 56–60 px / 72 px |
| `npm test` | 888 tester | 897 (kontrast för rätt/nästan/fel, tokens, primitiver) |

CLS 0 före och efter är ett ärligt men svagt mått: mocken svarar på millisekunder. Skelettets mått är satta för att hålla på ett långsamt nät, men det är inte mätt på ett.

Hem är fortfarande 2,67 skärmhöjder med bannrar (≈ 1 920 px, 2,3 skärmhöjder utan): målet för Hem i nästa omgång är att bannrarna blir en kompakt rad, och att "Dagens mål" och "Inlärda ord" flyttas in i nivåraden.

### Skärmdumpar (alla skärmar och lägen, 390 × 844 och 320 × 568, mörkt och ljust)
Katalog `…/scratchpad/design/before/` och `…/after/`, filnamn `<bredd>-<tema>-<nr>-<skärm>.png` (t.ex. `390-dark-10-hem.png`, `390-light-22-flerval-fel.png`). Skriptet som tar dem, `shots.cjs`, ligger i samma katalog och kan köras mot vilken byggd `dist` som helst.

## 8. Test och verktyg
* `npm test`: `contrast.test.ts` (3:1 för kontroller; 4,5:1 för rätt/nästan/fel och dämpad text, i alla tre teman), `ui/ui.test.ts` (tokens, primitiver, rörelseskydd), `ios.test.ts` (iOS-regler).
* `npm run e2e`: nytt `scripts/e2e-design.cjs` (CLS, Hems höjd, tryckytor, utfallsformer, konfetti med och utan reducerad rörelse, skelett, ingen sidscroll mitt i animation på 390/320, ljust/mörkt).
* Provat mot riktig backend i Production: `e2e-real.cjs` och `e2e-real-learning.cjs`.

## 9. Kvarvarande skuld och förslag till nästa varv
1. **Statistik** (4,3 hela skärmhöjder med nio likadana kort): hjältesiffra + ringar, diagram i ny stil, prestationer som en ikonrad. **Vecka** och **Samlingar** (tretton "Träna bara den här"-knappar: gör dem till `ListRow` med sheet för val) och **Inställningar** (formulärfält i `ListRow`-stil) använder redan de nya tokens men inte komponenterna.
2. **Feedbacksidan** (löst i varv 2A, se avsnitt 10) hade 10–14 element efter svar. Förslag: bara bannern, meningen, ordknapparna och Fortsätt; övrigt (ordkort, behärskning, Förklara, anteckning) bakom ett `Sheet`.
3. **Logga in** och Skapa konto saknar identitet: lägg gap-demo-illustrationen där.
4. **Mikrointeraktioner:** kortbyte med utgång (nu bara ingång), poängtal som räknar upp, streakflamma som tänds, haptik på fler ställen. Bygg på `--ease-spring`, `Confetti` och `ProgressRing`.
5. **Primitiverna är inte genomgående använda i äldre komponenter** (`EmailBanner`, `InstallHint`, `CardTools` har egen markup). Byt mot `Card`/`Toast`/`Button` när skärmarna tas.
6. SF Rounded på siffror och backdrop-filter på menyn är inte provade på riktig iOS (Chromium har varken). Lägg till i checklistan i docs/IOS.md vid nästa riktiga enhetstest.

## 10. Varv 2A: Rundan (D2)

Det här avsnittet gäller bara rundan och dess feedback. Ny CSS ligger i `web/src/screens/round.css` (alla regler avgränsade till `.screen[data-mode]`, `.rnd-loading`, `.rnd-state`, `.done-screen`, `.sheet-mer`, så att Placering, Böjning m.fl. som delar klassnamn inte påverkas). Koden är uppdelad: `Round.tsx` (container och tillstånd), `RoundQuestions.tsx` (de fem frågekorten), `RoundFeedback.tsx` (feedback och Mer-arket), `RoundSummary.tsx` (rundans slut). Tokens och primitiver är oförändrade; additivt: `Sheet` fick `className` och fokusfällan tar även `textarea/input/select`; `MoreMenu` fick `flat` (utan egen "Mer"-knapp).

### Feedbacken: en lugn huvudvy + "Mer"
Samma komponent i alla rundor (förstarundans `simple` är nu bara samma vy utan behärskningsraden). Huvudvyn:
1. **Utfallskortet** (`role="status"`, fokus hamnar här): stor ikon (60 px), `Rätt!` / `Nästan rätt` / `Inte riktigt` i 26 px, en kort detaljrad (vad du svarade och rätt ord), poängbrickan `+12 poäng`, kombobrickan `3 i rad`, och bara när kortet steg i nivå raden `Behärskning 50 → 75 %` (en liten belöning i stället för en tabell). När svaret väntar på synk står `Synkas när nätet är tillbaka`.
2. **Meningen med luckan ifylld**, 31 px serif. Orden är riktiga knappar (`SentenceWords`): accentfärgad prickad understrykning och en tryckyta på minst 44 px utan att radavståndet ändras (3 px padding med motsvarande negativ marginal). Affordansen bärs av understrykningen; en rad "Orden går att trycka på" (dekorativ, `aria-hidden`) visas bara de tre första gångerna per enhet (`hueco.wordHintSeen` i `kv`).
3. **Översättningen**, och i Lyssna/Diktamen en **Spela igen**-knapp som alltid ligger kvar. I Översätt/Diktamen ligger jämförelsen (din text mot facit) i huvudvyn, eftersom den *är* utfallet i de lägena. Grammatikrutan (`grammar-note`) ligger kvar i huvudvyn för grammatikspår (den är lärandet där) och finns inte alls för vanlig ordträning.
4. En rad med **Ångra** (bara de första 10 sekunderna) och **Mer**, och den stora **Fortsätt** (sticky, 56 px).

**Mer-arket** (`Sheet`, `data-testid="more-sheet"`, rubrik "Mer om meningen", scrollar internt, max 88 dvh) har grupperat innehåll: *Ordet* (lemma, ordklass, frekvens, antal gånger sett, `MasteryMeter`, "Räknas som" och nästa intervall), *Ljud och ord* (Spela igen, 0,75×, Kan redan, Slå upp ord = stora ordknappar), *Förklaring* (bara om servern har funktionen på), *Din anteckning*, *Rättningen* ("Mitt svar borde ha godkänts", bara efter fel/nästan i Skriv och Lyssna), *Den här meningen* (Dölj, Rapportera) och Tatoeba-källan. Enter går inte vidare bakom arket; fokus går tillbaka till Mer när det stängs.

Testidn som ändrats (skripten är uppdaterade, hjälpare i `web/scripts/round-helper.cjs`): `first-more` → `more-open`, `first-sentence` borttagen (meningen är `sentence-words`), `.accent-keys` → `.keyrow` i rundan (`.accent-keys` finns kvar för Böjning), `Slå upp ord`, `Förklara`, `Min anteckning`, `mastery-text`, `alt-report`, "Räknas som" och Tatoeba-länken ligger nu i arket (öppna med `openMore(p)`).

### Frågekorten
* **Luckan är signaturformen**: tonad, rundad upptill, 3 px understrykning som andas. I **Skriv** speglas det man skriver direkt i luckan (`aria-hidden`; är användarens egen text, inte facit; luckan är fortfarande `img "lucka"`). Det riktiga `<input id="answer">` med synlig etikett "Ditt svar" ligger i en accenttonad bricka under kortet, så tangentbordsbeteendet (`useKeyboardReveal`, `enterKeyHint=send`, 16 px) är oförändrat. Att göra själva fältet till en del av meningen valdes bort: det hade flyttat luckan vid varje tecken och brutit `img "lucka"`-testerna.
* **Alternativ** 72 px, glider in efter varandra (45 ms mellanrum). Metadata ovanför kortet är en lugn rad (inga knappliknande piller).
* **Tangentrad** (`.keyrow`): ett kant-till-kant-fält ovanför tangentbordet, rutnät (7 tangenter på en rad, 9 på två rader med 5 kolumner), 44 × 48 px, ingen horisontell scroll (projektregeln mot egna svepytor). När tangentbordet är uppe (`html.kb-open`) packas fältet tätare så att fält, tangenter och Svara ryms på 320 × 568.
* **Lyssna**: 112 px spelknapp, pulserande ring och vågform som rör sig medan ljudet spelas (båda bara med rörelse tillåten). **Diktamen/Översätt**: ett uppgiftskort och en textarea i brickan.
* **Övergångar**: ingång med glidande stegring, **utgång** 150 ms på Fortsätt (`.screen.leaving`, direkt byte vid reducerad rörelse). Poäng och kombo "poppar" med `--ease-spring`. **Kombo**: tre rätt i rad syns som en flamma i meta-raden och i utfallskortet.

### Rundans slut
Ring med antal rätt (stor siffra i mitten, 148 px), rubrik, poängen stora (44 px, accent), brickor för rätt/svåra/missade och streak (flamma), **"Orden du övade och lärde dig"** (nya meningar som blev rätt och kort som steg i nivå, högst åtta) och därefter detaljerna ("Din runda": prestationer, nivå, dagens mål). Konfetti bara när minst hälften blev rätt. Nästa steg är den sticky primärknappen.

### Laddning, fel, offline
Skelett med frågekortets och alternativens mått (inget layoutsprång). Fel och tomt läge använder `EmptyState` med ikon och egen text: *Du är offline* (när anropet inte nådde fram) respektive *Rundan kunde inte hämtas* ("Det är inget fel hos dig"), med Försök igen och Till startsidan. Spelas en hämtad runda offline syns en gul "Offline: spelar den hämtade rundan"-bricka på varje kort (förut bara på det första).

### Mått (Chromium, iPhone 15-emulering, mocken; `shots-round.cjs` räknar synliga knappar, länkar och fält i `.screen` och sidhöjden)
| Mått | Före (72ded73) | Efter |
|---|---|---|
| Feedback efter svar, synliga knappar/länkar utöver meningens ord (Flerval, Skriv, Översätt) | 12–13 | **4** (stäng, Ångra, Mer, Fortsätt) |
| Samma, Lyssna och Diktamen | 12 | **5** (plus Spela igen) |
| Alla synliga knappar inklusive ord (Flerval rätt / fel) | 15 / 17 | 7 / 9 |
| Block direkt under `.screen` i feedbacken | 8 | 5 |
| Förstarundans feedback utöver orden | 3 | 4 (Ångra tillkom; samma vy som alla rundor) |
| Sidhöjd i feedbacken 390 × 844 (Flerval / Skriv / Översätt / Lyssna) | 1 092 / 1 195 / 1 403 / 1 176 px | **844 / 844 / 844 / 844** (ingen scroll) |
| Sidhöjd i feedbacken 320 × 568 (Flerval / Skriv) | 1 103 / 1 208 px | **568 / 568** |
| Diktamen-feedback 390 / 320 | 1 443 / 1 470 px | 878 / 914 px (jämförelsen är utfallet och ligger i huvudvyn) |
| Frågekort 320 × 568 utan scroll (Lyssna / Diktamen / Översätt) | 629 / 665 / 689 px (scroll) | 568 / 568 / 590 px (Översätt scrollar 22 px) |
| CLS i hela rundflödet (alla lägen, båda storlekar och teman) | 0 | 0 |
| Tryckytor i rundan | alternativ 72, Fortsätt 56 | oförändrat; tangenter 44 × 48, Mer 44, ord 47 |
| JS (`index-*.js`) | 520,62 kB / 157,59 gzip | 523,39 kB / 158,92 gzip (+2,8 kB) |
| CSS (`index-*.css`) | 56,92 kB / 11,44 gzip | 69,92 kB / 13,71 gzip (+13,0 kB: `round.css` är ~12 kB) |
| `npm test` / `npm run e2e` | 897 / grönt | 897 / grönt (skripten uppdaterade, se ovan) |

Layoutsprång: CLS 0 mäts med `PerformanceObserver`, men mocken svarar på millisekunder, så det visar att inget inom rundan flyttar sig själv (skelettet har rätt mått), inte hur ett långsamt nät beter sig. **Ej provat på riktig iPhone:** haptiken, `backdrop-filter` på Fortsätt-fältet, det riktiga skärmtangentbordet (bara en falsk `visualViewport` i `e2e-ios.cjs`) och SF Rounded på siffrorna.

Skärmdumpar (före och efter, 390 × 844 och 320 × 568, mörkt och ljust, alla fem lägen plus första rundan, Mer-arket, kombo, slut, laddning, fel och offline) ligger i scratchpad: `…/design2a/before/` och `…/design2a/after/` med namn `<bredd>-<tema>-<nr>-<vy>.png`. Skriptet är `shots-round.cjs`, mätvärdena ligger i `metrics.json` per katalog.

### Kvar
1. Översätt och Diktamen på 320 × 568: feedbacken scrollar (jämförelsen mellan din text och facit är ett eget kort), och Översätt-frågekortet är 22 px för högt.
2. Utgångsanimationen finns bara på Fortsätt; kortet försvinner inte animerat vid svar (vyn byts direkt, ordet "fylls i" i stället).
3. Konfettin ligger över utfallskortets text under cirka en sekund.
4. Hela feedbacken är oprovad med riktig VoiceOver (bara roller, etiketter och fokusordning i Chromium).
5. En enstaka körning av `e2e-first.cjs` hade en hängning där `sentence-words` inte dök upp inom 8 s (gick inte att återskapa i tre körningar därefter; misstänkt belastning på maskinen).

## Varv 2B: Statistik och Vecka (D3)

Gäller `web/src/screens/Stats.tsx`, `Week.tsx` och komponenterna de använder. Egen CSS: `web/src/screens/stats.css` och `week.css` (inget i `styles.css` ändrat; tokens och primitiver är oförändrade, bara använda). Nya prefix: `st-*` (Statistik) och `wk2-*` (Vecka); de gamla `wk-*`, `ach-*`, `err-*`, `weak-*` och `coverage-*` i `styles.css` finns kvar (Vecka återanvänder `wk-*` för statistikrader och "Så räknar vi").

### Beslut
* **Statistik är en "så går det för mig"-skärm, i den här ordningen:** (1) hjältekortet: en mening om läget ("Du kan nu 1 254 ord och förstår ca 68 % av orden i vanlig talad spanska"), täckningen som `ProgressRing` mot *nästa* mål (68/80 = 85 % av ringen) med antalet ord bredvid, och de tre tröskelrutorna 80/90/95 % (nästa mål markerat, nått med bock); (2) nivå som ring med nivånumret; (3) streak med låga, streakskydd som `Badge`, veckoprickar och dagens mål som ring; (4) poäng, framsteg (inlärda ord som linje med yta, poäng per vecka som staplar, inline-SVG utan bibliotek), repetitioner per dag, minns/i morgon; (5) prestationer; (6) träna det här (svaga punkter och vanligaste fel) med en gemensam "Så räknar vi"; (7) svåraste ord och placeringstest som hopfällt kort.
* **Siffror som text, bilder som alternativ:** diagrammen har `role="img"` + `aria-label`, värdena står också som text (`+271 på 11 veckor`, `1 736 repetitioner på 26 av 30 dagar`) och i tabellen. Ringar har `aria-label` och `aria-valuetext`. Det dagliga stapeldiagrammet är `aria-hidden` (sammanfattningen under det bär värdena). Riktning och status bärs aldrig av färg ensam.
* **Täckningskortet behåller sina testid och texter** (`coverage`, `coverage-pct`, `coverage-lead`, `coverage-goals`, `coverage-how`, `coverage-chart`, `coverage-table`). Kurvan, tabellen och förklaringen ligger bakom "Kurvan och hur vi räknar" (`coverage-more`). Tröskelrutorna är `aria-hidden` och varje `li` har hela den gamla meningen som `sr-only`-text, så skärmläsare får "80 %: ungefär de 2 459 vanligaste orden. Du saknar 1 205 av dem."
* **Prestationer** är ett rutnät (4 kolumner, 3 under 360 px) av knappar: uppnådda först (senaste överst), därefter låsta med mest gjort först. Låsta med framsteg har en delvis fylld ring. Tryck öppnar ett `Sheet` (`ach-sheet`) med förklaring, status och en `ProgressBar`. Rutan har namn som text och status som `sr-only`-text.
* **Träna det här:** svaga punkter är kompakta kort (ring med träffsäkerhet, namn, `weak-acc`-text, knappen "Träna" med `aria-label="Träna <spår>"`), tre visas direkt och "Visa alla N" fäller ut resten. Vanligaste fel är samma sorts kort med "Träna det här" högst upp och förklaring + egna exempel i ett fällbart avsnitt; tre klasser direkt, "Visa fler typer (N)" för resten. Träffsäkerhetsdefinitionen (ADR 0020), `accuracyText`, `periodAccuracyText` och "Så räknar vi" är oförändrade; "Så räknar vi" finns nu en gång (efter båda korten) i stället för en per kort. Tomlägena är en kompakt ruta med ikon och en inbjudande mening (`st-empty`).
* **Laddning, fel och tomt:** skelett med hjältekortets mått (`stats-skeleton`, `role="status"` med text), `LoadError` med "Försök igen" som förut. Ett nytt konto ser en ring på 0 %, meningen "Gör en första runda" och knappen "Starta en runda" i hjältekortet, och `EmptyState` i Framsteg.
* **Vecka** har rubriken "Så gick din vecka" som liten överrubrik och en stor serifrubrik som säger hur veckan gick: "Fin vecka, Tobias" (veckomålet nått), "Bra jobbat, Tobias" (minst hälften), "Ett steg i taget, Tobias", "Dags att börja, Tobias" (tom, pågående) eller "En lugn vecka, Tobias" (tom, avslutad). Logiken är `weekHeadline` i `lib/statsView.ts` (testad). Hjältekortet har "3 av 4 dagar" stort, veckoprickarna, rekordmärke och streak. Svar och träffsäkerhet är rader med stort tal till vänster och jämförelsen i ord till höger. Nya ord är brickor. Prestationer är kompakta rader. Förslaget är ett handlingskort (accentram, serifmening, primärknapp). Veckoväljaren är samma segment som förut.
* **API-kontraktet är oförändrat.** Inga nya npm-paket, inga externa resurser. `GEOMETRY.height` för framstegsdiagrammen sänkt 150 → 128 (kortare sida; enhetstesterna använder konstanten).

### Ändringar i e2e-skript (medvetna, eftersom strukturen ändrats)
* `e2e-game`: streakskyddets förklaring ligger i ett hopfällbart avsnitt (`shield-how`; klickas upp före kontrollen). Prestationslistan (15 `li.ach`) är nu knappar med status som text; beskrivningen kontrolleras i arket (`ach-sheet`, Escape stänger). Nya kontroller: hjältemeningen, ringarnas namn och värdetext, tre mål varav ett nästa, uppnådda före låsta, tryckytor på rutorna.
* `e2e-learning`: "Så räknar vi" under Framsteg är hopfällbar (öppnas före kontrollen); "inlärda ord" läses från `coverage-words` (hjältekortet) i stället för andra rutan.
* `e2e-lookup`: `coverage-more` öppnas före kurvan, tabellen och förklaringen.
* `e2e-errors`: tre klasser visas direkt, `errors-toggle` ("Visa fler typer") fäller ut upp till fem; förklaringen ligger i det fällbara exempelavsnittet.
* `e2e-week`: nya kontroller av veckorubriken ("Dags att börja, Veckan" / "Ett steg i taget, Veckan").
* Rubriker som skrivs med VERSALER via CSS (`.eyebrow`) ger versaler i `innerText`; därför har nya rubriker `st-eyebrow` (liten, fet, dämpad, ingen text-transform).

### Mått (Chromium, iPhone 15-emulering, mocken; helsidans `scrollHeight`)
| | Före | Efter |
|---|---|---|
| Statistik, veteran, 390 × 844 | 4 766 px | 3 320 px (−30 %) |
| Statistik, veteran, 320 × 568 | 5 017 px | 3 532 px (−30 %) |
| Statistik, med data (svaga punkter, fel), 390 × 844 | 6 122 px | 3 858 px (−37 %) |
| Statistik, med data, 320 × 568 | 6 387 px | 4 135 px (−35 %) |
| Statistik, nytt konto, 390 × 844 | 4 750 px | 3 230 px (−32 %) |
| Vecka, med data, 390 × 844 | 2 100 px | 2 013 px (rik rapport, men fler stora element) |
| Vecka, med data, 320 × 568 | 2 215 px | 2 131 px |
| `npm test` | 897 | 902 (+5, `statsView.test.ts`) |
| CSS (`index-*.css`) | 56,92 kB / 11,44 gzip | 69,96 kB / 13,73 gzip (+13 kB: `stats.css` och `week.css`, flera äldre regler är nu oanvända och kan rensas) |
| JS (`index-*.js`) | 520,62 kB / 157,59 gzip | 528,86 kB / 160,11 gzip |

Skärmdumpar: `…/scratchpad/design2b/before/` och `after/`, filnamn `<läge>-<skärm>[-forsta|-fel|-laddar]-<bredd>-<tema>.png` (lägen `ny`, `veteran`, `data`; `forsta` = första skärmen med menyn, utan `forsta` = hela sidan utan fast meny; `data-prestation-ark-…` = prestationsarket). Skriptet `design2b/shots2b.cjs <utkatalog> <web-rot> [snabb]` startar eget mock-/preview-par. Mätvärdena i `metrics.json`.

### Kvar
* Hjältekortet är ~560 px: på 390 × 844 syns hjälten och nivån utan scroll men streak/dagens mål först efter en liten scroll. Kandidat: nivå och streak i en gemensam rad.
* Äldre CSS i `styles.css` för det gamla Statistik/Vecka (`.level-card`, `.tile`-varianter, `.err-*`, `.weak-*`) kan rensas när alla varv är ihopslagna.
* Prestationsikonerna är samma medalj för alla (ingen egen ikon per prestation).
* Mikrointeraktioner (ringarna som fylls i, tal som räknas upp) är inte gjorda; ringarna använder primitivens befintliga fyllnadsanimation.

## 10. Varv 2C: Samlingar, Mina ord, Böj verbet, Inställningar

Allt här är additivt: inga tokens eller primitiver ändrades. Ny CSS ligger i `web/src/screens/collections.css` (Samlingar och Mina ord), `settings.css` och `conjugate.css` (omskriven). Nya komponenter: `components/Icons2C.tsx` (egna ikoner, **inte** i `ui/Icon.tsx`-registret, så att varven slås ihop utan konflikt; `trackIcon(slug)` ger spårets ikon), `components/SettingsRows.tsx` (`Group`, `Row`, `GroupRow`, `SwitchRow`, `ActionRow`). `SettingsSection` och `NumberStepper` fick ny markup men samma roller, id:n och namn.

**Beslut**
* **Samlingar** är ett bibliotek: `Card` per samling med `ProgressRing` (behärskning, procent i ringen, spårets ikon i ringen för grammatik), den tvåfärgade stapeln (inlärda/sedda) och "Träna bara den här". Vald samling: 2 px accentram, tonad yta och `Badge` "Vald" (form + ord, inte bara färg), plus ett band överst "Övar just nu". Grammatikspår är tätare kort (stapel och en kort "Träna"-knapp på samma rad; knappen har `aria-label="Träna bara den här"`). **Svagaste först**: svaga spår (< 80 % rätt de senaste 30 dagarna, ur `/stats/grammar`) får `Badge` "Svag punkt · N % rätt" och en rad "Svagaste först: …" överst i Grammatik som startar spåret. Ordningen på spåren är fast (e2e och minnet förlitar sig på den). Mina ord och Böj verbet är genvägskort överst (Böj verbet som hjältekort). Skelett vid laddning med kortens mått; tomt läge för Mina ord förklarar hur man sparar. Sök/filter byggdes inte: 13 kort är för få för att motivera det.
* **Mina ord**: hjältekort med antal (stapel mot 500) och en stor primärknapp, sedan en lista där varje ord är en rad: seriford, ordklass som `Badge`, översättning, antal meningar. Hela raden öppnar ordboken; papperskorgen (56 × rad) öppnar ett **`Sheet` med bekräftelse** ("Ta bort X?", "Ta bort ordet" / "Behåll"). Förut raderades ordet direkt. Tomt läge: tre numrerade steg.
* **Böj verbet**: tempusval som **chips** (radiogrupp, hela chipet är tryckytan, "Svag punkt" som `Badge`, beskrivningen av valt tempus i en panel under; den fulla beskrivningen finns också som `sr-only` i varje chip). Chipsen **radbryts** i stället för att scrolla i sidled: `ios.test.ts` förbjuder horisontella scroll-containrar (kantgesten för bakåt, se docs/IOS.md). Uppgiften är ett kort med verbet stort (2,35 rem serif), betydelse, tempus- och personbricka. Svaret är ett lugnt kort (rätt = grönt och poppande ikon + konfetti, nästan = orange, fel = mjuk korall, aldrig skakning) med rätt form stort och, vid fel accent eller tryckfel, **de tecken som skilde markerade** (`<mark>`, understrykning, inte bara färg). Slutet: ring med andel rätt, konfetti om minst hälften, "Alla rätt!"/"Klart!", missade former som kort.
* **Inställningar**: samma fem avsnitt, id:n (`ovning`, `utseende`, `konto`, `data`, `ovrigt`), hash-länkar och kv-minne som förut (`lib/settingsSections.ts` är orörd), men varje avsnitt är ett kort med ikon, titel och en **sammanfattningsrad** ("10 meningar per runda · mål 100 p", "Mörkt · Gul · ljud på", e-postadressen …) som ritas som `::after` på knappen (så att `h2`-texten förblir exakt titeln och e2e kan läsa den). Innehållet är iOS-lika grupper: liten versalrubrik över en rundad `--surface-2`-lista med rader (etikett till vänster, kontroll till höger, hjälptext under, 56 px). På (< 360 px) hamnar kontrollen under etiketten. **Brytare** (`role="switch"`, `aria-checked`, hela raden är tryckytan, läget syns på reglagets läge och en bock/ett streck i det): Översättning på frågan, Varför kortet kom med, Ljud (förut segment "Visa/Dölj" och "På/Av"). Segment kvar där valet inte är på/av (Accenter, Tema, Språk). Sällan använda val (högst repetitioner per runda och dag, nya per dag, målretention, röst) ligger i en hopfälld "Fler övningsval". Konto/Data: handlingar är `ActionRow` (ikon, text, pil; `tone="danger"` för Radera). Rubriknivåerna är oförändrade (exakt fem `h2`; `h3` för Nivå, AI-förklaringar, Dolda meningar, Exportera till Anki).

**Ändrade e2e-skript (medvetet)**: `e2e-keys` och `e2e-smart` använder `getByRole('switch', …)` i stället för grupp + Visa/Dölj; `e2e-words` bekräftar raderingen i arket (och provar "Behåll"); `e2e-account` öppnar "Fler övningsval" före fältet "Högst så många repetitioner per runda"; `e2e-settings` väntar på `#goal` i stället för `#newpd` (hopfälld), kontrollerar de tre brytarna och har budgeten **2,3** skärmhöjder (var 2,6; kommentaren om höjd budget är borttagen).

**Mått** (Chromium, iPhone 15-emulering, mocken; sidhöjd i px, före → efter)

| Skärm | 390 × 844 | 320 × 568 |
|---|---|---|
| Samlingar (veteran, utan sparade ord) | 3 755 → 3 265 (−13 %) | 3 876 → 3 472 (−10 %) |
| Samlingar med Mina ord och vald samling | 3 938 → 3 480 | 4 107 → 3 699 |
| Mina ord med 9 ord | 1 457 → 1 400 | 1 637 → 1 546 |
| Mina ord, tomt | 844 → 844 (ryms) | 568 → 802 (tre steg + knapp, scrollar) |
| Böj verbet, val av tempus | 1 299 → 888 (−32 %) | 1 474 → 909 (−38 %) |
| Inställningar, standard, bekräftad e-post (`e2e-settings`) | 2,50 → 2,27 skärmhöjder | 3,71 skärmhöjder (2 110 px) |
| Inställningar, obekräftad e-post (Konto tvingas öppet) | 2 706 → 2 634 | 3 036 → 2 968 |
| Inställningar, alla avsnitt öppna | 4 864 → 4 911 | 5 462 → 5 577 |

Skärmdumpar före/efter: `…/scratchpad/design2c/before|after/<bredd>-<tema>-<id>.png` (`f` = nytt konto, `v` = veteran; `shots2c.cjs` i samma katalog tar dem).

**Skuld och förslag**: Samlingar är fortfarande 3,9 skärmhöjder (tio grammatikkort); nästa steg är att fälla ihop grammatikspår utan svar bakom en rad "Visa alla tio". "Starta runda" i Böj verbet ligger under chipsen på 320 × 568 (scrollar); gör den till en fast knapp. Brytarnas fjäder och bockens form är inte provade på riktig iOS. `ReminderSettings`, `AnkiExport` och `DeviceStorage` har bara fått ny yta via CSS, inte egen radmarkup.

Bundle efter varv 2C (vite): JS 531,03 kB / 161,43 gzip (+10,4 kB mot varv 1), CSS 73,40 kB / 14,06 gzip (+16,5 kB; ny CSS för Samlingar, Inställningar och Böj verbet), förhämtning 1 718,95 KiB (+26 KiB). `npm test` 897 gröna, hela `npm run e2e` grön (e2e-smart föll en gång på att Hem inte hunnit rita under last, grön vid omkörning), `e2e-real` och `e2e-real-learning` gröna mot riktig backend i Production.

## Varv 2D: första intrycket (Logga in, onboarding, nivåtest, app-skal)

Ägs av D5. Egna filer: `web/src/auth.css`, `onboarding.css`, `shell.css` (importeras i `main.tsx` efter `styles.css`; `ios.test.ts` kontrollerar dem med samma regler som `styles.css`). Inga tokens eller primitiver ändrade; bara tillägg.

**Nytt (additivt)**
* `components/Illustrations.tsx`: inline-SVG-illustrationer i identitetens språk (papper, bläck, saffran, luckan): `IllusMail`, `IllusLost` (404, ogiltig länk), `IllusOffline` (felskärm), `IllusStairs` (nivåtest), `IllusGapEmpty` (tomt läge, fritt att använda i `EmptyState icon=`), `IllusWelcome`, samt `GapSentence` (gap-demon "Yo ___ español.": luckan väntar, ordet landar med fjäder; statiskt ifylld vid reducerad rörelse). Färgerna kommer från `.il-*` i onboarding.css, så de följer tema och accent.
* `components/IconsOnboarding.tsx` (registrerade i `ICONS`): `eye`, `eye-off`, `share` (iOS Dela), `add-square`, `mail`, `clock`, `heart`, `alert`, `key`, `home-fill`.
* `components/PasswordField.tsx`: lösenordsfält med Visa/Dölj (`aria-pressed`; knappen heter bara "Visa" så att `getByLabel('Lösenord')` är entydigt), `passwordrules` för Safari, `new-password`/`current-password`.
* `lib/authMessages.ts`: vänliga texter (nätfel, för många försök, e-postkontroll) för formulären.
* `components/ErrorBoundary.tsx` och `screens/NotFound.tsx`: felskärm och 404 (tidigare omdirigerades okända adresser tyst till `/`).
* Klasser: `.af` (fält), `.auth-*` (auth-sidor), `.tip` (tips-kort: e-postbekräftelse, hemskärm; behåller `.verify` för e2e), `.steps` (numrerade bildsteg), `.ob-*` (förstagångsläge), `.pl-*` (nivåtest), `.about-*`, `.gs` (gap-demo), `.il-*`, `.shell-center`.

**Beslut**
* Logga in/Skapa konto: loggan centrerad (understrecket ritas som saffransstreck, texten `_` finns kvar), välkomstkort med animerad gap-demo, serifrubrik, segment med accentram på vald flik, 54 px-fält 16 px, `noValidate` med egna vänliga fel (ett enda `role=alert`, ikon + text), Visa/Dölj, inbjudningsnotis (key-ikon) och kodfält vid invite, stängd registrering som mjukt kort. Demo-inloggning visas medvetet inte (e2e-demo kräver att inloggningssidan inte avslöjar att ett demokonto finns). Integritet/villkor: sidorna finns inte, ingen länk.
* Glömt/återställ/länkfel/spärr: samma skal (`PublicPage` med `art`), illustration, `PasswordField`, en primär knapp.
* Förstagångsläget: hälsning först, demo med tre svarsalternativ (visas från 760 px höjd; valet "trycks" och luckan fylls), ett hjältekort med tre punkter (ikon + mening) och "Börja" 64 px, nivåfrågan som kort med trappa. Under 600 px höjd visas bara hälsning, första punkten och "Börja" (e2e-first: "Börja" ovanför menyn på 659 och 568 px).
* EmailBanner/InstallHint: `.tip`-kort med ikonplatta. EmailBanner kan döljas (tills appen laddas om). InstallHint på iPhone: tre numrerade steg med riktiga ikoner (Dela, Lägg till på hemskärmen, Lägg till) och en rad om varför.
* Nivåtest: egen lugn upplevelse (`.pl`): intro med trappa och två punkter, framsteg som stapel + "n av N", frågekort, "Vet inte" som textknapp, resultat som hjältekort (≈ ord, CEFR, återhållen konfetti) och två tydliga val.
* App-skal: menyn är 94 % täckande med 22 px blur (innehåll skymtar inte igenom) och en mjuk övertoning upp mot sidan, aktiv flik = pill med accentram som studsar in, 56 px tryckyta. Sidövergång: `.app > main.page` får en 220 ms uppfade (bara transform/opacity, `backwards` så inget transform blir kvar). 404 och felskärm med illustration och väg tillbaka.
* Om-sidan: hjältekort med illustration och logga; källor som kort.

## Varv 3A: Hem (veteran), Samlingar och Om-sidans version (E1)

Egna filer: `web/src/screens/home.css` (ny; all Hem-CSS flyttad dit från `styles.css`, tokenbaserad), `collections.css` (omskriven för biblioteket), `about.css` (ny). Inga nya tokens eller primitiver. Det som togs bort ur `styles.css`: `.home-*`, `.hero-*`, `.stats-row`, `.stat-lab`, `.smart-*`, `.own-*`, `.seg.modes`, `.game-strip`/`.gs-*`/`.game-below`, `.shield-line`, `.coll-row`, `.more-link`, `.placement-row`, `.goal-card`/`.words-card`, `.gain`, `.skeleton-card`, död kod `.gap-demo*`, `dl.version`. `.active-chip`, `.shield-note`, `.coll-section` (finns nu i både home.css och collections.css, identiskt) och `.placement-card` ligger kvar i `styles.css`/respektive fil eftersom andra skärmar använder dem.

**Hem (veteranvyn)**
* Hjältekortet: Dagens runda är oförändrat dominerande. Spelraden (`GameStrip`, ny prop `streak`) har nu streak och nivå på samma rad (streakpillen till vänster, nivå, stapel och "poäng till nästa nivå" till höger), veckoprickarna under. På smala/låga skärmar (`COMPACT_QUERY`) ligger streaken kvar i övre raden som förut, och spelraden flyttar under kortet. Streaken visas också i övre raden när spelraden saknas (inga poäng än).
* "Välj själv": rubrik med ett litet `?` (`data-testid="own-help"`, `aria-label="Vad är läge och samling?"`) som öppnar ett ark (`Sheet`, `own-help-sheet`) med förklaringen och en rad per läge. Lägesväljaren är en rad med ikon över etikett från 375 px bredd (fem lägen; fyra från 360), annars som förut 3 + 2. "Övar: …"-brickan och "Alla samlingar" oförändrade. "Starta runda · N kort" och "Träna mina svåra ord" är sekundära rader (`.own-row`, 48 px, ikon, text, pil), inte `btn-primary`.
* Nivåtestet (när det inte är gjort) är en kompakt `lrow` (`placement-card`, h2 "Hitta din nivå", "Ett kort test, under 5 minuter."); efter testet en `ListRow` (`placement-row`). Förstagångsvyns stora kort är oförändrat.
* "Dagens mål" ligger nu i samma kort som "Inlärda ord" (avdelare mellan; `daily-goal` kvar). Samlingsraderna på Hem visar namn, procent och stapel (detaljerna "inlärda X av Y" finns i radens `aria-label` och på Samlingar).
* Inline-stilar i `Home.tsx` ersatta med klasser.

**Samlingar**
* "Mina ord" och "Böj verbet" är kompakta `ListRow`-rader överst (ikon, titel, en kort rad text, pil; hela raden är länken; `coll-mina-ord`, `coll-mina-ord-empty`, `conj-card` sitter nu på själva länken; sektionerna `mywords-section`/`conj-section` finns kvar, `conj-h` är en `sr-only` h2). "Träna dessa ord" och "Visa och ta bort ord" nås via Mina ord-sidan.
* Biblioteket (Ordförråd) kommer direkt under, ett kort per samling: ring, namn, kort "Träna"-knapp (`aria-label="Träna bara den här"`) på en rad, förklaring, stapel och "inlärda X av Y meningar · sedda Z" under. Samma kort för grammatikspåren.
* Grammatik: tre spår syns (det valda, sedan de svagaste, sedan i fast ordning), resten bakom en knapp "Visa alla 10" / "Visa färre" (`gram-toggle`, `aria-expanded`, `aria-controls`). Ersätter raden "Svagaste först" (den svaga punkten visas som märke på kortet).

**Om-sidan:** versionsraden är nu `Group`/`Row` från `SettingsRows` (samma stil som Inställningar; `version`, `version-app`, `version-server` kvar), värdena högerställda och radbrytande på 320 px.

**Medvetna ändringar i e2e-skripten:** `e2e-design` (Hem ≤ 2,5 skärmhöjder, ny kontroll av streak/nivå på samma rad, lägesväljare ≤ 76 px och inget förklaringsstycke, Samlingar ≤ 2,2 skärmhöjder, kompakta rader, tre grammatikspår), `e2e-first` (förklaringen kontrolleras i arket), `e2e-grammar` (tre spår syns, `gram-toggle` fäller ut alla tio), `e2e-conjugate` (länken `Öva böjning` är raden själv), `e2e-account` (Hem visar procent, detaljerna i etiketten; "Träna bara den här" som knapproll), `e2e-dictate` (fem lägen på en rad från 375 px).

**Mått (Chromium, iPhone 15-emulering, mocken; helsidans `scrollHeight`)**

| Skärm | Före | Efter |
|---|---|---|
| Hem 390 × 844 | 2 361 px = 2,80 skärmhöjder | 2 045 px = 2,42 (−0,38) |
| Hem 320 × 568 | 2 522 px | 2 233 px |
| Samlingar 390 × 844 (veteran) | 3 368 px = 3,99 | 1 588 px = 1,88 (nytt konto 3 268 → 1 488) |
| Samlingar 320 × 568 | 3 587 px | 1 794 px |
| Om 390 × 844 | 1 267 px | 1 339 px (versionsraderna är högre, två rader à 56 px) |

På Hem syns streak, nivå, vecka och "Dagens runda" ovanför menyn på 390 × 844 (Dagens runda slutar vid 328 px, nivåraden vid 419 px, menyn börjar vid 770 px).

**Skuld**
* Hem på 320 × 568 är fortfarande 3,9 skärmhöjder (menyn, nivåraden och e-postbanner/hemskärmstips ligger under Dagens runda av avsikt); nästa steg vore att fälla ihop banners till en rad.
* "Nivå 14 · Samtalspartner" bryts över två rader bredvid streakpillen på 390 px; kortare nivånamn eller en liten streakpill utan etikett vore renare.
* Nivåtestets intro (förstagångsvyn) och rundans/andras skärmar är orörda.

## Varv 3C: prestanda, bundle och tillgänglighet (E3)

Tekniskt lyft utan visuell förändring. Egna filer: `web/src/lib/lazyScreens.ts`, `components/RouteFallback.tsx`, `components/RouteA11y.tsx`, `src/fonts.css`, `scripts/css-unused.mjs`, `scripts/a11y-rules.cjs`, `scripts/e2e-a11y-audit.cjs`, `scripts/e2e-chunks.cjs`.

**Mätning** (`vite build`; `scripts/e2e`-mocken; Chromium med iPhone 13-emulering, CPU 4× nedstrypt, Slow 4G via CDP: 1,6 Mbit/s ned, 150 ms latens; kall cache, service worker avstängd; 5 körningar efter en uppvärmning, median; servern gzippar som produktion. Mätskriptet ligger i sessionens scratchpad, inte i repot, eftersom det är engångsverktyg).

| | Före | Efter |
|---|---|---|
| JS som laddas vid start (rå / gzip) | 538,6 / 162,1 KiB (en chunk) | 422 / 134 KiB (index 129, vendor 252, Icons 37, delad 4) |
| CSS vid start (rå / gzip) | 115,0 / 21,1 KiB | 78,6 / 15,0 KiB |
| Antal JS-chunkar | 1 (+ workbox-window) | 23 (14 skärmar och delar i egna chunkar) |
| Precache (service worker) | 33 poster, 1 782 KiB | 46 poster, 1 278 KiB (kyrilliska, grekiska och vietnamesiska typsnitt borta) |
| Hem, tid till interaktiv (knappen "Starta runda" syns) | 2 118 ms (2 140 / 2 096) | 1 871 ms (1 889 / 1 852), −12 % |
| Runda, tid till interaktiv (fältet syns) | 2 146 ms (2 136 / 2 155) | 1 767 ms (1 783 / 1 751), −18 % |
| FCP Hem / Runda | 1 476 / 1 430 ms | 1 284 / 1 298 ms |
| LCP Hem / Runda (proxy: Chromiums `largest-contentful-paint`) | 1 874 / 1 894 ms | 1 698 / 1 826 ms |
| Överförda byte till interaktiv (Hem) | 203 kB | 172 kB |
| CLS Hem / Runda | 0,0229 / 0,0004 | oförändrat (0,0229 / 0,0004) |
| Långa uppgifter (summa över 50 ms) före interaktiv, Hem | 110–121 ms | 82–84 ms |

Det som återstår är bandbredd och rundturer: HTML, JS och CSS, därefter typsnitten och API-svaren. Försök som **inte** gav något och därför inte är med: `<link rel="preload">` för typsnitten (långsammare: fonterna tävlar med JS om bandbredden, Hem 2 695 ms), och byte av Source Serif 4 till varianten utan `opsz`-axeln (−71 kB per fil men ingen mätbar skillnad i tid till interaktiv, eftersom typsnitten visas med `font-display: swap`; ändrar dessutom utseendet på rubrikerna). **CLS 0,023 på Hem** kommer från att huvudkortet byter från skelett (236 px) till riktigt innehåll med nivåraden (`.game-strip`), vilket flyttar "Eget val"-kortet. Det är Hems utseende (E1): ge skelettet samma höjd som innehållet så försvinner det.

**Lazy loading** (`lib/lazyScreens.ts`, `App.tsx`). Hem, Rundan, Inloggningen och 404 ligger i huvudchunken. Statistik, Vecka, Inställningar, Böj verbet, Mina ord, Placering, Om, Samlingar, Rapporter, Glömt/Återställ lösenord, e-postlänkar och Verifiera-spärren är egna chunkar (`React.lazy`) med `Suspense`. Skelettet (`RouteFallback`) har samma yttre mått som en skärm, menyn på plats och `role="status"` "Laddar…". `chunk()` gör ett omförsök efter 400 ms. När Hem/Rundan är igång förhämtas övriga chunkar i tur och ordning i webbläsarens lediga tid (`prefetchScreens`, hoppar över Data Saver och 2G), så att nästa navigering är omedelbar. React, React DOM och routern ligger i en egen `vendor`-chunk (`build.rolldownOptions.output.codeSplitting`): en ny version av appen ändrar bara appens chunkar, och webbläsarens cache behåller de ca 250 KiB som inte ändrats. Tid till interaktiv är oförändrad av det (mätt), det är en cachevinst vid nästa deploy.

**Offline och uppdatering.** `globPatterns` i `vite.config.ts` täcker redan alla `*.js` och `*.css`, så precachen innehåller varje chunk (kontrolleras av `e2e-chunks`: alla 23 JS- och 6 CSS-filer finns i precachen, och en djuplänk till Statistik startar offline, liksom navigering vidare till Samlingar). `registerType: 'prompt'` är oförändrat: en ny version väntar tills användaren trycker "Uppdatera nu". Den gamla versionen fortsätter under tiden att servera sina egna chunkar ur sin gamla precache, så en öppen flik får ingen vit skärm av en ny deploy. Det som återstår är tre fall, alla fångas av `ErrorBoundary` (se nedan): (1) en flik öppen mot en gammal version utan service worker när chunken är borta, (2) en annan flik har tagit den nya versionen i bruk och rensat den gamla precachen, (3) offline utan precache.

**Chunkfel** (`components/ErrorBoundary.tsx`). `isChunkError` känner igen webbläsarnas felmeddelanden (Chromium, Safari, Firefox, Vite). Då visas "Sidan kunde inte hämtas" med "Ladda om" och "Till startsidan" (`data-testid="crash" data-kind="chunk"`), inte den generella "Något gick snett". "Ladda om" tar en väntande ny version i bruk om det finns en (`updates.apply()`), annars laddas sidan om; vid felet ber appen service workern kolla efter en ny version. `ErrorBoundary` får `resetKey` (sökvägen) så att felet släpps vid sidbyte och ett trasigt val inte låser resten av appen. Provas av `e2e-chunks.cjs`: blockerad chunk, server som svarar `index.html` i stället för JS (typiskt efter deploy), "Ladda om" när nätet är tillbaka, skelett vid långsam chunk.

**CSS.** `scripts/css-unused.mjs` (`npm run css:unused`; `--write` tar bort) korsrefererar klassnamn i `src/**/*.css` mot `src/**/*.{ts,tsx}` (utan kommentarer och testfiler) och `index.html`; dynamiska namn (`k${n}`, `chip-${x}`) skyddar alla klasser med samma prefix, och en regel tas bara bort när alla dess selektorer är döda. Varv 1 och 2 hade redan gjort det mesta (`.level-card`, `.err-*`, `.weak-*`, `.coverage-*` används alla); borttaget är 36 döda regler (`.gap-demo*`, `.pair`, `.word-*`, `.list-row`, `.wk-big` m.fl., ca 3,5 kB). Den stora vinsten är i stället att skärmarnas CSS (`stats.css`, `settings.css`, `week.css`, `conjugate.css`, `collections.css`) följer sin chunk och inte längre laddas på Hem (−36 KiB), och att `src/fonts.css` bara har latin och latin-ext (blocken kopierade ur Fontsource, `unicode-range` oförändrad): −420 kB i precachen och −5 kB CSS. Saknas ett tecken faller det på systemtypsnittet.

**Tillgänglighet.** Strukturerad granskning av alla skärmar (Logga in, Glömt lösenord, Om, 404, Hem, Samlingar, Mina ord, Böj verbet, Statistik, Vecka, Placering, Inställningar med alla avsnitt öppna, Runda Skriv/Flerval/Lyssna) i mörkt och ljust, 390 och 320 px, med egna regler (`scripts/a11y-rules.cjs`, inget axe-core): bilder utan alt, `role=img` och svg utan namn, knappar/länkar/flikar utan namn, fält utan etikett, dubbla id, exakt en h1 och inga rubrikhopp, `tabindex` > 0, `aria-hidden` med fokuserbart innehåll, exakt ett `main`, `nav` med etikett bland flera, `aria-*`-referenser som pekar på inget, `lang` och titel, tryckytor under 44 px (löpande textlänkar undantagna) och horisontell scroll. `e2e-a11y-audit.cjs` provar dessutom rot-storlek 14/23/31 px på alla skärmar, tangentbord (Tab runt hela sidan, fokusring på varje mål, Shift+Tab), Mer-arkets fokusfälla (25 steg framåt och bakåt, Escape, fokus tillbaka, `inert`), live-region för svarsfeedbacken och reducerad rörelse (inga oändliga animationer). Kontrasten i de tre temablocken låses redan av `lib/contrast.test.ts`.

Hittat och åtgärdat (minimal diff):
* Placering, Rundans laddnings-/fel-/tomvyer, Rundans slutvy och Rapporter saknade `main`-landmärke (`<div className="screen">` → `<main>`).
* Rundan saknade h1 (nu `<h1 className="sr-only">Runda</h1>`; skärmläsaren får en rubrik att navigera till).
* Samlingar hade h1 → h3 ("Mina ord"); nu h2.
* Ingen "Hoppa till innehållet" (`SkipLink`, första fokusmålet, syns bara vid fokus, flyttar fokus till `main`).
* Sidtiteln var alltid "Hueco": `RouteA11y` sätter "Skärm · Hueco" per sida (Hem heter fortfarande "Hueco").
* Efter navigering låg fokus kvar i ett element som försvunnit: `RouteA11y` flyttar det till sidans h1 (om skärmen inte själv satt fokus, t.ex. i ett fält på rundan).
* Ett misslyckat lazy-fall gav inget val: se Chunkfel ovan.

Redan bra (ingen ändring): Sheet är `role="dialog" aria-modal`, fokusfälla, `inert` på resten, Escape och fokus tillbaka; toasts är `role="status"`; svarsbanderollen ligger i en live-region; alla ikonknappar har namn; alla fält har etikett; inga dubbla id; ingen `tabindex` över 0.

**Kräver beslut / återstår**
* Hems CLS 0,023 (skelettets höjd mot det riktiga huvudkortet): åtgärdas av den som äger Hem (E1).
* Typsnittsfilerna är det största på Hem efter JS (Source Serif 4 latin 122 kB). `font-display: swap` gör att de inte blockerar, så ingen åtgärd rekommenderas; en variant utan `opsz` skulle ändra rubrikernas utseende utan mätbar vinst.
* "Hoppa till innehållet" är mest till nytta för tangentbord på iPad/dator (menyn ligger sist i DOM); VoiceOver-användare har landmärkesrotorn. Behåll eller ta bort är en smaksak.
* Kan inte provas utan riktig enhet: VoiceOver/TalkBack-ljudet, Safari-beteendet vid saknad chunk, faktisk nätprestanda på iPhone (mätningarna är Chromium med strypning).
* `prefetchScreens` hämtar ca 110 KiB JS (gzip ca 40) och 30 KiB CSS i bakgrunden efter start. På mätta nät kan det vägas mot Data Saver-kollen som redan finns.

## Varv 3B: rörelse, mikrointeraktioner och belöningsögonblick (E2)

Gäller Rundan (`Round*.tsx`, `round.css`), nivåtestet (`Placement.tsx`) och ett gemensamt rörelsesystem. Ny delad CSS ligger i `web/src/motion.css` (importeras i `main.tsx` efter `shell.css`; `ios.test.ts` kontrollerar den som alla andra css-filer). Tokens och primitiver är bara utökade additivt: `ui/motion.tsx` (`CountUp`, `motionOk`, `wait`, exporterade från `ui/index.ts`) och `Confetti` fick propen `below`. Inga nya npm-paket, inga externa resurser, API-kontraktet oförändrat.

### Rörelseregler (gäller allt som läggs till; `src/motion.test.ts` vaktar dem)
1. All rörelse bakom `@media (prefers-reduced-motion: no-preference)`. Vid reducerad rörelse sker ingen animation alls och inga avsiktliga väntetider (svaret går direkt till feedbacken). JS frågar samma sak med `motionOk()`.
2. Keyframes animerar bara `transform` och `opacity` (testet kontrollerar `motion.css` och `rise-fill`). Mätare fylls med `transform: scaleX()`, aldrig `width`. Undantag som redan fanns: `ProgressRing` (stroke-dashoffset) och `.bar > div` på andra skärmar. Alternativens tillståndsbyte vid svar är en övergång (inte keyframes) som även ändrar `box-shadow`.
3. Ingen `translateX` (sidscroll, kantgesten för bakåt) och ingen slump: samma bild varje gång, så att e2e och skärmdumpar är jämförbara.
4. Animationer döljer aldrig information. Utfall står alltid som text; dekorativa lager är `aria-hidden`.
5. Ingen hover (`:active` får användas).

### Det som är nytt
* **Svar med utgång** (Round.tsx `answer`): Flerval visar valet i 420 ms innan feedbacken (valt rätt lyfts och blir grönt; valt fel sjunker och dämpas mjukt, aldrig skakning; det rätta alternativet markeras; övriga tonas ned). Övriga lägen tonar ut kortet på 170 ms. Dubbeltryck under tiden ignoreras (`answering`-ref, testat i `e2e-motion`). Vid reducerad rörelse väntar inget.
* **Kortbyte**: barnen glider in efter varandra (20–110 ms mellanrum) och ut på 150 ms (`.screen.leaving`, som förut). Samma mönster som delat `.mo-stage` i `motion.css`, använt av **nivåtestet** (Placement): valt alternativ markeras neutralt (testet ger ingen rätt/fel-återkoppling) i 190 ms, kortet tonas ut, nästa glider in med alternativen i tur och ordning. Vid reducerad rörelse byts frågan direkt.
* **Tal som räknas upp** (`CountUp`): den riktiga DOM-texten är alltid slutvärdet (skärmläsare, sökning och e2e läser den direkt); under uppräkningen görs bara textens färg genomskinlig och ett `::after`-lager med samma plats visar `data-now` (alternativtext `""` så att det inte läses två gånger). Används på poängbrickan (`points-earned`), behärskningsraden (`reward-line`: 50 → 75), rundans slutring, poängen i slutet (`done-big`) och `+N poäng` i belöningen. Ingen layoutändring.
* **Feedbackens belöningsögonblick** (RoundFeedback): kompositionen centreras i det lediga (`.fb-center`: meningen och översättningen mitt på sidan i stället för klistrade mot kortet) och under meningen kommer ett kort (`word-rise`) med ordet (lemma, serif), en **"Nytt ord"**-bricka (första gången kortet ses och svaret är rätt) och en behärskningsmätare som fylls från förra nivån till den nya, med procenten som räknas upp. Kortets plats (`fb-rise-slot`, 112 px) är reserverad från början så att inget flyttar sig när servern svarat. Fel svar: platsen är tom, vyn är lugn. Förstarundan (`simple`) har inget belöningskort. På låga skärmar (≤ 640 px) krymper kortet till en rad ("Behärskning 50 → 75 %" med ordet) så att allt ryms. Raden bär fortfarande `data-testid="reward-line"`.
* **Kombon** ("3 i rad"): flamman poppar och tänds (`flame-on`), och en medelstark haptik (`impact medium`) ges när raden blir tre. På slutskärmen tänds streakflamman (`flame-lit`, ikon + en ring som sprider sig).
* **Konfetti** (3B-skulden): utfallskortets konfetti sprutar nu *under* kortet (`<Confetti below />`, `top: 100%`) ut i den lediga ytan och täcker aldrig texten. Under 640 px höjd utelämnas den (där är ytan under kortet meningen).
* **Prestations-toast** (`ach-toast`, `RoundReward.tsx`): när en prestation låses upp glider en bricka upp över knapparna (4,2 s, en i taget), med haptik (`notification success`). Dekorativ och `aria-hidden`; uppgiften står som text i rundans belöning (`reward-achievement`). Ritas inte vid reducerad rörelse. Medvetet inte klassen `.toast` (e2e läser `.toast` på andra ställen).
* **Slutskärmarna**: rundsammanfattningen och **första rundans slut** delar nu stil: ring, rubrik, poängen stora (uppräknade), brickor (rätt/svåra/missade; första rundan visar bara dem som är större än noll) och rundans belöning som kort (prestation med medalj som poppar, nivåkort med `+N poäng` och mätare som fylls med `scaleX`, streak med flamma). Testid:n är oförändrade; `first-points` är nytt (visas bara när poäng finns, alltså aldrig offline).
* **Haptik** (`platform/haptics`, no-op på iOS-webben): svar (fanns), val i nivåtestet (`selection`), kombon tänds (`impact medium`), prestation (`notification success`), bra runda (`notification success`).
* **Skelett**: shimmer fanns redan (`.skeleton::after`, translateX *inuti* ett `overflow: hidden`-element, ger alltså ingen sidscroll) och används av rundans laddning; oförändrat.

### Skulden från 2A, avklarad
* **Översätt/Diktamen på 320 × 568**: fråga och feedback ryms utan scroll (mätt 1,5 s efter svaret, ett kort; före: Översätt fråga 590, Översätt feedback 831, Diktamen fråga 568, Diktamen feedback 862 px; efter: 568 / 568 / 568 / 568; `e2e-motion` kontrollerar tre olika kort per läge). Uppgiftsmeningen är en rad (18,9 px), utfallskortet och jämförelsen tätare, tipsraden och den långa förklaringen under Översätt-jämförelsen utgår under 640 px höjd (färgförklaringen och själva jämförelsen finns kvar). I **Översätt och Diktamen** under 640 px flyttas den upprepade meningen, översättningen och rubriken ovanför jämförelsen ur bild (visuellt dolda med `sr-only`-mönstret, så de finns kvar i skärmläsarträdet och a11y-kontrollerna håller; jämförelsens rad visar samma mening). I Översätt och Diktamen är belöningen alltid en rad (även på höga skärmar) så att feedbacken inte växer. Gränsen: en mening med mer än två radbrytningar i båda jämförelseraderna kan fortfarande skrolla några pixlar.
* **Konfetti över texten**: se ovan.
* **Första rundans slut**: se ovan.
* **Enhetstest för kombon**: `lib/combo.ts` (`comboOf`, flyttad ur `Round.tsx`) och `lib/combo.test.ts` (8 fall).

### Test
* `src/motion.test.ts` (6): keyframes bara transform/opacity, ingen translateX, ingen `Math.random` i rörelsekoden, `animation` bara inom `no-preference`, toasten dold vid reduce och `aria-hidden`.
* `scripts/e2e-motion.cjs` (nytt, ingår i `npm run e2e`): reveal för fel svar och rätta svaret, dubbeltryck, slutvärdet som text under uppräkningen, konfettin under kortet, belöningskortet utan förskjutning och CLS, reducerad rörelse (ingen reveal, ingen cu-run, ingen konfetti, ingen toast, inga CSS-animationer), 320 × 568 för Översätt/Diktamen, nivåtestets in/ut (båda lägen), första rundans slut.
* Regler för e2e-skript som gäller även framåt: läs aldrig räknare direkt efter ett klick utan att vänta (uppräkningen har slutvärdet som text, men reveal tar 420 ms i Flerval); vänta ut animationer (`.cu-run`, `.mo-leave`) före geometrimätning.

### Mått (Chromium, iPhone 15-emulering, mocken)
| Mått | Före (f4ac2c3) | Efter |
|---|---|---|
| Översätt, fråga / feedback, 320 × 568 | 590 / 831 px (scroll) | **568 / 568** |
| Diktamen, feedback, 320 × 568 | 862 px | **568** (tre olika kort) |
| Diktamen, feedback, 390 × 844 | 878 px | 856 px (12 px scroll kvar; jämförelsen är utfallet) |
| Övriga feedbackvyer 390 × 844 och 320 × 568 | utan scroll | utan scroll (belöningsplatsen är reserverad) |
| CLS i hela rundflödet (alla lägen, båda storlekar, båda teman) | 0 | 0 (och < 0,02 i `e2e-motion`) |
| Meningen flyttar sig när belöningskortet kommer | – | 0 px (platsen reserverad) |
| JS (`index-*.js`) | 551,53 kB / 166,13 gzip | 555,90 kB / 168,99 gzip (+4,4 kB) |
| CSS (`index-*.css`) | 117,75 kB / 21,86 gzip | 129,57 kB / 23,86 gzip (+11,8 kB: `motion.css` och belöningar i `round.css`) |
| `npm test` | 904 | 918 (+8 `combo.test.ts`, +6 `motion.test.ts`) |

Skärmdumpar och frame-serier (scratchpad `…/design3b/`): `before/` och `after/` med `<bredd>-<tema>-<nr>-<vy>.png` (samma vyer som varv 2A, plus nya), och `after/frames/` + `before/frames/` med serier `<bredd>-<serie>-<nr>-<ms efter tryck>ms.png`: `a-flerval-ratt` (valt alternativ lyfts, feedbacken kommer in, konfetti och uppräkning), `b-flerval-fel` (valt sjunker, rätta svaret markeras), `c-kortbyte`, `d-skriv-ratt`, `e-runda-klar` (ring, poäng och prestations-toast), `f-forsta-klar` (första rundans slut), `g-nivatest` (nivåtestets frågebyte). Skript: `shots3b.cjs`, `frames.cjs`, `m320.cjs` (mått utan fullPage-skärmdump, som annars ändrar visningsytan och förvränger scrollmåttet), `sheet.py` (kontaktblad).

### Verifierat
`npx tsc --noEmit`, `npm test`, `npm run build`, hela `npm run e2e` (nu inklusive `e2e-motion`) och `e2e-real` + `e2e-real-learning` mot riktig backend i Production (egen Postgres, `Auth__RegistrationMode=open`, `Email__AllowLogProviderInProduction=true`): gröna. Ändrat e2e-skript (medvetet): `e2e-a11y` (Översätt på 320 × 568 *ska* inte längre kräva scroll, bara att "Fortsätt" syns).

### Kvar
* Haptiken, `backdrop-filter` och rörelsernas känsla (fjädrar, tid) är bara provade i Chromium; ingen riktig iPhone. Konfettin och toasten har inte setts med VoiceOver (toasten är `aria-hidden`).
* Reveal i Flerval lägger 420 ms mellan tryck och feedback (170 ms i övriga lägen). Är det för segt på riktig enhet är det en konstant i `Round.tsx` (`answerNow`).
* `ProgressRing` fyller fortfarande med `stroke-dashoffset` (inte transform); en transformbaserad ring kräver ett nytt primitiv.
* Home, Samlingar, Statistik och Vecka har inte fått `CountUp`; användningen är medvetet begränsad till rundan i det här varvet.
* Mycket långa meningar i Diktamen/Översätt på 320 × 568 kan skrolla några pixlar.

## Landningssida (L1)

Den första sidan en oinloggad besökare ser på `/`. Egen kod i `web/src/landing/` (ingenting av den ligger i appens huvudchunk utom `RootRoute.tsx`, ca 1 kB), egen CSS `landing.css` (allt under `.lp`, tokens från `styles.css`, så sidan följer mörkt/ljust och accentfärg).

### Vad som rörts utanför `web/src/landing/` (för enkel sammanslagning)
* **`web/src/App.tsx` (två rader):** `import { RootRoute } from './landing/RootRoute';` och rutten `/` är nu `<Route path="/" element={<RootRoute home={<Home />} />} />` (var `guard(<Home />)`). `RootRoute` lägger själv `RequireAuth` runt `home`, så om Home lazy-laddas i E3 räcker det att skicka in det elementet. Inget annat i App.tsx är ändrat.
* `web/src/screens/Login.tsx`: första fliken är Skapa konto om adressen har `?skapa=1` (landningssidans "Kom igång"). Stängd registrering växlar tillbaka till Logga in när servern svarat (befintlig effekt).
* `web/index.html`: title, description, canonical, Open Graph, Twitter-kort. `web/public/`: `robots.txt`, `sitemap.xml`, `og-image.png` (1200 × 630, 60 kB, genererad av `scripts/make-og.cjs`). `vite.config.ts`: `og-image.png` ur förhandscachen och `robots.txt`/`sitemap.xml`/`og-image.png` ur `navigateFallbackDenylist` (annars svarar service workern med appskalet). API:t (`UseStaticFiles` + `PwaCache`: `no-cache`) serverar filerna utan ändring i `src/`; CSP gäller bara HTML.
* e2e: `package.json` (`e2e-landing` efter onboarding), nya `scripts/e2e-landing.cjs` och `scripts/perf-landing.cjs`; `e2e-auth`, `e2e-demo`, `e2e-invite-real`, `e2e-real` klickar sig nu från landningssidan (de väntade förut omdirigering från `/` till inloggning); `e2e-ios-pwa` kräver att titeln *börjar* med "Hueco".

### Beslut
* **Routing.** `rootView(loggedIn, standalone)` (`logic.ts`, testad): inloggad = Hem; oinloggad i installerad app (`display-mode: standalone` eller iOS `navigator.standalone`) = direkt `/logga-in`, eftersom den som redan installerat appen inte behöver övertygas och ska landa i inloggningen utan ett extra steg; annars landningssidan. `start_url` är oförändrad (`/`). Direktlänkar och skyddade rutter är oförändrade.
* **Lazy chunk, inte statisk HTML.** Landningen är `lazy(() => import('./LandingPage'))`: 31,6 kB JS (8,9 gzip) + 33,7 kB CSS (7,3 gzip), laddas bara av oinloggade. Statisk HTML hade gett snabbare första paint men två källor till sanning (React-demon, rörelsen, temat) och en dubbel hydrering; mätt LCP är i nivå med inloggningssidan (se Mått).
* **Sanning först.** Allt som är fakta kommer ur `docs/` (ADR 0003/0010/0011/0012/0016/0018, README): FSRS-5 (R = 90 % vid intervallet, formeln är samma som `FsrsScheduler`), täckningströsklarna 50 → 56,2 %, 525 / 2 008 / 4 772 grundformer för 80 / 90 / 95 % (ADR 0012, "mätt på riktig data"), Dagens runda 60/20/20 (ADR 0016), streakskydd var sjunde dag högst två (ADR 0010), tio grammatikspår, fem lägen, Tatoeba (CC BY 2.0 FR) och Wiktionary via doozan/spanish_data (CC BY-SA 3.0), export/radera/Anki. Inga användarsiffror, omdömen, betyg, pressloggor eller pris (`e2e-landing` letar efter det). Ärligt sagt på sidan: tidig tillgång, översättningar och ordbok är på engelska, skärmbilderna är exempeldata, täckningen är en uppskattning ur undertexter och ingen tidsram lovas, läsläge och tal saknas. Demomeningarna är egna, inte ur Tatoeba.
* **Rörelse.** Allt som rör sig ligger i `prefers-reduced-motion: no-preference` och är bara `transform`/`opacity` (plus små färgövergångar i demon). Reducerad rörelse: inga animationer alls (`document.getAnimations()` = 0), allt innehåll syns direkt, demon är en still bild med rätt svar. Scroll-reveal (`useReveal`, IntersectionObserver) döljer bara inom `no-preference`; saknas IO visas allt. Parallaxen är en rAF-strypt passiv scroll-lyssnare som sätter `--p` (translate på glöden och telefonerna). Demon pausar utanför bild och när appen går till bakgrunden (`platform/lifecycle`).
* **Layout.** Bredd från 320 till 1440+: hero i två kolumner från 960 px (levande telefon + bakre Statistik-telefon), bento i 1/2/3 kolumner, "Din väg" som trappa (stående staplar) från 760 px och som liggande staplar under. Typ: Source Serif 4 i `clamp()` upp till 5,25 rem på h1 med `font-optical-sizing: auto` och `text-wrap: balance`; den understrukna luckan ("en lucka") är samma form som i appen. Skärmbilderna är appens egna delar (`Badge`, `ProgressBar`, `ProgressRing`, `WeekDots`, `Icon`) i en CSS-telefonram skalad med `em` (`--pw`).
* **Vaktprovet.** `ios.test.ts` skannar `landing.css` som alla andra: hover bara på samma rad som `(hover: hover)`, inga px-typsnitt, ingen horisontell scroll-container. Sidan använder `overflow-x: clip`.

### Mått (Chromium, iPhone 15-emulering, CDP 4× CPU + Slow 4G, kall cache, median av 5, `node scripts/perf-landing.cjs`)
| Sida | FCP | LCP | CLS | Överfört |
|---|---|---|---|---|
| `/` landning 390 px | 2 184 ms | 2 184 ms | 0 | 503 kB (okomprimerat, 9 begäranden) |
| `/` landning 1440 px | 2 176 ms | 2 176 ms | 0 | 503 kB |
| `/logga-in` (jämförelse) 390 px | 1 756 ms | 2 156 ms | 0,0009 | 359 kB |
`vite preview` komprimerar inte; JS i huvudchunken är 557 kB (170 kB gzip). FCP = LCP: första målningen är redan rubriken (den animeras inte). `e2e-landing` kräver CLS < 0,01 vid laddning och scroll.

### Test
`web/src/landing/logic.test.ts` (rootView, glömskekurvan = 90 % vid t = S, sågtand, trösklar, demons tidslinje, FAQ), `scripts/e2e-landing.cjs` (77 kontroller: landning/Hem/standalone, CTA:er, FAQ med tangentbord, ingen sidscroll 320/390/768/1440 i båda teman, reducerad rörelse, scroll-reveal, demons faser, CSP/externa anrop/konsolfel, AA-kontrast, tryckytor ≥ 44 px, rubriknivåer och landmärken, metataggar, robots, sitemap, OG-bild).

### Skuld
Landningssidan är inte provad i riktig WebKit/iOS (`backdrop-filter` på huvudet, `mask-image` på telefonutsnitten, container-fria `em`-skalan). Hjältens LCP vore snabbare med förrenderad HTML i `index.html` (kräver att React hydrerar över den).

## Varv 4A: varumärket (F1)

Allt som syns utanför skärmarna: ikonen på hemskärmen, startskärmen, favicon, manifestet, laddningsögonblicket och ordmärket. Före varv 4A var det varv 0: en mörk ruta med ett `h_` satt i systemets serif, tomma startskärmar med en liten ikon och en blank mörk yta tills React monterats (`#root` var tomt).

### Identiteten
* **Ikonen:** ett saffransfält (gradient `#F8C763` till `#EAA42D`), ett stort bläck-`h` (Source Serif 4, vikt 620, optisk storlek 60) och, där nästa bokstav skulle stå, **luckan**: ett ljust "papper" med en tjock bläckstreck under. Samma form som luckan i rundan (tonad yta, understrykning). Saffran valdes som primär yta för att en mörk ikon försvinner mot en mörk hemskärmsbakgrund; den här syns på både ljus och mörk (provat i `after/home-screen-{light,dark}.png`).
* **Varianter:** `saffron` (primär; manifest, apple-touch, favicon), `dark` (bläck, krämvitt h, saffran i luckan), `light` (papper) och `mono` (enfärgad för Android 13 tematiserade ikoner). `dark` och `light` ligger som `public/brand/icon-{dark,light}.svg` + `-512.png`: iOS 18 tillåter mörka/tonade ikoner bara i inbyggda appar, så de används först om appen packas med Capacitor.
* **Ordmärket "hueco_":** bokstäverna är banor (konturer ur Source Serif 4, SIL OFL) i `src/ui/brandGlyphs.json`, så märket är lika skarpt före och efter att typsnittet laddats. Understrecket är luckan, lika tjockt som h:ets stam. `tools/extract-brand-glyphs.py` gör om JSON-filen (kräver `pip install fonttools brotli`; ändra vikt/mellanrum/understreck i filens konstanter).
* **Alla ritade delar** (ikon, favicon, startskärm, laddningsbild, OG) ligger som rena funktioner i `scripts/brand-art.cjs`; ingen bild är ritad för hand eller hämtad utifrån.

### Det som skapas (`node scripts/make-ios-assets.cjs`, ersätter `make-icons.cjs`)
| Fil | Mått | Användning |
|---|---|---|
| `public/icon.svg`, `favicon.svg` | vektor | `icon.svg` i manifestet; `favicon.svg` följer webbläsarens färgschema (saffranen en nyans djupare i mörkt) och förenklar motivet för 16 px |
| `favicon-32.png` | 32 | PNG-reserv (Safari m.fl.) |
| `icon-192.png`, `icon-512.png` | rundade | manifest, `purpose: any` |
| `icon-maskable-192/512.png` | heltäckande, motivet inom 74 % (säkra cirkeln är 80 %) | manifest, `maskable` |
| `icon-mono-512.png` | alfa-mask | manifest, `monochrome` |
| `apple-touch-icon-{120,152,167,180}.png`, `apple-touch-icon.png` | heltäckande | iOS (maskar själv) |
| `splash/*.png` | 22 st, 11 iPhone-storlekar × mörkt/ljust, 15 till 33 kB | `apple-touch-startup-image`; länkarna och `splashLinks.json` skrivs av skriptet |
| `og-hueco.png` | 1200 × 630 | delningsbild (se nedan) |
| `brand/*` | | dark/light-varianterna; undantagna från service workerns förhandscache |

### Startskärm och laddningsbild: samma bild i tre steg
1. **iOS-startbilden** (statisk): bakgrund = `--bg` (`#111315` / `#FAF8F4`), ordmärket centrerat, `min(52 % av bredden, 232 px)` brett, 3,5 % av höjden ovanför mitten, med luckan som ett **ofyllt spår** (saffran 16/22 %).
2. **Laddningsbilden i `index.html`** (`#root`, mellan `boot:start/end`; CSS mellan `boot-css:start/end`, båda skrivs av skriptet): samma ordmärke på samma plats och i samma storlek, och luckan **fylls** (0,8 s, sedan en långsam andning tills appen tar över). `position: fixed`, alltså utanför flödet: ingen layoutförskjutning när React ersätter den. Bara HTML och CSS (CSP tillåter inline-stil, inte inline-skript). Egen bakgrund (`.boot`), så att `styles.css` mörka standardbakgrund inte lyser igenom i ljust läge innan `data-theme` är satt. Reducerad rörelse: ingen animation, luckan står fylld. `role="status"` med "Laddar Hueco"; `<noscript>` ger en rad text.
3. **Rutterna** (`RouteFallback`): rubrikskelettet är ersatt av `.gap-loader`, en lucka som fylls och andas (samma rörelse, statisk vid reducerad rörelse). Skelettkorten och måtten är oförändrade (ingen layoutförskjutning).

Kända gränser: laddningsbilden kan bara följa systemets mörkt/ljust (ingen inline-JS för att läsa användarens val i Inställningar); har någon tvingat mörkt på ett ljust system ser de ljus laddningsbild i en halv sekund. Startbilden visas bara på iPhone (iPad och Android bygger sin egen av ikon + `background_color`).

### Ordmärket i appen (`src/ui/Wordmark.tsx`, `src/brand.css`)
`<Wordmark animate />` ersätter text-loggan på Hem, Inloggning (och de publika kontosidorna via `PublicPage`) och Om. Storleken följer `.logo`:s teckenstorlek (som förut), `role="img"` + `aria-label="hueco"`, luckan fylls i `var(--accent)` (följer användarens accentfärg; i ljust läge en nyans djupare) och animeras (`animate`) bara vid `no-preference`. Gamla `.logo span`-reglerna finns kvar i `styles.css`/`shell.css` för kod som ännu skriver `hueco<span>_</span>` (till exempel en nav-rail).

### Manifest och metadata
`name`/`short_name` Hueco; beskrivning "Träna spanska med luckmeningar: fyll i luckan, få svar direkt och repetera i rätt tid." (sant: luckmeningar, direkt rättning, FSRS-schemaläggning); `categories: ['education']`; ikoner any/maskable/monochrome; **genvägar** "Dagens runda" (`/runda/choice?smart=1`) och "Statistik" (`/statistik`; båda kräver inloggning och leder annars till inloggningen). `id`, `scope`, `start_url` oförändrade. `theme_color`/`background_color` `#111315` (manifestet har bara en färg; ljust läge styrs av `theme-color`-metataggarna).

### OG-bilden (för L1 / startsidan)
`web/public/og-hueco.png` (1200 × 630): bläckfält, ordmärket, meningen "Yo **hablo** español." med luckan ifylld, och "Träna spanska med luckmeningar." Servern hostar själv och kan inte ange en absolut `og:image` här (domänen är `HUECO_DOMAIN`), så `index.html` har **inga** `og:`-taggar; startsidan (L1) sätter `<meta property="og:image" content="https://<domän>/og-hueco.png">` (+ `twitter:card=summary_large_image`) där den vet domänen. Filen är undantagen från förhandscachen.

### Test
* `src/ui/brand.test.ts` (8, nytt): bakgrundsfärgerna = `THEME_COLORS`, ordmärkets geometri, laddningsbilden utan inline-skript/`on*`/`url()`/animation utanför `no-preference`, alla ikonfiler med rätt mått och utan `<text>`, OG 1200 × 630, manifestets innehåll. `ios.test.ts` (startskärmar, apple-touch) passerar oförändrad.
* `scripts/e2e-brand.cjs` (nytt, sist i `npm run e2e`): manifestet giltigt, varje ikon hämtas och har rätt typ och pixelmått, genvägarna finns, alla 22 startskärmslänkar pekar på filer med mått = CSS × DPR och < 60 kB, apple-meta, `theme-color` = `--bg` i båda lägena, laddningsbildens bakgrund/läge/storlek/animation, laddningsbilden ersatt av appen, CLS, inga externa anrop, reducerad rörelse. Offline-start provas av `e2e-ios-pwa.cjs` (passerar).
* CLS: laddningsbilden bidrar med 0. Inloggningen har ett äldre, litet skift (0,0009) när serif-typsnittet byts in i exempelmeningen (`fonts.css`, `font-display: swap`; identiskt i baslinjen), därför gränsen 0,002 i e2e. Att `preload`a serifen eller byta till `font-display: optional` tar bort det, men rör delad kod (förslag till F3).

### Före/efter
Scratchpad `…/design4a/before/` och `after/`: `home-screen-{light,dark}.png` (ikonen bland andra appar, 60 pt @3x), `icons-{light,dark}.png` (alla storlekar), `favicon-tab-{light,dark}.png`, `splash-sheet-{dark,light}.png` (alla 11 storlekar med kB), `splash-1179x2556-*.png`, `loading-{dark,light}-<ms>.png` (stillbildsserie med appens skript hållet i 2,6 s; före: blank yta), `app-{login,home,about}-{dark,light}.png`, `og-hueco.png`.

### Kvar
* Alla bilder är provade i Chromium; ingen riktig iPhone/Android: startskärmens matchning mot iOS egen skalning, ikonens maskning i launchers och monochrome-ikonens utseende behöver ett ögonkast på enhet.
* Launcher-genvägarnas ikon återanvänder `icon-192.png` (egna 96 px-glyfer saknas).
* Laddningsbilden följer systemets färgläge, inte användarens val (ingen inline-JS).

## Varv 4C: helhetsgranskning och finputsning (F3)

Granskning av alla skärmar tillsammans (390 × 844 och 320 × 568, mörkt och ljust, 31 vyer per storlek och tema) med ett återanvändbart skript, `web/scripts/design-audit.cjs` (`node scripts/design-audit.cjs <utkatalog> [portförskjutning] [--only=390-dark] [--screens=20-hem,30-stat]`; kräver `npm run build`; startar eget mock-/preview-par). Det tar skärmdumpar (viewport och hel sida) och mäter med computed styles: textstorlekar utanför skalan och under 12 px, radier och avstånd utanför tokenmängden, tryckytor under 44 px, ensamma ord på sista raden, horisontell overflow, element utanför viewport, kontrast och Hems CLS med långsamt API. Resultat i `metrics.json` och `findings.json`. Ny CSS ligger i `web/src/polish.css` (importeras sist i `main.tsx`); tokens och primitiver är bara utökade additivt. **Obs:** skärmarnas egna CSS-filer är lazy chunkar som laddas *efter* `polish.css`; regler i `polish.css` som ska överstyra dem har därför `body` först i selektorn.

### Skulden från tidigare varv, avklarad
* **Hem:** hjälpikonen vid "Välj själv" är ett frågetecken (`help`, nytt i `components/IconsPolish.tsx`, registrerat i `ICONS`). "Nivå 14 · Samtalspartner" står på en rad bredvid streakpillen (spelraden är ett rutnät: titel + pill, stapel, text; namnet kortas med ellips före nivånumret om det inte ryms). **Hems CLS är 0**: skelettet (`HomeSkeleton`) är hjältekortets verkliga struktur med genomskinlig text (samma klasser, samma textrader, samma höjd, kontrollerat i `e2e-design`: skelett = kort ± 2 px), spelraden tas med om kontot sist visade den (`kv hueco.homeShape`), och på låga skärmar reserveras streakpillen i övre raden (det var den som gav 0,0074 på 320). **E-postbannern och hemskärmstipset är kompakta rader** (`components/TipRow.tsx`, 56 px, knapp med `aria-expanded` som fäller ut, kryss som döljer); i Inställningar är e-postraden utfälld från början. Adressen bryts inte längre så att en ensam punkt blir kvar.
* **Prestationer:** egen ikon per prestation (15 st, inline SVG på 24-rutnätet, `ACH_PATHS` i `IconsPolish.tsx`, testat mot serverns id:n i `IconsPolish.test.ts`) och en upplåst-glans (varm gloria som är statisk, plus ett engångsstråk som snurrar runt ringen med rörelse tillåten; bara `transform`/`opacity`).
* **Statistik:** nivå, streak och dagens mål är en gemensam rad överst (`st-glance`, tre celler) och syns utan scroll på båda storlekarna; hjältekortet är kortare (ring 112, mindre sammanfattning). Veckans täckningsrad hette "Vanlig text du förstår: +0,4 procentenheter av vanlig text"; etiketten är nu "Din förståelse".
* **Inställningar:** `ReminderSettings`, `AnkiExport` och `DeviceStorage` har samma `Group`/`Row`/`ActionRow`-markup som resten (alternativ som rader med radioknapp/kryssruta, handlingar som `ActionRow`, anteckningar som `.sr-note`). Testid, roller och namn oförändrade.
* **Böj verbet:** "Starta runda" är en fast knapp (`.cta-bar`, sticky ovanför menyn) som syns på 320 × 568 utan scroll.
* Rundan: Diktamen på 390 × 844 scrollar inte längre (844), Diktamen och Översätt på 320 × 568 ryms (568). Legendens mikrotext i jämförelsen är 12 px i stället för 11.
* Om-sidans versionsrad: värdet kunde läggas ovanpå etiketten (långt bygge, "Servern"); raden är nu `auto` + `1fr`.

### Konsekvensgenomgång (avvikelser mot tokens/primitiver, före → efter; distinkta fynd över alla vyer)
| Mätning | Före | Efter |
|---|---|---|
| Text under 12 px | 16 (st-cov, ring-%, jämförelsens legend) | 0 |
| Text utanför `--fs-*` | 33 (varav h1.title 28 px, ring-tal 24 px) | 19 (kvar: logotypen, tangentraden, frågemeningen 31, böjverbets 40, rise-lemma 23: medvetna enskilda storlekar) |
| Sidrubriken `h1.title` | 28 px (ingen token) | `--fs-headline` |
| Ensamma ord på sista raden | 60 | 23 (`text-wrap: pretty` och `balance`; progressiv, Safari kan ignorera) |
| Tryckytor under 44 px | 31 (inline ord i meningen, 38–46 × 40) | 0 utöver ord i meningen (undantag, se 2A: 47 px höga via padding) |
| Radier utanför tokens (pill/cirkel borträknade) | 27 | 12 (staplar 5/7 px, tangenter 8 px, `details` 12 px: kvar) |
| Kontrast under 4,5:1 | 1 (varningsbricka i ljust, 4,38) | 0 |
| Hem-CLS 320 × 568 (långsamt API) | 0,0074 | 0 |
| Avstånd som inte är 4-multiplar | 62 / 52 (padding / gap) | oförändrade i stort (nav-gap 3 → 4; resten är knappars 6 px och 10/18 px i äldre kort: kvar) |

Sidhöjder (Chromium, iPhone 15-emulering, mocken, veteran): Hem 390 × 844 2 077 → 1 728 px (2,46 → 2,05 skärmhöjder), Hem 320 × 568 2 245 → 1 907 px (3,95 → 3,36), Statistik 390 3 394 → 3 313 px, 320 3 605 → 3 536 px, Böj verbet 891 → 912 (+21 px av den fasta knappens luft), Samlingar, Mina ord, Vecka, Om och Inställningar ±10 px. Rundans vyer oförändrade (844 / 568). Verifierat: `tsc`, `npm test` 921 (+3), `npm run build`, hela `npm run e2e` (utökad `e2e-design`: skelett = kort, Hem-CLS 0 på båda storlekarna, frågetecken, kompakta bannrar, ingen ensam punkt, nivå/streak/mål utan scroll, unika prestationsikoner och glans, fast knapp i Böj verbet) samt `e2e-real` (19 OK) och `e2e-real-learning` (27 OK) mot riktig backend i Production. Medvetna ändringar i e2e-skript: `e2e-install`, `e2e-account`, `e2e-ios-pwa` fäller ut tipsraden före kontrollen; `e2e-anki` läser de nya radklasserna.

Skärmdumpar och kontaktblad: `…/scratchpad/design4c/before/` och `after/` (`<bredd>-<tema>-<nr>-<vy>.png`, `-full` = hela sidan), kontaktbladen `b-*.png`, `a*-sheet.png`, `s1.png`, `s2.png`. Verktyg: `sheet.py` (Pillow), `summ.py` (sammanfattar `findings.json`), `cls.cjs` (visar vilka element som flyttar sig).

### Kvar
* Hem 320 × 568 är 3,4 skärmhöjder (menyn, Välj själv, nivåraden och samlingarna ligger under Dagens runda av avsikt); nästa steg är att fälla "Välj själv" till en rad.
* Statistik är fortfarande 3,9 skärmhöjder (nio kort); hjältekortet är ~470 px. Äldre regler i `styles.css` (`.verify`, `.tile`) kan rensas.
* Mycket långa meningar i Översätt/Diktamen kan fortfarande scrolla några px. Brytarnas fjäder, glansen på prestationer och `text-wrap: pretty` är provade bara i Chromium (ingen riktig iPhone).
* Avstånd utanför 4-skalan (6/10/18 px) i äldre kort och knappar, och radier 5/7/8/12 px, är inte rättade (liten visuell vinst, större regressionsrisk).

## Varv 6B: landningssidan (H2)

Allt under `web/src/landing/` plus `e2e-landing`, `scripts/make-og.cjs` och OG-bilden. Inget utanför landningen är rört.

* **Hjälten fyller första skärmen på dator.** Från 960 px är hjälten `min-height: 100dvh` (tak 1 100 px) och telefonens bredd följer fönstrets höjd (`--spw: clamp(268px, (100vh − 250px) / 2.12, 440px)`: ca 311 px på 1440 × 900, 396 px på 1920 × 1080). Främre telefonen är lutad 3,5° med djupare skugga och saffransglöd, den bakre (Statistik) lutar åt andra hållet, och tre **svävande kort** (`+12 poäng · Rätt svar`, `12 dagar i rad`, `Behärskning 25 → 50 %`) ligger glasat över dem. Korten är dekor (`aria-hidden`), syns från 960 px och svävar bara bakom `prefers-reduced-motion: no-preference` (egenskapen `translate`, ingen layoutpåverkan). På mobil är telefonen större (72 vw, högst 284 px). Från 1600 px är sidans bredd 1 440 px och rubriken 6 rem.
* **Ordmärket** (`Wordmark` ur `ui`) i huvud och sidfot, i stället för text (storlek via `.lp-logo .wordmark`, höjd 0,761 em). OG-bilden ritar nu samma ordmärke ur `brand-art.cjs` (banorna), 60 kB.
* **Bento utan tom ruta.** 640 till 959 px: Dagens runda och Hur mycket spanska förstår du? är egna breda rader (text vänster, telefon höger), och de fem lägena ligger i ett sexkolumnsrutnät (tre, sedan två breda). Från 960 px som förut (5 i rad). `e2e-landing` mäter att raderna är symmetriska på 768 px.
* **Så ser det ut** (`Showcase.tsx`, `#sa-ser-det-ut`): en dator-, en surfplatte- och en telefonram i ren CSS (em-baserade, skalar med ramens bredd som en bild; `.lp-show` räknar all storlek ur `--W`). Innehållet är appens egna delar: den utfällda sidolisten (`Wordmark`, `Icon`, `ProgressBar`) och Hem på datorn, den kompakta sidolisten med Statistik (`ProgressRing`, täckningskurvan `CoverageCurve`, delad med telefonens skärm) på surfplattan, och rundan (`RoundDemo still`, en stilla bild) på telefonen. Under 760 px visas bara telefonen, 760 till 999 px surfplatta + telefon, från 1 000 px alla tre. Hela kompositionen har en beskrivande `role="img"`, detaljerna är dolda för skärmläsare. Skärmarna är exempeldata (sidan säger det).
* **Stötta-länken** i sidfoten: `useSupport()` + `SupportAnchor variant="text"` (`data-testid="lp-support"`). Renderar inget när `supportUrl` är null. Det enda API-anrop landningen gör är anonymt `GET /about` (delas av alla användningar på sidan); `e2e-landing` tillåter just det.
* **Språk och sanning.** Genomgången kortade meningarna och tog bort allt som inte stämmer med docs: "Fungerar offline" blev "Rundor utan nät" (en förhämtad runda, ADR/BACKLOG E-offline), "Byggd för iPhone" blev "Byggd för telefonen", skärmläsarstöd är struket (bara provat med tangentbord och automatiska granskningar, inte på riktig VoiceOver), FSRS-påståendet är "provad mot referensen" (py-fsrs 5.1.1, ADR 0003), "Nej." först i prisfrågan. Inga siffror, omdömen eller priser utöver ADR 0003/0010/0012/0016. Tal och procent har hårt mellanrum (`60 %` bryts inte).
* **Ljust läge** granskat på 390 och 1440: telefonramen är alltid mörk titan (en enhet, inte tema), glöden är ljusare, kontrasten provas av `e2e-landing` i båda teman.
* **Mått** (`scripts/perf-landing.cjs`, 4 × CPU, Slow 4G, kall cache, median av 5; maskinen var belastad, så spridningen mellan körningar är ca ±100 ms). 390 px: FCP 892 → 888 ms, LCP 1 960 → 1 970 till 2 100 ms (brus), CLS 0,0018 oförändrat. 1440 px: FCP 876 → 888 ms, LCP 1 980 → ca 2 115 ms (+6 %, större hjältebild), CLS 0,0014 → 0,0013. Landningschunken: JS 31,7 → 33,5 kB (gzip 8,9 → 9,4), CSS 33,8 → 43,6 kB (gzip ca 8 → 9,1); "Så ser det ut" är en egen delchunk (6,7 kB, gzip 1,5) som laddas först 800 px före sektionen, med reserverad höjd. Appens huvudchunk oförändrad (143,8 kB).

## Ge feedback

En lätt kanal från användaren till den som bygger appen. **Ett enda ark** (`FeedbackHost` i `App.tsx`, `components/FeedbackSheet.tsx`, stil i `feedback.css`, logik i `lib/feedback.ts`) som öppnas med
`openFeedback({ kind?, clozeId?, word?, title? })` från var som helst. Visas bara för inloggade. Innehåll: fyra sorter som chips (Något är fel, Idé, Innehåll, Tack; ingen är vald från början om
anroparen inte föreslår en), ett textfält (16 px, högst 2000 tecken, versalt i början av meningen, rättstavning på), en rad som säger vad som skickas med (skärm, appversion, enhetens typ, inget annat)
och **Skicka**; därefter en tack-vy (`role="status"`). Det kräver nät: offline visas att det kräver nät och texten blir kvar (köas inte; en halvskriven text finns bara i minnet).

| Ingång | Hur |
|---|---|
| Om-sidan | `FeedbackLink` under Stötta-kortet. |
| Inställningar → Om | Raden `ActionRow` "Ge feedback" (i det hopfällda avsnittet, räknas inte i Inställningars höjd). Administratörer får också "Läs feedback". |
| Rundans Mer-ark | "Något annat är fel? Berätta" under "Rapportera meningen…" (`MoreMenu onFeedback`); stänger Mer-arket och förväljer Innehåll med meningen och ordet. Rapportvägen (dölj och rapportera, `POST /cards/{id}/report`) är oförändrad och återanvänds, inte duplicerad. |
| Felvyer | `LoadError` har en liten "Berätta vad som hände" (inte vid offline, där det inte går att skicka). |
| Ordbladet | `openFeedback({ kind: 'content', word, clozeId, title: 'Fel i ordboken?' })` från en "Fel i ordboken?"-länk i `WordSheet`. **Ännu inte inkopplad** (WordSheet ägs av uppslagningsspåret): en rad `<FeedbackLink target={{ kind: 'content', word, clozeId, title: 'Fel i ordboken?' }}>Fel i ordboken?</FeedbackLink>`. |

Administratörens vy (`screens/AdminFeedback.tsx`, `/admin/feedback`) delar flikrad (`AdminTabs`) med Rapporter. Regler som för övriga ark: ingen hover utan `(hover: hover)`, safe areas via `Sheet`,
tryckytor >= 44 px, inga egna animationer. e2e: `web/scripts/e2e-feedback.cjs`.

## Stötta Hueco (S2)

Frivilliga donationer som en vanlig extern länk (Ko-fi, Buy Me a Coffee, Swish-sida). Allt är **dolt när servern inte har `Support__Url`** (`GET /about` ger `supportUrl: null`); adressen sätts utan att klienten byggs om (`docs/DEPLOY.md` avsnitt 3.2). Ingen spårning, ingen räknare, ingen blockerande dialog, ingen inbäddning eller tredjepartskod (CSP oförändrad). Gäller bara webben: ingen donationslänk i en framtida App Store-version utan eget beslut.

**Komponenter** (`web/src/components/SupportCard.tsx`, stil i `support.css`, logik och hook i `web/src/lib/support.ts`):

| Export | Användning |
|---|---|
| `SupportCard` | Kort med ikon, rubrik, kort ärlig text, knapp och en bitext ("Allt i appen fungerar lika bra utan"). **Props:** `support?: { url, label } \| null` (utelämnad = kortet hämtar `/about` själv och visas inte alls när adressen saknas), `headingLevel?: 2 \| 3` (standard 2), `tone?: 'default' \| 'flat'`, `className?`, `testId?`. |
| `SupportAnchor` | Själva länken: `variant` `button` (ramad, 52 px), `row` (listrad `.sr.sr-btn`, kräver `settings.css`), `text` (understruken textlänk, 44 px). Props `url`, `label`, `hint?`, `testId?`. `target="_blank" rel="noopener noreferrer"`, `aria-label="<text>, öppnas i ny flik"`, ikon för extern länk. |
| `SupportSettingsRow` | Raden i Inställningar, Övrigt, Om. |
| `SupportNudge` | Den diskreta, avfärdbara raden på Hem (se villkor nedan). |
| `useSupport()` | `undefined` (hämtas) / `null` (av) / `{ url, label }`. Delar ett enda `/about`-anrop per sidladdning. |

**För landningssidans sidfot (L1):** importera och placera kortet eller textlänken där du vill ha den; båda renderar `null` när funktionen är av, så inget villkor behövs.

```tsx
import { SupportCard, SupportAnchor } from '../components/SupportCard';
import { useSupport } from '../lib/support';
<SupportCard tone="flat" headingLevel={3} />                         // kort (hämtar adressen själv, anonymt /about)
const s = useSupport();  {s && <SupportAnchor {...s} variant="text" />}   // eller bara en textlänk
```

**Hem-raden** (`shouldShowSupportNudge`, testad i `lib/support.test.ts`): adressen finns, raden är inte avfärdad på enheten (`kv` `hueco.support.dismissed`), första rundan är gjord (aldrig i förstagångsläget), kontot är minst 14 dagar gammalt (`createdAt` i `GET /me`) och minst 10 av de senaste 30 dagarna har svar. Funktionsflagga `supportNudge` (på som standard; `hueco.flag.supportNudge=0` stänger av). Raden ligger **sist** på Hem så att den inte kan flytta något (CLS 0, uppmätt), har egen stängknapp (44 px, fokus flyttas till rubriken) och avfärdandet är permanent per enhet.

**Mått** (`scripts/e2e-support.cjs`, 390 × 844, mocken): Inställningar i standardläge 2,26 skärmhöjder, oförändrat (raden ligger i hopfällda Övrigt; öppet +63 px, radens höjd 64 px). Hem 1,87 till 1,99 skärmhöjder med raden (75 px), CLS 0. Kontrast i båda teman ≥ 5,5:1 (bitexten 6,0 till 6,2). Tryckytor: knapp 52 px, rad 64 till 75 px, stängknapp 44 × 44. Ingen sidscroll på 320 px.

## Varv 4B: adaptiv layout för stora skärmar (F2)

Appen är en PWA och används på surfplatta, i liggande läge på telefon och på dator. Tidigare blev det en utsträckt mobilsida (en 480 px-kolumn mitt på skärmen, rundan över hela bredden). Nu finns en adaptiv layout, **utan att den smala mobilupplevelsen (320 till 430 px, och upp till 599 px) ändras en pixel**. All ny CSS ligger i `src/wide.css` (laddas sist i `main.tsx`) bakom mediafrågor; det enda som finns utanför dem är tokens och regler som döljer det som bara hör hemma i sidolisten. Layouten är ren CSS (grid, flex, mediafrågor), inga JS-beräkningar.

### Brytpunkter (`src/lib/layout.ts` och `wide.css`; `layout.test.ts` jämför dem)

| Bredd | Vad som händer |
|---|---|
| under 600 px | Som förut: bottenmeny, en kolumn, bottenark. |
| 600 px (surfplatta stående, liggande telefon) | Menyn blir en **sidolist** (kompakt, 92 px: ikon över text, streak och Inställningar nederst). Innehåll i en centrerad kolumn (läs 40 rem, översikter upp till 46 rem). Ark blir en centrerad modal. |
| 900 px | **Tvåkolumnslayout**: Hem, Statistik (rutnät), Samlingar (kortrutnät), Vecka, Inställningar (alla avsnitt öppna, två kolumner). Kolumnen växer till 72 rem. |
| 1200 px och minst 500 px hög | **Utfälld sidomeny** (15,5 rem): logga, flikar med ikon och text, och längst ner en sammanfattning (streak, nivå, framsteg) och Inställningar. |
| höjd under 500 px (liggande telefon) | Kompakt sidolist utan logga, och rundan i två kolumner. |

### Skalet
- `Nav.tsx` är samma `<nav>` som bottenmenyn. Loggan, sammanfattningen och Inställningar finns alltid i DOM men är `display: none` under 600 px. `railOnly` (Inställningar) ger en meny som bara syns som sidolist. Sammanfattningen hämtas (`lib/railStats.ts`, 30 s cache, Hem lämnar sin färska statistik) bara när sidolisten visas, aldrig på telefon.
- `.app.has-nav` är ett grid (sidolist + innehåll); sidolisten är `position: sticky` i full höjd. Safe areas: `--sal` ligger i sidolisten, `--sar` i innehållets högermarginal.
- `Shell` tar `wide` (bredare kolumn) och `className`. `RouteFallback` har samma skal, så att menyn inte hoppar.

### Skärmarna
- **Hem**: hjälte (Idag, Dagens runda, nivå) och Välj själv till vänster; banners, inlärda ord, nivå och samlingar till höger. Två `display: contents`-omslag (`.home-a`, `.home-b`) gör att DOM-ordningen, och därmed den smala layouten, är oförändrad. Loggan och inställningsknappen i hemmets topp ersätts av sidolisten.
- **Statistik**: rutnät; hjälten över hela bredden, nivå och poäng bredvid streak-kortet, diagram parvis, prestationer över hela bredden, svaga punkter och fel parvis.
- **Samlingar**: `auto-fill`-rutnät av kort (minst 20 rem). **Vecka**: två kolumner. **Inställningar**: två kolumner (`useMedia(Q.wide)` visar alla avsnitt öppna och rubrikerna blir vanliga rubriker; det sparade öppet/stängt-valet rörs inte).
- **Rundan**: en 40 rem-kolumn, centrerad lodrätt (frågekort och alternativ ligger tillsammans, inte alternativen längst ner), fluid typ med `clamp()` i rem (meningen 1,82 till 2,5 rem). "Fortsätt" är ingen kant-till-kant-list längre. **Liggande telefon**: frågan till vänster, svaret (alternativ, fält, knappar) till höger, så att Flerval, Skriv, Lyssna, Översätt, Diktamen och feedbacken ryms på 844 × 390 utan att klippas.
- **Ark (`Sheet`)**: centrerad modal från 600 px (samma fokusfälla, Escape och inert som förut), bottenark under.

### Mus och tangentbord
- Allt som beror på muspekare ligger bakom `@media (hover: hover) and (pointer: fine)` (en regel per rad, så att `ios.test.ts` fortsätter vakta det): hover på knappar, kort, rader och menyn, tunna rullningslister, markeringsfärg, text markerbar på sidorna (inte i rundans tryckytor, som behåller `user-select: none`).
- **Genvägar syns diskret på dator**: `data-kbd` på knapparna ger en liten tangent via `::after` (Enter på "Fortsätt" och "Svara", 0 på "Visa svaret", Mellanslag på "Lyssna"); siffrorna 1 till 4 på alternativen fanns redan; "Esc stänger" under ark. På touch finns inga av dem. Själva genvägarna är oförändrade (`e2e-keys`).
- Tryckytor på touch är kvar på minst 44 px. Typ i rem (följer Dynamic Type och webbläsarzoom).

### Test
- `src/lib/layout.test.ts`: brytpunkterna i JS och CSS är lika, bara dokumenterade brytpunkter används, inget layoutpåverkande utanför mediafrågor, hover bara bakom fin pekare, typ i rem, sidolistens länkar minst 44 px.
- `scripts/e2e-wide.cjs` (i `npm run e2e`): meny per bredd (320 till 1920), ingen sidscroll på nio skärmar × tio bredder, rundan utan scroll på dator, surfplatta och liggande telefon, Sheet som modal (fokusfälla, Escape, tryck utanför), genvägar fungerar och syns bara med mus, rutnät och kolumner, CLS 0 vid resize och rotation, kontrast i sidolisten.
- Bildjämförelse: `design4b/shots4b.cjs` (Playwright, alla skärmar och lägen) och `diff4b.py` (egen pixeljämförelse, tolerans 0) mot bygget före: 390 × 844, mörkt och ljust, 22 skärmar per tema. Före och efter är identiska. Undantag, förklarade: Chromiums touchemulering rapporterar `hover: hover` en kort stund när ett ark öppnas (det syns som "Esc stänger" i en bild, och försvinner när ledtråden stängs av i testet; på riktig touch matchar den aldrig), och ibland slumpas alternativens ordning olika (data, inte CSS).

### Kvar
- Statistikens diagram skalar med kolumnbredden (SVG); text i dem blir stor på surfplatta stående. En egen diagramvariant för bred skärm vore nästa steg.
- Inställningar är två kolumner, inte lista + detaljpanel; kolumnerna är ojämnt höga eftersom DOM-ordningen hålls.
- Rundans bakgrund är oförändrad (ingen dekor på stora skärmar).

## Varv 5A: Statistik, Vecka, Samlingar, Inställningar och första intrycket på bred skärm (G1)

Ändrat: `web/src/wide.css` (rutnäten, 900 px och uppåt), `screens/stats.css`, `screens/settings.css` samt små klassadditioner i `Stats.tsx`, `ProgressCharts.tsx`, `Login.tsx` och `Placement.tsx`. Inga tokens ändrade, inga test-id, roller eller aria borttagna.

* **Statistik (900 px och uppåt):** ett rutnät utan hål med uppenbart parade rader: läge + poäng, hjälte (läget till vänster, de tre målen som lodräta rutor till höger), framsteg över hela bredden med de två diagrammen sida vid sida, streak + repetitioner, prestationer (åtta i rad), svaga punkter + fel, "Så räknar vi", svåraste ord + placeringstest. Rutorna Minns/I morgon ligger nu i repetitionskortet (ett kort mindre, samma test-id). Poäng är ett kort på bred skärm.
* **"Så räknar vi":** kompakt rad med pil (förut en ensam tom ruta). Stängd har den halv bredd på bred skärm, öppen full.
* **Diagram:** SVG-typen (11 enheter i en 320 bred viewBox) skalas aldrig över ca 1,4 gånger (`max-width: 28rem`), så stående surfplatta inte får jättetext.
* **Inställningar (900 px och uppåt):** avsnitten flödar i två CSS-kolumner (`columns: 2`, `break-inside: avoid`) och balanseras av webbläsaren: kolumnerna är 1 900 och 1 940 px höga (förut 1 070 och 2 000). Radioval (Anki-export) fick en egen kolumn för knappen; texten överlappade den förut.
* **Samlingar:** jämna två kolumner; ett udda sista kort spänner över båda (inget tomt hål).
* **Logga in (900 px och uppåt):** demo-meningen och löftet ("Lär dig spanska en lucka i taget.") till vänster, formuläret som en egen panel till höger. Under 900 px är `.auth-aside` och `.auth-panel` `display: contents`, så mobilen är oförändrad.
* **Nivåtestet:** introt som illustrationskort bredvid texten, resultatet med siffran bredvid bandens diagram.
* **Mobil:** Statistik 3 343 till 3 287 px (390 px bredd; mindre gap, lägre prestationsrutor, repetitionsrutorna i kortet). Samlingar (1 438) och Vecka (1 669) är oförändrade: de är 1,7 respektive 2 skärmhöjder och bär redan bara det nödvändiga.

Mått (helsidans höjd, mocken): Statistik 1280 px 2 586 till 2 223, 768 px 3 251 till 3 147; Inställningar 1280 px 3 171 till 2 508; Samlingar 1280 px 1 010 till 1 159 (ett udda kort spänner nu över båda kolumnerna i stället för att lämna hål).

Kvar: Mina ord och Böj verbet har fortfarande den smala läskolumnen på bred skärm; prestationsrutnätet på mobil (15 rutor) är den största kvarvarande längden på Statistik.

## Varv 5B: Hem och Rundan (G2)

Bara `Home.tsx`, `RoundFeedback.tsx`, `Round.tsx`, `home.css` och `round.css` (plus medvetna ändringar i e2e-skript, se nedan). Inga nya tokens, paket eller externa resurser.

### Hem (veteran): det viktigaste först, ett kompakt "Välj själv"
* **Ordning på smal skärm** (under 900 px, med CSS `order` så att DOM- och tangentbordsordningen är oförändrad; kortet med målet har inget fokuserbart): Dagens runda (hjälten), nivå/streak/vecka (kompakta skärmar), **dagens mål och inlärda ord**, Välj själv, sist e-postbanner, hemskärmstips, nivåraden och stödraden. Bred layout (två kolumner) oförändrad: hjälte och Välj själv till vänster, mål och tips till höger.
* **Dagens mål är en ring** (`ProgressRing`, 60 px, procenten i mitten, `role=progressbar` med samma `aria-valuetext` som stapeln) ovanför "Inlärda ord". Kortet är en rad kortare än förut och målet står först.
* **Välj själv** är ett kort på tre rader: lägesraden (ikon över etikett, en rad även på 320 px: under 375 px visar bara det valda läget sin etikett, de andra är ikoner med etiketten kvar för skärmläsare, alla minst 44 px breda), "Starta runda · N kort" och en **"Fler val"-rad** med vald samling som understöd (`data-testid="active-collection"`, "Övar: …"). Raden öppnar ett ark (`own-more-sheet`) med "Alla samlingar" (`coll-all`) och de fyra första samlingarna med framsteg (samma `coll-row` och etiketter som förut), "Visa alla N samlingar" (`all-collections`) och "Träna mina svåra ord" (`own-hard`). Det som förut var avsnittet **Samlingar** på Hem (rubrik, tre rader, länk, tom-text) och "Övar"-brickan är borta ur sidan; frågetecknet (`own-help`) finns kvar för förklaringen av läge och samling.
* **Välkomströrelse, en gång per appstart** (`home-intro` på sidan; `introPlayed` på modulnivå, så att den inte spelas om vid flikbyte): streaklågan tänds (`flame-on`, bara `transform`/`opacity`) och målringen fylls (den befintliga `ring-in`). Inget annat rör sig. Skelettet (`HomeSkeleton`) är oförändrat och Hems CLS är 0.
* **Första gången (nytt konto)**: en komposition utan scroll från 390 × 844. Fem korta meningar-raden är ledtexten, de två andra punkterna är små piller ("Ca 1 minut", "Fel är okej"), nivåfrågan är en rad (illustration, rubrik, "Ett kort test, under 5 minuter.", pil) i stället för ett kort med knapp. På 320 × 568 syns "Börja" och nivåraden utan att hälsningstexten tar plats.

### Rundan
* **Belöningskortet upprepar inte ordet** när lemmat är samma ord som står i meningen (`fb-rise.same`: etikett och "Nytt ord" på en rad, mätaren under). I enradsläget (Översätt/Diktamen och låga skärmar) kortas ett ord som inte är samma med ellips i stället för att brytas mitt i ("import/ante", "apren/der" på 320 px är borta) och etiketten radbryts inte.
* **Långa meningar** (`len-l` över 85 tecken, `len-xl` över 130; `Round.tsx` mäter svenska/engelska och spanska, det längsta): typen i frågan, jämförelsen och feedbackmeningen minskar i steg och feedbackens luft krymper. På 320 × 568 flyttar "Spela igen" upp i raden med Ångra och Mer (`replay-compact`, en rad i stället för två), Fortsätt är 52 px och utfallskortet tätare. På liggande telefon är tangentraden 44 px och fältet lägre så att Diktamen och Översätt ryms (före: 403 px på 390).
* Höga mobiler: Flerval och Skriv får lite mer luft under meningen (optisk mitt); Diktamen och Översätt rörs inte (de har långt innehåll).
* Granskade i rätt/fel (och nästan där läget har det) för alla fem lägen på 390 × 844, 320 × 568, 844 × 390 och 1280 × 800 (mörkt, och ljust på mobil).

### Mått (Chromium, iPhone 15-emulering, mocken; helsidans `scrollHeight`)
| Mått | Före | Efter |
|---|---|---|
| Hem veteran 390 × 844 | 1 650 px = 1,95 skärmhöjder | 1 294 px = 1,53 |
| Hem veteran 320 × 568 | 1 810 px = 3,19 | 1 397 px = 2,46 |
| "Välj själv" + samlingar (sammanlagd höjd) 390 | ca 640 px | ca 250 px (ett kort) |
| Nytt konto 390 × 844 | 1 000 px (scroll) | ryms (844) |
| Nytt konto 320 × 568 | 700 px | 583 px (bara bottenluften under menyn), "Börja" och nivåraden över menyn |
| 95 tecken Översätt/Diktamen/Lyssna/Skriv, feedback 320 × 568 | 586 till 607 px (4 av 4 scrollar) | 568 (ingen scroll) |
| 95 tecken, 390 × 844 | Diktamen/Översätt 994 till 1 069 px | 850 till 868 px (tidigare 1 000+) |
| Liggande 844 × 390, Diktamen fråga | 403 px | 390 px |

### Medvetna ändringar i e2e-skript
`e2e-account`, `e2e-translate` och `e2e-learning` öppnar "Fler val" före samlingsvalet respektive "Träna mina svåra ord"; `e2e-a11y` (Hem har inte längre rubriken "Samlingar"); `e2e-support` (nivåraden i stället för `.coll-section` som mätpunkt).

### Kvar
* Mycket långa meningar (över ca 120 tecken) i Diktamen/Översätt på 390 × 844 scrollar fortfarande en bit (feedbacken visar meningen, översättningen och jämförelsen); frågevyn i Översätt på 320 × 568 med en lång mening scrollar innan tangentbordet är uppe (med tangentbordet uppe gäller `html.kb-open`).
* Streaklågans och ringens rörelse är bara provade i Chromium. Hem på bred skärm har en tom yta under högerkolumnen när vänsterkolumnen är högre.

## Varv 6C: Mina ord, Böj verbet, Nivåtestet, Vecka och Hem på bred skärm (H3)

Ändrat: `MyWords.tsx`, `Conjugate.tsx`, `Placement.tsx`, `Week.tsx`, `components/LoadError.tsx`, CSS i `wide.css`, `collections.css`, `conjugate.css`, `week.css`, `onboarding.css`, `polish.css`, samt `dev-mock/server.mjs` (`POST /__mock/words {email, count}` sparar de N första orden ur mockens ordbok, så att Mina ord kan ses med 12 till 40 ord). Inga tokens, paket eller externa resurser; inga test-id, roller eller aria borttagna.

* **Mina ord:** orden är kort i rutnät (2 kolumner från 600 px, 3 från 1200 px): grundform i serif med ordklass, översättning och en pill med antal meningar ("Inga meningar än" tonas i varning; den långa parentesen döljs på kort, den står kvar i knappens aria-label). Papperskorgen är en rund 44 px-knapp i hörnet. Hjältekortet är en rad på bred skärm: antal och mätare till vänster ("N meningar väntar i rundan"), stor "Träna dessa ord" till höger. Tomt läge: illustration (`IllusGapEmpty`) bredvid de tre stegen. Sidan använder nu `Shell wide`.
* **Böj verbet:** tempusvalet är en lodrät lista (sidopanel) från 900 px och en panel till höger med det valda tempuset i stor serif, förklaringen, "Starta runda" och småtexten (`conj-grid`/`conj-side`; under 900 px är de omslag med `display: contents`, så mobilen är densamma). Uppgiftskortet centreras lodrätt i en 42 rem bred kolumn: verbet 3,5 till 5 rem, taggar större, fältet 4,5 rem med serif, tecknen i en centrerad rad, knappar 4 rem och en tangentbordsledtråd (Enter svarar) som bara visas med mus och tangentbord. Återkopplingen tappar rader som bara upprepade svaret ("Rätt form: x." och, vid fel accent, "Du skrev ...") visuellt (de ligger kvar som `sr-only`).
* **Nivåtestet (resultat):** belöningsögonblick: siffran 4 till 5 rem, nivån, en CEFR-stege A1 till C2 (tagna steg tonade, nuvarande i saffran, stegen tänds efter varandra bakom `prefers-reduced-motion: no-preference`) och trappillustrationen (`IllusStairs`) på bred skärm. Under: bandens diagram till vänster, en panel med "Börja på min nivå" (stor) och "Börja från början" till höger, förbehållet under panelen. "Nya ord börjar vid frekvensrang 0" blev "bland de vanligaste orden". Felvyn är `LoadError` med illustration. Skärmdumpsskriptet når resultatet genom att svara 20 gånger (mocken svarar direkt).
* **Hem (bred):** högerkolumnen sträcks till vänsterkolumnens höjd (`align-self: stretch`) och målkortet tar ytan: stor ring (132 px, procenten 2 rem), målet under den, "Inlärda ord" nederst med stor siffra. Ingen ändring av DOM-ordning. Gap och padding är något tätare på 900 px och uppåt: 1280 x 800 scrollar inte längre (855 till 800 px).
* **Vecka:** på bred skärm en rapport: hjälten över hela bredden (dagar och prickar till vänster, streaken som egen ruta till höger), svar + prestationer staplade bredvid nya ord, svagaste punkter som två rutor i rad och förslaget som banderoll med knappen till höger; rubriken upp till 3,6 rem och veckointervallet som pill. Dubbleringen "Nya ord / Du lärde dig / 12 nya ord" är borta (mittraden är `sr-only`). Tomt läge med `IllusGapEmpty`.
* **Felvyer:** `LoadError` tar `tone` (`offline` = moln med streck, `busy` = en lucka som väntar vid 429, `error` = sida som saknas) och `loadErrorTone`/`loadErrorMessage` ger texten ("Kunde inte hämta X. Det kräver nät...", "...Du gör det för snabbt, vänta en stund...", "...Något gick fel..."). Mina ord, Böj verbet, Vecka och Nivåtestet använder det; övriga skärmar är oförändrade (utan `tone` ser det ut som förut). Tomma lägen: inget sparat ord, inga böjningsdata och en vecka utan övning har varsin illustration.

Mått (mocken, helsidans höjd): Hem 1280 x 800 855 till 800; Mina ord med 40 ord 1280 4 381 till 2 769, 768 4 357 till 3 803, 390 5 037 till 4 873; Mina ord med 12 ord 1280 1 564 till 1 028; Vecka 1280 1 489 till 1 557 (rikare, men en rad kortare per kort), 390 oförändrad; resultatvyn 1280 800 till 808.

Kvar: Mina ord saknar sök och filter för 100+ ord; Vecka är en kolumn på 600 till 899 px; Nivåtestets resultat scrollar 8 px på 1280 x 800; rörelsen i CEFR-stegen är bara provad i Chromium.

## Varv 6A: Statistik på mobil och Rundans långa meningar (H1)

Ändrat: `screens/Stats.tsx`, `stats.css`, `components/AchievementsGrid.tsx`, `lib/statsTabs.ts` (+ test), `screens/Round.tsx`, `RoundFeedback.tsx`, `round.css` samt medvetna ändringar i e2e-skript. Inga tokens, paket eller externa resurser.

### Statistik: fyra flikar under 900 px
* **Segmentkontroll** (`.seg.four`, `aria-pressed`, `data-testid="st-tabs"` / `st-tab-<id>`): Översikt, Framsteg, Prestationer, Svagheter. Allt ligger kvar i DOM:en; under 900 px döljs det som hör till de andra flikarna med `display: none` (CSS på `.st-page[data-tab]`), så inga extra hämtningar och inga test-id borta. 900 px och uppåt är flikraden dold och rutnätet från 5A oförändrat.
* **Innehåll:** Översikt = läget (nivå, streak, dagens mål) + hjälten (förstår X %, ord, mål). Framsteg = streak och vecka, poäng, framsteg över tid, repetitioner per dag. Prestationer = förhandsvisning. Svagheter = svaga punkter, vanligaste fel, "Så räknar vi", svåraste ord, placeringstest.
* **Fliken minns per enhet** (`kv`, `hueco.stats.tab`) och nås via `?flik=oversikt|framsteg|prestationer|svagheter` (URL går före det minnda; valet skriver URL:en med `replace`).
* **Översikt ryms på 390 × 844** utan scroll (tätare luft, 116 px ring, brödtext i stället för lead i hjältens mening).
* **Prestationer:** de fyra senaste uppnådda och de fyra närmaste som ett rutnät (4 per rad, ingen scroll-container), "Visa alla 15" öppnar ett ark med alla som rader (namn + status som text); en rad öppnar det vanliga förklaringsarket. På bred skärm syns alla 15 och knappen är dold. Rutorna utanför förhandsvisningen har klassen `ach-extra` (finns i DOM, dolda på smal skärm).

| Mått (mocken, helsidans `scrollHeight`) | Före | Efter |
|---|---|---|
| Statistik 390 × 844 | 3 313 px (3,9 skärmhöjder) | Översikt 844 (ryms), Framsteg 1 463, Prestationer 844, Svagheter 1 016 |
| Statistik 320 × 568 | 3 583 px | Översikt 865, Framsteg 1 461, Prestationer 568, Svagheter 1 133 |

### Rundan: långa meningar
* **Ett fjärde typsteg** `len-m` (över 55 tecken) vid sidan av `len-l` (över 85) och `len-xl` (över 130).
* **Jämförelsen (Diktamen/Översätt) fälls ihop** till en rad ("Jämför ord för ord · 2 avvikelser", "Jämför med exemplet · 12 av 14 ord") när sidan annars skulle rulla (`DiffShell`, mäts i `useLayoutEffect` före första målning, så inget hoppar). Öppen när det ryms; ett tryck öppnar den. `data-testid` på jämförelsen är oförändrade; kroppen får `hidden`.
* **"Spela igen"** ligger i raden med Ångra och Mer för alla meningar över 55 tecken på mobil och alltid i liggande; ordtipset visas inte för `len-l` och uppåt.
* **Frågan på låga skärmar (max 640 px):** typen i fyra steg, den engelska raden mindre, tätare kort/fält/knappar (48 px), mindre bottenluft, och för `len-l`/`len-xl` utgår pillren för läge och ny/repetition (kombon och verbpricken finns kvar).
* Verifierat med meningar på 63, 96, 132 och 169 tecken i alla fem lägen, rätt och fel, på 390 × 844, 320 × 568 och 844 × 390 (`scratchpad/design6a/roundLen.cjs`).

| Mått | Före | Efter |
|---|---|---|
| Mätpunkter som scrollar (216, sidhöjd större än fönstret) | 65 | 6 |
| 390 × 844, Diktamen/Översätt 60–170 tecken | +6 till +255 px | ingen scroll (en transient +12 när belöningskortet kommer) |
| 844 × 390 | +7 till +86 px | ingen scroll |
| 320 × 568, feedback | upp till +58 | ingen scroll |
| 320 × 568, fråga | +42 till +271 | 60–95 tecken ryms; 130 tecken Skriv +14; 169 tecken Flerval +23 och Skriv +55 |

### Medvetna ändringar i e2e-skript
`e2e-game` (flikarna, "Visa alla"-arket, minnet och bred skärm), `e2e-week`, `e2e-errors`, `e2e-learning` (`?flik=…`/flikklick, `textContent` för dolda element), `e2e-wide` (räknar bara synliga kolumner), `e2e-a11y-audit` (alla fyra flikarna; Hem väntar på `smart-start` i stället för den gamla "Starta runda" som 5B ersatte).

### Kvar
* 320 × 568 med mycket långa meningar (169 tecken) i Flerval/Skriv scrollar fortfarande 20–55 px i frågevyn; mer krympning går ut över läsbarheten. Med tangentbordet uppe gäller `html.kb-open`.
* Framsteg är fortfarande 1,7 skärmhöjder; Prestationer är glest på hög skärm (avsiktligt lugnt).

