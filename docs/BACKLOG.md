# Hueco – produktbacklog

Mål: samma funktioner som Clozemaster, för spanska och för en användare, med FSRS som repetitionsmotor.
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
| D2 | **Poäng och leaderboards** står under *Ingår inte* i specen, men är en kärnfunktion i Clozemaster. | Bygg poäng (E6-01) men skjut upp leaderboards tills du vill dela appen. Med en användare är en leaderboard bara dina egna veckor. | E6 |
| D3 | **Flera språk.** Clozemaster har 50+ språk och över 200 språkpar. Specen är bara es←en. | Håll datamodellen språkneutral nu (E9-01), bygg andra språk först efter att spanska är i daglig användning. | E9 |
| D4 | **Native-appar.** Specen säger PWA räcker. Clozemaster har iOS och Android. | PWA tills vidare. Tala-läget (E3-03) och offline-nedladdning (E8-02) är där PWA kan bli en begränsning. | E3, E8 |
| D5 | **Konton och betalning.** Clozemaster har konton och en Pro-prenumeration. Du är den enda användaren. | Inget av delarna. Free/Pro-gränser hamnar som **W**. | E8, W |
| D6 | **LLM-kostnad för löpande funktioner** (Explain, grammatikutmaningar). Specen har LLM bara i importen. | Förgenerera under import där det går, annars cacha varje svar i databasen så att ett kort aldrig förklaras två gånger. | E4, E7 |

---

## Epic 0 – Redan byggt (MVP)

Det här finns och är provat, se README för vad som är verifierat. Redovisas så att du ser vad som redan täcks.

| ID | Funktion | Motsvarar i Clozemaster | Status |
|---|---|---|---|
| E0-01 | Cloze-meningar med lucka och engelsk översättning under | Kärnan i produkten (B) | ✅ |
| E0-02 | Flerval, fyra alternativ | Multiple choice (B) | ✅ |
| E0-03 | Skriv svaret, accentknappar, ledtråd (första bokstaven) | Text input, hints (B) | ✅ |
| E0-04 | Lyssna: ljud, text dold tills svar, 1× och 0,75× | Listening (B) | 🟡 byggt, aldrig provat med riktigt ljud |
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
| E1-01 | Som spelare väljer jag **antal meningar per runda** (5–50). | Val i inställningar och på Hem. API: `size` 5–50 (`SessionService.MaxRoundSize` finns). Valet minns. | B | **M** | S | ⬜ |
| E1-02 | Som spelare kan jag köra **"oändligt" läge** utan fast rundlängd. | Rundan hämtar nya kort löpande tills jag avslutar. Avsluta ger sammanfattning. | B | **S** | M | ⬜ |
| E1-03 | Som spelare ställer jag in **hur många repetitioner som ingår per runda**. Standard är 5 av de förfallna, resten nya. Sätts det till 0 spelar jag bara nya meningar. | Inställning `reviewsPerRound` (0–rundstorlek). Sessionen respekterar den. Test för 0 och för större än antalet förfallna. | B | **S** | S | ⬜ |
| E1-04 | Som spelare byter jag **mellan flerval och skriv per kort** utan att byta runda. | Bytesknapp på kortet. Betyget följer det läge som faktiskt användes. | ? | **C** | S | ⬜ |
| E1-05 | Som spelare får jag **ledtråd** och förstår vad den kostar. | Ledtråd visar första bokstaven. Kostnaden visas innan jag använder den (poäng halveras, se E6-01). | B | **M** | S | 🟡 ledtråd finns, ingen poängkonsekvens |
| E1-06 | Som spelare kan jag **visa svaret** och går vidare utan att gissa. | Knapp finns och ger Again. | S | **M** | S | ✅ |
| E1-07 | Som spelare kan jag **ångra** senaste svaret. | "Ångra" i 10 sekunder efter svar. Servern återställer `Card` och tar bort loggraden. | ? | **C** | M | ⬜ |
| E1-08 | Som spelare ser jag **översättningen på/av** (dölj för svårare övning). | Inställning. Av = bara den spanska meningen före svar. | ? | **C** | S | ⬜ |
| E1-09 | Som spelare kan jag pausa och **återuppta en avbruten runda**. | Pågående runda sparas lokalt och erbjuds vid nästa start. | ? | **C** | M | ⬜ |
| E1-10 | Som spelare får jag **tangentbordsgenvägar** (1–4, Enter, mellanslag för ljud) på dator. | Alla lägen går att spela utan mus. | ? | **C** | S | 🟡 Enter finns |

---

## Epic 2 – Samlingar och innehåll

Clozemaster organiserar allt som **samlingar** (B). Användarskapade samlingar har egen repetition och egna favoriter och räknas in i totalpoängen (A).

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E2-01 | **Fluency Fast Track**: en ordnad bana i nivåer om 1 000 meningar, ungefär en mening per nyckelord, rankade efter frekvens. | Samlingen visas som "Nivå 1 … N". Per nivå: antal meningar och andel sedda. Nästa nya kort kommer alltid från lägsta ofärdiga nivå. Importen skapar nivåer i stället för frekvensband. | B | **M** | M | 🟡 frekvensband finns |
| E2-02 | **Most Common Words**: de vanligaste orden, en mening per ord. | Egen samling. Valbar som övningskälla. | B | **M** | S | ⬜ |
| E2-03 | **Grammar Challenges**: övningar kring en grammatikpunkt i sammanhang (Pro-innehåll hos Clozemaster). | Minst 10 grammatikpunkter (t.ex. ser/estar, por/para, pretérito/imperfecto) med 50+ meningar vardera. Meningarna väljs i importen via LLM och taggas med punkt. Egen samling per punkt. | B | **S** | L | ⬜ |
| E2-04 | **Aktiv samling**: jag väljer vilken samling jag övar och byter fritt. | Samlingsväljare på Hem. `collection` stöds redan i API:t. Valet minns. | B | **M** | S | 🟡 "träna bara den här" finns |
| E2-05 | **Samlingsförlopp**: antal sedda och inlärda meningar per samling. | Förloppsstapel och siffror per samling. | B | **M** | S | 🟡 "sedda" finns, inte "inlärda" |
| E2-06 | **Egna samlingar**: skapa en samling från mina egna meningar. | Skapa/byt namn/radera. Lägg till meningar manuellt. Egen repetition och egna favoriter. Räknas in i totalstatistiken. | A | **S** | L | ⬜ |
| E2-07 | **Ladda upp en samling från fil** (CSV/TSV: mening, översättning, luckord). | Förhandsvisning före import, felrader listas. Luckan hittas automatiskt om den inte anges. Ljud genereras i bakgrunden. | A | **S** | L | ⬜ |
| E2-08 | **Dela en samling** med en länk. | Export till fil räcker för en användare. Länk kräver konton, se D5. | A | **C** | M | ⬜ |
| E2-09 | **Läsa**: längre texter där luckorna fylls i. | Se E3-02. | B | **S** | L | ⬜ |
| E2-10 | **Comprehensible input**: korta sammanhängande texter med översättning under varje mening. | Textbibliotek med översättning per mening. | C | **C** | L | ⬜ |
| E2-11 | **CEFR-nivåer** som samling. | Finns hos Clozemaster? **Ej bekräftat.** Verifieras i V-03. | ? | **C** | M | ⬜ |

---

## Epic 3 – Spellägen utöver MVP

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E3-01 | **Lyssna med riktigt ljud**: kör TTS-steget mot Azure och verifiera hela vägen. | 2 000 meningar med ljud. Spelas upp i appen, inklusive offline efter förhämtning. 0,75× låter naturligt. | B | **M** | S | 🟡 kod finns, aldrig körd mot Azure |
| E3-02 | **Läsläge**: hela stycken med flera luckor i en text. | En text visas med 3–6 luckor. Varje lucka rättas och betygsätts som ett eget kort. Texten är sammanhängande och på användarens nivå. Bygger på fas 2 i specen (berättelsegenerator). | B | **S** | L | ⬜ |
| E3-03 | **Tala-läge**: jag säger svaret högt. Clozemaster lanserade det i iOS-appen under 2026, och det beskrivs som mer av en uttalsövning. | Mikrofon via webbläsaren. Taligenkänning (Web Speech API eller Azure Speech). Rätt uttal räknas som rätt svar. Tydligt felmeddelande när webbläsaren saknar stöd. **Specen valde bort uttalsbedömning, så detta kräver ett beslut.** | C | **C** | L | ⬜ |
| E3-04 | **Lyssna i samlingar utan inbyggt ljud** (egna samlingar). | TTS genereras när en egen samling skapas. | B | **C** | M | ⬜ |
| E3-05 | **Ljud efter svaret spelas automatiskt**, och jag kan stänga av det. | Inställning, på som standard. | S | **M** | S | 🟡 spelas, ingen inställning |
| E3-06 | **Val av röst** (es-ES, es-MX, m/k). | Inställning används vid uppspelning när flera röster finns per mening. | ? | **C** | M | 🟡 röst sparas, påverkar inget |

---

## Epic 4 – Lärstöd

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E4-01 | **Explain**: efter ett svar kan jag be om en förklaring av meningen och grammatiken (hos Clozemaster skrivs den av ChatGPT och erbjuds efter fel svar). | Knapp efter svar. Förklaringen på svenska eller engelska (inställning). Cachas per mening så den bara genereras en gång (D6). Visar tydligt att texten är genererad. | B | **S** | M | ⬜ |
| E4-02 | **Ordinformation**: lemma, ordklass, frekvens, böjning, exempel på andra meningar. | Ordkortet efter svaret utökas. Lång tryckning på ett ord i meningen visar dess uppgifter (kräver tokens per mening i API:t). | S | **S** | M | 🟡 lemma, klass och rang för luckordet |
| E4-03 | **Redigera mening**: rätta översättning, lägg till anteckning, ledtråd och uttalsnotering. Hos Clozemaster är redigering och uttalsnoteringar Pro. | Fält per mening, sparas separat från Tatoebas original så importen aldrig skriver över dem. Visas efter svar. | A | **S** | M | ⬜ |
| E4-04 | **Rapportera dålig mening** så att den hoppas över. | Knapp. Menyn ger "dålig mening", "fel översättning", "fel ljud". Meningen tas bort ur mina rundor och loggas för nästa import. | ? | **S** | S | ⬜ |
| E4-05 | **Dölj mening** ("visa aldrig mer"). | Kortet tas ur rotation utan att historiken raderas. | ? | **S** | S | ⬜ |
| E4-06 | **Ställ in "% mastered" manuellt** på en mening (Pro hos Clozemaster). | Min inställning översätts till FSRS-stabilitet. Samma mekanism som "Kan redan". | A | **C** | S | 🟡 "Kan redan" finns |
| E4-07 | **Skillnad mellan lika ord** (por/para, ser/estar) som varning efter fel svar. | Förvirringspar listas i importen och visas efter ett fel svar. | S | **C** | M | ⬜ |

---

## Epic 5 – Repetition och mastery

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E5-01 | **Repetition per dag och nya per dag** går att ställa in. | Inställningar finns och används. | S | **M** | S | ✅ |
| E5-02 | **% mastered** per mening (0/25/50/75/100) som härleds ur FSRS-stabilitet. | Fast mappning från stabilitet till nivå, dokumenterad i README. Visas på kortet och i samlingar. Se D1 och V-04. | B | **M** | S | ⬜ |
| E5-03 | **Inlärd mening** = 100 % mastered. **Inlärt ord** räknas i statistiken efter samma regel. | En enda definition av "inlärd" i hela appen. Idag: lemma med stabilitet ≥ 21 dagar. | B | **M** | S | 🟡 annan definition |
| E5-04 | **Repetitionsordning**: förfallna först, mest försenade först. | | S | **M** | S | ✅ |
| E5-05 | **Valbara intervall per mastery-nivå** (alternativ motor). Hos Clozemaster uppges 1 dag, 10 dagar, 30 dagar och 180 dagar, ändringsbara i Pro. | Inställning för motor: FSRS eller fasta intervall. Fasta intervall följer tabellen efter V-04. Ett fel svar nollställer till 0 %. Test för båda. | C | **C** | M | ⬜ |
| E5-06 | **Optimera FSRS-vikterna** mot min historik. | Python-optimeraren körs mot `ReviewLog` och skriver vikter som API:t läser. | S | **C** | M | ⬜ |
| E5-07 | **FSRS mot officiella referensvektorer.** | Testerna jämför mot den officiella implementationens utdata för minst 20 sekvenser. | S | **M** | S | ⬜ |
| E5-08 | **Förhandsvisa nästa intervall** per svar. | Efter svar: "Nästa gång om N dagar" (finns). Före svar visas inget. | S | **M** | S | ✅ |

---

## Epic 6 – Motivation: poäng, mål, statistik

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E6-01 | **Poäng**. Clozemasters dokumentation anger (4 poäng för flerval, 8 för skriv) × (% mastered ÷ 25). Ledtråd och tidig repetition halverar. Fel svar ger 0. Favoritövning ger fast 2. Forum och dokumentation säger emot varandra om detaljer. | Poäng per svar lagras i `ReviewLog`. Total och per dag visas. Formeln ligger på ett ställe och har tester. Siffrorna stäms av i V-04. | A (delar C) | **S** | M | ⬜ |
| E6-02 | **Dagligt mål** (antal poäng eller meningar) med förlopp på Hem. | Mål i inställningar. Hem visar förlopp. Streak räknas när målet nås (alternativ till "minst en repetition"). | ? | **S** | M | ⬜ |
| E6-03 | **Streak** med frysning/skydd. | Visas på Hem (finns). Skydd: en missad dag per vecka räknas inte (inställning). | B (grund) | **S** | S | 🟡 enkel streak |
| E6-04 | **Utökad statistik** (Pro hos Clozemaster): poäng över tid, inlärda per vecka, retention per samling, tid per svar, svåraste meningar och ord. | Statistiksidan får flikar. Alla siffror kommer från `ReviewLog`. Diagram följer designsystemet och har textalternativ. | B | **S** | L | 🟡 grundstatistik |
| E6-05 | **Leaderboard** (vecka/total). Poängen är bunden till framsteg hos Clozemaster. | Med en användare: din egen veckohistorik som lista. Riktig leaderboard kräver konton, se D2 och D5. | B | **W** (tills D2) | M | ⬜ |
| E6-06 | **Prestationsmärken.** Jag har inte hittat belägg för att Clozemaster har dem. | **Verifieras i V-03.** Bygg inte före bekräftelse. | ? | **C** | M | ⬜ |
| E6-07 | **Veckosammanfattning** (e-post eller i appen). | Söndagsvy: veckans repetitioner, nya ord, streak. | ? | **C** | S | ⬜ |
| E6-08 | **Påminnelser** (push eller e-post) om förfallna kort. | Webbpush från PWA:n. Tid i inställningar. Kräver service worker och notistillstånd. | ? | **C** | M | ⬜ |

---

## Epic 7 – Importkedja och datakvalitet

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E7-01 | **Kör hela importen på riktig Tatoeba-data** (10 000 meningar). | `fetch` fungerar mot tatoeba.org. Fördelning per samling rapporteras. Manuell stickprovskontroll av 100 meningar dokumenteras. | S | **M** | M | ⬜ (blockerat i dev-miljön) |
| E7-02 | **LLM-filtret i drift** mot Anthropic batch-API. | Bortfall 10–20 % (specens uppskattning). Betygsfördelningen loggas. Meningar där en distraktor också passar fångas. | S | **M** | S | 🟡 kod testad mot fejkat API |
| E7-03 | **Distraktorkvalitet**: undvik distraktorer som också är giltiga. | LLM-prompten kontrollerar det uttryckligen (finns). Mät andel och minska med en andra pass. | S | **S** | M | ⬜ |
| E7-04 | **Kvartalsvis omkörning** utan att tappa historik. | `load` matchar på Tatoeba-id (finns). Dokumenterad rutin och test mot en ändrad exportfil. | S | **S** | S | 🟡 |
| E7-05 | **Tatoebas ljud som alternativt spår** där licensen tillåter. | Filtrering på licens. Bara CC BY/CC BY-SA om appen delas. | S | **C** | M | ⬜ |
| E7-06 | **Frekvenslistans licens** kontrollerad. | Listans licens dokumenterad i README innan offentlig delning. | S | **S** | S | ⬜ |

---

## Epic 8 – Plattform

| ID | Story | Acceptans | Källa | Prio | Storl. | Status |
|---|---|---|---|---|---|---|
| E8-01 | **Installerbar PWA** på iOS och Android. | Provad på riktig telefon: ikon, helskärm, ingen webbläsarkrom. | S | **M** | S | 🟡 byggd, ej provad på enhet |
| E8-02 | **Offline-nedladdning** av en hel samling eller nivå (Pro, mobil hos Clozemaster). | "Ladda ner nivå 1" hämtar meningar och ljud till cache/IndexedDB. Fungerar i flygplansläge. Visar lagringsstorlek och kan rensas. | B | **S** | L | 🟡 bara förhämtad runda |
| E8-03 | **Synk mellan enheter.** | Servern är sanningen. Offline-kön är idempotent (finns). Provad med två enheter. | B | **M** | S | 🟡 |
| E8-04 | **Gränssnittsspråk** (svenska, engelska). | Texter i resursfiler. Språkval i inställningar. | ? | **C** | M | ⬜ |
| E8-05 | **Exportera min data** (JSON/CSV). | Alla kort, loggar och inställningar i en fil. | ? | **C** | S | ⬜ |
| E8-06 | **Ta bort allt** (nollställ framsteg). | Bekräftelsedialog. Raderar `Card` och `ReviewLog`. | ? | **C** | S | ⬜ |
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
| E10-01 | **CI**: bygg och testa vid varje push. | GitHub Actions kör `dotnet test` och `npm test`, samt migrationskontroll. | S | **M** | S | ⬜ |
| E10-02 | **Docker verifierad.** | `docker compose up` ger en körande app. Hälsokontroll. | S | **M** | S | ⬜ |
| E10-03 | **Hosting** (Azure Container Apps eller QNAP + Traefik). | Beslut, deploy-skript, HTTPS, backup av Postgres. | S | **M** | M | ⬜ |
| E10-04 | **Säkerhetskopiering och återställning.** | Schemalagd `pg_dump`. Återställning provad. | S | **M** | S | ⬜ |
| E10-05 | **Observabilitet**: strukturerade loggar, felrapportering. | Loggnivåer, fel i frontend skickas till servern. | S | **C** | S | ⬜ |
| E10-06 | **Prestanda**: `Stats` räknar i minnet över 400 dagar. | Mätt med 500 000 loggrader. Index och SQL-aggregering om det behövs. | S | **C** | S | ⬜ |
| E10-07 | **End-to-end-tester i webbläsare** (Playwright) i CI. | Skriv-, flerval- och lyssningsrunda mot riktig backend. | S | **S** | M | ⬜ |
| E10-08 | **Uppgradera till senaste .NET LTS.** | `TargetFramework` och EF-paket höjda. Alla tester gröna. | S | **S** | S | ⬜ |

---

## Epic W – Gör inte (med skäl)

| ID | Funktion hos Clozemaster | Varför inte |
|---|---|---|
| W-01 | Free/Pro-uppdelning, prenumeration, betalning | En användare. Alla funktioner är på. |
| W-02 | Gratisgränser (en lyssningsrunda per dag, en talrunda per vecka) | Finns för att styra betalning. Ingen mening här. |
| W-03 | Forum och communityfunktioner | Ingen community. |
| W-04 | Native iOS/Android-appar | PWA räcker enligt specen (D4). Omprövas om Tala-läget kräver det. |
| W-05 | Leaderboards mot andra användare | Kräver konton och fler användare (D2, D5). |

---

## Förslag på ordning

**Sprint 1 – Bevisa kärnan med riktig data** (V-02, V-04, E7-01, E7-02, E3-01, E10-01, E10-02, E5-07)
Mål: 2 000 riktiga meningar med riktigt ljud i appen, och en backlog utan **?**.

**Sprint 2 – Likvärdigt spelflöde** (E1-01, E1-03, E1-05, E2-01, E2-02, E2-04, E2-05, E5-02, E5-03)
Mål: nivåer, samlingsväljare, rundlängd och mastery fungerar som hos Clozemaster.

**Sprint 3 – Motivation** (E6-01, E6-02, E6-03, E6-04, E8-01, E8-03)
Mål: poäng, mål och utökad statistik. Appen är installerad och används dagligen.

**Sprint 4 – Lärstöd** (E4-01, E4-03, E4-04, E4-05, E3-05, E8-02)
Mål: Explain, redigering och offline-nedladdning.

**Sprint 5 – Egna samlingar och Grammar** (E2-03, E2-06, E2-07, E2-08)

**Sprint 6 – Läs och tala** (E3-02, E3-03, E2-09) efter beslut D4.

**Därefter:** E9 (fler språk) när spanska används dagligen.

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
