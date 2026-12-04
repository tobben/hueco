# Drift och underhåll

Praktisk handbok för att köra Hueco. Allt här är provat där det står, annars markerat. Se även `README.md` (konfiguration) och `docs/adr/`.

> **Ska appen nås från en telefon eller av andra? Läs [`docs/DEPLOY.md`](DEPLOY.md).** Den beskriver körning på en egen server med HTTPS (Caddy), dagliga säkerhetskopior,
> import via SSH-tunnel, uppdatering och rullning tillbaka, steg för steg för VPS och NAS, och vad som är provat respektive inte. Den här filen är kortare och kompletterar den:
> avsnitt 1–2 gäller **utveckling** med `docker-compose.yml` (port 8080 utan HTTPS), resten gäller båda.

> **hueco.tillim.xyz:** körs från `deploy/tillim/docker-compose.yml` (Postgres, API och dagliga kopior i `~/apps/hueco/backups`).
> Varje push till `main` bygger imagen och skriver över compose-filen och backup-skripten på servern. Ändra alltså i repot, inte på servern.
> Konfiguration och hemligheter ligger i `~/apps/hueco/.env` på servern.
>
> **Välj registreringsläge i serverns `.env` innan du pushar en version med registreringskontroll (ADR 0008).** I Production är standard
> `Auth__RegistrationMode=invite`, så **utan val stängs nyregistrering** för alla utom adresserna i `Auth__AdminEmails` (inloggning och befintliga konton
> påverkas inte; API:t startar som vanligt). Välj uttryckligen: `Auth__RegistrationMode=open` (som tidigare), eller
> `Auth__RegistrationMode=invite` med `Auth__InviteCodes__0=<minst 12 slumpade tecken>` (`openssl rand -base64 12 | tr '+/' '-_'`), eller `closed`.
> Ändring av läge eller koder kräver omstart (`docker compose up -d`). Det hemliga demokontot (valfritt, av som standard) slås på med
> `Demo__Enabled`, `Demo__Email` och `Demo__Password` i samma `.env` (se README, "Demo-konto").

## 1. Första uppsättningen lokalt (docker compose, utan HTTPS)

```bash
cp .env.example .env
# Redigera .env: POSTGRES_PASSWORD (openssl rand -hex 24), HUECO_SIGNING_KEY (openssl rand -base64 48), HUECO_PUBLIC_URL,
# (båda hemligheterna är tomma i .env.example med flit: compose startar inte förrän de är ifyllda, och API:t vägrar platshållare)
# och e-post: EMAIL_PROVIDER måste väljas (smtp + EMAIL_SMTP_HOST m.fl.), compose startar inte med tomt värde
docker compose up -d --build
```

* **E-postleverantör:** i Production startar API:t bara med `smtp`. `log` (länkar för verifiering och återställning hamnar i API-loggen) nekas med ett felmeddelande,
  om du inte uttryckligen sätter `EMAIL_ALLOW_LOG_IN_PRODUCTION=true` (bara för prov).
* **Containern körs som användaren `app` (uid 1654), inte root.** Ljudmappen `./work/audio` monteras skrivskyddad och måste vara läsbar för andra än ägaren på värden
  (`chmod -R a+rX work/audio`). Annars saknas ljudet utan att något fel visas.

* Databasen migreras automatiskt vid uppstart. API:t och PWA:n svarar på porten `8080`. `GET /healthz` ger `{"status":"ok"}`.
* **Provat:** API:t, migrationer från tom databas och från äldre schema, PWA:n via API:t, mot riktig Postgres 16. Compose-filerna är giltig YAML och `docker compose config`
  godkänner dem (provet hittade och rättade ett YAML-fel i `EMAIL_PROVIDER`-raden som hade hindrat `docker compose up`). API:t som uid 1654 med skrivskyddad programmapp och
  världsläsbar ljudmapp startar och serverar PWA, `/healthz` och ljud.
  **Inte provat här:** `docker build` och `docker compose up` (Docker-daemon saknades), och e-postleverans mot en riktig SMTP-server. Själva bygget och starten som `app` i containern är
  **inte provkörda**. Prova `docker compose up -d --build` och `docker compose logs api` innan du litar på den. Se `docs/DEPLOY.md`, avsnitt 9.
* **Registrering:** utanför Development är registreringen stängd med inbjudningskod som standard (`HUECO_REGISTRATION_MODE=invite`, koder i `HUECO_INVITE_CODE`). `docker-compose.yml` (lokal utveckling) sätter `open` som standard så att du kan skapa konton på din egen dator. Se `docs/DEPLOY.md` avsnitt 3 och ADR 0008.
* Skapa en administratör: sätt `Auth__AdminEmails__0=din@adress.se`, starta om, registrera dig med den adressen (utan inbjudningskod även i läget `invite`) och **bekräfta e-postadressen** (utan verifiering ingen admin). Rollen räknas ut vid varje anrop: ingen ny inloggning behövs, och en adress du tar bort ur listan förlorar admin vid nästa omstart.
* **Äldre databas med data från före konton:** sätt `Auth__AdoptLegacyData=true`, starta, registrera ditt konto (du övertar datan) och **ta bort flaggan igen** och starta om. Standard är av, så att en främling inte kan hinna före dig.

## 2. Innehåll (import)

### 2a. Automatisk inläsning vid uppstart (standard i produktion)

Bilden innehåller `content/hueco-content-v1.tar.gz`. Saknar databasen innehåll läser API:t in det i bakgrunden vid uppstart (`ContentSeeder`, `docs/CONTENT.md`). Ingen manuell import behövs för en ny installation.

* **Följa förloppet:** `docker compose logs -f hueco` (i `docker-compose.prod.yml` heter tjänsten `api`). Raderna, i ordning:
  `Innehåll saknas (…). Läser in innehållspaketet i bakgrunden` → `Packar upp …` → `Läser in innehållet …` → `Inläst: 15032 meningar, 17126 nya luckor …` → `ANALYZE klart.` → `Innehållet är klart efter 15 s: 17126 luckor …`.
  Finns innehållet redan står det `Ingen innehållsinläsning: innehållet finns redan` (så ska det se ut vid varje vanlig omstart). Klienten och `GET /api/v1/about` visar läget som `content: { ready, seeding, clozes }`.
* **Fel:** `Innehållsinläsningen misslyckades` med orsaken (paketet saknas eller är trasigt, databasen otillgänglig, för lite minne). API:t fortsätter köra; åtgärda och starta om, så försöker den igen. Är en annan instans mitt i en inläsning väntar den här (`En annan instans läser in…`).
* **Tvinga omimport** (t.ex. efter att en ny bild med en nyare paketversion deployats): sätt `Content__ForceSeed=true` (`CONTENT_FORCE_SEED=true` i `.env` för `docker-compose.prod.yml`; en rad `Content__ForceSeed=true` i `.env` på tillim), kör `docker compose up -d`, vänta på `Innehållet är klart`, **ta bort raden igen** och kör `up -d` en gång till (annars laddas det om vid varje omstart). Det är idempotent och rör aldrig kort, historik eller statistik; luckor som försvunnit ur urvalet dras inte tillbaka (det görs med `retire`, avsnitt 2b).
* **Stänga av:** `Content__AutoSeed=false` (`CONTENT_AUTOSEED=false`). Då görs ingenting, inte ens med `ForceSeed`. Utanför Production är den av som standard (slå på med `Content__AutoSeed=true`).
* **Minne:** inläsningen toppar på ca 420 MB; `docker-compose.prod.yml` ger API:t 768 MB. Sätter du en lägre gräns kan inläsningen misslyckas med `OutOfMemoryException` (loggas, API:t lever).
* **Hälsokontroller:** inläsningen påverkar inte `/healthz`. Deployens kontroll (`publish.yml`) väntar upp till 2 minuter; compose-kontrollen (`start_period` 40 s, 15 s × 5 försök) räcker för en start på 2-30 s.

### Manuell import (nya innehållsversioner, enskilda steg)

Importen körs på en dator med nätverk (Tatoeba, spaCy, ev. Anthropic/Azure) och skriver direkt till databasen. Den lokala `docker-compose.yml` publicerar Postgres på `127.0.0.1:5432` för det.
**På en server** är Postgres inte publicerad: använd SSH-tunneln och tilläggsfilen `deploy/docker-compose.import.yml` (`docs/DEPLOY.md`, avsnitt 4).

```bash
dotnet run --project src/Cloze.Importer -- --help          # alla steg
ConnectionStrings__Cloze="Host=localhost;Port=5432;Database=cloze;Username=cloze;Password=…" \
  dotnet run --project src/Cloze.Importer -- all --work ./work   # urval 10 000 meningar, LLM-spärr över 20 000
```

Demo-innehåll utan nätverk: `seed/demo` (74 egenskrivna meningar). Köra om importen är säkert, se README.

### 2b. Dra tillbaka luckor (ADR 0021)

`load` lägger till och uppdaterar men tar aldrig bort luckor. I stället **drar den tillbaka** dem (`Clozes.RetiredAt`): luckor som inte längre ingår i urvalet eller har blockerat innehåll (svordomar, sex, självmord enligt `ContentRules`)
serveras aldrig som nya, men kort, repetitionshistorik, statistik och export lämnas orörda. En lucka som kommer med igen återställs vid nästa `load`. Efter uppdateringen till en version med kolumnen måste databasen migreras (starta API:t en gång, eller kör `load`).

```bash
# Torrkörning: antal per orsak, ändrar ingenting. Kräver inga arbetsfiler.
dotnet run --project src/Cloze.Importer -c Release -- retire --blocklist --dry-run
# På riktigt:
dotnet run --project src/Cloze.Importer -c Release -- retire --blocklist
# Hela urvalet (också luckor som inte längre ingår i --work), t.ex. efter en strängare import:
dotnet run --project src/Cloze.Importer -c Release -- retire --dry-run --work ./work
```

* Anslutningen som för `load` (`ConnectionStrings__Cloze` eller `--connection`). **På servern:** importern finns inte i API-bilden och Postgres är inte publicerad, så kör den som i `docs/DEPLOY.md`, avsnitt 4 (SSH-tunnel från din dator, samma kommandon),
  eller i en engångscontainer på compose-nätet (**inte provat**; `retire --blocklist` behöver inga arbetsfiler, bara koden):
  ```bash
  docker network ls                                  # hitta nätet db ligger på, t.ex. hueco_default
  docker run --rm --network hueco_default -v "$PWD/src:/src:ro" \
    -e ConnectionStrings__Cloze="Host=db;Database=cloze;Username=cloze;Password=$(grep ^POSTGRES_PASSWORD .env | cut -d= -f2-)" \
    mcr.microsoft.com/dotnet/sdk:10.0 dotnet run --project /src/Cloze.Importer -c Release -- retire --blocklist --dry-run
  ```
  Kör torrkörningen först, läs siffrorna, ta bort `--dry-run`. Ta `./scripts/backup-db.sh` före den riktiga körningen.
* **Skydd:** en körning som skulle dra tillbaka mer än 30 % av kursens aktiva luckor gör ingenting och säger det. Kontrollera då urvalet och blocklistan; är siffran rätt, lägg till `--force-retire`.
* `load --no-retire` drar inte tillbaka något; `load --legacy` (gamla filer utan innehållsreglerna) inte heller. `--allow-sensitive` följer `cloze`.
* **Kör `ANALYZE "Clozes";` efteråt** (`docker compose exec db psql -U cloze -d cloze -c 'ANALYZE "Clozes";'`) så att planeraren ser de nya fördelningarna.
* Antal indragna: `SELECT count(*) FROM "Clozes" WHERE "RetiredAt" IS NOT NULL;`. Ångra en körning: `UPDATE "Clozes" SET "RetiredAt" = NULL WHERE "RetiredAt" = '<tidsstämpeln>';` (alla luckor i en körning delar tidsstämpel).

## 3. Bakom en reverse proxy (TLS)

**Färdig uppsättning: `docker-compose.prod.yml` + `deploy/Caddyfile` (Caddy, Let's Encrypt automatiskt), se `docs/DEPLOY.md`.** Den publicerar bara 80/443, sätter `Security__TrustForwardedHeaders=true`
(säkert eftersom API:t saknar publicerad port) och härleder `Auth__PublicUrl` ur `HUECO_DOMAIN`. `scripts/smoke.sh https://din.domän` kontrollerar certifikat, HSTS och säkerhetsrubriker efteråt.

Egen proxy (Traefik/nginx) i stället: släpp **inte** ut port 8080 direkt. Sätt `HUECO_TRUST_PROXY=true` (dev-compose) så att klientens riktiga IP används (annars delar alla
användare samma hastighetsgräns på inloggning) och `HUECO_PUBLIC_URL=https://din.domän`. Proxyn måste **skriva över** `X-Forwarded-For` och `-Proto`, inte lägga till (API:t läser sista värdet). API:t skickar HSTS i produktion och en strikt CSP.
Ligger ljudet på en annan adress: `Security__MediaSources__0=https://cdn…`. Ligger API:t på en annan adress än appen: `Security__ConnectSources__0` och `Cors__Origins__0`.

## 4. Backup och återställning

```bash
./scripts/backup-db.sh                       # docker compose (standard) eller DATABASE_URL / PGHOST… med MODE=direct
KEEP=30 BACKUP_DIR=/mnt/backup ./scripts/backup-db.sh
./scripts/restore-db.sh --verify backups/hueco-….dump        # PROVAR kopian i en tillfällig databas (rör inte din riktiga)
docker compose stop api && ./scripts/restore-db.sh --into backups/hueco-….dump --yes && docker compose start api   # ersätter databasen (allt eller inget)
```

* **På en server (`docker-compose.prod.yml`) tas kopior automatiskt:** tjänsten `backup` kör `pg_dump` varje natt 03:15 UTC och sparar de 14 senaste i `./backups`. Inget cron-jobb behövs. Se `docs/DEPLOY.md`, avsnitt 7.
* **Provat** mot riktig Postgres 16 (3 användare, 20 kort, 20 repetitionsloggar): rotation, att en återställd kopia har exakt samma innehåll som källan (antal rader och md5 över raderna), att en korrupt fil avvisas, att ett avbrutet pg_dump inte lämnar en halvfärdig fil och att destruktiv återställning kräver `--yes`.
  Docker-läget är provat mot en låtsas-`docker`, inte mot Docker.
* **Kopior på samma disk räcker inte.** Kopiera dem off-site (rsync/rclone, `docs/DEPLOY.md` avsnitt 7). Kör `--verify` regelbundet. Kopior innehåller personuppgifter (rättigheter 600): förvara dem krypterat och utanför servern.
* Det som inte ligger i databasen: ljudfiler (`Audio__Directory` eller din CDN), `.env` och Caddys certifikatvolym. Ta kopior av dem också.

## 5. Uppgradera

```bash
./scripts/backup-db.sh && git pull && docker compose up -d --build
```

Migrationer körs vid uppstart. Går något fel: återställ kopian och starta föregående version (steg för steg i `docs/DEPLOY.md`, avsnitt 5). Migrationerna är byggda för att inte tappa data, men `Down` är bara bästa möjliga.

## 6. Säkerhetsåtgärder

| Situation | Gör så |
|---|---|
| Byta signeringsnyckel | Sätt ny `HUECO_SIGNING_KEY` och starta om. **Alla loggas ut.** |
| Misstänkt läcka av en användares konto | `update "RefreshTokens" set "RevokedAt" = now() where "UserId" = '…' and "RevokedAt" is null; update "Users" set "SessionsValidFrom" = now() where "Id" = '…';` (loggar ut direkt, även access-token; användaren kan också göra *Logga ut överallt* i appen) |
| Misstänkt läcka av systemet | Byt signeringsnyckel, återkalla alla refresh-tokens, byt databaslösenord och SMTP-/API-nycklar |
| Någon ber om sin data / radering | Användaren gör det själv i appen (Inställningar → Konto). Export och radering är fullständiga och testade |
| Dålig mening rapporterad | `/admin/rapporter` (roll admin): stäng av meningen för alla |

## 7. Kostnadsskydd och gränser

* **AI-förklaringar:** `EXPLAIN_DAILY_LIMIT` (per användare och dygn, standard 30), `EXPLAIN_GLOBAL_DAILY_LIMIT` (alla användare, rullande 24 timmar, standard 1000)
  och `EXPLAIN_MAX_CONCURRENT` (samtidiga leverantörsanrop, standard 4). Den globala gränsen är ditt tak för kostnaden: sänk den om du släpper in fler (registreringen är som standard stängd med inbjudningskod, se avsnitt 1).
  Användarna måste ha bekräftat sin e-post för att kunna skapa nya förklaringar. Kvoten reserveras före anropet som en rad i `LlmUsages`; en rad som blev kvar
  efter en krasch räknas som använd (försiktigt). Kostnad per dygn: `select count(*), sum("InputTokens"), sum("OutputTokens") from "LlmUsages" where "Kind"='explain' and "At" > now() - interval '24 hours';`
* **Skrivande anrop:** `HUECO_USER_RATE_LIMIT` (standard 120 per minut och användare). Appens offlinekö väntar `Retry-After` och försöker igen, så en gräns
  som sätts för lågt ger bara långsammare synk, inte tappade svar. `/me/export` är begränsad till en per minut och användare.
* **OpenAPI** (`/openapi/v1.json`) serveras bara i Development. `scripts/gen-openapi.sh` kör Development och påverkas inte.

## 7b. Dagliga påminnelser (push)

Av som standard (`Push__Enabled=false`). Slå på på servern:

```bash
bash scripts/gen-vapid.sh mailto:du@example.com >> .env     # PUSH_ENABLED, PUSH_VAPID_PUBLIC_KEY, PUSH_VAPID_PRIVATE_KEY, PUSH_SUBJECT
chmod 600 .env && docker compose up -d
docker compose logs api | grep "Påminnelseutskicket"         # "är igång (en kontroll i minuten)"
```

* **Inställningar** (`Push__*`, i compose via `PUSH_*` i `.env`): `Enabled`, `VapidPublicKey`, `VapidPrivateKey` (hemlig, lämnas aldrig ut av API:t), `Subject` (`mailto:` eller https). Valfritt (finjustering, inte i compose): `Push__MaxConcurrency` (8), `Push__TimeoutSeconds` (10).
* **Påslaget utan nycklar i Production startar inte API:t** (tydligt fel, nämner aldrig nyckeln). Samma för ett nyckelpar som inte hör ihop.
* **Hur det fungerar:** en vaktpost kontrollerar varje minut vem som passerat sin tid (i sin tidszon). Högst ett meddelande per användare och dag (`ReminderPreferences.LastSentOn`, villkorat UPDATE, så två instanser eller en omstart ger inga dubbletter). Hoppar över pausade, de som redan övat idag och konton utan bekräftad e-post.
  Efter ett driftstopp skickas en påminnelse senast tre timmar efter vald tid, därefter hoppas dagen över.
* **Fel:** `404`/`410` från push-tjänsten tar bort prenumerationen. `429`/`5xx`/tidsgräns försöks igen efter 1, 2, 4, 8, 16 och 30 minuter (och `Retry-After`) i högst tre timmar, utan att dagens meddelande förloras; väntande omförsök ligger i minnet och släpps vid omstart. Övriga fel räknas, och efter fem i följd tas prenumerationen bort. Prenumerationer som appen inte förnyat på 90 dagar städas bort varje timme.
* **Övervakning:** loggen har en rad per omgång som gjort något (`Påminnelser: 3 användare, 3 levererade, 0 planerade om, …`), utan adresser och namn. Räknare finns under mätaren `Hueco.Push` (`hueco.push.delivered`, `.rejected`, `.removed`). Antal enheter: `select count(*) from "PushSubscriptions";`
* **Säkerhet:** push-adressen kommer från användarens webbläsare, så API:t ansluter bara till publika adresser (inget mot `localhost`, privata nät eller molnets metadata-adress, kontrollerat vid anslutningen) och följer inga omdirigeringar.
* **Stänga av nödvändigt:** `PUSH_ENABLED=false` i `.env` och `docker compose up -d`.
* Steg för steg och vad som är provat: `docs/DEPLOY.md` avsnitt 3.1.

## 7c. Frivilliga donationer (Support)

Av som standard. `SUPPORT_URL` (i compose `Support__Url`) och valfri `SUPPORT_LABEL` (`Support__Label`) i `.env`, sedan `docker compose up -d`. Töm för att stänga av. Bara https, högst 300 tecken; ogiltigt värde = API:t startar inte.

```bash
# på:   SUPPORT_URL=https://ko-fi.com/dittnamn        (eller https://www.buymeacoffee.com/dittnamn, eller en egen Swish-sida)
# av:   SUPPORT_URL=
curl -s https://din-domän/api/v1/about | grep -o '"supportUrl":[^,]*'     # kontroll: adressen eller null
```

* Klienten läser `supportUrl` ur `GET /about`; ingen ny klient behövs. Länken är en vanlig extern länk (ny flik), CSP är oförändrad.
* Gäller bara webben: Apple kräver i regel köp i appen för native-appar, så länken ska inte med i en framtida App Store-version utan eget beslut.
* Steg för steg: `docs/DEPLOY.md` avsnitt 3.2.

## 7d. Feedback från användare ("Ge feedback")

Användare skickar en rad via **Ge feedback** (Om-sidan, Inställningar → Om, rundans Mer-ark, felvyer). Du läser den i appen som administratör:
**Inställningar → Om → Läs feedback** (`/admin/feedback`, flik bredvid Rapporter). Där finns "Nya" och "Hanterade", filter på sort (fel, idé, innehåll, tack),
skärm, appversion, enhetstyp och avsändarens visningsnamn, och **Markera som hanterad**. Flödet kräver ingen konfiguration.

* **Mejlnotis (valfri, av som standard):** sätt `EMAIL_ADMIN_NOTIFY=du@example.com` i `.env` (i compose `Email__AdminNotify`) och `docker compose up -d`. Kräver att e-post är påslaget
  (`EMAIL_PROVIDER=smtp`). Du får **högst ett mejl i timmen** med antal per sort och en länk till `/admin/feedback`. Ämnet är `Hueco: N ny feedback`; varken texten, avsändarens namn eller
  e-postadress står i mejlet. Töm värdet för att stänga av. En omstart kan ge ett extra mejl; samma meddelande aviseras aldrig två gånger.
* **Direkt i databasen** (om appen inte är tillgänglig): `docker compose exec db psql -U cloze -d cloze -c "select \"Id\",\"CreatedAt\",\"Kind\",\"Message\",\"Context\" from \"Feedbacks\" where not \"Handled\" order by \"CreatedAt\" desc"`.
* **Gräns:** 10 meddelanden per timme och användare (`Security__FeedbackRateLimitPerHour`). Demokontot kan inte skicka.
* **Integritet:** feedbacken hör till användaren, raderas med kontot och ingår i "Hämta mina data". Skärm, appversion och enhetens webbläsarfamilj följer med; ingen IP-adress. Inget skickas till tredje part.
  Texten sparas inte på enheten (en halvskriven text finns bara i minnet tills sidan laddas om).

## 7e. Produktmått (ägarens vy)

Som administratör: **Inställningar → Om → Läs feedback → fliken Mått** (`/admin/matt`, bredvid Rapporter och Feedback), eller `GET /api/v1/admin/metrics` med en administratörstoken. Flödet kräver ingen konfiguration.

* **Vad som visas:** aktiva användare senaste dygnet, 7 och 30 dagarna (aktiv = minst ett svar); retention dag 1, 7 och 30 för dem som registrerat sig de senaste 90 dagarna, totalt och per registreringsvecka
  (andel som svarade just dag N, av dem som hunnit så långt); mediantid per vecka bland dem som övade, de fyra senaste veckorna. Exakta definitioner: ADR 0027. Dagar och veckor är UTC.
* **Integritet:** bara summor och medianer, aldrig e-postadresser, namn eller id. Allt räknas ur svarsloggen och registreringsdatumet som redan finns; ingen ny insamling, inget som skickas ut ur tjänsten
  och ingen spårning i webbläsaren. Demokontot och den gamla-data-användaren räknas inte. Små grupper (en vecka med två nya användare) ger slumpmässiga procent, så läs kohorterna med den storleken i åtanke.
* **Ordförrådet över tid** (användarens kort "Ord du kan" i Statistik) sparas som en rad per användare och aktiv dag i tabellen `ProgressSnapshots` (några hundra byte). Den skrivs av första svaret varje dag
  och uppdateras högst var 30:e minut; inget bakgrundsjobb och ingen konfiguration. Raderas med kontot och ingår i "Hämta mina data". Direkt i databasen:
  `docker compose exec db psql -U cloze -d cloze -c "select \"Date\",\"KnownLemmas\",\"EstimatedVocab\" from \"ProgressSnapshots\" order by \"Date\" desc limit 10"`.
* **Migrering:** `ProgressSnapshots` skapas av migreringen vid uppstart (`Database__MigrateOnStartup`), som vanligt. Äldre dagar finns inte; kurvan börjar den dag man först övar efter uppgraderingen.

## 8. Felsökning

* **Inloggning ger 429 för alla:** proxy-förtroende saknas (`HUECO_TRUST_PROXY=true` i dev-compose; i `docker-compose.prod.yml` är det alltid på) eller den riktiga klientadressen når inte proxyn, så att alla ser ut att komma från proxyn.
* **Fler fel (certifikat, 502, mejl, NAS):** se `docs/DEPLOY.md`, avsnitt 8.
* **Återställningsmejl kommer inte:** SMTP-uppgifterna är fel (eller `EMAIL_ALLOW_LOG_IN_PRODUCTION=true` med `log`: länkarna hamnar då i API-loggen, `docker compose logs api`). Fel vid sändning loggas men visas aldrig för användaren.
* **`API:t startar inte i produktion`:** `Auth__SigningKey` saknas, är kortare än 32 tecken, är en känd platshållare eller har låg entropi (skapa en med `openssl rand -base64 48`); databaslösenordet är en platshållare (`cloze`, `postgres`, `byt-mig`); `Email__Provider` saknas; eller `Email__Provider` är `log` utan `Email__AllowLogProviderInProduction=true`. Allt med avsikt.
* **Användare säger att de inte kan skapa konto (`invite_required` / `registration_closed`):** läget är `invite` eller `closed` (`HUECO_REGISTRATION_MODE`). Kontrollera att de fått rätt kod och att koden i `.env` inte har fått blanksteg eller citattecken. Byte av kod kräver `docker compose up -d`.
* **API:t startar inte och nämner `Auth:RegistrationMode` eller `Auth:InviteCodes`:** läget är något annat än `open`, `invite` eller `closed`, eller en kod är kortare än 12 tecken eller en känd platshållare. Texten anger vilken plats (index), aldrig själva koden.
* **API:t startar inte och nämner `Push__VapidPublicKey`, `Push__VapidPrivateKey` eller `Push__Subject`:** `PUSH_ENABLED=true` utan giltiga nycklar. Skapa dem med `bash scripts/gen-vapid.sh mailto:du@example.com` eller sätt `PUSH_ENABLED=false` (avsnitt 7b).
* **Inga påminnelser kommer fast push är på:** kolla att loggen säger *Påminnelseutskicket är igång*, att användaren har bekräftad e-post, valt en tid och slagit på det på en installerad app (iPhone: hemskärmen, iOS 16.4+), och att servern når push-tjänsterna (utgående 443). `Påminnelser: … avvisade` i loggen betyder 400/401/403 från push-tjänsten (fel nyckel eller `Subject`).
* **Användare får 429 på svar:** `Security__UserRateLimitPerMinute` är satt för lågt. Svaret har `Retry-After`.
* **Förklaring ger 403 `email_not_verified`:** användaren har inte bekräftat sin e-post (krävs för förklaringar). `429 busy` / `global_limit_reached`: se avsnitt 7.
* **Inloggning ger 429 för en enskild adress:** högst 10 försök per adress och 15 minuter (`Retry-After` anger hur länge). Gränsen ligger i minnet och nollställs vid omstart.
* **Alla fick 401 direkt efter uppgraderingen till 0005:** äldre access-tokens saknar `iat` och avvisas en gång; appen förnyar med sin refresh-token och användaren märker inget.
* **Alla loggas ut efter omstart:** signeringsnyckeln är inte satt, och en tillfällig används (bara tillåtet i utveckling).
* **Tomt i appen eller "Det här ordet finns inte i ordboken" för vanliga ord:** innehållet är inte inläst. Läs loggen (`Innehållsinläsningen misslyckades`, `Ingen innehållsinläsning: …`); `Content__AutoSeed=false` stänger av inläsningen. Se avsnitt 2a.

## 9. Checklista innan registreringen öppnas för andra

- [ ] E-postleverans provad mot en riktig SMTP-server, `Auth__RequireVerifiedEmail=true`.
- [ ] `EXPLAIN_GLOBAL_DAILY_LIMIT` satt till ett tak du är beredd att betala för.
- [ ] `docker compose up -d --build` provat så att containern startar som icke-root och når ljudmappen.
- [ ] TLS bakom Caddy (`docker-compose.prod.yml`), port 8080 och Postgres inte exponerade, och `./scripts/smoke.sh https://din.domän` grönt.
- [ ] Backup körs (tjänsten `backup` är *healthy*), en kopia ligger **off-site** och återställning är provad med `--verify`.
- [ ] Registreringen är `invite` (standard på servern) eller `closed`, inte `open`. Inbjudningskoden är slumpad (minst 12 tecken), delas bara via säker kanal, och du vet hur du byter den (`docs/DEPLOY.md`, avsnitt 3).
- [ ] Licenser granskade: Tatoeba CC BY 2.0 FR (attribution finns i appen), frekvenslistan, ev. TTS-ljud (backlog D9, E7-06).
- [ ] Integritetspolicy och villkor på plats, juridiskt granskade (E11-06).
- [ ] CSP provad i riktig webbläsare med din riktiga domän och ljud-CDN (konsolen ska vara tom).
- [ ] En administratör finns och rapportvyn fungerar.
- [ ] **Demokontot är avstängt:** `DEMO_ENABLED=false` och `DEMO_EMAIL` kvar (ta INTE bort adressen först: det är den som gör att API:t gör ett tidigare demokonto obrukbart vid nästa start). Det är en medveten, tillfällig bakdörr med ett känt lösenord (README "Demo-konto (tillfälligt)", ADR 0007). Kontrollera efteråt att inloggningen med demolösenordet ger 401.
