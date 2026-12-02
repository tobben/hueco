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
2. **Feedbacksidan** har fortfarande 10–14 element efter svar. Förslag: bara bannern, meningen, ordknapparna och Fortsätt; övrigt (ordkort, behärskning, Förklara, anteckning) bakom ett `Sheet`.
3. **Logga in** och Skapa konto saknar identitet: lägg gap-demo-illustrationen där.
4. **Mikrointeraktioner:** kortbyte med utgång (nu bara ingång), poängtal som räknar upp, streakflamma som tänds, haptik på fler ställen. Bygg på `--ease-spring`, `Confetti` och `ProgressRing`.
5. **Primitiverna är inte genomgående använda i äldre komponenter** (`EmailBanner`, `InstallHint`, `CardTools` har egen markup). Byt mot `Card`/`Toast`/`Button` när skärmarna tas.
6. SF Rounded på siffror och backdrop-filter på menyn är inte provade på riktig iOS (Chromium har varken). Lägg till i checklistan i docs/IOS.md vid nästa riktiga enhetstest.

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
