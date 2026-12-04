# ADR 0028: Ljud med neurala röster

Status: föreslagen (beslutsunderlag för produktägaren, E3-01 och E15-08, backlog Nivå 2 #5). Ingen kod är ändrad. Datum för prisuppgifter: 2026-12-04.

## Sammanhang

Hörförståelse i verkligt tempo är det största hålet i appen. Idag är Lyssna och Diktamen beroende av webbläsarens egen talsyntes, och spanska iOS-röster är ojämna. D12 (2026-11-29) gjorde ljud valfritt och sköt upp Azure-steget; D9 (licens för ljud) är fortfarande okontrollerad. Det här dokumentet jämför vägarna och föreslår en.

## 1. Nuläget

* **Klienten** (`web/src/platform/tts.ts`, `audioGate.ts`, `web/src/lib/audio.ts`): `audioUrl` spelas som HTMLAudio om den finns, annars läser `tts.ts` upp `before + answer + after` med `speechSynthesis` (API: `tts=true`, `audioUrl` är `null` för meningar utan fil, docs/API.md). Röstval: es-ES före andra varianter, Premium/Enhanced/Siri före vanliga, lokala före nätröster, iOS-nyhetsröster (Eddy, Flo m.fl.) utesluts.
* **Servern**: `Sentence.AudioUrl` (en kolumn, en URL per mening). `Cloze.Importer audio` (`AudioStep.cs`) finns redan: Azure Neural TTS, `audio-24khz-48kbitrate-mono-mp3`, röster `es-ES-ElviraNeural` och `es-MX-DaliaNeural` växelvis efter meningsid, filen `{id}.mp3`, sparas lokalt (`<work>/audio`) eller i Azure Blob (`BlobAudioSink`), resultatlogg för återupptagning. Koden är aldrig körd mot Azure (E3-01).
* **Offline**: service workern cachar `/audio/` som CacheFirst med `rangeRequests` (Safari kräver 206 även ur cache), `/audio/` hålls utanför navigeringsfallback och rensas inte vid hård uppdatering (docs/IOS.md).
* **iOS Safari/PWA, begränsningar** (docs/IOS.md):
  * Inget ljud (HTMLAudio, WebAudio eller speechSynthesis) före en användargest. `audioGate` låser upp vid första tryck och appen försöker inte spela före det.
  * Tysta-läget tystar WebAudio men inte HTMLAudio; `navigator.audioSession.type = 'playback'` (iOS 16.4+) gör ljudet hörbart.
  * `getVoices()` är tom tills `voiceschanged` (appen väntar upp till 1,2 s) och iOS kan tappa en uppläsning tyst (timeout 6 s). Röstkvaliteten och vilka röster som är nedladdade styr användaren, inte appen.
  * Uppläsningen går inte att förhämta, cacha eller kvalitetssäkra: samma mening låter olika på olika enheter. Det är det som ljudfiler löser.
* **Saknas**: ingen mätning av hur ofta Lyssna används eller hur ofta tts-fallbacken misslyckas på iOS. Det bör mätas först (steg 0 nedan).

## 2. Underlag: korpus och kostnad

Räknat ur `content/hueco-content-v1.tar.gz` (uppackat i egen katalog utanför repot): 17 126 luckor på **15 032 unika meningar**, totalt **660 633 tecken**, medel **44 tecken**, median 43, längst 137. Alltså ca **44 000 tecken per 1 000 meningar** och ca **0,66 M tecken per dialekt** för hela korpusen. De 2 000 mest använda: ca 88 000 tecken.

Taltid ca 3 s per mening. MP3 48 kbit/s mono (som `AudioStep` redan skriver) blir ca 18 kB per mening: 2 000 meningar ca 36 MB, hela korpusen ca 270 MB per dialekt (uppskattning, ej mätt). Opus ger ca hälften men stöds inte tillförlitligt i alla iOS-versioner; MP3 eller AAC är det säkra valet.

### Leverantörer (förgenerera och lagra)

Priser per miljon tecken (USD, listpris). Kostnadskolumnerna är räknade: 1 000 meningar = 0,044 M tecken; hela korpusen en dialekt = 0,66 M; tre dialekter = 1,98 M.

| Leverantör och modell | Pris / 1 M tecken | 1 000 meningar | Hela korpusen, 1 dialekt | Tre dialekter | Spansk dialekt | Lagring och distribution av ljudet | Verifiering |
|---|---|---|---|---|---|---|---|
| **Azure AI Speech, Neural** (prebuilt) | ca 15 till 16 (ej bekräftat: siffran saknades i hämtad prissida) | ca 0,7 | ca 10 | ca 30 | es-ES, es-MX, **es-AR** (Elvira/Álvaro, Dalia/Jorge, Elena/Tomás m.fl.) | Product Terms ska ge betalnivån rätt att använda ljud från prebuilt neural-röster, även kommersiellt. Gratisnivån F0 (0,5 M tecken/mån) är omstridd: använd betald nivå. | Pris ej verifierat (sidan visade "$-"). Villkor andrahandsciterat via Microsoft Q&A: läs Product Terms. |
| **Google Cloud TTS**, WaveNet/Neural2 | WaveNet ca 4 till 16, Neural2 ca 16 (sidversionerna är motstridiga) | ca 0,2 till 0,7 | ca 3 till 11 | ca 8 till 32 | es-ES, es-US och latinamerikanska varianter (es-AR ej bekräftat) | Dokumentationen säger att ljudfiler får driva applikationer "inom GCP Terms of Service". Inget uttryckligt om omdistribution. | Pris delvis osäkert, rösturval ej verifierat. |
| **Google Chirp 3 HD** | ca 30 | ca 1,3 | ca 20 | ca 59 | flera spanska varianter | som ovan | Pris ur sökträff, ej bekräftat på sidan. |
| **Amazon Polly Neural** | 16 | ca 0,7 | ca 10,6 | ca 32 | es-ES (Lucia, Sergio), es-MX (Mia, Andrés), es-US; **ingen es-AR** (ej kontrollerat mot aktuell röstlista) | Tydligast: AWS skriver att man kan cacha, spela upp igen och spara som ljudfiler för vidaredistribution utan extra kostnad (FAQ/produktsida, via sökträff). | Pris och villkor ur sökträffar av AWS egna sidor, Service Terms ej lästa. |
| **Amazon Polly Generative** | 30 | ca 1,3 | ca 20 | ca 59 | färre spanska röster (ej kontrollerat) | som ovan | som ovan |
| **OpenAI tts-1 / tts-1-hd** | 15 / 30 | ca 0,7 / 1,3 | ca 10 / 20 | ca 30 / 59 | ingen dialektstyrning | Villkor (bland annat krav på AI-upplysning) ej kontrollerade | Pris ur OpenAIs modellsidor via sök. |
| **ElevenLabs** Flash/Turbo (API) | ca 40 till 50 (sidversionerna skiljer) | ca 2 | ca 26 till 33 | ca 80 till 100 | bra spanska, dialekt via röstval | Kommersiell rätt beror på plan, betalplan krävs. Ej verifierat. | Pris ur sökträff. |

Det här är **generering en gång**. Även den dyraste raden (ElevenLabs, tre dialekter) kostar under 100 USD för hela korpusen, och 2 000 meningar kostar 1 till 4 USD. **Kostnaden avgör inte**; licens, kvalitet och dialekter gör det.

### Öppna modeller att köra själv

* **Piper** (rhasspy/piper-voices): gratis, körs offline på vanlig CPU, hela korpusen på minuter till timmar. Spanska röster finns (es_ES, es_MX m.fl.) men få och i `low`/`medium`-kvalitet; prosodin är märkbart mer syntetisk än molnens neurala röster, vilket är fel väg för hörförståelse i verkligt tempo. Repot är MIT men **varje röst behåller sin datamängds licens** (till exempel MLS CC BY 4.0 med krav på attribution; i andra Piper-röster har forskningsbegränsningar rapporterats): modellkortet måste läsas per röst. Ej provkört.
* Andra öppna modeller (Kokoro, XTTS, F5 m.fl.): ej utredda; flera har icke-kommersiell eller oklar licens. Rekommenderas inte utan egen granskning.
* Kostnad: ingen per tecken, men tid för körmiljö, kvalitets- och licensgranskning.

### Behåll enbart webbläsarens röster

Noll kostnad, inget att bygga, fungerar för varje mening. Men: ojämn kvalitet (särskilt iOS), ingen kontroll över tempo och dialekt, röstlistan laddas sent, uppläsning kan tappas tyst, ingen förhämtning eller offlinegaranti. Behålls som fallback i alla alternativ.

### Kvalitet för spanska och latens

* Molnens neurala röster (Azure, Google, Polly) är jämna och användbara för läromedel; Chirp 3 HD och ElevenLabs uppfattas allmänt som mest naturliga. **Ingen provlyssning är gjord i det här underlaget**, så kvalitetsomdömena är inte verifierade. Steg 0 nedan är därför en provlyssning av 30 meningar hos 2 till 3 leverantörer.
* Latens vid uppspelning: förgenererad fil ca 50 till 300 ms från CDN (0 om förhämtad), mot speechSynthesis som kan vänta 1,2 s på röstlistan och ge upp efter 6 s. Syntes mot molnet vid uppspelning (föreslås inte) ger 300 till 1 000 ms plus kostnad per uppspelning.

## 3. Förslag till arkitektur

* **Filer per (meningsId, dialekt)**: `/audio/{dialekt}/{meningsId}.mp3` (`es-ES`, `es-MX`, `es-AR`) i Azure Blob eller annan objektlagring bakom CDN, eller en statisk mapp bakom webbservern. Lagring ca 270 MB per dialekt, försumbar.
* **API**: behåll `audioUrl` men fyll den för användarens dialekt. Ny inställning `voiceDialect` (standard `es-ES`) och antingen en kolumn `Sentence.AudioDialects` eller tabellen `SentenceAudio(SentenceId, Dialect, Url)`. Servern svarar med URL för vald dialekt, annars `es-ES`, annars `null`. (Detaljval vid implementation.)
* **Klient**: oförändrad princip. `audioUrl` finns: spela med HTMLAudio (ljudgrinden och `audioSession` täcker iOS). Saknas filen eller `play()` misslyckas: fall tillbaka på `speechSynthesis`. Förhämta nästa 5 kort i en Lyssna-runda via service workerns CacheFirst; erbjud "Ladda ner dagens ljud" för offline. Mät varje uppspelning: källa (`file` eller `tts`) och om den lyckades.
* **Importer**: utvidga `audio` med `--dialect es-ES --top 2000`. Idempotent: hoppa över (id, dialekt) som redan finns i resultatloggen eller lagringen (`HEAD`), skriv resultat per mening direkt, avbryt säkert med Ctrl+C (återupptas nästa körning), `--limit` och `--dry-run` som räknar tecken och skriver förväntad kostnad utan att anropa leverantören. Byt `VoiceFor` (växlar röst per id idag) mot en fast röst per dialekt, annars hör användaren två röster utan att ha valt det. Hård spärr `--max-chars` så att en felkörning aldrig kostar mer än budgeten.
* **De ~2 000 mest använda först**: ordna efter `frequencyRank` på luckan (lågt rank = vanligast), bara meningar i aktiva samlingar som kan hamna i Dagens runda. Mät före/efter: andel Lyssna-pass av alla pass, misslyckade tts-uppläsningar på iOS, Lyssna-träffsäkerhet och retention (D7/D30) för användare som fick filer mot de som inte fick. Utvidga till hela korpusen först om användningen eller retentionen visar effekt.
* **Månadskostnad vid 1 000 användare** (uppskattning, ej mätt): generering är engångskostnad (1 till 30 USD enligt tabellen). Löpande: lagring under 1 USD/mån. Leverans: 50 meningar/dag à 18 kB är ca 27 MB/mån per användare, ca 27 GB/mån totalt, vilket kostar ca 0 till 3 USD/mån på vanlig CDN/objektlagring (lösningar utan utgående trafikavgift gör det 0), mindre med cacheträffar och förhämtning. Totalt **under ca 5 USD/mån** i drift.

## 4. Rekommendation

**Förgenerera ljud med Azure Neural TTS (betald nivå), en fast röst per dialekt, es-ES först, med start på de 2 000 vanligaste meningarna. Behåll SpeechSynthesis som fallback.**

1. Koden finns redan (`AudioStep`, Blob-sink, API och klient läser `audioUrl`): arbetet är en liten utvidgning, inte ett nytt system.
2. Azure har es-AR (Polly saknar den, så långt jag kunnat kontrollera) och prisnivån ca 15 till 16 USD/M tecken ger hela korpusen för ca 10 USD per dialekt.
3. Villkoren (betalnivån får använda ljud från prebuilt neural-röster kommersiellt) passar användningen, **men måste läsas i Product Terms före körning**: här finns bara citat via Microsoft Q&A.
4. Valet är billigt att ändra: ljudet ligger i egna filer per dialekt, så ett leverantörsbyte kostar en omgenerering på någon tia dollar.

**Reserv**: håller inte Azures villkor, eller visar provlyssningen att Chirp 3 HD eller Polly låter klart bättre, byts leverantör i samma steg (Polly har den tydligaste uttryckliga rätten att lagra och distribuera). Piper rekommenderas inte för detta syfte (kvalitet, röstlicenser per modellkort).

**Det produktägaren behöver besluta eller ordna:**

* Godkänna leverantör (Azure) och att D12 hävs för de 2 000 meningarna. D9 (ljudlicens) betraktas som löst först när Product Terms lästs.
* **Azure-konto** med betald Speech-resurs (S0, inte F0), EU-region (till exempel `swedencentral` eller `westeurope`) och budgetlarm (förslag 25 USD).
* **API-nyckel** (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`) via `request_credential`-flödet till importmiljön, aldrig i chatt eller repo. Om Blob används även `AZURE_STORAGE_CONNECTION_STRING` och en CDN-URL.
* Vilken dialekt först (förslag es-ES; es-MX och es-AR som val i Inställningar senare) och om Om-sidan ska ange att ljudet är syntetiskt (rekommenderas).
* **Budget**: 5 USD för provlyssning och 2 000 meningar, 15 till 30 USD för hela korpusen i en till tre dialekter, under 5 USD/mån i drift.

Nästa steg om förslaget antas: (0) provlyssning av 30 meningar hos Azure, Polly och Chirp samt mätning av dagens Lyssna-användning; (1) läs villkoren; (2) bygg utvidgningarna ovan; (3) generera 2 000 meningar och mät effekten i två veckor innan resten.

## Källor och datum (2026-12-04)

Direkthämtning av leverantörssidor var blockerad i sessionen (azure.microsoft.com, aws.amazon.com, elevenlabs.io och platform.openai.com gick inte att nå), så uppgifterna kommer från webbsökning och är **inte verifierade mot originalsidan** om inget annat sägs. Det som återstår att kontrollera markeras ovan som "ej verifierat".

* Azure: azure.microsoft.com/pricing/details/speech (0,5 M tecken gratis/mån syns, pris saknades); learn.microsoft.com/answers (villkor, andrahand).
* Google: cloud.google.com/text-to-speech/pricing och /docs/basics.
* Amazon: aws.amazon.com/polly/pricing och /polly/faqs.
* OpenAI: developers.openai.com/api/docs/models/tts-1 och /gpt-4o-mini-tts.
* ElevenLabs: elevenlabs.io/pricing/api.
* Piper: huggingface.co/rhasspy/piper-voices; github.com/rhasspy/piper/discussions/271.
