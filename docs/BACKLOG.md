# Hueco – produktbacklog

## Produktmål (uppdaterat 2026-11-29)

**Tobias ska bli betydligt bättre i spanska än idag, och appen ska byggas som en seriös språkapp som fler kan använda.**

1. **Effekt före paritet.** Varje funktion värderas efter om den gör användaren bättre i spanska. Att Clozemaster har den är ett skäl, inte
   ett bevis. Clozemaster-paritet är ett *medel* (epic 1–10). Lärandeeffekten har ett eget epic (14).
2. **Flera användare från början.** Konton, egen data och integritet byggs in tidigt. Det är dyrt att lägga på i efterhand (epic 11).
3. **Betalmodell senare, inte nu.** Ingen betalning byggs. Arkitekturen ska bara göra det billigt att lägga till en (epic 12).
4. **PWA nu, mobilapp sen.** Idag fungerar appen på telefonen och sparas på hemskärmen. Koden byggs så att den kan paketeras som iOS/Android-app
   utan omskrivning (epic 13).

Den här filen är arbetslistan. Läs **"Så läser du backloggen"** och **"Öppna beslut"** först.

> **Viktig begränsning i underlaget.** Clozemasters egna sidor (clozemaster.com, FAQ, Pro-sidan) gick inte att nå från
> miljön där backloggen skrevs (DNS-fel). Listan bygger därför på sökträffar: Clozemasters hjälpcenter
> (`docs.clozemaster.com`), deras blogg, App Store-sidan, forumet och tredjepartsrecensioner. De motsäger varandra på flera punkter.
> Påståendet **"exakt alla features"** kan därför inte garanteras. Varje rad har en säkerhetsgrad i kolumnen *Källa*, och
> epic **V** är en uppgift för att stänga luckorna mot en inloggad Clozemaster-session.

## Så läser du backloggen

**Status:** ✅ klar · 🟡 delvis (se anmärkning) · ⬜ ej påbörjad
**Prioritet (MoSCoW):** **M** måste · **S** bör · **C** kan · **W** gör inte
**Storlek:** S ≈ en kväll · M ≈ en helg · L ≈ flera helger
**Källa:**
* **A**, Clozemasters egen dokumentation (via sökträff, dock inte läst på sidan)
* **B**, flera oberoende källor är överens
* **C**, en enda källa, eller källor som säger emot varandra
* **S**, kommer från din spec, inte från Clozemaster
* **?**, jag tror att funktionen finns men har inte hittat belägg. Verifieras i epic V.

Varje punkt är en sak som går att demonstrera. Definition of Done står längst ned.

---

## Öppna beslut (produktägaren behöver ett svar)

| # | Fråga | Min rekommendation | Påverkar |
|---|---|---|---|
| D1 | **Repetitionsmotor.** Clozemaster använder fasta intervall per mastery-nivå (0/25/50/75/100 %). Din spec valde FSRS. "Exakt som Clozemaster" och FSRS går inte att få samtidigt. | Behåll FSRS som motor. Visa **% mastered** som en härledd siffra (E5-02) så att poängen och användargränssnittet ser likadana ut. Erbjud fasta intervall som valbart alternativ först om du vill (E5-05). | E4, E5 |
| D2 | **Poäng och leaderboards** står under *Ingår inte* i specen, men är en kärnfunktion i Clozemaster. | **BESLUTAT:** bygg poäng (E6-01) nu. Leaderboards kommer efter konton (E11-01), som opt-in. | E6 |
| D3 | **Flera språk.** Clozemaster har 50+ språk och över 200 språkpar. Specen är bara es←en. | **BESLUTAT:** datamodellen görs språkneutral **nu** (E11-09), eftersom det är en envägsdörr när riktig data finns. Fler språk byggs först när spanska fungerar och används. | E9, E11 |
| D4 | **Native-appar.** Specen säger PWA räcker. Clozemaster har iOS och Android. | **BESLUTAT:** PWA nu, paketeras sedan med **Capacitor** runt samma React-kod (E13-01). Tala (E3-03, E13-11) och offline-nedladdning (E8-02) är där PWA är svagast. | E3, E8, E13 |
| D5 | **Konton och betalning.** Clozemaster har konton och en Pro-prenumeration. Du är den enda användaren. | **BESLUTAT:** konton ja (epic 11). Betalning byggs inte nu, men gränser och rättigheter läggs bakom ett entitlements-lager (epic 12). | E11, E12 |
| D6 | **LLM-kostnad för löpande funktioner** (Explain, grammatikutmaningar). Specen har LLM bara i importen. | Förgenerera under import där det går, annars cacha varje svar i databasen så att ett kort aldrig förklaras två gånger. | E4, E7 |
| D7 | **Inloggning.** Egen lösning (ASP.NET Core Identity/OpenIddict) eller hanterad leverantör (till exempel Entra External ID, Auth0, Clerk)? | En hanterad OIDC-leverantör med PKCE och bearer-token, så att PWA och senare native-app använder samma flöde. Jämför pris vid 1 000 och 10 000 användare. | E11 |
| D8 | **Betalmodell.** Gratis med gränser (Clozemaster har enligt recensioner bland annat begränsad lyssning och tal i gratisnivån), provperiod, eller allt betalt? Vilka leverantörer? | Avgör när det finns riktiga användare. Förbered: Stripe på webben och butikernas in-app-köp i mobilappen, samlade bakom en entitlement-tjänst (till exempel RevenueCat). **Verifiera aktuella butiksregler**, de har ändrats i flera regioner. | E12 |
| D9 | **Innehållsrättigheter vid kommersiell användning.** Tatoeba CC BY 2.0 FR kräver attribution. Frekvenslistans licens (OpenSubtitles-baserad) och Azure TTS-ljudets villkor vid vidaredistribution är inte kontrollerade. | Granska innan första externa användare (E7-06, E11-06). Behandla som blockerande för lansering. | E7, E11 |
| D10 | **Stödspråk.** Meningarna har engelska översättningar. Svenska användare kanske hellre vill ha svenska. Tatoeba har färre svenska översättningar. | Börja med engelska. Utred svenska via befintliga par plus LLM-översättning med kvalitetskontroll (E14-13). | E14, E9 |
| D12 | **Ljud.** Ska TTS-ljud vara med från start? | **BESLUTAT 2026-11-29:** ljud är **valfritt** och skjuts upp. Appen fungerar fullt ut utan det (flerval, skriv). Ljud kan stängas av i Inställningar (E3-07), och Lyssna-läget döljs då. Importens `audio`-steg körs först när du vill ha lyssning. Det sparar också Azure-kostnad och licensfrågan för ljud (D9) tills vidare. | E3, E7, E13 |
| D13 | **Backend-stack.** Ska .NET bytas mot något snabbare (Go, Rust, Node/Bun)? | **BESLUTAT 2026-11-29 (om du inte invänder): behåll .NET.** Mätt: ramverkets kostnad är ~3 ms per anrop och resten är databasfrågor och min egen kod, vilket ett språkbyte inte ändrar. Se README, avsnittet *Teknikval och prestanda*. API:t är kontrakt-först (`docs/openapi.json` + tester), så backenden går att byta senare utan att röra appen. | alla |
| D11 | **Uttalsbedömning.** Specen valde bort den. För att bli betydligt bättre i att *tala* behövs någon form av talträning. | Omvärdera efter att läs/lyssna fungerar (E14-10). | E14 |

---

## Epic 0 – Redan byggt (MVP)

Det här finns och är provat, se README för vad som är verifierat. Redovisas så att du ser vad som redan täcks.

| ID | Funktion | Motsvarar i Clozemaster | Status |
|---|---|---|---|
| E0-01 | Cloze-meningar med lucka och engelsk översättning under | Kärnan i produkten (B) | ✅ |
| E0-02 | Flerval, fyra alternativ | Multiple choice (B) | ✅ |
| E0-03 | Skriv svaret, accentknappar, ledtråd (första bokstaven) | Text input, hints (B) | ✅ |
| E0-04 | Lyssna: ljud, text dold tills svar, 1× och 0,75× | Listening (B) | 🟡 byggt, valfritt (kan stängas av, E3-07), aldrig provat med riktigt ljud |
| E0-05 | Repetition med FSRS-5, dagliga gränser | Spaced repetition (B), men annan motor, se D1 | ✅ |
| E0-06 | Rundor om 10 kort | Rundor, 5–50 (B) | 🟡 fast 10, se E1-01 |
| E0-07 | Frekvensrankade meningar i band (topp 1 000 …) | Fluency Fast Track, Most Common Words (B) | 🟡 band finns, inte "nivåer", se E2-01 |
| E0-08 | Streak, inlärda ord, repetitioner per dag, kort imorgon | Statistik (B) | 🟡 grundnivå, se E6 |
| E0-09 | Offline-kö för svar, förhämtad runda | Offline (B, Pro, mobil) | 🟡 bara kö, ej hela samlingar, se E8-02 |
| E0-10 | Mörkt och ljust tema, PWA | – | ✅ |
| E0-11 | Importkedja Tatoeba → Postgres, attribution | (Clozemaster använder också Tatoeba (B)) | 🟡 ej körd på riktig data |

---

## Epic V – Verifiera mot Clozemaster (gör först, krävs för "exakt alla")

Backloggens största risk är att den bygger på andrahandskällor. Den här epiken stänger luckan innan mer byggs.

| ID | Uppgift | Acceptans | Prio | Storl. |
|---|---|---|---|---|
| V-01 | Gå igenom en riktig Clozemaster-session (gratis och Pro) för spanska och skriv ned varje skärm, knapp och inställning. | Skärmlista med skärmdumpar i `docs/clozemaster-audit/`. Varje rad i den här backloggen har fått säkerhetsgrad A eller markerats som felaktig. | **M** | M |
| V-02 | Läs `docs.clozemaster.com` och FAQ i sin helhet. | Artikellista med länk och en rad per artikel. Motsägelser mot backloggen är noterade. | **M** | S |
| V-03 | Lista de **?**-markerade funktionerna och bekräfta eller stryk dem. | Inga **?** kvar. | **M** | S |
| V-04 | Notera exakta siffror: intervall per mastery-nivå, poäng, rundstorlekar, gränser. | Tabell med källa per siffra. Ersätter uppgifterna i E5 och E6. | **M** | S |

---

## Epic 1 – Rundor och spelflöde

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E1-01 | Som spelare väljer jag **antal meningar per runda** (5–50). | Val i inställningar och på Hem. API: `size` 5–50 (`SessionService.MaxRoundSize` finns). Valet minns. | B | **M** | S | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend) |
| E1-02 | Som spelare kan jag köra **"oändligt" läge** utan fast rundlängd. | Rundan hämtar nya kort löpande tills jag avslutar. Avsluta ger sammanfattning. | B | **S** | M | ⬜ |
| E1-03 | Som spelare ställer jag in **hur många repetitioner som ingår per runda**. Standard är 5 av de förfallna, resten nya. Sätts det till 0 spelar jag bara nya meningar. | Inställning `reviewsPerRound` (0–rundstorlek). Sessionen respekterar den. Test för 0 och för större än antalet förfallna. | B | **S** | S | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend) |
| E1-04 | Som spelare byter jag **mellan flerval och skriv per kort** utan att byta runda. | Bytesknapp på kortet. Betyget följer det läge som faktiskt användes. | ? | **C** | S | ✅ 2026-11-30 "Skriv i stället" i Flerval (bara den vägen; Skriv till Flerval kräver alternativ från servern). Provat i Chromium. |
| E1-05 | Som spelare får jag **ledtråd** och förstår vad den kostar. | Ledtråd visar första bokstaven. Kostnaden visas innan jag använder den (poäng halveras, se E6-01). | B | **M** | S | 🟡 ledtråd finns, ingen poängkonsekvens |
| E1-06 | Som spelare kan jag **visa svaret** och går vidare utan att gissa. | Knapp finns och ger Again. | S | **M** | S | ✅ |
| E1-07 | Som spelare kan jag **ångra** senaste svaret. | "Ångra" i 10 sekunder efter svar. Servern återställer `Card` och tar bort loggraden. | ? | **C** | M | ✅ 2026-11-30 `POST /reviews/{clientId}/undo`, 7 API-tester, provat i Chromium. Offline-svar tas bort ur kön. |
| E1-08 | Som spelare ser jag **översättningen på/av** (dölj för svårare övning). | Inställning. Av = bara den spanska meningen före svar. | ? | **C** | S | ✅ 2026-11-30 Inställning Visa/Dölj, och "Visa översättning" på kortet vid behov. Provat i Chromium. |
| E1-09 | Som spelare kan jag pausa och **återuppta en avbruten runda**. | Pågående runda sparas lokalt och erbjuds vid nästa start. | ? | **C** | M | ✅ 2026-11-30 Sparas lokalt per användare efter varje kort, förfaller efter 3 h, rensas vid klar runda och utloggning. 6 enhetstester + Chromium. |
| E1-10 | Som spelare får jag **tangentbordsgenvägar** (1–4, Enter, mellanslag för ljud) på dator. | Alla lägen går att spela utan mus. | ? | **C** | S | ✅ 2026-11-30 Flerval: 1–9 väljer, mellanslag spelar ljud, 0 visar svaret. Skriv/lyssna: Enter (siffror och mellanslag är text). Provat i Chromium (`web/scripts/e2e-keys.cjs`). |

---

## Epic 2 – Samlingar och innehåll

Clozemaster organiserar allt som **samlingar** (B). Användarskapade samlingar har egen repetition och egna favoriter och räknas in i totalpoängen (A).

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E2-01 | **Fluency Fast Track**: en ordnad bana i nivåer om 1 000 meningar, ungefär en mening per nyckelord, rankade efter frekvens. | Samlingen visas som "Nivå 1 … N". Per nivå: antal meningar och andel sedda. Nästa nya kort kommer alltid från lägsta ofärdiga nivå. Importen skapar nivåer i stället för frekvensband. | B | **M** | M | 🟡 frekvensband finns |
| E2-02 | **Most Common Words**: de vanligaste orden, en mening per ord. | Egen samling. Valbar som övningskälla. | B | **M** | S | ⬜ |
| E2-03 | **Grammar Challenges**: övningar kring en grammatikpunkt i sammanhang (Pro-innehåll hos Clozemaster). | Minst 10 grammatikpunkter (t.ex. ser/estar, por/para, pretérito/imperfecto) med 50+ meningar vardera. Meningarna väljs i importen via LLM och taggas med punkt. Egen samling per punkt. | B | **S** | L | 🟡 2026-11-30: tio punkter med 372–1 244 luckor vardera ur de 133 861 Tatoeba-paren, egna samlingar `gram-*` (ADR 0011). **Avvikelse:** taggen sätts av spaCy-morfologi OCH en regelbaserad ändelsekontroll i stället för LLM (ingen LLM-granskning är körd); bedömd precision 38–40 av 40 per spår på stickprov (min egen bedömning, inte oberoende; nedre gräns vid 40 av 40 ungefär 91 %). Meningarna är inte granskade av en människa eller en LLM. |
| E2-04 | **Aktiv samling**: jag väljer vilken samling jag övar och byter fritt. | Samlingsväljare på Hem. `collection` stöds redan i API:t. Valet minns. | B | **M** | S | ✅ 2026-11-29 (aktiv samling, sparas per användare och kurs, provat mot riktig backend) |
| E2-05 | **Samlingsförlopp**: antal sedda och inlärda meningar per samling. | Förloppsstapel och siffror per samling. | B | **M** | S | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend). Tvåfärgad stapel: inlärda och sedda |
| E2-06 | **Egna samlingar**: skapa en samling från mina egna meningar. | Skapa/byt namn/radera. Lägg till meningar manuellt. Egen repetition och egna favoriter. Räknas in i totalstatistiken. | A | **S** | L | ⬜ |
| E2-06b | **Mina ord**: spara ord ur ordboken och träna just dem. | `Spara ord` i ordbladet, lista med ta bort, samlingen `mina-ord`, tak 500, export och radering med kontot. | A | **S** | M | ✅ 2026-11-30 (ADR 0014; enhetstester, API-tester, mock-kontraktstest och e2e-words). Uppföljning: blanda in sparade ord i vanliga rundor, sökruta för ord som inte kommit ur en mening. |
| E2-07 | **Ladda upp en samling från fil** (CSV/TSV: mening, översättning, luckord). | Förhandsvisning före import, felrader listas. Luckan hittas automatiskt om den inte anges. Ljud genereras i bakgrunden. | A | **S** | L | ⬜ |
| E2-08 | **Dela en samling** med en länk. | Export till fil räcker för en användare. Länk kräver konton, se D5. | A | **C** | M | ⬜ |
| E2-09 | **Läsa**: längre texter där luckorna fylls i. | Se E3-02. | B | **S** | L | ⬜ |
| E2-10 | **Comprehensible input**: korta sammanhängande texter med översättning under varje mening. | Textbibliotek med översättning per mening. | C | **C** | L | ⬜ |
| E2-11 | **CEFR-nivåer** som samling. | Finns hos Clozemaster? **Ej bekräftat.** Verifieras i V-03. | ? | **C** | M | ⬜ |
| E2-12 | **Export till Anki**: ladda ner mina kort som en fil som Anki läser. | Fyra omfång (inlärda, övade, svåra, en samling), dolda och avstängda utesluts, Cloze-kort med översättning, grundform och källa/författare (Tatoeba, CC BY 2.0 FR) på varje rad, valfria taggar, strömmad fil med tak, importsteg i Inställningar. Ingen schemaläggning följer med. | (utöver Clozemaster) | **S** | M | ✅ 2026-11-30. Provad mot Ankis eget importbibliotek (pip `anki`, i en tom samling), inte i skrivbordsprogrammets gränssnitt eller mobilapparna. Format: Ankis textimport, inte .apkg (se README). Saknas: .apkg, schemaläggning, flera språk i Back Extra |

---

## Epic 3 – Spellägen utöver MVP

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E3-01 | **Lyssna med riktigt ljud** (valfritt, se D12): kör TTS-steget mot Azure och verifiera hela vägen. | 2 000 meningar med ljud. Spelas upp i appen, inklusive offline efter förhämtning. 0,75× låter naturligt. | B | **S** | S | 🟡 kod finns, aldrig körd mot Azure. Skjuts till sprint 4. Beslutsunderlag: [ADR 0028](adr/0028-ljud-neurala-roster.md). |
| E3-02 | **Läsläge**: hela stycken med flera luckor i en text. | En text visas med 3–6 luckor. Varje lucka rättas och betygsätts som ett eget kort. Texten är sammanhängande och på användarens nivå. Bygger på fas 2 i specen (berättelsegenerator). | B | **S** | L | ⬜ |
| E3-03 | **Tala-läge**: jag säger svaret högt. Clozemaster lanserade det i iOS-appen under 2026, och det beskrivs som mer av en uttalsövning. | Mikrofon via webbläsaren. Taligenkänning (Web Speech API eller Azure Speech). Rätt uttal räknas som rätt svar. Tydligt felmeddelande när webbläsaren saknar stöd. **Specen valde bort uttalsbedömning, så detta kräver ett beslut.** | C | **C** | L | ⬜ |
| E3-04 | **Lyssna i samlingar utan inbyggt ljud** (egna samlingar). | TTS genereras när en egen samling skapas. | B | **C** | M | ⬜ |
| E3-05 | **Ljud efter svaret spelas automatiskt**, och jag kan stänga av det. | Inställning, på som standard. | S | **M** | S | 🟡 spelas, ingen inställning |
| E3-06 | **Val av röst** (es-ES, es-MX, m/k). | Inställning används vid uppspelning när flera röster finns per mening. | ? | **C** | M | 🟡 röst sparas, påverkar inget |
| E3-07 | **Ljud av/på.** Av betyder att inget ljud spelas och att Lyssna-läget och alla ljudknappar döljs. | Inställning (På/Av) som gäller hela appen. Ett sparat Lyssna-val och en direktlänk till Lyssna faller tillbaka på Flerval. Ljudknappar visas bara när ljud är på **och** kortet har en ljudfil. Provat i Chromium mot mock-servern i båda lägena. Saknas ljud i hela databasen visar Lyssna ett tydligt tomt-läge. | D12 | **M** | S | ✅ 2026-11-29 |
| E3-08 | **Ordslagning**: tryck på ett ord i en mening och få grundform, ordklass och översättningar ur en inbyggd ordbok. | Efter svaret är orden i meningen knappar; ett tryck öppnar ett ark med ordet, grundformen, ordklass (och genus), upp till tre översättningar, "vanligaste ord nr N" och en länk till Wiktionary (ny flik, `noopener noreferrer`). Före svaret är **inget** ord tryckbart och inget uppslag skickas (provat). Tangentbord (Tab, Enter, Mellanslag, Escape), fokus in och tillbaka, skärmläsarvänligt, "Slå upp ord" ger tryckytor på minst 44 px (mätt på 390 och 320 px). Kräver nät, med begripligt fel. Källan (Wiktionary via doozan/spanish_data, CC BY-SA 3.0) står i arket, på Om-sidan och i README. `GET /lookup` (60/min och användare). | Clozemaster | **S** | L | 🟡 **Byggt och provat 2026-11-30 (ADR 0012).** Ordboken: **115 892** poster i es-en.data, **37 764 rader** i `WordGlosses` för **50 683 behövda ordformer** (databasen som helhet 28 MB för 133 861 meningars urval, `WordGlosses` 5,3 MB). **Mätt på de 10 000 luckorna:** luckans ordform får minst en gloss i **90,7 %** (9 066), lemmat i 91,6 %, och **95,0 %** av alla ord i luckornas meningar (74 611 av 78 540). **Stickprov om 2 × 40 uppslag, granskade för hand** (det första ledde till fyra rättningar: `era`, `a`/`A`, `había`/`sé`, `mi`; det andra är oberoende): **74 av 80 användbara**, 3 delvis (`esto` visar "neuter singular of éste", `pesar` visar bara "grief", `tope`), 3 saknas (namn: `Tom`, `Mary`; verbformen `fueses` vars lemma spaCy gav fel). **Kvar och ärligt:** av de 5,0 % ord i luckornas meningar som saknar uppslag är 2,4 procentenheter namn och 1,9 böjda verbformer där spaCys lemma är fel (`crees` → `creser`, `deberías` → `deberiar`), ett lemma per form (`fue` → bara `ser`), namn saknas, engelska översättningar, `a` saknas i källan (vårt eget tillägg), share-alike för ordbokdatat är **inte bedömd** och ska granskas i E11-06 (datat distribueras inte som fil, bara som uppslag). Inte provat: på riktig enhet och med skärmläsare (bara aria-snapshot i Chromium). |
| E3-09 | **Ordförrådstäckning** ("du känner igen ca 62 % av orden i vanlig spanska"): andel av orden i vanlig text som tillhör inlärda ord. | `coverage` i `GET /stats?progress=true`: `pct`, inlärda lemman, `ofTop`, avstånd till 80/90/95 % och en kurva. Täljare: summa av `Word.FrequencyCount` över inlärda lemman (samma definition som Statistik, en gång per lemma, topp 20 000), nämnare: topp 20 000 lemman (dokumenterat val), räknat i SQL. Statistik: kort med stor siffra, diagram med textalternativ och tabell, målen och förklaringen "Så här räknar vi" med ärlig ton. Hem oförändrad. | Clozemaster | **S** | M | 🟡 **Byggt och provat 2026-11-30 (ADR 0012).** Mätt på riktig data: 80 / 90 / 95 % av texten täcks av de 525 / 2 008 / 4 772 vanligaste lemmana; täckningen ökade med inlärda ord (1, 4, 15, 30 lemman: 3,3 / 6,8 / 13,5 / 15,0 %) och stämde med en oberoende uträkning ur `lemma_counts.json`. **`GET /stats`** på den stora databasen (1,1 M loggrader, 3 134 lärda lemman), p50: Hem 229 → 222 och 221 → 237 ms (oförändrat), Statistik 288 → 309 och 284 → 320 ms (+25–35 ms). Den första formuleringen (GROUP BY min/max) gav 1,7 s och byttes mot DISTINCT. **Kvar och ärligt:** det är en uppskattning ur frekvenser (undertexter, lemmatisering med fel), inte ett test; en databas som inte importerats om saknar `FrequencyCount` och `LemmaFrequencies` och visar då inget kort; ingen täckning på Hem eller Samlingar (Hem är trång). |

---

## Epic 4 – Lärstöd

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E4-01 | **Explain**: efter ett svar kan jag be om en förklaring av meningen och grammatiken (hos Clozemaster skrivs den av ChatGPT och erbjuds efter fel svar). | Knapp efter svar. Förklaringen på svenska eller engelska (inställning). Cachas per mening så den bara genereras en gång (D6). Visar tydligt att texten är genererad. | B | **S** | M | 🟡 hela vår sida provad mot riktig backend med en lokal låtsasserver som imiterar Anthropic (väg, nyckel, version, cache, dagsgräns, ingen personlig data skickas). **Aldrig provad mot Anthropics riktiga API.** Av som standard |
| E4-02 | **Ordinformation**: lemma, ordklass, frekvens, böjning, exempel på andra meningar. | Ordkortet efter svaret utökas. Lång tryckning på ett ord i meningen visar dess uppgifter (kräver tokens per mening i API:t). | S | **S** | M | 🟡 lemma, klass och rang för luckordet |
| E4-03 | **Redigera mening**: rätta översättning, lägg till anteckning, ledtråd och uttalsnotering. Hos Clozemaster är redigering och uttalsnoteringar Pro. | Fält per mening, sparas separat från Tatoebas original så importen aldrig skriver över dem. Visas efter svar. | A | **S** | M | 🟡 privata anteckningar ✅ (backend + gränssnitt, provat i riktig webbläsare mot riktig backend och Postgres). Redigering av översättning och uttalsnotering saknas |
| E4-04 | **Rapportera dålig mening** så att den hoppas över. | Knapp. Menyn ger "dålig mening", "fel översättning", "fel ljud". Meningen tas bort ur mina rundor och loggas för nästa import. | ? | **S** | S | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend och Postgres) |
| E4-05 | **Dölj mening** ("visa aldrig mer"). | Kortet tas ur rotation utan att historiken raderas. | ? | **S** | S | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend och Postgres) |
| E4-06 | **Ställ in "% mastered" manuellt** på en mening (Pro hos Clozemaster). | Min inställning översätts till FSRS-stabilitet. Samma mekanism som "Kan redan". | A | **C** | S | 🟡 "Kan redan" finns |
| E4-07 | **Skillnad mellan lika ord** (por/para, ser/estar) som varning efter fel svar. | Förvirringspar listas i importen och visas efter ett fel svar. | S | **C** | M | ⬜ |

---

## Epic 5 – Repetition och mastery

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E5-01 | **Repetition per dag och nya per dag** går att ställa in. | Inställningar finns och används. | S | **M** | S | ✅ |
| E5-02 | **% mastered** per mening (0/25/50/75/100) som härleds ur FSRS-stabilitet. | Fast mappning från stabilitet till nivå, dokumenterad i README. Visas på kortet och i samlingar. Se D1 och V-04. | B | **M** | S | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend) |
| E5-03 | **Inlärd mening** = 100 % mastered. **Inlärt ord** räknas i statistiken efter samma regel. | En enda definition av "inlärd" i hela appen. Idag: lemma med stabilitet ≥ 21 dagar. | B | **M** | S | ✅ 2026-11-29 (inlärd = 100 % mastered = stabilitet ≥ 60 dagar, överallt) |
| E5-04 | **Repetitionsordning**: förfallna först, mest försenade först. | | S | **M** | S | ✅ |
| E5-05 | **Valbara intervall per mastery-nivå** (alternativ motor). Hos Clozemaster uppges 1 dag, 10 dagar, 30 dagar och 180 dagar, ändringsbara i Pro. | Inställning för motor: FSRS eller fasta intervall. Fasta intervall följer tabellen efter V-04. Ett fel svar nollställer till 0 %. Test för båda. | C | **C** | M | ⬜ |
| E5-06 | **Optimera FSRS-vikterna** mot min historik. | Python-optimeraren körs mot `ReviewLog` och skriver vikter som API:t läser. | S | **C** | M | ⬜ |
| E5-07 | **FSRS mot officiella referensvektorer.** | Testerna jämför mot den officiella implementationens utdata för minst 20 sekvenser. | S | **M** | S | ✅ 150 sekvenser, 1 946 steg mot py-fsrs 5.1.1 (`tests/fixtures/fsrs-reference.json`). Hittade två avvikelser, båda rättade. |
| E5-08 | **Förhandsvisa nästa intervall** per svar. | Efter svar: "Nästa gång om N dagar" (finns). Före svar visas inget. | S | **M** | S | ✅ |
| E5-09 | **Inställningar i avsnitt.** Skärmen var drygt fyra skärmhöjder på en iPhone (390×844). | Fem hopfällbara avsnitt (h2 med riktig knapp, aria-expanded, ≥ 44 px, pil som vänds): Övning och Utseende och ljud öppna, Konto, Mina data och Övrigt hopfällda. Valet minns per enhet; hash-länkar (`#konto`, `#anki`) och obekräftad e-post öppnar rätt avsnitt; hopfällt innehåll är `hidden` (ingen Tab, inte i tillgänglighetsträdet). Standardläget är ca 2,2 skärmhöjder (uppmätt 1823 px på 390×844, före 4113 px). Om-sidan fick en sann ljudtext och raden Version (app- och serverbyggtid, `/api/v1/about`). | — | **S** | S | ✅ 2026-11-30 |

---

## Epic 6 – Motivation: poäng, mål, statistik

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E6-01 | **Poäng**. Clozemasters dokumentation anger (4 poäng för flerval, 8 för skriv) × (% mastered ÷ 25). Ledtråd och tidig repetition halverar. Fel svar ger 0. Favoritövning ger fast 2. Forum och dokumentation säger emot varandra om detaljer. | Poäng per svar lagras i `ReviewLog`. Total och per dag visas. Formeln ligger på ett ställe och har tester. Siffrorna stäms av i V-04. | A (delar C) | **S** | M | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend) |
| E6-02 | **Dagligt mål** (antal poäng eller meningar) med förlopp på Hem. | Mål i inställningar. Hem visar förlopp. Streak räknas när målet nås (alternativ till "minst en repetition"). | ? | **S** | M | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend och Postgres) |
| E6-03 | **Streak** med frysning/skydd. | Visas på Hem. Ett skydd tjänas per 7 dagar i streak (högst 2 sparade), en missad dag förbrukar ett automatiskt och streaken fortsätter. | B (grund) | **S** | S | ✅ 2026-11-30 (backend, gränssnitt och tester; härlett ur historiken utan ny tabell, ADR 0010). Avvikelse från ursprungstexten: ingen inställning, regeln är fast. **Mätt** på kopia av extremanvändaren (96 000 loggrader, 366 speldagar, Postgres lokalt, 6 anrop, bullrig delad maskin): `/stats` före 219 ms (min) / 266 ms (median), efter 201 / 242 ms; `?progress=true` 355 / 384 ms före, 290 / 389 ms efter. Alltså ingen försämring (streaken hämtar inte längre tidsstämplar i bitar). `/me/achievements` ca 330 ms (nytt, anropas inte från Hem). |
| E6-04 | **Utökad statistik** (Pro hos Clozemaster): poäng över tid, inlärda per vecka, retention per samling, tid per svar, svåraste meningar och ord. | Statistiksidan får flikar. Alla siffror kommer från `ReviewLog`. Diagram följer designsystemet och har textalternativ. | B | **S** | L | 🟡 grundstatistik |
| E6-05 | **Leaderboard** (vecka/total). Poängen är bunden till framsteg hos Clozemaster. | Opt-in, valfritt visningsnamn, vecko- och totallista. Kräver E11-01 och integritetsbeslut (E11-06). | B | **C** (efter E11) | M | ⬜ |
| E6-06 | **Prestationsmärken.** Clozemaster har dem inte (ej belagt); vi bygger dem som del av förlåtande spelkänsla. | 15 prestationer härledda ur historiken, `GET /me/achievements`, lista på Statistik, firas lugnt en gång i rundans sammanfattning. | ? | **C** | M | ✅ 2026-11-30 (ingen ny tabell; **inga topplistor**, E6-05 ligger kvar som ⬜). Begränsning: ordtrösklar följer nuläget och saknar datum; "Felfri tia" är tio rätta i följd eftersom rundor inte sparas. |
| E6-07 | **Veckosammanfattning** (e-post eller i appen). | Söndagsvy: veckans repetitioner, nya ord, streak. | ? | **C** | S | ⬜ |
| E6-08 | **Påminnelser** (push eller e-post) om förfallna kort. | Webbpush från PWA:n. Tid i inställningar. Kräver service worker och notistillstånd. | ? | **C** | M | ⬜ |

---

## Epic 7 – Importkedja och datakvalitet

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E7-01 | **Kör hela importen på riktig Tatoeba-data** (10 000 meningar). | `fetch` fungerar mot tatoeba.org. Fördelning per samling rapporteras. Manuell stickprovskontroll av 100 meningar dokumenteras. | S | **M** | M | ⬜ (blockerat i dev-miljön) |
| E7-02 | **LLM-filtret i drift** mot Anthropic batch-API. | Bortfall 10–20 % (specens uppskattning). Betygsfördelningen loggas. Meningar där en distraktor också passar fångas. | S | **M** | S | 🟡 kod testad mot fejkat API |
| E7-03 | **Distraktorkvalitet**: undvik distraktorer som också är giltiga. | LLM-prompten kontrollerar det uttryckligen (finns). Mät andel och minska med en andra pass. | S | **S** | M | 🟡 2026-11-30 deterministisk korpuskontroll i `cloze` (trigram, standard på; `--distractor-check`). På de 10 000 utvalda luckorna avvisas 3 009 av 30 000 distraktorer (10 %) i 2 087 luckor, 0 luckor faller bort (reserv tar platsen). Stickprov om 40 avvisade: ca 28 % klart giltiga alternativ, ca 18 % gränsfall, resten bara grammatiskt möjliga; bland 40 kvarvarande ca 15 % fortfarande giltiga. Hjälper lite, fångar inte allt; LLM-passet (E7-02) behövs fortfarande. |
| E7-04 | **Kvartalsvis omkörning** utan att tappa historik. | `load` matchar på Tatoeba-id (finns). Dokumenterad rutin och test mot en ändrad exportfil. | S | **S** | S | 🟡 |
| E7-05 | **Tatoebas ljud som alternativt spår** där licensen tillåter. | Filtrering på licens. Bara CC BY/CC BY-SA om appen delas. | S | **C** | M | ⬜ |
| E7-06 | **Frekvenslistans licens** kontrollerad. (Ordboken för ordslagning, Wiktionary CC BY-SA 3.0, har samma öppna frågan om share-alike: E3-08, E11-06.) | Listans licens dokumenterad i README innan offentlig delning. | S | **S** | S | ✅ 2026-11-30 CC BY-SA 4.0 (innehåll), MIT (kod). Källa på Om-sidan; share-alike för härledda rangtal till juridisk granskning (E11-06). |
| E7-07 | **Doozan som riktig källa i importern** när tatoeba.org inte går att nå. | `fetch --source doozan` (fast URL, bara https mot raw.githubusercontent.com, inga omdirigeringar till andra värdar, storleksgräns) och `pair --source doozan` (nivå >= 5, 3-20 ord, dubblettfritt, bortfall per orsak). Testad mot fixture (20 rader). | S | **S** | S | ✅ 2026-11-30 Samma 133 861 par som det gamla Python-skriptet (jämfört rad för rad), som är borttaget. Hämtningen verifierad mot GitHub. |
| E7-08 | **Kvalitetsfilter utan LLM** (`filter --no-llm`). | Förklarbara regler ger betyg 0-2 i stället för "allt är 2"; fördelning mätt och stickprov granskat. | S | **S** | S | 🟡 2026-11-30 Standard: URL/markup, andra skriftsystem, oöversatt, längdförhållande mot översättningen. Av 133 861 par får 67 betyg 0 och 952 betyg 1. Stickprov om 40 + 40: de bäst betygsatta var alla bra; de sämst betygsatta var mest fria översättningar/idiom (ca 35 % klara brister, resten hela meningar). Hjälper lite; ersätter inte E7-02. Strängare regler (siffror, egennamn) bakom `--strict`; "saknar verb" borttagen (spaCy-falsklarm). |

---

## Epic 8 – Plattform

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E8-01 | **Installerbar PWA** på iOS och Android. | Provad på riktig telefon: ikon, helskärm, ingen webbläsarkrom. | S | **M** | S | 🟡 byggd, ej provad på enhet |
| E8-02 | **Offline-nedladdning** av en hel samling eller nivå (Pro, mobil hos Clozemaster). | "Ladda ner nivå 1" hämtar meningar och ljud till cache/IndexedDB. Fungerar i flygplansläge. Visar lagringsstorlek och kan rensas. | B | **S** | L | 🟡 bara förhämtad runda |
| E8-03 | **Synk mellan enheter.** | Servern är sanningen. Offline-kön är idempotent (finns). Provad med två enheter. | B | **M** | S | 🟡 |
| E8-04 | **Gränssnittsspråk** (svenska, engelska). | Texter i resursfiler. Språkval i inställningar. Krävs för fler användare. | ? | **S** | M | ⬜ |
| E8-05 | **Exportera min data** (JSON/CSV). | Alla kort, loggar och inställningar i en fil. Krävs för flera användare (GDPR), görs i E11-05. | ? | **M** | S | ✅ 2026-11-29 (via E11-05) |
| E8-06 | **Ta bort allt** (nollställ framsteg). | Bekräftelsedialog. Raderar `Card` och `ReviewLog`. Kontoradering görs i E11-05. | ? | **M** | S | ✅ 2026-11-29 (via E11-05) |
| E8-07 | **Tillgänglighet**: skärmläsare, kontrast, fokusordning, reducerad rörelse. | Granskad mot WCAG 2.2 AA med skärmläsartest. | S | **S** | M | 🟡 grund finns |

---

## Epic 9 – Fler språk (se D3)

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E9-01 | **Språkneutral datamodell**: `Language` (mål) och `SupportLanguage`, och språk per mening, ord och samling. | Migration. Befintlig spanska data är `es←en`. API:t tar `lang`. | B | **S** | M | ⬜ |
| E9-02 | **Importer per språk**: lemmatiserare, frekvenslista, röster. | `--lang fr` kör hela kedjan. spaCy-modell och röster väljs per språk. | B | **C** | L | ⬜ |
| E9-03 | **Flera språkpar** och byte mellan dem. | Språkväljare. Statistik per språk. | B | **C** | M | ⬜ |
| E9-04 | **Språk med annat skriftsystem** (kinesiska, japanska, arabiska, hindi). | Särskild hantering av ordgränser, riktning och inmatning. | B | **C** | L | ⬜ |

---

## Epic 10 – Drift och kvalitet

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E10-01 | **CI**: bygg och testa vid varje push. | GitHub Actions kör `dotnet test` och `npm test`, samt migrationskontroll. | S | **M** | S | 🟡 workflow skriven 2026-11-29, aldrig körd på GitHub |
| E10-02 | **Docker verifierad.** | `docker compose up` ger en körande app. Hälsokontroll. | S | **M** | S | 🟡 2026-11-30 Healthchecks på alla tjänster (`docker-compose.prod.yml`), `docker compose config` godkänner båda compose-filerna (ett YAML-fel i `docker-compose.yml` som hindrade `up` är rättat). **Fortfarande inte provkört:** `docker build` och `docker compose up` (ingen Docker-daemon i utvecklingsmiljön). Görs på en dator med Docker: `docs/DEPLOY.md` avsnitt 9 listar vad som återstår. |
| E10-03 | **Hosting** (Azure Container Apps eller QNAP + Traefik). | Beslut, deploy-skript, HTTPS, backup av Postgres. | S | **M** | M | 🟡 2026-11-30 **Beslut:** en liten Linux-server (VPS eller NAS) med Docker Compose och **Caddy** (automatiskt HTTPS) i stället för Azure/Traefik: minst konfiguration. `docker-compose.prod.yml`, `deploy/Caddyfile`, dagliga `pg_dump`-kopior med rotation, `scripts/smoke.sh`, `docs/DEPLOY.md`. Provat lokalt: Caddy (intern CA) framför API:t i Production (HTTPS, HSTS, förfalskad `X-Forwarded-For` skrivs över), smoke, backup och återställning mot riktig Postgres. **Inte provat:** Docker, riktigt Let's Encrypt-certifikat, riktig server/NAS, SMTP, off-site-kopiering (bara beskriven). Registreringen kan begränsas (inbjudningskod, stängd; standard `invite` i produktion, ADR 0008). Öppet: egen off-site-automatik. |
| E10-04 | **Säkerhetskopiering och återställning.** | Schemalagd `pg_dump`. Återställning provad. | S | **M** | S | 🟡 skript och driftsdokument klara och provade mot riktig Postgres 2026-11-29. Schemaläggning är din att sätta upp (`docs/DRIFT.md`) |
| E10-05 | **Observabilitet**: strukturerade loggar, felrapportering. | Loggnivåer, fel i frontend skickas till servern. | S | **C** | S | ⬜ |
| E10-06 | **Prestanda**: `Stats` räknar i minnet över 400 dagar. | Mätt med 500 000 loggrader. Index och SQL-aggregering om det behövs. | S | **C** | S | 🟡 räkningar begränsade till dagens gräns 2026-11-29 (2,6–2,9× fler anrop/s). Statistikens streak läser fortfarande alla datum i minnet |
| E10-07 | **End-to-end-tester i webbläsare** (Playwright) i CI. | Skriv-, flerval- och lyssningsrunda mot riktig backend. | S | **S** | M | 🟡 2026-11-30 `npm run e2e` (143 kontroller i Chromium mot mocken) ligger nu i CI. Saknas: skriv-/lyssningsrunda mot RIKTIG backend i CI (finns som lokala skript `e2e-real*.cjs`). CI ej körd på GitHub. |
| E10-08 | **Uppgradera till senaste .NET LTS.** | `TargetFramework` och EF-paket höjda. Alla tester gröna. | S | **S** | S | ✅ 2026-11-30 (se E10-10) |
| E10-09 | **Färre frågor per anrop.** `/session` kör ~12 frågor (användarkontroll, kurs, inställningar, räkningar, urval) och tar ~24 ms för ett enskilt anrop. Ramverket själv tar ~3 ms. | Slå ihop och cacha användarkontroll och kursupplösning per anrop. Mät före och efter. Mål: under 10 ms. | **C** | M | ⬜ |
| E10-10 | **Upgradera till .NET 10 LTS blockerades i utvecklingsmiljön** (bara 8 gick att installera), vilket är en del av E10-08. | Görs lokalt hos dig där SDK:n finns. | **S** | S | ✅ 2026-11-30 .NET 10.0.15. 359 tester, e2e mot riktig Postgres och identiskt OpenAPI-kontrakt. Docker/CI ej provkörda. |
| E10-11 | **Säkerhetsrubriker och härdning.** `nosniff`, `X-Frame-Options`, strikt CSP på PWA:n, `no-store` på API:t, HSTS i produktion, begränsad body-storlek. | Testat. CSP är **inte** provad mot den byggda PWA:n i riktig webbläsare, så kontrollera att inget blockeras (konsolen) innan lansering. | **M** | S | ✅ 2026-11-29 |
| E10-12 | **Klient-IP bakom reverse proxy** (`Security:TrustForwardedHeaders`), annars delar alla användare samma hastighetsgräns på `/auth`. | Testat: per-IP-kvot med proxy-förtroende, och förfalskad header ignoreras utan. | **M** | S | ✅ 2026-11-29 |
| E10-13 | **UX/tillgänglighet 2026-11-30** (oberoende granskning, mätt med Playwright). **Gjort:** facit läcker inte längre till skärmläsare (luckan är `role="img"` "lucka" utan text i DOM:en, i Flerval, Skriv, Lyssna och placeringstestet); "Fortsätt" är sticky längst ner med `env(safe-area-inset-bottom)` och syns utan scroll på 320–412 px; fokus flyttas efter svar, Fortsätt och Ångra; Hem på 375×667 visar "Starta runda" utan scroll och e-postadressen bryts vid naturliga tecken; `lang="es"`/`"en"` på meningar, alternativ, svarsfält och feedback; accenttangenter ≥ 44 px (auto-fit, 4 per rad under 375 px) och inline-länkar ~44 px; ram/spår på kontroller 3:1 i båda teman (`--ctl-border`, låst av `src/lib/contrast.test.ts`); riktiga rubriknivåer (h2), progressbar med namn och värdetext; flikar med piltangenter (ARIA); begripliga fel med "Försök igen" och utan nollor/streak när data saknas; `enterkeyhint="send"`, `inputmode` och `visualViewport`-hantering för skärmtangentbordet. Låst av `web/scripts/e2e-a11y.cjs`. | Granskningens måste-fixar och bör-fixar rättade, med mätning före/efter. | **S** | M | 🟡 2026-11-30 Provat i Chromium (mocken), inte på riktig iPhone/VoiceOver; tangentbordshanteringen är robust men oprovad på riktig iOS. **Skjutet upp:** rem-baserade textstorlekar (px→rem), finputsning av Lyssna på små skärmar, terminologiförklaringar. Ej åtgärdat: fyllning mot spår i ljust läge (gul fyllning mot ljust spår når inte 3:1, bara ramen runt spåret gör det), accenttangenter för ¿ och ¡ (behövs inte, svaret är ett ord). |

---

## Epic 11 – Konton och flera användare

**Gör detta innan riktig data samlas.** Idag saknar `Card`, `ReviewLog` och `AppSettings` en användare, och API:t skyddas av en delad nyckel.
Att lägga till användare efter att data finns kräver en migration av allt som redan spelats.

| ID | Story | Acceptans | Prio | Storl. | Status |
|---|---|---|---|---|---|
| E11-01 | **Användarmodell.** `User`-tabell. `UserId` på `Card` (nyckel `UserId + ClozeId`), `ReviewLog` och `AppSettings` (en rad per användare). Befintlig data flyttas till första användaren. | Global query-filter på `UserId`. **Integrationstest per endpoint: användare A ser eller ändrar aldrig B:s data.** Migration provad på en databas med data. | **M** | L | ✅ 2026-11-29 (isolering testad per endpoint, uppgradering från gamla schemat testad mot Postgres) |
| E11-02 | **Autentisering med bearer-token** (OIDC, PKCE) i stället för delad API-nyckel. Samma flöde för PWA och senare native-app (D7). | API validerar JWT och mappar `sub` till `User`. Inga cookies krävs. API-nyckeln tas bort eller blir bara för lokal utveckling. Token förnyas utan att avbryta en runda. | **M** | M | 🟡 egen JWT + roterande refresh klart 2026-11-29. Extern OIDC-leverantör (D7) ej byggd, se E11-12 |
| E11-03 | **Inloggningssätt**: e-post (magic link eller passkey), Google, Apple. | Provat på iOS och Android. Apple kräver normalt Sign in with Apple om andra sociala inloggningar erbjuds i en iOS-app. **Verifiera aktuell regel.** | **S** | M | ⬜ |
| E11-04 | **Onboarding**: välj mål och nivå (E14-01), daglig tid, och guide för att **spara på hemskärmen** (iOS: Dela → Lägg till på hemskärmen. Android: installationsknapp). | Ny användare når första rundan på under två minuter. Guiden visas bara i webbläsare, inte i installerad app. | **M** | M | 🟡 2026-11-30 Hemskärmsguide klar: kort på Hem med Dela-stegen (iOS), menystegen eller en riktig Installera-knapp (Android), borta när installerad eller avfärdad. Provat med enhetsemulering. Saknas: val av mål/nivå/daglig tid i onboarding, och test på riktig iPhone. **Uppdaterat 2026-11-30 (UX/tillgänglighet):** bannrarna (e-post, hemskärm) ligger nu efter dagens runda, och för nya användare är "Hitta din nivå" (under 5 minuter, startar på rätt nivå, "Hoppa över för nu") det primära kortet högst upp med "Starta runda" som sekundär tills testet gjorts eller avfärdats. Ingen tvångsomdirigering. **Uppdaterat 2026-12-01 (Första minuten, ADR 0019):** nytt konto ser bara ett stort "Börja" (5 meningar i Flerval, 2 tryck till första rättade svar) och nivåfrågan som valfritt kort; bannrar och hemskärmstips först efter första rundan; vänligare e-postspärr som går vidare själv. Saknas: val av mål/daglig tid i onboarding, test på riktig iPhone. |
| E11-05 | **Kontohantering**: logga ut överallt, byt e-post, **exportera all min data**, **radera konto och all data**. | Radering tar bort `User`, `Card`, `ReviewLog`, inställningar och egna samlingar. Export ger en JSON med allt. Båda testade. | **M** | M | 🟡 utloggning, export och radering klara 2026-11-29. Byte av e-post saknas |
| E11-06 | **Integritet och juridik**: integritetspolicy, villkor, samtycke, dataminimering, lagring i EU, databehandlaravtal (Azure, Anthropic, inloggningsleverantör), åldersgräns. | Granskad av någon med juridisk kompetens **före** första externa användare. Policyn finns i appen. | **M** | M | ⬜ |
| E11-07 | **Missbruksskydd**: rate limiting per användare, kvoter för LLM och TTS, e-postverifiering. | Kvotöverskridande ger tydligt felmeddelande. Kostnad per användare går att läsa (E12-02). | **S** | M | 🟡 hastighetsgräns på /auth klar. Kvoter för LLM/TTS saknas |
| E11-08 | **Delat innehåll och personlig data hålls isär.** `Sentence`, `Word`, `Cloze` är globala och skrivskyddade för användare. Egna samlingar och redigeringar ägs av användaren. | Importen kan köras utan att röra användardata. Redigeringar av en mening är per användare (E4-03). | **M** | M | ✅ 2026-11-29 (innehåll globalt, användardata filtreras automatiskt) |
| E11-09 | **Språkneutral modell** (ersätter E9-01): `Language`, kurs (`Course` = målspråk + stödspråk) per användare, och språk per mening, ord och samling. | Befintlig spanska data blir kurs `es←en`. API:t tar `courseId`. Alla frågor filtrerar på kurs. | **M** | M | 🟡 modell och API klara 2026-11-29. Ingen kursväljare i UI, importen tar `--course` |
| E11-10 | **Innehållsadmin**: se rapporterade meningar (E4-04), dölja och rätta, se kvalitetsmått. | Enkel adminvy för roll `admin`. | **S** | M | 🟡 rapportlista, markera hanterad och stäng av mening för alla ✅ (provat mot riktig backend). Kvalitetsmått saknas |
| E11-11 | **Skalning**: anslutningspool, statistik som SQL-aggregering, cache, lasttest. | Lasttest med 1 000 samtidiga användare och 1 000 000 loggrader. Svarstid för `/api/session` under 300 ms (föreslagen gräns). | **S** | M | ⬜ **Delvis, 2026-11-30:** mätt på 1,1 miljoner loggrader, 1 miljon kort och 1 005 användare (553 MB) som tung användare (96 000 loggrader, 8 000 kort): session 22–55 ms (p50), review 14 ms, samlingar 41 ms, export 875 ms (26 MB), **statistik 297 ms** (p95 456 ms). Statistiken hämtar nu bara 30 dagars tidsstämplar och äldre bitar bara medan streaken fortsätter; det hjälper normala användare men inte extremfallet med aktivitet varje dag i ett år, där tiden går åt till att tolka 96 000 tidsstämplar. Nästa steg om det behövs: spara lokalt datum per loggrad (kolumn + migrering) och gruppera i SQL. **Samtidighet:** 200 användare som spelar utan betänketid mot samma databas gav 302 anrop/s, **0 fel**, inga serverfel och 339 MB minne; svarstiderna då (session p50 508 ms, review 528 ms) är kö, eftersom generatorn, Postgres och API:t delade samma delade sandlådemaskin. En riktig användare gör ett anrop var 3–5:e sekund, så 300 anrop/s motsvarar grovt 1 000–1 500 aktiva användare på den här maskinen. Inte gjort: 1 000 samtidiga mot dedikerad hårdvara, och mätning av Postgres-anslutningspoolen under längre tid. |
| E11-12 | **Extern OIDC-leverantör** (D7): API:t kan validera tokens från en hanterad leverantör och skapa användare vid första inloggning. | Konfiguration `Auth:Authority`. `sub` mappas till `User`. Samma tester för isolering. Egen inloggning kan stängas av. | **S** | M | ⬜ |
| E11-13 | **E-postverifiering och återställning av lösenord.** Saknas helt idag: en användare som glömt sitt lösenord kan inte komma in. | Verifieringsmejl vid registrering, engångslänk för återställning (kort giltighet, används en gång), alla sessioner återkallas vid byte. Kräver e-posttjänst. **Blockerar öppen registrering.** | **M** | M | 🟡 backend + gränssnitt klara och provade med riktiga länkar ur serverloggen. **Aldrig provat mot en riktig SMTP-server**, och det blockerar öppen registrering |
| E11-14 | **Byte av e-post och lösenord** i inloggat läge. | Kräver nuvarande lösenord. Alla andra sessioner återkallas. | **S** | S | 🟡 backend + gränssnitt klara. Byte av e-post provat mot mocken, ej mot riktig backend |
| E11-15 | **Förlorade uppdateringar på `Card`.** Två samtidiga repetitioner av samma kort läser samma tillstånd, och den sista skrivningen vinner, så `Reps` kan bli lägre än antalet loggrader. Loggen är alltid komplett. | Optimistisk samtidighet (`xmin` eller versionsfält) med omförsök. Test med 16 parallella repetitioner där `Reps` = antal loggrader. | **C** | S | ✅ 2026-11-29 (versionskolumn på `Card`: 16 samtidiga repetitioner gav Reps 4 före, 16 efter) |
---

## Epic 12 – Betalningsberedskap (bygg inte betalning nu)

Målet är att en betalmodell ska gå att lägga till utan att skriva om appen. **Ingen betalning, inga priser och inga butiksköp byggs i den här epiken.**

| ID | Story | Acceptans | Prio | Storl. | Status |
|---|---|---|---|---|---|
| E12-01 | **Entitlements-lager**: `Plan` och rättigheter (till exempel max rundstorlek, lyssningsrundor per dag, egna samlingar, Explain per dag) läses från en enda server-tjänst. Alla användare får en plan med full tillgång tills vidare. | Inga funktionsgränser är hårdkodade i klienten. Test visar att en "gratis"-plan begränsar och en "full"-plan inte gör det. Klienten läser rättigheter från API:t. | **M** | M | ⬜ |
| E12-02 | **Användningsmätning** per användare: LLM-anrop, TTS-tecken, lagring, aktiva dagar. | Kostnad per aktiv användare går att räkna ut. Underlag för prissättning (D8). | **S** | M | ⬜ |
| E12-03 | **Betalarkitektur**: webb via Stripe Billing, mobil via butikernas köp (till exempel via RevenueCat), allt som uppdaterar samma entitlement. | Designdokument (ADR) med flöden för köp, förnyelse, avbokning, återbetalning och återställning av köp. **Ingen kod.** Verifiera Apples och Googles aktuella regler för digitala prenumerationer. | **S** | S | ⬜ |
| E12-04 | **Gratisnivå och provperiod**: vad som är gratis, vad som ligger bakom betalning (D8). | Beslutad tabell av funktion och nivå. Ingen implementation. | **S** | S | ⬜ |
| E12-05 | **Paywall-komponenter** bakom en funktionsflagga. | Komponenter finns men visas aldrig förrän flaggan sätts. | **C** | S | ⬜ |
| E12-06 | **Faktura, kvitto, moms (EU) och regionpriser.** | Byggs när betalning byggs. | **C** | M | ⬜ |

---

## Epic 13 – Mobilberedskap (PWA nu, native senare)

| ID | Story | Acceptans | Prio | Storl. | Status |
|---|---|---|---|---|---|
| E13-01 | **Beslut: Capacitor kring den befintliga React-PWA:n.** Alternativ: React Native/Expo (mer native-känsla, UI skrivs om) eller Flutter (allt skrivs om). | ADR med motivering. En teknisk spik där PWA:n körs i Capacitor på iOS och Android och spelar en runda inklusive ljud. | **M** | M | ⬜ |
| E13-02 | **Plattformsadapter** i frontend för lagring, ljud, push, mikrofon och taligenkänning, delning och köp. Webbimplementation nu, Capacitor-plugin senare. | Ingen direkt användning av `localStorage`, `Notification` eller `SpeechRecognition` utanför adaptern. Lint-regel som upprätthåller det. | **M** | M | ✅ 2026-11-29 (`src/platform/`, kontrollskript i CI) |
| E13-03 | **API-first**: versionerat (`/api/v1`), allt via bearer-token, OpenAPI-spec, genererade TypeScript-typer. | Specen genereras i bygget. Klienten använder genererade typer. Inget beroende av cookies. | **M** | M | 🟡 `/api/v1`, bearer och OpenAPI klara 2026-11-29. Genererade TS-typer pågår |
| E13-04 | **Offline-first datalager** med synk, versionsfält och konfliktregler. På native kan SQLite ersätta IndexedDB bakom samma adapter. | Dokumenterade konfliktregler. Test med två enheter som spelar samma kort offline. | **S** | L | 🟡 kö finns |
| E13-05 | **Ljud på iOS**: autoplay-begränsningar, tyst-läge, bakgrundsljud. | Provat på riktig iPhone: ljud startar efter första tryck och spelas även efter att skärmen låsts om det är avsett. | **M** | M | 🟡 2026-11-30: ljud-grind, röstval, tysta-läge (`audioSession`), bakgrundsstopp och återupptagning byggda och testade i Chromium-emulering. Återstår: provning på riktig iPhone (se `docs/IOS.md`) |
| E13-06 | **Push-notiser**: webbpush först (på iOS krävs installerad PWA), sedan APNs/FCM från samma server-API. | Användaren väljer tid. Avanmälan fungerar. Samma servermodell för webb och native. | **S** | M | 🟡 2026-11-30: ADR 0013, prenumerationstabell, påminnelseval, endpoints, klientens opt-in och **utskicket för webbpush** (schemaläggare, RFC 8291-kryptering mot testvektor, VAPID, städning, `scripts/gen-vapid.sh`) klara. Återstår: APNs/FCM och provning med riktiga VAPID-nycklar och på riktig iPhone (iOS 16.4+, hemskärm) |
| E13-07 | **Designsystem**: tokens, komponenter, safe-area, touch targets ≥ 44 px, dynamisk textstorlek. | Samma komponenter i PWA och Capacitor. Dokumenterat. | **S** | M | 🟡 tokens finns |
| E13-08 | **PWA-upplevelse**: ikoner, splash, installationsguide (se E11-04), uppdateringsbanner när en ny version finns. | Ny version erbjuds utan att tappa en pågående runda. | **M** | S | 🟡 manifest finns; uppdateringsbanner ("Ny version finns") och offline-start byggda 2026-11-30 |
| E13-09 | **Länkar in i appen** (universal/app links) och delning. | Länk öppnar rätt skärm i installerad app. | **C** | S | ⬜ |
| E13-10 | **Butiksförberedelse**: ikoner, skärmbilder, integritetsdeklaration, utvecklarkonton, TestFlight och intern testning på Android. | Checklista per butik. Verifiera avgifter och regler. | **S** | M | ⬜ |
| E13-11 | **Tala/mikrofon på mobil**: Web Speech API är opålitligt på iOS Safari. Utred Azure Speech eller native plugin. | Teknisk spik med mätning av träffsäkerhet på spanska. Underlag för E3-03 och E14-10. | **S** | M | ⬜ |

---

## Epic 14 – Lärandeeffekt (så att man blir *betydligt* bättre)

**Varför det här behövs.** Cloze-övningar bygger framför allt ordförråd och läsigenkänning. För att bli betydligt bättre i spanska behövs
också hörförståelse i verkligt tempo, egen produktion (skriva och tala hela meningar), grammatik, stora mängder läs- och lyssningstid, och
**mätning** så att du ser att du blir bättre. Utan det är en cloze-app en bra ordförrådstränare men inte hela vägen. Punkterna nedan är
mina hypoteser om vad som ger mest effekt och ska prövas mot dina resultat (E14-12).

| ID | Story | Acceptans | Prio | Storl. | Status |
|---|---|---|---|---|---|
| E14-01 | **Placeringstest.** Adaptivt ordförrådstest ger uppskattad ordförrådsstorlek och CEFR-nivå (A1–C2). | Test på under 5 minuter. Startposition i frekvensordningen sätts efter resultatet och redan kända ord hoppas över. Metoden och osäkerheten beskrivs för användaren. | **M** | M | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend och Postgres). Metoden är enkel, inte psykometriskt validerad |
| E14-02 | **Mål och plan**: mål (till exempel B1 om sex månader, resa, jobb), daglig tid, veckomål. | Appen visar om du ligger i fas och vad som krävs. | **M** | M | 🟡 **Delvis, 2026-11-30:** veckomål (`weeklyDays`, 1–7, standard 4, sparas på servern) med sju veckoprickar och "3 av 4 dagar denna vecka" på Hem och Statistik, dagligt mål fanns redan. **2026-12-02 (ADR 0024):** efter första rundan två lätta frågor (mål: resa, jobb, vänner, skoj; tid: 5/10/20 min) som sätter poängmål, rundstorlek, veckodagar och ett mål-tema som milt styr Dagens runda; "Din plan" på Hem. **Kvar:** mål med slutdatum (B1 om sex månader), "ligger du i fas". |
| E14-03 | **Framstegsmätning**: uppskattad ordförrådsstorlek, hur stor del av vanlig text du förstår, retention, och ett omtest var fjärde vecka. | Graf över tid på Statistik. Metoden dokumenterad. | **M** | M | 🟡 **Delvis, 2026-11-30:** Statistik visar **inlärda ord per vecka och poäng per vecka, 12 veckor** (inline-SVG, tabell för skärmläsare, "Så räknar vi"). Metod: ingen ny tabell; veckoserien rekonstrueras ur `ReviewLog.BeforeJson` (kortets exakta tillstånd före varje svar) genom att spela upp svaren i fönstret genom FSRS (`LearnedHistory`). "Kan redan" loggas inte, så det fångas via nästa svars sparade tillstånd eller kortets `LastReview`, och datumet är en uppskattning; sista veckan är alltid exakt `learnedLemmas`. Kostar en läsning av 12 veckors loggrader, så det är valfritt (`GET /stats?progress=true`; Hem frågar inte). Mätt på extremanvändaren (96 000 loggrader, alla 8 000 kort rörda): statistik ca 370 → 570 ms (medianer, bullrig delad maskin) med `progress=true`; utan oförändrat. **Andel av vanlig text du förstår: byggt 2026-11-30** som ordförrådstäckning (E3-09, ADR 0012): `coverage` i `/stats?progress=true` och kortet "Hur mycket spanska förstår du?" på Statistik, en uppskattning ur frekvenser med ärlig förklaring, inte ett test. **Kvar:** uppskattad ordförrådsstorlek över tid, täckningen över tid (bara nuläge, ingen historik), omtest var fjärde vecka. (Statistik visar också nivå, streakskydd och prestationer, E6.) **Uppdaterat 2026-12-04 (ADR 0027):** uppskattad ordförrådsstorlek och täckning **över tid** byggda: en daglig ögonblicksbild per användare (`ProgressSnapshots`, skriven lätt av första svaret en dag), `GET /stats/progress`, och kortet "Ord du kan" i Statistik > Framsteg (linje i ren SVG, "~1 450 ord du kan · +120 senaste månaden", "du förstår ungefär X % av vanlig text", ärlig om att det är en uppskattning). Kvar: omtest var fjärde vecka. |
| E14-04 | **Svagpunktsträning**: använd FSRS-svårighet och felmönster (accent, böjning, por/para) för att styra extra övning. | Knappen "Träna mina svåra ord". Felmönster loggas per svar. | **S** | M | ✅ 2026-11-29 (backend + gränssnitt, provat i riktig webbläsare mot riktig backend och Postgres). 2026-11-30: felmönster per **grammatikpunkt** (`GET /stats/grammar`, avsnittet "Dina svagaste grammatikpunkter" i Statistik med "Träna <spår>"). Felmönster för accent och por/para ur fritt ordförråd (utanför grammatikspåren) loggas fortfarande bara som verdict, inte som egen mätning. |
| E14-05 | **Diktamen med hela meningar**: lyssna och skriv hela meningen, i naturligt tempo. | Nytt läge. Rättning per ord med markering. Flera röster och dialekter. | **S** | M | 🟡 2026-11-30 (läget `dictate`: hör hela meningen, skriv den, ordvis rättning med accentmarkering; provat i Chromium med låtsassyntes och mock, **inte med riktiga röster, riktig iOS/VoiceOver eller riktig backend i webbläsare**. Kvar: flera röster och dialekter) |
| E14-06 | **Översätt till spanska**: skriv hela meningen på spanska (aktiv produktion). | Deterministisk variant, utan LLM: läget `translate` visar den engelska meningen, betyget avgörs av om målordet skrevs som ett helt ord i en mening (minst ceil(hälften) av referensens olika ord, annars högst almost), och feedbackkortet visar en ordvis jämförelse mot Tatoebas exempel (bara information). LLM-bedömning av grammatik (kostnadstak D6, E11-07) återstår som eventuell fortsättning. | **S** | L | 🟡 2026-11-30 (deterministisk variant klar och provad i Chromium mot mocken; ej provad mot riktig backend i webbläsare; ingen LLM-feedback) |
| E14-07 | **Grammatikspår**: kort lektion och övningar per punkt i en ordnad läroplan (ser/estar, pretérito/imperfecto, subjuntivo …). | Läroplan med progressionskarta. Bygger på E2-03. | **S** | L | 🟡 2026-11-30: övningar per punkt (E2-03), förklaring av formen på feedbackkortet och korta regler för ser/estar och por/para finns. 2026-12-04 (ADR 0026): tolv spår i ordning A2 till B2 med nivå, två nya (imperfecto de subjuntivo, pretérito o imperfecto), förklaring per spår som data (ark i första rundan, info-knapp), progressionskarta. **Saknas:** granskning av lektionstexterna av en spansklärare, lås eller mastery-spärr mellan steg (spåren är öppna), prov på riktig enhet. |
| E14-08 | **Läsning och lyssning i volym**: berättelser där cirka 95 % av orden är kända, med tryck-för-ord. | Läs- och lyssningstid mäts. Bygger på fas 2 i specen. | **S** | L | ⬜ |
| E14-09 | **Samtalsträning med AI**: text och senare röst, rollspel på din nivå, rättning i efterhand. | Kostnadstak per användare. Moderering. Tydlig markering att det är en AI. | **C** | L | ⬜ |
| E14-10 | **Uttalsträning** med bedömning (D11). | Beslut om bedömningsmetod efter E13-11. | **C** | L | ⬜ |
| E14-11 | **Fraser och kollokationer**, inte bara enskilda ord (luckan kan vara en fras). | Importen kan välja fraslucka. FSRS hanterar den som vilket kort som helst. | **C** | M | ⬜ |
| E14-12 | **Effektmätning av produkten**: aktivering, retention dag 1/7/30, studietid per vecka, och förändring i placeringstest över tid. | Integritetsvänlig mätning. Dashboard för produktägaren. Mål sätts när första testresultaten finns. | **S** | M | 🟡 2026-12-04 (ADR 0027): aktiva användare 1/7/30 d, retention dag 1/7/30 per registreringskohort och mediantid per vecka som aggregat, `GET /admin/metrics` och fliken Mått bredvid Feedback/Rapporter (`docs/DRIFT.md` 7e). Inga personuppgifter, ingen ny insamling. Saknas: aktivering (andel som gör första rundan), förändring i placeringstest över tid, mål när data finns |
| E14-13 | **Svenska som stödspråk** (D10): svenska översättningar och förklaringar. | Utredning av täckning och kvalitet. Beslut om tillvägagångssätt. | **S** | M | ⬜ |
| E15-01 | **Förlåtande rättning**: stavfel är inte okunskap (Damerau-Levenshtein, tolerans efter längd), men ett annat riktigt ord är fel; accenter som inställning (förlåtande/strikt) med betydelsepar som alltid är Hard; godtagbara alternativ per lucka; "Mitt svar borde ha godkänts" med adminflöde; entydig betygstabell. | Se ADR 0009 och `docs/API.md` (Rättning). Delade rättningsfall i `tests/shared/grading-cases.json` körs mot servern, klienten och mocken. | **S** | M | 🟡 2026-11-30 Klart och provat (xunit mot SQLite och Postgres, vitest, e2e mot mock och riktig backend). **Mätt:** ca 3 % av tryckfel av typen utelämnad/dubblerad/ombytt bokstav är ett annat känt ord (87 % av luckorna har minst ett känt ord på avstånd 1); alternativ hittas för 0,74 % av 10 000 luckor (74 st) med meningsbelägg, mot 79 % med trigramkontroll som visade sig ha mycket låg precision. **Kvar:** täckningen av alternativ (växer via användarnas rapporter; en LLM-granskning av förslagen vore nästa steg, E7-02), riktiga användarsvar att mäta andelen "annat ord" mot, och alternativ i Översätt via knappen (svaret är en hel mening). |
| E15-02 | **Påminnelser skickas på riktigt** (VAPID-webbpush, ett meddelande per dag). Bygger på ADR 0013. | Utvecklare U. Schemaläggare, RFC 8291-kryptering, 410-städning, Push__Enabled kräver nycklar i Production. | **M** | M | 🟡 |
| E15-03 | **Mina ord**: spara ord från ordslagningen i en egen samling och träna dem med luckor. | Utvecklare V. ADR 0014. | **M** | M | 🟡 |
| E15-04 | **Dina vanligaste fel**: felmönster (accent, ser/estar, por/para, verb) och en knapp som startar en runda på just dem. | Utvecklare W. Bygger på `/stats/grammar`. ADR 0015: felklass per svar (`ReviewLog.ErrorKind`), `GET /stats/errors`, `GET /session?errorKind=`, avsnittet i Statistik. | **M** | M | 🟡 2026-11-30 (enhetstester med delade fall mot mocken, API-tester inklusive isolering och gränsen på 10, mock-kontraktstest, e2e-errors i Chromium; **inte** provat mot riktig backend i webbläsare, riktig iOS/VoiceOver eller med riktiga användarsvar). Kvar: felklass för Översätt och Diktamen, och en mätning av hur ofta `tense`/`person` faller tillbaka på `inflection` med riktig ordtabell. |
| E15-05 | **Smart runda**: mix av förfallna kort, svaga grammatikpunkter och nya ord mot ett dagsmål. | Ett tryck startar dagens rekommenderade runda. | **M** | M | ✅ 2026-11-30 (ADR 0016): `GET /session?smart=true`, kvot 60/20/20 med omfördelning, skäl per kort ("repetition", "svag punkt: …", "nytt ord", "mina ord"), stor knapp "Dagens runda" på Hem, sparad runda återupptas. Provat i riktig Chromium mot mocken (`e2e-smart`), inte mot riktig Postgres eller på en iPhone; blandningens kvoter är en bedömning, inte mätt på elever. |
| E15-06 | **Konjugationsträning**: fyll i alla former av ett verb i ett tempus. | Verbtabeller ur `Morph`. Utvecklare Y. ADR 0017: "Böj verbet" (`/bojning`, nåbar från Samlingar), `GET /conjugation`; formerna härleds ur luckornas lemma och `Morph` och visas bara när de är bekräftade av en eller flera meningar; ingen migrering, inga FSRS-kort och ingen `ReviewLog` (rättning i klienten, enheten minns vad som gick bra). | **S** | M | 🟡 2026-12-01 (enhetstester, API-tester inklusive tenancy och riktig Postgres, mock-kontraktstest, e2e-conjugate i Chromium på 390 och 320 px; **inte** mätt på det riktiga korpuset (täckning, prestanda), inte granskad av en lärare, inte provat på en iPhone eller med VoiceOver). En fråga i taget i stället för hela verbtabellen; imperativ ingår inte; svaren räknas inte i Dagens mål eller streak. Kvar: täckningen på riktig data, svenska betydelser (E14-13), att räkna böjning i mål och streak om produktägaren vill (egen tabell). |
| E15-07 | **Veckorapport**: kort sammanfattning av veckan och ett litet mål för nästa. | Vy först, mejl när SMTP finns. Utvecklare Z. ADR 0018: `GET /stats/week?offset=0|-1|-2`, skärmen `/vecka` (länk i Framsteg-kortet i Statistik). | **S** | S | 🟡 2026-12-01 Vyn klar: dagar av veckomålet, svar och träffsäkerhet mot veckan före (riktning i ord), nya ord, täckningsändring i procentenheter, streak och rekord, prestationer, svagaste punkter just nu och ETT deterministiskt förslag. Provat med xunit (veckogränser över sommartid och årsskifte, offset, tomt, tenancy, Postgres), vitest, mock-kontrakt och e2e i Chromium (390 och 320 px); inte på riktig iPhone/VoiceOver. **Kvar:** e-post (uppföljning, skiss i ADR 0018; en måndagsnotis via ADR 0013:s dispatcher är billigare), träffsäkerhetsdefinitionen skiljer sig från `/stats/grammar`. |
| E15-08 | **Neurala röster** för uppläsning (bättre spanska än iOS-rösterna). | Kräver leverantörsval och kostnadsbeslut. Beslutsunderlag: [ADR 0028](adr/0028-ljud-neurala-roster.md). | **C** | M | ⬜ |
| E15-09 | **Engelskt gränssnitt (i18n)**. | Bra inför fler användare. Se E8-04. | **C** | L | ⬜ |

---

## Epic W – Skjuts upp eller avstår

| ID | Funktion hos Clozemaster | Beslut |
|---|---|---|
| W-01 | Free/Pro-uppdelning, prenumeration, betalning | **Skjuts upp.** Förbereds i epic 12. Byggs när D8 är beslutad. |
| W-02 | Gratisgränser (enligt recensioner: begränsad lyssning och tal, mindre rundor) | **Skjuts upp.** Blir plan-inställningar i E12-01. |
| W-03 | Forum och communityfunktioner | **Skjuts upp.** Ingen community ännu. |
| W-04 | Native iOS/Android-appar | **Ersatt av epic 13.** PWA nu, Capacitor sedan. |
| W-05 | Leaderboards mot andra användare | **Möjligt efter epic 11.** Se E6-05. |

---

## Prioriterad ordning (produktägaren, 2026-12-04)

Utgångspunkt: hur man faktiskt blir bra på spanska (mycket begriplig input, hörförståelse i verkligt tempo, verbböjning och grammatikfällorna) och att man kommer tillbaka varje dag.

**Nivå 1, nu:** (1) verifiera live på riktig iPhone: ordbok, innehåll, en hel runda; (2) innehållskvalitet (E7, Q3, feedbackkanalen); (3) påminnelser på riktigt (E15-02, VAPID); (4) placeringstest och målplan (E14-01, E14-02).
**Nivå 2, nästa (störst lärandeeffekt):** (5) ljud på meningarna med neurala röster (E3-01, E15-08, ADR 0028 föreslagen); (6) läsning i volym (E14-08); (7) dialektval Spanien/Latinamerika/Argentina (ADR 0025); (8) subjuntivo och tempus som egna spår med lärarförklaring (E14-07, ADR 0026); (9) framstegsmätning och produktmätning (E14-03, E14-12, ADR 0027).
**Nivå 3, senare:** svenska som stödspråk (E14-13), fraser och kollokationer (E14-11), engelskt gränssnitt (E15-09), betalning (E12), Capacitor/App Store (epic 13).
**Nivå 4, skjuts upp:** samtalsträning med AI (E14-09), uttalsträning (E14-10), leaderboards, community, fler språk.
**Blockerande beslut:** ljudleverantör och budget, licens (Wiktionary CC BY-SA, E11-06), betalning.

---

## Förslag på ordning

Tanken: gör **envägsdörrarna** först, det som är dyrt att ändra när riktig data och användare finns. Bygg sedan innehåll och lärande.

**Sprint 0 – Grunder (före riktig data)**
E11-01 användarmodell, E11-02 bearer-auth, E11-08 innehåll/personlig data, E11-09 språkneutral modell, E13-03 `/api/v1` och OpenAPI,
E13-02 plattformsadapter, E10-01 CI, E10-08 senaste .NET LTS.
*Mål: samma app som idag, men med användare, versionerat API och språkneutral modell, så att inget behöver migreras senare.*

**Sprint 1 – Riktig data och ljud**
V-02, V-04, E7-01, E7-02, E7-06 (licens, D9), E10-02, E5-07. **Utan ljud** (D12).
*Mål: 2 000 riktiga, LLM-filtrerade meningar i flerval och skriv, och en backlog utan **?**.*

**Sprint 2 – Lärkärnan och Clozemaster-paritet**
E14-01 placeringstest, E14-02 mål, E14-03 mätning, E1-01, E1-03, E1-05, E2-01, E2-02, E2-04, E2-05, E5-02, E5-03.
*Mål: du ser var du står, har ett mål och övar i nivåer.*

**Sprint 3 – Motivation och daglig användning**
E6-01, E6-02, E6-03, E6-04, E8-01, E8-03, E11-04 onboarding, E13-08, E13-05 ljud på iOS.
*Mål: appen sparad på din hemskärm och använd varje dag.*

**Sprint 4 – Lärstöd och effekt**
E3-01 (ljud, när du vill ha lyssning), E4-01, E14-04, E14-05, E14-06, E8-02, E13-06, E4-03, E4-04.
*Mål: du tränar svagheter, hör hela meningar och skriver egna.*

**Sprint 5 – Innehåll**
E2-03, E14-07 grammatik, E2-06, E2-07, E14-13.

**Sprint 6 – Slutet beta med riktiga användare**
E11-03, E11-05, E11-06, E11-07, E11-10, E11-11, E12-01, E12-02, E14-12, E10-03, E10-04.
*Mål: 5–20 användare, riktiga mätvärden, juridiken klar. D9 och E11-06 är blockerande.*

**Sprint 7 – Mobilapp**
E13-01, E13-04, E13-10, E13-11, E3-03, E3-02, E14-08.
*Mål: samma app i butikerna via Capacitor.*

**Därefter:** E12-03 – E12-06 (betalning, när D8 är beslutad), E6-05 leaderboards, E9 (fler språk), E14-09 samtalsträning, E14-10 uttal.

---

## Definition of Done

En punkt är klar när:

1. Acceptanskriterierna är uppfyllda och demonstrerade i en riktig webbläsare mot riktig Postgres, inte bara i enhetstester.
2. Nya regler har enhetstester, och API-ändringar har integrationstester.
3. `docs/API.md` och README är uppdaterade.
4. Ingen ny varning vid `dotnet build`, och `npm run build` går igenom.
5. Det som inte kunde provas (nycklar, nätverk, enheter) står i README under *Inte verifierat*.
6. Punktens status i den här filen är ändrad, med datum.

## Källor till backloggen

Clozemasters egna sidor kunde inte läsas. Följande sökträffar och sidor ligger till grund, och varje faktapåstående ska verifieras enligt epic V:

* [Hur poängen fungerar (Clozemaster-dokumentation)](https://docs.clozemaster.com/article/103-how-do-points-work)
* [Clozemaster – uppdatering maj 2020](https://www.clozemaster.com/blog/clozemaster-update-may-2020/)
* [Clozemaster FAQ](https://www.clozemaster.com/faq) och [Pro-sidan](https://clozemaster.com/pro) (endast sökutdrag)
* [App Store-sidan](https://apps.apple.com/us/app/id1149199075)
* [Clozemaster-forumet](https://forum.clozemaster.com), bland annat [Fast Fluency Track Scoring](https://forum.clozemaster.com/t/fast-fluency-track-scoring/8275) och [The 100% learned issue](https://forum.clozemaster.com/t/the-100-learned-issue-and-suggested-solutions/9655)
* Recensioner: [StoryLearning](https://storylearning.com/clozemaster-review), [FluentU](https://www.fluentu.com/blog/reviews/clozemaster/), [Together We Learn More](https://togetherwelearnmore.com/clozemaster-complete-review/), [All Language Resources](https://www.alllanguageresources.com/clozemaster-review/), [Langoly](https://www.langoly.com/clozemaster-review/)
