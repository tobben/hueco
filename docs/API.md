# Hueco – API-kontrakt

**Version 1.** Alla vägar ligger under `/api/v1`. JSON är camelCase. Tider är ISO 8601 i UTC.
Ljudfiler serveras som statiska filer under `/audio/...` (eller en CDN-URL) och kräver ingen token.

## Autentisering

Alla vägar utom `/auth/*`, `/healthz` och `/openapi/v1.json` kräver `Authorization: Bearer <accessToken>`.
Utan giltig token svarar servern `401 { "error": "..." }`. Samma flöde gäller för PWA och en framtida native-app (inga cookies).

* Access-token gäller 60 minuter. **Refresh-token** gäller 30 dagar och **roteras** vid varje användning: den gamla blir ogiltig.
  Återanvänds en redan använd refresh-token återkallas hela dess familj och användaren måste logga in igen.
* Klienten bör förnya vid `401` (en gång) och sedan göra om anropet.
* **Marginal vid återanvändning:** används samma refresh-token två gånger inom 10 sekunder (flera flikar förnyar samtidigt) får även den som kommer sist en ny
  token i samma familj, i stället för att loggas ut. Efter marginalen räknas återanvändning som stöld och hela familjen återkallas.
* `change-password`, `change-email` och `DELETE /me` har samma hastighetsgräns som inloggning (en stulen token ska inte kunna gissa lösenordet).
* **Hastighetsgränser:** per IP mot `/auth/*` (IPv6 per /64), per e-postadress (gemener, utan blanksteg) mot `/login` och `/forgot-password` (10 per 15 min), och en egen, högre gräns för `/auth/refresh`.
  Överskrids en gräns svarar servern `429` med `Retry-After` (sekunder).
* **Access-token** bär `sub` och `iat`, men inte rollen. Efter `logout-all`, lösenordsbyte och lösenordsåterställning ger äldre access-tokens `401` direkt. `role` i svaren (`/me`, `user`) är den aktuella rollen:
  `admin` kräver att adressen står i `Auth:AdminEmails` och är bekräftad.

### GET /api/v1/auth/registration

Anonym. `{ "mode": "open" | "invite" | "closed" }`: vem som får skapa konto (`Auth:RegistrationMode`). Så vet inloggningssidan om den ska visa fältet *Inbjudningskod* eller dölja *Skapa konto*.
Avslöjar aldrig koder eller adresser. Standard: `open` i Development, `invite` i alla andra miljöer (se `docs/adr/0008-registrering-och-inbjudningskoder.md`).

### POST /api/v1/auth/register

`{ "email": "a@b.se", "password": "minst 10 tecken", "displayName": "Tobias", "inviteCode": "valfri" }` → `201`

```json
{ "accessToken": "...", "expiresAt": "2026-11-29T21:00:00Z", "refreshToken": "...",
  "user": { "id": "guid", "email": "a@b.se", "displayName": "Tobias", "role": "user" } }
```

`400` vid ogiltig e-post eller ett lösenord som är kortare än 10 tecken, bland de vanligaste (till exempel `1234567890`, `password123`), en ren upprepning eller
talföljd, eller samma som e-postadressen. Samma regler gäller vid `reset-password` och `change-password`. `409` om e-posten redan finns.
`403` när läget inte släpper in: `{ "error": "Registreringen kräver en inbjudningskod", "code": "invite_required" }` (läge `invite`, kod saknas eller är fel; samma svar för alla felaktiga koder) eller
`{ "error": "Registreringen är stängd.", "code": "registration_closed" }` (läge `closed`, även med rätt kod). `inviteCode` ignoreras i läget `open`. Adresser i `Auth:AdminEmails` släpps alltid in utan kod.
Kontrollen sker **före** all validering och före kontrollen av om adressen finns, så ett `403` avslöjar ingenting om vilka adresser som är registrerade. Koden är en hemlighet och loggas aldrig.
Har servern `Auth:AdoptLegacyData=true` (engångsåtgärd vid uppgradering, av som standard) **övertar** den första registreringen på en databas med data från före konton den datan.

### POST /api/v1/auth/login
`{ "email", "password" }` → `200` samma svar som register. `401` vid fel uppgifter (samma svar oavsett om e-posten finns). `429` med `Retry-After` efter för många försök mot samma adress.

### POST /api/v1/auth/refresh
`{ "refreshToken" }` → `200` nytt par (access + refresh). `401` om ogiltig, utgången eller redan använd.

### POST /api/v1/auth/logout
`{ "refreshToken" }` → `204`. Återkallar den refresh-token (idempotent).

### POST /api/v1/auth/logout-all  (kräver token)
→ `204`. Återkallar alla användarens refresh-tokens.

## Konto

### GET /api/v1/me
```json
{ "id": "guid", "email": "a@b.se", "displayName": "Tobias", "role": "user",
  "courses": [ { "id": 1, "name": "Spanska från engelska", "targetLanguage": "es", "supportLanguage": "en" } ],
  "activeCourseId": 1, "emailVerified": true }
```

### PUT /api/v1/me
`{ "displayName": "Tobias" }` → `200` samma som GET. Visningsnamn: högst 50 tecken, inga radbrytningar, styrtecken eller osynliga tecken (`400`), blanksteg normaliseras.
Samma regler gäller `displayName` vid registrering. Namnet läggs aldrig i mejl.

**Hastighetsgränser.** `POST /reviews`, `POST /reviews/{id}/undo` och `/cards/{id}/note|hide|report|known` delar en gräns per användare (standard 120 per minut,
`Security:UserRateLimitPerMinute`). Över gränsen svarar servern `429 { "code": "rate_limited" }` med rubriken `Retry-After` (sekunder). Klientens offlinekö väntar och försöker igen.

### GET /api/v1/me/export
Högst en per minut och användare: `429` med `Retry-After` därefter.
→ `200` en JSON-fil med **allt** som hör till användaren: profil, inställningar, kort, alla repetitioner, anteckningar (`notes`), dolda meningar
(`hiddenClozeIds`), rapporter (`reports`), feedback (`feedback`), placeringsresultat (`placementResults`) användning av kostnadsbärande funktioner (`llmUsage`) och sparade ord (`words`, se Mina ord nedan).

### GET /api/v1/me/export/anki
Dina kort som en textfil för Ankis import (E2-12). Kräver token. Delar exportgränsen med `GET /me/export` (en per minut och användare, `429` med `Retry-After`) och
fungerar även med obekräftad e-post (den ligger under `/me`).

| Parameter | |
|---|---|
| `scope` (krävs) | `learned` (Review-tillstånd och stabilitet ≥ 60 dagar, som Statistik), `seen` (alla kort du övat), `hard` (kort sedda minst två gånger, svårast först, högst 200) eller `collection` |
| `collection` | Samlingens slug (`top-1000`). Krävs när `scope=collection`: alla meningar i samlingen, även ej övade |
| `tags` | `true` lägger till en taggkolumn: `hueco::<samling>`, `pos::<ordklass>`, `mastery::<0\|25\|50\|75\|100>` (nivån finns bara för kort du övat) |
| `course` | Kurs, som övriga innehållsvägar. Standard: aktiv kurs |

→ `200` `text/plain; charset=utf-8`, UTF-8 utan BOM och `\n` som radslut, med `Content-Disposition: attachment; filename="hueco-anki-<datum>.txt"` (datumet i användarens tidszon).
Svaret **strömmas** rad för rad; ett för stort eller tomt omfång avvisas innan något skrivs. Filen följer [Ankis textimport](https://docs.ankiweb.net/importing/text-files.html):

```
#separator:tab
#html:true
#guid column:1
#notetype:Cloze
#deck:Hueco
#tags column:4                      (bara med tags=true)
hueco:<clozeId> TAB <Text> TAB <Back Extra> [TAB <taggar>]
```

* **Text:** meningen med luckan som `{{c1::ordet}}`. Ordet står exakt som i meningen (versaler) och bara den specifika positionen (`CharStart`/`CharLength`) blir lucka, aldrig alla förekomster.
* **Back Extra:** `<b>översättningen</b><br>grundform (ordklass)<br>[din anteckning]<br><small>Tatoeba, CC BY 2.0 FR (länk), es: <författare> · en: <författare> · länk till meningen</small>`.
  Källa och författare finns på **varje** rad (licenskrav). Anteckningar (`CardNote`) följer bara med för egna omfång, inte för `collection`.
* **Escaping:** `&`, `<`, `>` blir HTML-entiteter, `{` och `}` blir `&#123;`/`&#125;` (ingen falsk lucka av `{{` i originaltexten), tabb och radbrytning blir blanksteg (`<br>` i anteckningar),
  styrtecken tas bort, `:` i själva luckan blir `&#58;`. Fält med `"` läggs i citattecken med dubblerade inre citattecken (CSV, som Anki läser). Unicode normaliseras till NFC.
* **GUID** `hueco:<clozeId>` gör att en ny import uppdaterar korten i stället för att dubbla dem.
* **Aldrig med:** dolda meningar (`HiddenCloze`), avstängda (`Disabled`) och andra användares kort. Omfånget `collection` tar inte heller med luckor som importen dragit tillbaka (`RetiredAt`, ADR 0021); `learned`, `seen` och `hard` behåller dem om man redan har ett kort på dem. Ingen schemaläggning (FSRS-tillstånd) följer med.

Fel (alltid JSON före filen): `400` okänt `scope` eller `collection` saknas, `404` `{ "code": "nothing_to_export", "error": "Inga kort att exportera." }` (tomt omfång, okänd samling) eller okänd kurs,
`422` `{ "code": "export_too_large" }` över `Security:AnkiExportMaxRows` (standard 20 000), `429 { "code": "rate_limited" }` med `Retry-After`.

### DELETE /api/v1/me
`{ "password": "..." }` → `204`. Raderar kontot och **all** användardata oåterkalleligt. **`403`** vid fel lösenord (`401` betyder alltid ogiltig eller utgången token, så klienten kan skilja på dem).

### POST /api/v1/me/change-password  (kräver token)
`{ "currentPassword": "...", "newPassword": "minst 10 tecken" }` → `200` ett **nytt** `AuthResponse`. Alla andra sessioner
(och den gamla refresh-token) återkallas, men den här enheten får en ny session och loggas inte ut. `403` vid fel nuvarande
lösenord, `400` vid för kort nytt lösenord.

### POST /api/v1/me/change-email  (kräver token)
`{ "newEmail": "ny@b.se", "password": "..." }` → `204`. Ett mejl med bekräftelselänk skickas till den **nya** adressen. Adressen
byts först när länken öppnats. `403` fel lösenord, `400` ogiltig adress eller samma som idag, `409` om adressen redan används.

## E-postflöden (utan token)

Länkarna i mejlen pekar på appen (`{PublicUrl}/verifiera-epost?token=…`, `/aterstall-losenord?token=…`, `/bekrafta-epost?token=…`),
som läser `token` ur adressen och anropar API:t. Alla token är engångs, lagras bara som hash och förnyas så att **bara den senaste
länken fungerar**. Samma sorts mejl skickas högst en gång per minut och användare.

* `POST /api/v1/auth/verify-email` `{ "token" }` → `204`, annars `400 { "error", "code": "invalid_token" }` (använd, utgången eller okänd).
  Gäller i 48 timmar.
* `POST /api/v1/auth/resend-verification` (kräver token) → `204`. Tyst om adressen redan är bekräftad.
* `POST /api/v1/auth/forgot-password` `{ "email" }` → `204` direkt, oavsett om adressen finns (så att man inte kan lista konton). Allt arbete och mejlet sker i bakgrunden, så svarstiden avslöjar inget. `429` med `Retry-After` efter för många försök mot samma adress.
* `POST /api/v1/auth/reset-password` `{ "token", "newPassword" }` → `204`. `400` med `code: "invalid_token"` om länken är ogiltig, eller
  `400` med `error` om lösenordet är för kort (länken **förbrukas inte** av ett för svagt lösenord). Gäller i 2 timmar. Alla sessioner
  återkallas och adressen räknas som bekräftad.
* `POST /api/v1/auth/confirm-email-change` `{ "token" }` → `204`, `400 invalid_token` eller `409` om adressen hunnit tas av någon annan.

**Spärr för obekräftad adress.** När servern kör med `Auth:RequireVerifiedEmail=true` ger alla anrop utom `/auth/*` och `/me` (med underliggande vägar: profil, export,
byte av lösenord/e-post, radering) från en användare med obekräftad adress `403 { "error", "code": "email_not_verified" }`. Kontohantering fungerar alltid. Klienten ska då visa en
"bekräfta din e-post"-skärm med en knapp för att skicka om mejlet. `emailVerified` i `/me` säger när det är klart.

## Kurser

En kurs är ett målspråk med ett stödspråk (idag bara `es←en`, id 1). Alla innehållsvägar (`session`, `collections`, `stats`)
tar `?course=<id>`. Utelämnas den används `activeCourseId`. Okänd eller icke-inskriven kurs ger `404`.

## Hälsa och spec

* `GET /healthz` → `200 { "status": "ok" }` (ingen token). Kontrollerar databasen.
* `GET /openapi/v1.json` → OpenAPI 3-spec (ingen token). Checkas in som `docs/openapi.json`.

## GET /api/v1/session?mode=choice|type|listen|translate|dictate&size=10&collection=<slug>

Nästa runda. Förfallna kort först (mest försenade först), sedan nya kort efter `rank`,
inom dagens gränser. `collection` är valfri. `size` är valfri: utelämnas den används `roundSize` ur inställningarna (standard 10).
Högst `maxReviewsPerRound` förfallna kort tas med (0 = bara nya meningar).

**`focus=hard`** ger i stället en omgång **extra övning på svåra ord**: kort man sett minst två gånger, med högst FSRS-svårighet först
(därefter flest missar), oavsett förfallodatum och utan hänsyn till dagens gränser. Respekterar `size`, `collection` och läge. Repetitionerna
räknas som vanliga (de påverkar schemat och ger poäng, men halva poängen om de sker långt före förfallodagen). Okänt `focus` ger `400`.

**`smart=true`** ger **Dagens runda** (E15-05, ADR 0016): servern väljer blandningen åt användaren. Kvot 60 % förfallna kort, 20 % kort ur de svagaste grammatikspåren
(samma underlag som `GET /stats/grammar`: minst 10 svar de senaste 30 dagarna och under 80 % träffsäkerhet; de två svagaste spåren), 20 % nya ord (sparade ord ur Mina ord och frekvensord
omväxlande, från startrangen). Tar en källa slut omfördelas resten i ordningen förfallna, svaga punkter, nya. Rundstorleken är `size` eller `roundSize`. Dagens gränser (`maxReviewsPerDay`,
`maxReviewsPerRound`, `newPerDay`) gäller alla kort, även nya kort i en svag punkt. Samma lucka eller mening finns aldrig två gånger i rundan. Rundan är ordnad: förfallna, svaga punkter, nya.
Varje kort har `reason` (`due` | `weak` | `new` | `mine`) och `reasonLabel` (`repetition`, `svag punkt: Pretérito indefinido`, `nytt ord`, `mina ord`); i alla andra rundor är båda `null`.
`smart=true` ihop med `collection` eller `focus` ger `400` (`code: "invalid_smart"`); läge, `tts` och `course` fungerar som vanligt. Svaren skickas som vanligt till `POST /reviews`.
Dagens mål-status finns redan i `GET /stats` (`goal`) och antalet kort i svaret, så det finns ingen separat endpoint.
**`errorKind=<klass>`** (ADR 0015) ger en **träningsrunda på ett felmönster**: luckorna där användaren de senaste 90 dagarna gjort just det felet
(`accent`, `typo`, `tense`, `person`, `inflection`, `ser-estar`, `por-para`, `other-word` eller `wrong`, se `GET /stats/errors`), de som felats flest gånger först och därefter de senaste.
Ett eget valfritt fält, fristående från `collection` och `focus` (och från andra rundtyper som läggs till): kombinerat med `collection` eller `focus` ger det `400`, liksom en okänd klass
(skiftlägeskänslig). Som `focus=hard` är det frivillig extra övning: förfallodatum och dagens gränser ignoreras, repetitionerna räknas som vanliga. Respekterar `size`, `mode` och `tts`.
Bara kort användaren redan har, aldrig avstängda eller dolda luckor, så en användare utan sådana fel får en tom runda (`cards: []`). Svaren i rundan loggas och klassas som alla andra.

**`tts=true`** betyder att klienten kan läsa upp meningarna själv (talsyntes i webbläsaren eller appen). Då kräver `mode=listen` inte att meningen har en
förgenererad ljudfil (`audioUrl` är `null` för de utan, och klienten läser upp `before + answer + after`). Utan flaggan serveras lyssningsrundor bara
med meningar som har ljudfil, som tidigare. Gäller även `focus=hard`. Samma sak gäller `mode=dictate`.

```json
{
  "cards": [
    {
      "clozeId": 123,
      "sentenceId": 456,
      "mode": "choice",
      "collection": "top-1000",
      "isNew": true,
      "before": "Mañana tengo que ",
      "answer": "levantarme",
      "after": " temprano para el tren.",
      "translation": "Tomorrow I have to get up early for the train.",
      "options": ["acostarme", "levantarme", "quedarme", "despertarse"],
      "audioUrl": "/audio/456.mp3",
      "voice": "es-ES-ElviraNeural",
      "lemma": "levantar",
      "partOfSpeech": "VERB",
      "frequencyRank": 812,
      "seenCount": 0,
      "authorEs": "someone",
      "authorEn": "someone",
      "masteryPct": 0,
      "note": null,
      "grammarTag": null,
      "morph": null,
      "reason": null,
      "reasonLabel": null
    }
  ],
  "today": { "dueRemaining": 23, "newRemaining": 20 },
  "accents": "forgiving"
}
```

* `accents` är användarens accentläge (`forgiving` | `strict`, se *Rättning* nedan), så att klienten rättar offline som servern.
* `confusable` (per kort) är kända spanska ord som ligger inom stavfelsmarginalen från `answer` men är **andra ord** (för `perro`: `pero`, `perra`, `perros`).
  Klienten behöver dem för att avgöra `almost` mot `wrong` som servern, även offline. Satt i alla lägen utom `dictate` (där stavfel inte förlåts; då `null`).
  Kortets godtagbara alternativ (se *Alternativ*) skickas **aldrig**, varken här eller i något annat fält, och är aldrig bland `options`.

* `options` är bara satt när `mode == "choice"` (4 alternativ, blandade, inklusive `answer`), annars `null`.
* **`mode=translate` (Översätt, E14-06)** serveras som `type`: `options` är `null` och ljudfil krävs inte. Klienten visar `translation` (den engelska
  meningen) och användaren skriver hela meningen på spanska. Kortet (luckan) är fortfarande det som schemaläggs; se *Översätt* under reviews.
  Inga extra fält skickas: klienten har redan `before + answer + after` (exemplet) för jämförelsen efter svaret.
* **`mode=dictate` (Diktamen, E14-05)** serveras som `listen` med `tts=true`: `options` är `null`, ljudfil krävs bara utan `tts=true`, och `focus=hard` och
  samlingar fungerar. Kortet innehåller meningens text (`before + answer + after`) för talsyntesen; klienten får inte visa den före svaret. Se *Diktamen* under reviews.
* `answer` skickas med så att PWA:n kan ge direkt återkoppling och fungera offline.
  Servern rättar ändå om vid `POST /api/reviews`, och `ReviewLog` är sanningen.
* `audioUrl` kan vara `null`.
* `masteryPct` är 0, 25, 50, 75 eller 100 (se *% mastered* nedan). Nya kort har 0.
* `note` är användarens egen anteckning till meningen (`null` om ingen).
* **Grammatikluckor (E2-03, E14-07, ADR 0011).** `grammarTag` är grammatikspåret luckan tränar (`preteritum`, `imperfekt`, `presens-konjunktiv`, `futurum`,
  `konditionalis`, `imperativ`, `participio`, `gerundio`, `ser-estar`, `por-para`) och `null` för luckor i frekvenssamlingarna. `morph` är verbformens böjning som en
  liten sträng, t.ex. `Mood=Ind|Tense=Past|Person=3|Number=Sing`; `Person=1/3` betyder att formen är densamma för 1:a och 3:e person (hablaba, hable). `null` när luckan inte är en
  verbform (por/para). Klienten förklarar formen ur `morph` på svenska först **efter** svaret ("Pretérito indefinido · 3:e person singular · entrar → entró") och
  visar aldrig förklaringen före svar. `answer` och `morph` ligger i svaret som alla andra kortfält; klienten får inte rendera dem före svaret.
* Nya grammatikkort serveras bara när en grammatiksamling är vald (`collection=gram-…`); den vanliga rundan (utan `collection`) och "Idag/Imorgon" räknar bara
  frekvenskort. Förfallna grammatikkort repeteras överallt, som alla kort. **Startrangen (placeringstestet) gäller inte grammatiksamlingarna**: att man kan ordet
  *entrar* betyder inte att man kan pretérito. I ser/estar och por/para (där lemmat är samma för alla kort) kan samma lemma förekomma flera gånger i en runda; i
  verbspåren väljs först ett kort per verb, och fyller det inte rundan fylls den upp med fler kort av samma verb. Placeringstestet och demokontot använder aldrig grammatikluckor.

## POST /api/v1/reviews

```json
{ "clozeId": 123, "mode": "type", "answer": "esta", "elapsedMs": 5200, "hintUsed": false,
  "clientId": "uuid", "answeredAt": "2026-11-29T20:15:00Z" }
```

`clientId` (valfri) gör anropet idempotent **per användare** så att offline-kön kan skicka om utan dubbletter.
`answeredAt` (valfri) är tidpunkten då svaret gavs offline. `answer` kan vara `null` eller tom
sträng för "Visa svaret".

```json
{
  "verdict": "accent",
  "rating": "hard",
  "correctAnswer": "está",
  "nextDueAt": "2026-12-01T20:15:00Z",
  "intervalDays": 2,
  "masteryPct": 50,
  "points": 16
}
```

* `verdict`: `correct` | `accent` (rätt ord, fel eller saknad accent) | `alternative` (ett annat ord som också passar) | `almost` (stavfel) | `wrong` | `shown`
* `rating`: `again` | `hard` | `good` | `easy`
* `alternative`: bara vid verdict `alternative`: ordet (normaliserat) som godtogs, så att feedbacken kan säga "Ett annat ord som också passar: X. Målordet var Y."
  (`null` annars, och `null` när ett omskickat svar besvaras ur loggen.)

`masteryPct` är nivån **efter** svaret. `points` är poängen för svaret (0 vid fel).

### Rättning (E15)

Rättningen är förlåtande på rätt sätt: ett stavfel och ett annat ord som passar är inte samma sak som att inte kunna ordet, men ett annat riktigt ord
som man *förväxlat* med målordet är det. Kärnan är `Cloze.Core.Grading.AnswerChecker.Grade`; klienten gör samma sak i `web/src/lib/grading.ts` och båda testas
mot samma fall i `tests/shared/grading-cases.json` (mocken också: `web/src/mock-grading.test.ts`). Se ADR 0009 för avvägningarna.

Ordning i Skriv och Lyssna (Översätt gör samma sak för varje ord i meningen och tar det bästa; Flerval släpper bara igenom exakt träff):

1. Exakt (NFC, skiftläges- och mellanslagsokänsligt) → `correct`.
2. Bara accenten skiljer (efter att alla accenter utom tilden på ñ tagits bort) → `accent`. `año`/`ano` är olika ord, inte en accent.
   *Förlåtande* läge (standard): räknas som rätt, `lenient`. *Strikt*: som före E15 (verdict `accent`, betyg Hard). Undantag i båda lägena, **betydelsepar**:
   esta/está, si/sí, el/él, tu/tú, mas/más, solo/sólo, se/sé, de/dé, te/té, mi/mí, aun/aún (`AccentPairs`, båda hållen): accenten byter ord, så det är
   aldrig förlåtet och feedbacken säger "Accenten ändrar betydelsen". (RAE avråder sedan 2010 från tilde på *solo*; paret ingår ändå enligt produktbeslut.)
   **Grammatikluckor (`grammarTag` satt) förlåter aldrig en accent**, i något läge: *entro* (jag) och *entró* (hon) är olika former, och *hable*/*hablé* är olika tempus. Verdict `accent`,
   betyg Hard, `meaningChanged`. Ett annat tempus eller en annan person är `wrong`, inte `almost`, även om det bara skiljer ett tecken (en känd form är aldrig ett stavfel).
   Gäller Skriv, Lyssna och Översätt (ordet i meningen); Diktamen rättar hela meningen och är oförändrad.
3. Ordet är ett av luckans godtagbara **alternativ** (exakt normaliserad träff) → `alternative`.
4. Stavfel → `almost`: Damerau-Levenshtein (infogning, borttagning, ersättning **och två ombytta grannbokstäver** kostar ett fel var) mellan svaret och målordet,
   båda utan accenter, högst `MaxTypos(längd)`: målord på ≤ 3 bokstäver **0** fel, 4–7 bokstäver **1**, ≥ 8 bokstäver **2**. **Men:** är det som skrevs i sig ett känt
   spanskt ord (`IWordList`) är det ett *annat ord*, inte ett tryckfel: `pero` för `perro`, `caza` för `casa`, plural för singular → `wrong`.
5. Annars `wrong`; tom text eller "Visa svaret" → `shown`.

**Ordlistan** (`IWordList`) är `KnownForms`: alla former som förekommer i minst två meningar i korpusen (`pairs.jsonl`) plus de 50 000 vanligaste orden i
frekvenslistan, byggd av importen (`KnownFormsStep`) och cachad i servern (`WordLists`, 10 minuter). Tom lista (en databas som inte importerats) ger
bara `almost` för nära svar: den säkra riktningen, aldrig strängare än före E15. Kärnbiblioteket känner bara gränssnittet, så det förblir rent och enhetstestbart.

**Accentläget** (`accents`: `forgiving` | `strict`, standard `forgiving`) är en användarinställning (`GET/PUT /api/v1/settings`) och bärs med varje runda.
Utelämnat i `PUT` betyder oförändrat (äldre klienter skriver inte över valet).

#### Tabellen verdict × läge × tid × ledtråd → betyg

`RatingDeriver.Derive` (klienten: `deriveRating`), entydigt. "Snabbt" är `elapsedMs < 4000` i Skriv/Lyssna (Översätt och Diktamen: `4000 + 1500 × (ord − 1)`),
"långsamt" `elapsedMs > 15000` (Översätt/Diktamen: `15000 + 4000 × (ord − 1)`).

| Verdict | Villkor | Betyg |
|---|---|---|
| `wrong`, `shown` | alla lägen | **again** |
| `almost` (stavfel) | alla lägen, oavsett tid och ledtråd | **hard**, aldrig again: ett tryckfel är ingen lapse |
| `accent` | strikt läge, eller betydelsepar (esta/está) | **hard** |
| `accent` | förlåtande, ingen betydelseskillnad | ledtråd eller långsamt → **hard**, annars **good**: aldrig easy |
| `alternative` | Skriv, Lyssna, Översätt | ledtråd eller långsamt → **hard**, annars **good**: aldrig easy |
| `correct` | ledtråd eller långsamt | **hard** |
| `correct` | Flerval, utan ledtråd, inte långsamt | **good**: Flerval ger aldrig easy |
| `correct` | Skriv/Lyssna/Översätt/Diktamen, utan ledtråd, snabbt | **easy** |
| `correct` | annars | **good** |

Diktamen: betyget gäller målordet men härleds ur meningens utfall på samma sätt; är målordet självt fel blir det aldrig bättre än hard
(`RatingDeriver.DeriveDictation`). Stavfel och alternativ godtas aldrig i Diktamen (det tränar stavning och hörförståelse; ett annat ord än det som sades är fel), bara
accentläget gäller. Översätt: för kort svar (se nedan) gör `correct`, `accent` och `alternative` till `almost`.

#### Alternativ (godtagbara andra ord)

Tabellen `ClozeAlternatives (ClozeId, Form, Source, CreatedAt)`; `Source` är `import` eller `admin`. Servern godtar ett alternativ som verdict `alternative`:
rätt för schemaläggningen (good, aldrig easy), full poäng, och `alternative` i svaret. De visas **aldrig** som distraktorer i Flerval (importen håller dem isär,
adminverktyget tar bort ordet bland distraktorerna, och `SessionService` filtrerar som sista spärr) och skickas aldrig till klienten före svar (inte i `CardDto`).
Importen (`AlternativeFinder`) kräver **belägg**: en annan mening i korpusen som är identisk med den här utom i luckan, med samma engelska översättning, och ordet
har samma ordklass och böjning som svaret (se ADR 0009). `load` ersätter bara sina egna rader (`Source = import`), nollställer inga kort och rör inte
administratörens.

### Översätt (`mode: "translate"`, E14-06)

`answer` är hela meningen användaren skrev (högst 200 tecken, annars `400`). **Bara målordet (`cloze.answer`) avgör betyget**: servern delar
meningen i ord (bokstäver och siffror, med enstaka bindestreck/apostrof inuti; `¿?¡!.,;:-` och andra skiljetecken räknas inte) och jämför varje ord
(eller ordföljd, om målet är en fras) med målordet enligt samma regler som i Skriv. Bästa utfallet gäller:

* exakt (skiftläges- och NFC-okänsligt) → `correct`
* samma ord utan rätt accent → `accent` (ñ räknas inte som accent)
* ett godtaget alternativ → `alternative`
* ett helt ord inom stavfelsgränsen (se *Rättning*) från målordet som inte själv är ett känt ord → `almost`. "casa" i "casas" är `wrong` (plural är ett annat ord),
  och målordet inuti ett längre ord (till exempel "casa" i "casaca") räknas inte alls.
* annars `wrong`; tom text eller "Visa svaret" → `shown`.

**Det ska vara en mening.** Antalet *olika* ord (skiftläges- och accentokänsligt, skiljetecken räknas inte) i `answer` måste vara minst
`ceil(n ÷ 2)`, där n är antalet olika ord i referensmeningen (`Sentence.Text`, alltså before + answer + after), och aldrig fler än n. Nämnaren 2
är konstanten `AnswerChecker.MinWordsDivisor` (klienten: `MIN_WORDS_DIVISOR`), den enda platsen att ändra. Uppfylls inte kravet blir `correct`
och `accent` i stället `almost`: ingen poäng, ingen easy, betyg enligt vanliga `almost` (hard). `wrong` och `shown` påverkas inte, inte heller ledtråd.
Upprepade ord räknas en gång, så "casa casa casa" är ett ord. Det är en enkel och förklarbar regel som stoppar tricket utan att kräva att
meningen är helt utan upprepningar (en riktig mening får gärna upprepa "la"; den räknas bara en gång, och referensen räknas på samma sätt).

Resten av meningen påverkar aldrig betyget (en engelsk mening har ofta flera riktiga översättningar). Klienten visar en ordvis jämförelse mot
exemplet, men den är bara information och skickas aldrig till servern.

Tidsgränserna för betyget skalar med antalet ord (n) i `answer`, eftersom en hel mening tar längre tid att skriva:
`hard` om `elapsedMs > 15000 + 4000 × (n − 1)`, `easy` om `elapsedMs < 4000 + 1500 × (n − 1)` (utan ledtråd). Med ett ord är gränserna som i Skriv,
med sex ord är det easy under 11,5 s och hard över 35 s. Poäng som i övriga skrivlägen (8 × nivå ÷ 25; ledtråd och för tidig repetition halverar).
Ledtråden är första bokstaven i målordet. `ReviewLog.mode` är `translate`. Ångra fungerar som vanligt.

### Diktamen (`mode: "dictate"`, E14-05)

Användaren lyssnar på hela meningen och skriver ner den. `answer` är hela meningen (högst 200 tecken). Servern rättar **ordvis mot referensmeningen**
(`Sentence.Text`): ord enligt samma regel som Översätt (skiljetecken `¿?¡!.,;:-` räknas inte, NFC, skiftlägesokänsligt). Orden paras ihop med längsta
gemensamma delföljd (accent- och skiftlägesokänsligt), så ett extra eller saknat ord förskjuter inte resten; ordningen räknas alltså. Ett referensord är
*exakt*, *accent* (rätt ord, fel eller saknad accent, ñ är inte en accent) eller *fel* (saknas eller felstavat: diktamen tränar stavning, så Levenshtein 1 förlåts inte).

* `correct`: alla ord exakta och inga extra ord.
* `accent`: alla ord rätta, minst ett bara med fel accent, inga extra ord.
* `almost`: minst 80 % rätta, räknat mot det **större** av referensens och ditt antal ord (extra ord kostar lika mycket som saknade). Gränsen är inklusive:
  8 av 10 är `almost`, 7 av 10 `wrong`. Konstanten är `AnswerChecker.AlmostNumerator/-Denominator` (klienten: `ALMOST_NUMERATOR/-DENOMINATOR`).
* `wrong`: annars. `shown`: tom text eller "Visa text" (`answer: null`).

**Betyg och schemaläggning gäller målordet** (`cloze.answer`, luckan), men det är hela meningen som skrivs. Betyget härleds ur meningens utfall som i övriga lägen
(se tabellen under *Rättning*). En mening som är `wrong` ger alltså again även om målordet råkade vara
rätt, och är målordet självt fel blir betyget aldrig bättre än hard (följer redan av utfallet, men är en uttalad spärr: `RatingDeriver.DeriveDictation`).
Motivering: ett kort ska bara bli "lätt" när hela meningen hördes och stavades rätt; ett halvt rätt diktamen är ett svårt minne, inte ett glömt.

Poäng som Skriv och Översätt: 8 × (nivå ÷ 25); `correct`, `accent` och `alternative` ger poäng, `almost`/`wrong`/`shown` ger 0; ledtråd och för tidig repetition halverar.
Tidsgränserna skalar med antalet ord i referensmeningen (n): `hard` om `elapsedMs > 15000 + 4000 × (n − 1)`, `easy` om `elapsedMs < 4000 + 1500 × (n − 1)` utan ledtråd.
Ledtråd i klienten = första bokstaven i varje ord (visar meningens form utan att avslöja orden; en enkel regel som fungerar för meningar av alla längder).
`ReviewLog.mode` är `dictate`. Ångra och återupptagna rundor fungerar som vanligt. Klienten räknar samma regler för snabb återkoppling
(`web/src/lib/dictation.ts`), och båda sidor testas mot samma fall i `tests/shared/dictation-cases.json`.

## POST /api/v1/reviews/{clientId}/undo

Ångrar ett svar som skickats med `clientId` (E1-07). Kortet återställs exakt till tillståndet före svaret och loggraden tas bort,
så poäng, dagens mål och statistik följer med. Ett nytt kort blir nytt igen.

* `204`: återställt.
* `404`: inget svar med det id:t hos den inloggade användaren (okänt, redan ångrat, eller någon annans).
* `409`: går inte att ångra: för sent (mer än 2 minuter efter svaret), ett nyare svar finns på kortet, kortet har ändrats sedan (till exempel "kan redan"),
  eller svaret skrevs innan funktionen fanns och saknar sparat tillstånd.

Gränssnittet erbjuder "Ångra" i 10 sekunder. Ligger svaret i offline-kön har det aldrig nått servern, och då tas det bara bort ur kön.

## POST /api/v1/cards/{clozeId}/known

Markerar "kan redan". Tom body. Svar: `{ "nextDueAt": "...", "intervalDays": 60, "masteryPct": 100 }`.

## GET /api/v1/stats

`?course=<id>` väljer kurs. `?progress=true` lägger också till `perWeek` och `coverage` (utan den är `perWeek` en tom lista och `coverage` `null`, vilket gör Hem billigare).

```json
{
  "streak": 12,
  "learnedLemmas": 1248,
  "learnedThisWeek": 18,
  "retentionPct": 91,
  "targetRetentionPct": 90,
  "perDay": [ { "date": "2026-11-29", "count": 86 } ],
  "today": { "reviewed": 14, "dueRemaining": 23, "newRemaining": 20 },
  "tomorrow": { "due": 41, "new": 20 },
  "hardest": [ "por / para", "quedarse" ],
  "points": { "today": 120, "week": 640, "total": 5210 },
  "goal": { "target": 100, "points": 120, "reached": true },
  "perWeek": [ { "weekStart": "2026-11-23", "learnedLemmas": 1248, "points": 640 } ],
  "shields": { "count": 1, "max": 2, "daysToNext": 2, "savedDays": [ "2026-11-28" ] },
  "level": { "level": 14, "name": "Samtalspartner", "points": 5000, "intoLevel": 315, "pointsToNext": 240, "nextLevel": 15, "nextName": "Samtalspartner", "nextLevelAt": 5240, "pct": 56 },
  "coverage": {
    "pct": 62.4, "learnedLemmas": 1250, "ofTop": 20000,
    "goals": [ { "targetPct": 80, "words": 2470, "missing": 1220, "reached": false }, { "targetPct": 90, "words": 6990, "missing": 5740, "reached": false }, { "targetPct": 95, "words": 11900, "missing": 10650, "reached": false } ],
    "curve": [ { "words": 100, "pct": 49.1 }, { "words": 1000, "pct": 71.3 }, { "words": 20000, "pct": 100 } ]
  }
}
```

* `streak` = spelade dagar i den pågående streaken, **med streakskydd** (se nedan). `shields` = sparade skydd (`count`, högst `max` = 2), spelade dagar kvar
  till nästa skydd (`daysToNext`, 1–7) och vilka av de senaste 30 dagarna (`savedDays`, lokala datum) där ett skydd räddade streaken. `level` = nivå härledd
  ur `points.total` (se "Streakskydd, nivåer och prestationer"); `pct` är 0–99 av vägen till nästa nivå.
* `perDay` har exakt 30 poster, äldst först, sista är idag (0 för dagar utan repetitioner).
* `retentionPct` är `null` tills det finns minst en repetition av ett redan sett kort de senaste 30 dagarna
  (andel som inte blev Again). Visa då "–".
* `learnedThisWeek` = lemman vars första repetition skedde de senaste 7 dagarna.
* `learnedLemmas` = distinkta lemman med ett kort som är 100 % mastered (Review-tillstånd och stabilitet ≥ 60 dagar).
* `points` = summa av poäng för kursen: idag (lokalt dygn), senaste 7 dagarna och totalt.
* `goal` = dagligt mål i poäng (`dailyGoalPoints` i inställningarna). `target` 0 betyder inget mål, och `reached` är då alltid false.
* `hardest` = upp till 4 lemman med högst svårighet bland nyligen sedda kort.
* `perWeek` (bara med `progress=true`) har exakt 12 poster, äldst först, sista är pågående vecka. `weekStart` är veckans måndag (lokalt datum i
  användarens tidszon). `points` = summan av poäng för svaren den veckan (måndag till söndag, lokal tid). `learnedLemmas` = antal lemman som var
  inlärda vid veckans slut (pågående vecka: nu), med samma definition som `learnedLemmas` ovan (Review-tillstånd och stabilitet ≥ 60 dagar), så
  sista veckans värde är alltid exakt `learnedLemmas`. Veckorna rekonstrueras (ingen sparad historik): för varje kort som rörts de senaste 12
  veckorna startar servern från kortets exakta tillstånd före dess första svar i fönstret (`ReviewLog.BeforeJson`) och spelar upp svaren genom FSRS;
  kort som inte rörts i fönstret räknas som oförändrade. "Kan redan" skapar ingen loggrad, så det dateras till nästa svar på kortet eller, om
  inget svar följt, till kortets senaste repetition: en uppskattning. Loggrader från före `BeforeJson` fanns kan inte spelas upp och byter
  tillstånd först vid kortets senaste repetition. Ångrade svar finns inte i historiken och påverkar alltså inte veckorna.

* `coverage` (bara med `progress=true`, annars `null`; `null` också om kursen saknar frekvensdata, alltså en databas som inte importerats med `rank` och `load` från E3) är
  **ordförrådstäckningen**: hur stor andel av orden i löpande (talad) spanska som tillhör lemman du lärt dig. Se ADR 0012 för valen.
  * `pct` (en decimal, 0–100) = summan av `Word.FrequencyCount` över dina *inlärda* lemman, delat med summan över **alla lemman i topp 20 000** i frekvenslistan.
    Inlärt = samma definition som `learnedLemmas` (Review-tillstånd, stabilitet ≥ 60 dagar), ett lemma räknas en gång även om flera av dess kort är inlärda,
    och bara lemman inom topp 20 000 räknas. Nämnaren begränsas till topp 20 000 så att den långa svansen av sällsynta lemman inte späder ut siffran.
    Summan räknas i databasen (en aggregering över dina kort); nämnaren och kurvan är gemensamma och cachas i 10 minuter. `pct` överstiger aldrig 100.
  * `learnedLemmas` = hur många av dina inlärda lemman som ligger i topp 20 000; `ofTop` = antal lemman i nämnaren (högst 20 000).
  * `goals` = alltid tre poster, för 80, 90 och 95 %: `words` = hur många av de vanligaste lemmana som **tillsammans** täcker `targetPct` % av texten (heltalsräkning),
    `missing` = hur många av dessa `words` du inte kan än, `reached` = din täckning är redan minst `targetPct` (kanske med andra ord än de vanligaste).
  * `curve` = täckningen om man kan de N vanligaste lemmana (stigande `words`, sista posten är `ofTop` och 100,0): jämförelsen "det här ger de vanligaste orden".
  * Det är en **uppskattning ur frekvenser**: korpusen är filmundertexter (talad spanska), lemmatiseringen har fel (kända fel: böjda verbformer som får ett påhittat grundord)
    och att ett ord räknas som inlärt betyder inte att du förstår det i en mening. Visa det som en riktning, inte ett resultat.

## Ordslagning (E3)

### GET /api/v1/lookup?word=<ord>

Kräver token. `?course=<id>` väljer kurs (som övriga vägar). Slår upp **ett ord** ur en mening i den inbyggda ordboken (`WordGlosses`, härledd ur
[doozan/spanish_data](https://github.com/doozan/spanish_data), som är Wiktionary, **CC BY-SA 3.0**; se ADR 0012). Ordet normaliseras till NFC och gemener och trimmas; en böjd form
(`vive`) slås upp via sin grundform (`vivir`).

```json
{
  "word": "vive", "lemma": "vivir",
  "partOfSpeech": "verb", "gender": null,
  "glosses": [ "(intransitive) to live; to be alive", "(intransitive) to make a living, to live on", "(intransitive) to live in, reside, inhabit" ],
  "frequencyRank": 138,
  "inflectedFrom": "vivir", "relation": null,
  "otherSenses": [ { "partOfSpeech": "noun", "gender": "m", "glosses": [ "life; lifestyle" ] } ],
  "source": { "name": "Wiktionary via doozan/spanish_data", "license": "CC BY-SA 3.0", "url": "https://github.com/doozan/spanish_data", "licenseUrl": "https://creativecommons.org/licenses/by-sa/3.0/" }
}
```

* `partOfSpeech` är en nyckel: `noun`, `verb`, `adj`, `adv`, `prep`, `pron`, `conj`, `det`, `art`, `num`, `interj`, `contraction`, `part` (particip), `particle`, `prop` (egennamn), `phrase`.
  `gender` är `m`, `f`, `mf` eller `n`, annars `null`. `glosses` är högst tre korta engelska översättningar per ordklass, rensade från wikimarkup och förkortade vid en hel del.
* Den första ordklassen ligger i `partOfSpeech`/`gender`/`glosses`, resten i `otherSenses`. Ordningen följer hur ordet oftast används i korpusen (ordklassen spaCy ger),
  annars ordbokens ordning.
* `inflectedFrom` = grundformen när ordet är en böjd form eller variant, annars `null`. `relation` = hur formen hänger ihop med den, på svenska och med ordbokens egna ord
  ("plural av casa", "alternativ stavning av ésta"), eller `null` när kopplingen bara kommer från lemmatiseringen.
* `frequencyRank` = grundformens plats bland de vanligaste orden i frekvenslistan (1 = vanligast), `null` utanför topp 20 000.
* **Fallback-kedja och tillägg (ADR 0023):** ett ord som ordboken inte har ger aldrig `404`. `?start=true` (valfri) säger att ordet börjar sin mening (en stor bokstav säger då inget om namn); ett ord med
  stor bokstav mitt i meningen är ett namn. Nya, additiva fält: `found` (false = okänt ord; äldre fält är då tomma), `kind` (`entry`, `contraction`, `number`, `name`, `unknown`), `rule` (`accent`, `stretch`, `mente`,
  `plural`, `feminine`, `plural+feminine`, `clitic`, `diminutive`, `superlative`, `participle`, `gerund`, `verb-form`; `null` = ordets egen form), `note` (förklaring på svenska), `parts` (delarna av `dímelo` eller `del`:
  `form`, `role` = verb/pronoun/preposition/article, `lemma`, `partOfSpeech`, `glosses`), `hint` och `suggestions` (grundformen och högst tre närmaste kända ord). Exempel: `dijo` -> `rule: "accent"`;
  `peros` -> `relation: "plural av pero"`; `dímelo` -> `rule: "clitic"`, `parts: [di, me, lo]`; `del` -> `kind: "contraction"`; `1984` -> `kind: "number"`; `María` -> `kind: "name"`.
* **Fel:** `400` med `{ "code": "invalid_word" }` om ordet saknas, är tomt eller längre än 64 tecken (före normaliseringen); `404` utan kod om kursen inte finns; `401` utan token; `429` med `Retry-After` och
  `{ "code": "rate_limited" }` efter **60 uppslag per minut och användare** (`Security__LookupRateLimitPerMinute`; okända ord räknas också). Äldre servrar svarade `404 { "code": "unknown_word" }` för okända ord; klienten
  hanterar båda.
* **Mäta:** `scripts/lookup-coverage.sh "<anslutning>"` mäter hur stor andel av ordformerna i de inlästa meningarna som löses, före och efter kedjan (ADR 0023).
* **Begränsningar att känna till:** ordboken har bara ord som behövs (frekvenslistans 50 000 vanligaste ordformer och orden i luckornas meningar) och för de flesta böjningar
  bara det lemma spaCy gav (`fue` blir bara `ser`, inte `ir`). Servern vet inte vilken fas rundan är i: att bara orden i en **besvarad** mening går att trycka på är klientens
  ansvar. Det läcker inget nytt: kortet bär redan svaret (rättningen sker också offline), se ADR 0012.

## Streakskydd, nivåer och prestationer (E6)

Allt härleds ur befintlig historik; ingen ny tabell. Beslut och motivering i `docs/adr/0010-streakskydd.md`.

**Streak med förlåtelse** (`Cloze.Core/Game/Streaks.cs`, en ren funktion av speldagarna och dagens datum, alla datum lokala i användarens tidszon, `DayWindow`):
man går igenom speldagarna i ordning. En spelad dag lägger 1 till streaken; vid var 7:e spelad dag i streaken tjänas ett skydd (högst 2 sparade).
En missad dag förbrukar ett skydd och streaken fortsätter, men dagen räknas inte som spelad. Av flera missade dagar i rad går ett skydd per dag; räcker de inte
bryts streaken, skydden är slut och nästa spelade dag startar en ny streak på 1. Dagens datum är aldrig missat förrän dagen är slut. Speldagar hämtas färdiggrupperade
från databasen (en rad per dag, `PlayDays`), högst 400 dagar bakåt (`StatsService.StreakHorizonDays`): en längre streak räknas om från horisonten.

**Nivå** (`Cloze.Core/Game/Levels.cs`): nivå n nås vid `5 · avrunda(20 · (n−1)^1,5)` poäng (≈ 100·(n−1)^1,5, avrundat till 5). Nivå 1 = 0, 2 = 100, 3 = 285, 4 = 520, 5 = 800,
6 = 1 120, 7 = 1 470, 8 = 1 850, 9 = 2 265, 10 = 2 700, 15 = 5 240, 20 = 8 280, 35 = 19 825, 50 = 34 300. Namn: 1–4 Nybörjare, 5–9 Resenär, 10–19 Samtalspartner, 20–34 Berättare, 35+ Mästare.
Poängen är kursens livstidspoäng (`points.total`). Klienten har samma formel och testar mot samma vektorer (`tests/shared/levels.json`).

### GET /api/v1/me/achievements
`?course=<id>`. `{ "items": [ { "id": "streak-7", "name": "En hel vecka", "description": "…", "earned": true, "earnedOn": "2026-11-25", "progress": 7, "target": 7 } ], "earned": 6, "total": 15 }`.
`earnedOn` är lokalt datum eller `null` (uppnådd men inte härledbart). `progress` av `target` gäller låsta (för engångsprestationer 0 eller 1). De femton:

| id | Villkor | Datum |
|---|---|---|
| `first-correct` | första svaret med poäng (rätt eller saknad accent) | ja |
| `words-10`, `-50`, `-100`, `-500` | så många inlärda ord (lemman, stabilitet ≥ 60 dagar) just nu | nej |
| `streak-3`, `-7`, `-30`, `-100` | längsta streak (med skydd) minst så många dagar, inom 400 dagar | ja |
| `first-translate`, `first-dictate` | första svaret i läget (rätt eller fel) | ja |
| `perfect-run` | tio rätta svar i följd (rundor sparas inte, så det är närmaste härledning av "perfekt runda") | ja |
| `thousand-day` | 1 000 poäng en lokal dag | ja |
| `comeback` | spelade igen efter minst 7 hela dagar utan spel | ja |
| `shield-used` | ett skydd räddade en streak | ja |

Ord som glöms bort kan ta tillbaka en ordtröskel; klienten firar bara det som är nytt för enheten (se README), så en förlorad tröskel visas inte som ny när den återvinns.
Kostnad: en gruppering per dag, en `MIN` per läge, en räkning av inlärda ord och, när det finns minst tio rätta svar, en läsning av rätt/fel-flaggor i tidsordning. Endpointen anropas från Statistik och efter en runda, inte från Hem.

## GET /api/v1/collections

```json
[
  { "slug": "top-1000", "name": "Topp 1 000 ord", "total": 1000, "seen": 640, "learned": 212, "kind": "frequency", "description": null, "level": null },
  { "slug": "gram-preteritum", "name": "Pretérito indefinido", "total": 1498, "seen": 3, "learned": 0, "kind": "grammar",
    "description": "Avslutade händelser i det förflutna: ayer entró, comió, fue.", "level": "A2" }
]
```

`learned` = meningar som är 100 % mastered. `kind` är `frequency` (topp-N-ord, efter lägsta rang) eller `grammar` (grammatikspår, slug `gram-<spår>`, i läroplansordning A2 till B2 efter
frekvenssamlingarna). `description` är en kort svensk förklaring och bara satt för grammatiksamlingar; `level` är `A2`, `B1` eller `B2` för grammatikspår och `null` för övriga (ADR 0026); namn, förklaringar och nivåer ligger i `src/Cloze.Api/GrammarTracks.cs`.
En mening kan ligga i en grammatiksamling **och** i en frekvenssamling (olika luckor); unikt är (mening, samling).

Spåren: `gram-preteritum` (pretérito indefinido), `gram-imperfekt`, `gram-participio` (haber + participio), `gram-futurum`, `gram-konditionalis`,
`gram-presens-konjunktiv`, `gram-imperativ`, `gram-gerundio`, `gram-ser-estar`, `gram-por-para`, `gram-imperfekt-konjunktiv` och `gram-preteritum-imperfekt`.

## GET /api/v1/stats/grammar

Svagaste grammatikpunkterna (E14-04): träffsäkerhet per grammatikspår de senaste 30 dagarna, **svagast först**. Rent härlett ur `ReviewLog` joinad mot `Cloze.GrammarTag`
(ingen egen tabell), per användare och kurs. Ett spår tas med först vid minst **10 svar** i fönstret. Vad som är rätt avgörs av den gemensamma definitionen (ADR 0020, `Cloze.Core.Grading.Accuracy`, samma som veckorapporten och `/stats/errors`): `correct` och `alternative` är rätt, `almost` (stavfel) och
`accent` (saknad accent: i grammatiken är den ofta hela skillnaden, *entro*/*entró*) är **nästan** och räknas inte som rätt, `wrong` och `shown` är fel. `accuracyPct` = rätt / alla svar, .5 uppåt.
Egen endpoint så att `GET /stats`, som Hem anropar, inte får en extra fråga.

```json
[ { "tag": "imperfekt", "collection": "gram-imperfekt", "name": "Pretérito imperfecto", "answers": 10, "correct": 4, "accuracyPct": 40, "nearly": 2 } ]
```

`correct` är antalet rätt, `nearly` antalet nästan rätt (ingår inte i `accuracyPct`). `collection` är samlingen som knappen "Träna <spår>" startar en runda i. Sortering: lägst `accuracyPct` först, därefter flest svar, därefter `tag`.

## GET /api/v1/stats/errors

Dina vanligaste fel (E15-04, ADR 0015). Varje felaktigt eller nästan rätt svar i Flerval, Skriv och Lyssna får en **felklass** när det rättas (`ReviewLog.ErrorKind`; rätta svar, "visa svaret", Översätt och Diktamen får ingen).
Endpointen räknar klasserna ur loggen för den inloggade användaren och kursen. `?days=30` (standard) eller `90`; annat värde ger `400`. Svar från före felanalysen har ingen klass och räknas inte.

```json
{ "days": 30, "total": 31, "minErrors": 10, "enough": true, "answers": 180, "nearly": 12, "accuracyPct": 72,
  "kinds": [ { "kind": "accent", "name": "Accent", "description": "Rätt ord, men accenten saknas eller är fel (está/esta, habló/hablo).",
               "count": 14, "sharePct": 45,
               "examples": [ { "before": "¿Dónde ", "given": "esta", "expected": "está", "after": " la estación?" } ] } ] }
```

* `answers`, `nearly` och `accuracyPct`: alla svar i fönstret, hur många som var nästan rätt och procent rätt enligt den gemensamma definitionen (ADR 0020; null under 5 svar). De påverkas inte av `minErrors`.
* **Minst 10 fel** (`minErrors`) i fönstret krävs. Under det är `enough` falskt, `kinds` tom och `total` är antalet hittills, så att klienten kan säga "hittills 7 fel". Inte ens fördelningen läcker under gränsen.
* `kinds`: högst fem klasser, flest fel först (lika antal: klassernas fasta ordning nedan). `sharePct` är andelen av **alla** klassificerade fel i fönstret (inte av de fem), avrundad, så de fem kan summera till under 100.
* `examples`: upp till tre, de senaste först, **en per lucka**, med meningen runt luckan (`before` + lucka + `after`), det användaren skrev (`given`, trimmat) och facit (`expected`). Bara användarens egna svar; meningarna är korpusens (Tatoeba) och delas av alla.
  Avstängda luckor tas inte med.
* Isolering: `ReviewLog` har frågefilter på användaren, och ingen annans rader går att nå (tester i `ErrorStatsApiTests`).

Felklasserna (`kind`, i fast ordning): `accent` (rätt ord, fel eller saknad accent; även när accenten förlåts), `typo` (stavfel, verdict `almost`), `tense` (samma verb, annat tempus, modus eller verbform),
`person` (samma verb och tempus, annan person eller annat tal), `inflection` (samma ord i en annan form som inte är tempus eller person, till exempel plural), `ser-estar` (i spåret: det andra verbet),
`por-para` (i spåret: den andra prepositionen), `other-word` (ett annat riktigt ord) och `wrong` (inget känt ord). `tense` och `person` kräver att den skrivna formen finns i ordtabellen (`Words`) för samma lemma och att
någon lucka med formen har en böjning (`Cloze.Morph`); annars blir klassen `inflection` (samma lemma) eller `other-word`/`wrong`. Klassificeringen ändrar aldrig `verdict`, `rating` eller `points`.

## GET /api/v1/stats/week

Veckorapporten, "Så gick din vecka" (E15-07, ADR 0018). `?offset=0` (standard, pågående vecka), `-1` (förra) eller `-2` (veckan före förra); annat värde ger `400`. `?course=` som övriga stats. Veckan är **måndag–söndag i användarens tidszon** (`settings.timeZone`),
samma gräns som `perWeek` i `/stats`. Allt är härlett ur svarsloggen och korten för den inloggade användaren (inga topplistor, ingen annans data); ingen egen tabell.

```json
{ "weekStart": "2026-11-23", "weekEnd": "2026-11-29", "offset": 0, "inProgress": true, "hasData": true,
  "days": [ { "date": "2026-11-23", "played": true, "saved": false, "future": false }, … 7 st ],
  "playedDays": 3, "goalDays": 4,
  "answers": 142, "prevAnswers": 124, "accuracyPct": 78, "prevAccuracyPct": 73, "nearly": 9,
  "newWords": 5, "newWordSamples": ["comer", "hablar", "vivir", "caminar", "trabajar"],
  "coverageChangePp": 0.43, "coveragePct": 61.2,
  "streakEnd": 9, "bestStreak": 12, "newRecord": false,
  "achievements": [ { "id": "streak-7", "name": "En hel vecka", "description": "…", "earnedOn": "2026-11-26" } ],
  "weakGrammar": { "tag": "preteritum", "collection": "gram-preteritum", "name": "Pretérito indefinido", "answers": 14, "correct": 8, "accuracyPct": 57 },
  "weakError": { "kind": "accent", "name": "Accent", "count": 12, "sharePct": 38, "total": 31 },
  "suggestion": { "kind": "finish-week", "text": "Öva 1 dag till i veckan så når du veckomålet.", "days": 1, "collection": null, "errorKind": null } }
```

* `days`: veckans sju dagar, måndag först. `played` = minst ett svar; `saved` = räddad av ett streakskydd (räknas inte som spelad); `future` = dagen har inte kommit. `playedDays` räknar `played`. `goalDays` är veckomålet (`weeklyDays`).
* `answers` och `prevAnswers`: antal svar i veckan och veckan före. `accuracyPct` är andelen **rätta** svar enligt den gemensamma definitionen (ADR 0020: `correct`, `alternative`, och `accent` i en vanlig lucka; stavfel och saknad accent i en grammatiklucka är `nearly`, fel och "visa svaret" är fel), **null under 5 svar**.
  `nearly` är antalet nästan rätta svar i veckan (ingår inte i procenten). `prevAccuracyPct` är samma för veckan före. Klienten jämför bara när båda finns. Samma historik ger samma procent som `/stats/grammar` och `/stats/errors`.
* `newWords`: lemman som blev inlärda (stabilitet minst 60 dagar, samma definition som `learnedLemmas`) under veckan och inte var det vid föregående veckas slut; `newWordSamples` upp till åtta av dem, alfabetiskt. Rekonstrueras som `perWeek` (`LearnedHistory`), så äldre veckor är en uppskattning.
* `coverageChangePp`: täckningens ändring i **procentenheter** av vanlig text (ADR 0012), två decimaler; summan av de nya lemmanas frekvensandel (negativ om ord glömts). `null` om kursen saknar frekvensdata. `coveragePct` är nuvarande täckning och finns bara för pågående vecka (det finns ingen täckningshistorik).
* `streakEnd`: streaken vid veckans slut (pågående vecka: nu). `bestStreak`: längsta streak (inom streakhorisonten, ADR 0010). `newRecord`: den längsta streaken nåddes den här veckan och är minst tre dagar.
* `achievements`: prestationer vars datum ligger i veckan, plus ordtrösklarna (`words-*`, som saknar datum, `earnedOn: null`) när antalet inlärda ord passerade tröskeln under veckan.
* `weakGrammar`, `weakError` och `suggestion` gäller **nuläget** och är `null` för äldre veckor. `weakGrammar` är första raden ur `/stats/grammar` (minst 10 svar i spåret, 30 dagar), `weakError` första klassen ur `/stats/errors?days=30` (minst 10 fel).
* `suggestion` är ETT förslag, deterministiskt, första träffen av: `finish-week` (veckomålet kan fortfarande nås: "öva N dagar till", `days`), `days` (målet nås inte: en dag mer än hittills, högst målet), `grammar` (målet nått, svagaste grammatikpunkten under 75 %: `collection` att träna),
  `errors` (målet nått, en felklass med minst 30 % av felen: `errorKind` att träna), `days` (målet nått: en dag mer, högst sju), `keep` (redan sju: fortsätt). `text` är färdig svenska.
* `hasData` är falskt när veckan saknar svar; klienten visar då ett tomt läge. Siffrorna är då noll och `accuracyPct` `null`.
* Isolering: allt läses genom frågefiltren på användaren (tester i `WeekReportTests`, bland annat att en annan användare inte ser något).
## GET /api/v1/conjugation

Böj verbet (E15-06, ADR 0017): en runda verbformer att skriva (verb, tempus och person visas, användaren skriver formen). Formerna härleds ur de befintliga luckornas `Morph` och `Word.Lemma`
(ingen extern källa, ingen ny tabell): en kombination (lemma, tempus, person) finns bara om en eller flera meningar bekräftar formen, och alla är överens (presens kräver två meningar). **Ingen skrivning:**
rundan skapar inga kort och ingen `ReviewLog`-rad, och rättningen görs i klienten (exakt, accent som krav). Per användare läses bara de svaga tempusen (ur `ReviewLog`, som `GET /stats/grammar`).

Parametrar (alla valfria): `tense` (`presens`, `preteritum`, `imperfekt`, `futurum`, `konditionalis`, `presens-konjunktiv`, `participio`, `gerundio`; utelämnad = Anpassat, där svaga tempus kommer först och räknas dubbelt; okänt värde, till exempel `imperativ`, är `400` med `code: "invalid_tense"`),
`size` (5–20, standard 10), `skip` (id:n som användaren nyligen svarat rätt på, tas sist) och `retry` (id:n som nyligen gick fel, tas först, högst hälften av rundan): kommaseparerade, högst 150 respektive 10 id:n och högst 48 tecken styck, annars `400` med `code: "invalid_list"`.
`course` som övriga (ej inskriven kurs: `404`).

```json
{ "items": [ { "id": "hablar|preteritum|3s", "lemma": "hablar", "gloss": "to speak, to talk", "tense": "preteritum", "tenseName": "Pretérito indefinido",
               "person": "3s", "answer": "habló",
               "otherForms": [ { "form": "hablaba", "tense": "imperfekt", "person": "3s" }, { "form": "hablado", "tense": "participio", "person": null } ] } ],
  "tenses": [ { "tense": "preteritum", "name": "Pretérito indefinido", "description": "Avslutade händelser i det förflutna: hablé, comió, fueron.", "forms": 412, "verbs": 87, "weak": false } ] }
```

* `id` är stabilt (`lemma|tempus|person`, person `-` för participio och gerundio) och är det klienten minns och skickar tillbaka som `skip` och `retry`.
* `person`: `1s`, `2s`, `3s`, `1p`, `2p`, `3p`, eller `null` (participio, gerundio). Former som är desamma för 1:a och 3:e person (`hablaba`) bekräftar båda. En person som inte finns bekräftad frågas aldrig.
* `gloss`: högst två engelska översättningar ur ordboken (`WordGlosses`), eller `null`. `answer` följer med som på rundornas kort. `otherForms` är de övriga bekräftade formerna av verbet (högst 30, annan form än svaret), så att klienten kan säga *vilken* annan form man skrev.
* `tenses` innehåller alltid alla åtta tempus (även med `forms: 0`), så att valet av tempus och det tomma läget kommer ur samma svar. `weak` är samma bedömning som Dagens runda: minst 10 svar de senaste 30 dagarna i spåret och under 80 % rätt.
* Tomt läge: utan bekräftade former är `items` tom och alla `forms` 0 (en ouppdaterad databas, eller tempus utan meningar).
* Ordningen i `items` är blandad; urvalet är deterministiskt (vanligaste verb först, ett verb en gång per runda så länge det finns andra).

## GET /api/v1/settings · PUT /api/v1/settings

```json
{ "newPerDay": 20, "maxReviewsPerDay": 200, "targetRetention": 0.9,
  "preferredVoice": "es-ES-ElviraNeural", "timeZone": "Europe/Stockholm",
  "roundSize": 10, "maxReviewsPerRound": 50, "dailyGoalPoints": 100, "accents": "forgiving", "weeklyDays": 4, "goalTheme": null, "dailyMinutes": null, "dialect": null }
```

`roundSize` 5–50 (meningar per runda). `maxReviewsPerRound` 0–50 (högst så många förfallna kort per runda, 0 = bara nya).
`dailyGoalPoints` 0–10 000 (0 = inget mål, standard 100). Utelämnas de vid `PUT` blir de 10, 50 respektive 100.
`accents` är `forgiving` (standard) eller `strict` (se *Rättning*); annat värde ger `400`, utelämnat värde i `PUT` lämnar valet oförändrat.
`weeklyDays` 1–7 (veckomål, standard 4); utanför intervallet ger `400`, och utelämnat värde i `PUT` lämnar det oförändrat (som `accents`), så en äldre klient återställer det inte.
`goalTheme` (ADR 0024): `resa`, `jobb`, `vanner` eller `skoj`, annars `null` (ej valt, standard). `dailyMinutes`: `5`, `10` eller `20`, annars `null`. Annat värde ger `400`. Utelämnat eller `null` i `PUT` lämnar dem oförändrade (äldre klienter rör dem inte); tom sträng respektive `0` rensar. Temat styr bara vad Dagens runda föreslår först (kvoten 60/20/20 är densamma); `dailyMinutes` visas bara i planen på Hem, poängmålet och rundstorleken är de vanliga inställningarna.

`dialect` (ADR 0025): `es-ES`, `es-MX` eller `es-AR`, annars `null` (ej valt, standard es-ES). Annat värde ger `400`. Utelämnat eller `null` i `PUT` lämnar det oförändrat (äldre klienter rör det inte); tom sträng rensar. Styr bara klientens talsyntes (språkkod och röst); innehåll och rättning är oförändrade.

## Dagliga påminnelser och push (E13-06, ADR 0013)

Av som standard (`Push__Enabled=false`). När det är på skickar en bakgrundstjänst högst ett meddelande per användare och dag vid vald tid (`docs/adr/0013-*.md`, `docs/DEPLOY.md` avsnitt 3.1). API:t har inga endpoints för själva utskicket.

### GET /api/v1/reminders · PUT /api/v1/reminders

```json
{ "enabled": true, "time": "19:00", "timeZone": "Europe/Stockholm", "pausedUntil": null,
  "pushAvailable": true, "vapidPublicKey": "BNcRdre…", "devices": 1 }
```

`PUT` tar `{ "enabled": true, "time": "07:30", "pausedUntil": "2026-12-05" }`. `time` är `HH:mm` i användarens tidszon (hämtas från `/settings`; ändras inte här). `pausedUntil` (ÅÅÅÅ-MM-DD, högst 365 dagar fram) är tyst läge;
utelämnat eller passerat datum betyder ingen paus. `pushAvailable=false` och `vapidPublicKey=null` när servern har push avstängt: klienten döljer valet, och `PUT` svarar `409 push_unavailable`. Ogiltig tid eller datum ger `400`.

### PUT /api/v1/push/subscription

`{ "endpoint": "https://web.push.apple.com/…", "p256dh": "…", "auth": "…", "kind": "webpush" }` → `204`. Upsert på `endpoint` (unik över alla användare; en delad enhet flyttas till senaste användaren). Högst 10 enheter per användare
(den som setts längst tillbaka tas bort). `kind` är `webpush` (standard, kräver https-endpoint och båda nycklarna), `apns` eller `fcm` (då är `endpoint` enhetens token). `400` vid ogiltig indata, `409 push_unavailable` om push är avstängt.

### POST /api/v1/push/unsubscribe

`{ "endpoint": "…" }` → `204`, alltid (även för en okänd endpoint). Tar bara bort användarens egna prenumerationer.

## Egna anteckningar, dölj och rapportera mening

* `PUT /api/v1/cards/{clozeId}/note` `{ "text": "…" }` → `204`. Trimmas. Tom text raderar anteckningen. Högst 500 tecken (`400`). `404` om meningen
  inte finns eller hör till en kurs användaren inte är inskriven i. Anteckningen är privat och följer med kortet som `note`.
* `POST /api/v1/cards/{clozeId}/hide` → `204` (idempotent). Meningen visas aldrig mer i användarens rundor, räkningar eller placeringstest,
  men historiken finns kvar. `DELETE /api/v1/cards/{clozeId}/hide` → `204` ångrar. `GET /api/v1/cards/hidden` listar dolda meningar
  (`clozeId`, `before`, `answer`, `after`, `hiddenAt`).
* `POST /api/v1/cards/{clozeId}/report` `{ "reason": "bad-sentence|wrong-translation|wrong-audio|other", "comment": "…" }` → `204`.
  Rapporten döljer också meningen för den som rapporterade. `comment` högst 300 tecken. `400` vid okänd orsak. `429 limit_reached` efter 20
  rapporter på ett dygn.
  **`reason: "unknown-word"`** (ordet gick inte att slå upp, ADR 0023): `comment` är ordet; döljer inte meningen.
  **`reason: "alternative-answer"`** ("Mitt svar borde ha godkänts", efter ett `wrong`/`almost` i Skriv eller Lyssna): `comment` är svaret och krävs. Det ska vara ett enda ord,
  högst 60 tecken, och inte målordet (eller målordet utan accent) → annars `400`. Det sparas normaliserat (NFC, gemener). Rapporten döljer **inte** meningen och ändrar inte
  rättningen. En rapport per användare, lucka och svar: samma svar igen, eller ett som redan godkänts, ger `204` utan ny rad (unikt index i databasen). Räknas mot samma
  gräns på 20 rapporter per dygn.

### Administration (roll `admin`)

Roll sätts vid registrering via `Auth:AdminEmails`. Rollen ligger i access-token, så ändringar gäller först när den förnyas (högst 60 min).
Övriga användare får `403`, utan token `401`.

* `GET /api/v1/admin/reports?resolved=false` → rapporter grupperade per mening, flest först: `clozeId`, `sentenceWithGap`, `answer`, `translation`,
  `disabled`, `reports`, `reasons` (antal per orsak), `comments` (upp till tre) och `latestAt`.
* `POST /api/v1/admin/reports/{clozeId}/resolve` → `204` markerar rapporterna som hanterade.
* `POST /api/v1/admin/clozes/{clozeId}/alternatives` `{ "answer": "…" }` → `204` ("Godkänn som alternativ"). Samma validering och normalisering som rapporten (`400`), `404` om meningen
  saknas. Sparas med `Source = admin`, tas bort ur luckans distraktorer om det fanns där, och rapporterna om just det svaret markeras som hanterade. Idempotent.
  `DELETE /api/v1/admin/clozes/{clozeId}/alternatives/{form}` → `204` (eller `404`) tar bort ett alternativ.
  I `GET /api/v1/admin/reports` har varje post också `suggestions` (`{ answer, reports }`, de användare föreslagit) och `alternatives` (redan godtagna); `comments` innehåller inte förslagen.
* `PUT /api/v1/admin/clozes/{clozeId}/disabled` `{ "disabled": true }` → `204`. En avstängd mening visas för **ingen** användare. Avstängning markerar också
  rapporterna som hanterade. `404` om meningen saknas.

## Ordförrådet över tid och produktmått (ADR 0027)

### GET /api/v1/stats/progress?days=90&course=
→ `{ points: [{ date, knownLemmas, estimatedVocab, coveragePct, retentionPct, studyMinutes }] }`, äldst först, bara dagar med aktivitet (en ögonblicksbild per dag, skriven av första svaret och uppdaterad högst var 30:e minut).
`days` 1-730 (standard 90), annars `400`. `knownLemmas` = lemman med stabilitet minst 60 dagar (som "Inlärda ord"); `estimatedVocab` = de inlärda plus de vanligaste orden som placeringen lät användaren hoppa över;
`coveragePct` = andel av löpande text (null utan frekvensdata); `retentionPct` = retention 30 dagar (null utan underlag); `studyMinutes` = summan av svarstiderna den dagen (varje svar högst 120 s).
Tom serie för ett nytt konto. Per användare: ingen når någon annans rader. Ingår i `GET /me/export` som `progress` och raderas med kontot.

### GET /api/v1/admin/metrics  (admin)
→ `{ generatedAt, totalUsers, active: { day1, day7, day30 }, cohorts: [{ weekStart, size, d1, d7, d30 }], retention: { d1|d7|d30: { eligible, returned, pct } }, studyWeeks: [{ weekStart, activeUsers, medianMinutes }] }`.
Bara aggregat (aldrig e-post, namn eller id). `retention.dN`: av dem som registrerat sig de senaste 90 dagarna och vars dag N tagit slut, andelen som svarade just dag N (`pct` null om ingen hunnit så långt).
`cohorts`: registreringsveckor (måndag, UTC), nyast först, högst åtta. `studyWeeks`: fyra veckor, äldst först; median över aktiva av summerad svarstid. Demokontot och gammal data räknas inte. `403` för andra än administratörer.

## Ge feedback

En rad från användaren till administratören ("något känns fel", "inget finns", "fel ord"). Hör till användaren: raderas med kontot (kaskad) och ingår i `GET /me/export`
(`feedback`: `kind`, `message`, `context`, `createdAt`, `handled`). Inget skickas till någon tredje part.

### POST /api/v1/feedback  (kräver token, inte demokontot)
`{ "kind": "bug|idea|content|praise", "message": "…", "route": "/runda/type", "build": "20261202.1415", "clozeId": 12, "word": "comer" }` → `204`.

* `message` trimmas, 1–2000 tecken. `400` med `code`: `invalid_kind`, `empty`, `too_long`, `invalid_text` (kontrolltecken inklusive NUL; `InvalidTextMiddleware` fångar det som ändå når databasen) och `no_html` (något som liknar en HTML-tagg, `<` följt av bokstav, `/`, `!` eller `?`).
* Sammanhanget byggs av servern: `route` är bara sökvägen (söksträng och fragment tas bort, annat än `/[A-Za-z0-9/_-.:]` släpps), `build` måste vara `[A-Za-z0-9._-]{1,40}`, `clozeId` måste finnas, `word` högst 60 tecken. Ogiltiga delar utelämnas, de ger inte `400`.
  Enheten (`device`, till exempel `iOS Safari`) läses ur `User-Agent` som bara operativsystem och webbläsare, utan versioner. Ingen IP-adress och inget fingeravtryck lagras.
* Hastighetsgräns: 10 per timme och användare (`Security:FeedbackRateLimitPerHour`), `429 { "code": "rate_limited" }` med `Retry-After`. Klienten köar inte: den visar att det kräver nät och behåller texten.

### GET /api/v1/admin/feedback?kind=&handled=false&page=1&pageSize=20  (admin)
→ `{ items: [{ id, createdAt, kind, message, context: { route, build, device, clozeId, word }, from, handled, handledAt }], total, page, pageSize, unhandled }`, nyast först.
`handled=false` (standard) är "nya". `from` är avsändarens visningsnamn, aldrig e-postadressen. `pageSize` högst 50. `400` för okänd `kind`.

### POST /api/v1/admin/feedback/{id}/handled  (admin)
→ `204` (idempotent), `404` om den inte finns. Användare har ingen väg att läsa andras feedback; deras egen finns bara i exporten.

## Förklaringar (AI)

En kort förklaring av en mening och dess grammatik, skriven av en språkmodell. **Markera alltid att den är AI-genererad** (`aiGenerated: true`),
och visa den som ett hjälpmedel, inte som facit. Förklaringen innehåller aldrig något om användaren: bara meningen, det rätta ordet och översättningen skickas till modellen.

* **Delad cache:** en förklaring genereras en gång per mening och språk och delas av alla användare. Cachade förklaringar kostar inget och räknas inte mot gränsen.
* **Dagsgräns:** högst `dailyLimit` (standard 30) *nya* förklaringar per användare och lokalt dygn.
* **Av som standard:** utan `Explain:Provider=anthropic` och en nyckel svarar `status` med `enabled: false`. Klienten ska då dölja knappen.

### GET /api/v1/explain/status
`{ "enabled": true, "dailyLimit": 30, "remainingToday": 28, "languages": ["sv", "en"] }`

### POST /api/v1/explain
`{ "clozeId": 12, "language": "sv" }` (`language` valfri, standard `sv`) →
`{ "text": "…", "language": "sv", "cached": false, "aiGenerated": true, "remainingToday": 27 }`

* `400` okänt språk. `404` okänd mening eller kurs användaren inte är inskriven i.
* `403 { "code": "email_not_verified" }` om e-posten inte är bekräftad. Gäller alltid för förklaringar, även när `Auth:RequireVerifiedEmail` är av.
* `501 { "code": "feature_disabled" }` när funktionen är avstängd och förklaringen inte redan är cachad.
* `429 { "code": "limit_reached" }` när dagens gräns är nådd (cachade förklaringar går fortfarande att hämta).
* `429 { "code": "global_limit_reached" }` när den globala dygnsgränsen (alla användare) är nådd, och `429 { "code": "busy" }` när för många förklaringar skapas just nu. Försök igen senare.
* `502 { "code": "explain_failed" }` om modellen inte svarade. Misslyckade försök räknas inte mot gränsen och inga detaljer läcker ut.

## Placeringstest

Ett test på ~20 flervalsfrågor som uppskattar ordförrådets storlek och nivå, och föreslår var nya kort ska börja. Alla vägar tar
`?course=` (standard: aktiv kurs). Testet påverkar **inte** repetitionsschemat (inga kort eller loggrader skapas).

**Metod (enkel och förklarlig, inte psykometriskt validerad):** fyra osedda meningar i vart och ett av fem frekvensband
(lemmarang 1–500, 501–1 500, 1 501–3 000, 3 001–6 000, 6 001–12 000). Träffsäkerheten per band korrigeras för gissning (flerval med
fyra alternativ: 25 % slump) till en andel kända ord. **Ordförråd = summa över banden av (bandets bredd × andel kända).** Med ~20
frågor är osäkerheten stor, och CEFR-gränserna är en grov tumregel (A1 under 1 000, A2 under 2 000, B1 under 3 500, B2 under 5 500,
C1 under 9 000, annars C2). Använd det som ett startvärde. `partial: true` betyder att något band saknade underlag, så siffran är en
nedre gräns.

### GET /api/v1/placement
```json
{ "items": [ { "clozeId": 12, "before": "Yo quiero ", "after": " hoy.", "translation": "I want it today.",
               "options": ["a", "b", "c", "d"], "band": 0 } ],
  "bands": [ { "fromRank": 1, "toRank": 500 } ] }
```
Lätt först. **Svaret skickas aldrig**, bara som ett av alternativen. Meningar användaren redan övat på används inte.

### POST /api/v1/placement/results
`{ "answers": [ { "clozeId": 12, "answer": "a" }, { "clozeId": 13, "answer": null } ] }` (`null` = "vet inte" och räknas som fel).
Rättas på servern. `400` vid inga svar, fler än 60, dubbletter, okänd mening eller mening utanför testets band.
```json
{ "id": 1, "takenAt": "2026-11-29T22:00:00Z", "estimatedVocabulary": 3500, "cefr": "B2", "partial": false,
  "suggestedStartRank": 1501, "items": 20, "correct": 14,
  "bands": [ { "fromRank": 1, "toRank": 500, "items": 4, "correct": 4, "knownShare": 1.0 } ] }
```
`suggestedStartRank` = första bandet där användaren kan mindre än 80 % av orden (0 om redan de vanligaste orden är osäkra, annars
efter sista testade bandet om allt sitter).

### GET /api/v1/placement/results
Alla tidigare resultat för kursen, nyast först (för att följa utvecklingen över tid).

### PUT /api/v1/courses/{id}/start-rank
`{ "startRank": 1501 }` → `204`. Nya kort börjar från den här lemmarangen (0 = från början). Förfallna repetitioner påverkas inte.
`400` utanför 0–50 000, `404` om användaren inte är inskriven. Syns som `startRank` per kurs i `GET /me`, tillsammans med senaste
`estimatedVocabulary`, `cefr` och `placementAt`.

## % mastered och poäng

**% mastered** är en produktregel ovanpå FSRS-stabiliteten (dagar kortet minns med 90 % sannolikhet):

| Nivå | Regel |
|---|---|
| 0 % | nytt kort, eller första svaret var fel |
| 25 % | stabilitet under 7 dagar |
| 50 % | 7 till under 21 dagar |
| 75 % | 21 till under 60 dagar |
| 100 % | 60 dagar eller mer. "Kan redan" ger 100 % direkt. |

**Poäng** följer Clozemasters publicerade formel: (4 för flerval, 8 för skriv och lyssna) × (nivån efter svaret ÷ 25). Ledtråd halverar.
En repetition mer än 12 timmar före förfallodagen halverar. Fel, felstavat (`almost`) och "visa svaret" ger 0. Saknad accent (`accent`) och godtaget alternativ (`alternative`) ger poäng som rätt, även när accenten inte förlåts (betyget Hard är en annan sak än poängen).
Ett nytt kort som besvaras rätt men snabbt (under 4 s i skriv/lyssna) får betyget Easy och hamnar därför direkt på 50 %.

## GET /api/v1/about

**Publik, kräver ingen token** (Om-sidan visas även utloggad). Licens och attribution för alla källor:
`{ "sources": [ { "name": "Tatoeba", "url": "https://tatoeba.org", "license": "CC BY 2.0 FR", "licenseUrl": "https://creativecommons.org/licenses/by/2.0/fr/", "description": "Meningar och översättningar. …" }, { "name": "FrequencyWords (Hermit Dave)", "license": "CC BY-SA 4.0", … }, { "name": "Wiktionary via doozan/spanish_data", "license": "CC BY-SA 3.0", "licenseUrl": "https://creativecommons.org/licenses/by-sa/3.0/", … } ], "version": { "buildTimeUtc": "2026-11-30T12:00:00Z", "environment": "Production" } }`

`version` visar vilken serverversion som körs: `buildTimeUtc` är byggtiden i UTC (bakad i assemblyn vid bygget, `null` om den saknas) och `environment` är miljönamnet (Development, Production). Inga sökvägar, nycklar eller andra interna uppgifter.

`supportUrl` är en https-adress till en frivillig donationssida (serverns `Support__Url`) eller `null` när funktionen är av; då visar klienten ingenting. `supportLabel` är knappens text (`Support__Label`, standard "Stötta Hueco") eller `null` när av. Adressen valideras vid start (bara https, högst 300 tecken).

## Fel

`401` utan giltig token, `403` med `code` (`email_not_verified`) eller vid fel lösenord för en känslig åtgärd, `400` med `{ "error": "..." }` vid ogiltig indata, `404` om cloze saknas.

## Mina ord (ADR 0014)

Sparade ord ur ordboken, en personlig lista per användare och kurs. Alla vägar kräver token och tar `?course=<id>`. Orden är användarens egna data: de ingår i `GET /me/export` (`words`) och raderas med kontot.
Ett sparat ord är ett **lemma**: `PUT /me/words/vives` sparar `vivir`, och `vive`, `vives` och `vivir` är samma rad.

### GET /api/v1/me/words
`200 { "words": [ { "lemma": "vivir", "form": "vives", "partOfSpeech": "verb", "glosses": ["(intransitive) to live; to be alive"], "savedAt": "...", "sentences": 2, "sourceClozeId": 6 } ], "max": 500 }`, nyast först.
`sentences` = antal meningar i samlingen `mina-ord` där ordet är luckan (0 = inga än). `partOfSpeech` är en ordboksnyckel som i `/lookup`.

### PUT /api/v1/me/words/{word}?clozeId=<id>
Sparar ordet (en form eller grundformen). **Ingen kropp.** `clozeId` (valfri) är meningen ordet slogs upp i; en okänd lucka ignoreras. Idempotent: ett redan sparat ord ger `200` med den befintliga raden.
→ `200` ordet (samma form som i listan); `400 { "code": "invalid_word" }` (tomt eller över 64 tecken); `404 { "code": "unknown_word" }` (finns inte i ordboken); `409 { "code": "words_limit" }` (högst 500 ord);
`429` (skrivgränsen, 120 per minut och användare).

### DELETE /api/v1/me/words/{lemma}
`204`, även om ordet inte var sparat (idempotent). Ordet tas bort om det matchar lemmat exakt eller i gemener.

### Samlingen `mina-ord`
Visas först i `GET /collections` (`kind: "personal"`) när minst ett ord är sparat, och tränas med `GET /session?collection=mina-ord`: luckor i frekvenssamlingarna (inte grammatikspåren) vars `Word.Lemma` är ett sparat lemma,
korta meningar först, ett kort per ord i taget, utan placeringstestets startrang. Utan matchande meningar blir kortlistan tom (`200`). `GET /me/export/anki?scope=collection&collection=mina-ord` exporterar samma urval.
