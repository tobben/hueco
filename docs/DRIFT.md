# Drift och underhåll

Praktisk handbok för att köra Hueco. Allt här är provat där det står, annars markerat. Se även `README.md` (konfiguration) och `docs/adr/`.

## 1. Första uppsättningen (docker compose)

```bash
cp .env.example .env
# Redigera .env: POSTGRES_PASSWORD, HUECO_SIGNING_KEY (openssl rand -base64 48), HUECO_PUBLIC_URL,
# och e-post: EMAIL_PROVIDER måste väljas (smtp + EMAIL_SMTP_HOST m.fl.), compose startar inte med tomt värde
docker compose up -d --build
```

* **E-postleverantör:** i Production startar API:t bara med `smtp`. `log` (länkar för verifiering och återställning hamnar i API-loggen) nekas med ett felmeddelande,
  om du inte uttryckligen sätter `EMAIL_ALLOW_LOG_IN_PRODUCTION=true` (bara för prov).
* **Containern körs som användaren `app` (uid 1654), inte root.** Ljudmappen `./work/audio` monteras skrivskyddad och måste vara läsbar för andra än ägaren på värden
  (`chmod -R a+rX work/audio`). Annars saknas ljudet utan att något fel visas.

* Databasen migreras automatiskt vid uppstart. API:t och PWA:n svarar på porten `8080`. `GET /healthz` ger `{"status":"ok"}`.
* **Provat:** API:t, migrationer från tom databas och från äldre schema, PWA:n via API:t, mot riktig Postgres 16.
  **Inte provat här:** `docker build` och `docker compose up` (Docker-daemon saknades), och e-postleverans mot en riktig SMTP-server. Det gäller även
  ändringen till icke-root i `Dockerfile`: den är granskad och `dotnet publish`-utdata är kontrollerat läsbart för alla, men själva bygget och starten som `app` är **inte provkörda**.
  Prova `docker compose up -d --build` och `docker compose logs api` innan du litar på den.
* Skapa en administratör: sätt `Auth__AdminEmails__0=din@adress.se` och registrera dig med den adressen. Rollen ligger i inloggningen, så logga ut och in igen om du ändrar den.

## 2. Innehåll (import)

Importen körs på en dator med nätverk (Tatoeba, spaCy, ev. Anthropic/Azure) och skriver direkt till databasen. Compose publicerar Postgres på `127.0.0.1:5432` för det.

```bash
dotnet run --project src/Cloze.Importer -- --help          # alla steg
ConnectionStrings__Cloze="Host=localhost;Port=5432;Database=cloze;Username=cloze;Password=…" \
  dotnet run --project src/Cloze.Importer -- all --work ./work   # urval 10 000 meningar, LLM-spärr över 20 000
```

Demo-innehåll utan nätverk: `seed/demo` (74 egenskrivna meningar). Köra om importen är säkert, se README.

## 3. Bakom en reverse proxy (TLS)

Lägg Traefik/nginx/Caddy framför och släpp **inte** ut port 8080 direkt. Sätt `HUECO_TRUST_PROXY=true` så att klientens riktiga IP används (annars delar alla
användare samma hastighetsgräns på inloggning) och `HUECO_PUBLIC_URL=https://din.domän`. API:t skickar HSTS i produktion och en strikt CSP.
Ligger ljudet på en annan adress: `Security__MediaSources__0=https://cdn…`. Ligger API:t på en annan adress än appen: `Security__ConnectSources__0` och `Cors__Origins__0`.

## 4. Backup och återställning

```bash
./scripts/backup-db.sh                       # docker compose (standard) eller DATABASE_URL med MODE=direct
KEEP=30 BACKUP_DIR=/mnt/backup ./scripts/backup-db.sh
./scripts/restore-db.sh --verify backups/hueco-….dump        # PROVAR kopian i en tillfällig databas (rör inte din riktiga)
DATABASE_URL=… ./scripts/restore-db.sh --into backups/hueco-….dump --yes   # ersätter databasen
```

* **Provat** mot riktig Postgres: rotation, att en återställd kopia har exakt samma antal rader som källan, att en korrupt fil avvisas och att destruktiv återställning kräver `--yes`.
* Schemalägg (cron): `15 3 * * * cd /sökväg/hueco && ./scripts/backup-db.sh`. **Det schemat är ditt att sätta upp.** Kör `--verify` regelbundet. Kopior innehåller personuppgifter (rättigheter 600): förvara dem krypterat och utanför servern.
* Det som inte ligger i databasen: ljudfiler (`Audio__Directory` eller din CDN) och `.env`. Ta kopior av dem också.

## 5. Uppgradera

```bash
git pull && ./scripts/backup-db.sh && docker compose up -d --build
```

Migrationer körs vid uppstart. Går något fel: återställ kopian och starta föregående version. Migrationerna är byggda för att inte tappa data, men `Down` är bara bästa möjliga.

## 6. Säkerhetsåtgärder

| Situation | Gör så |
|---|---|
| Byta signeringsnyckel | Sätt ny `HUECO_SIGNING_KEY` och starta om. **Alla loggas ut.** |
| Misstänkt läcka av en användares konto | `update "RefreshTokens" set "RevokedAt" = now() where "UserId" = '…' and "RevokedAt" is null;` (användaren loggas ut inom en timme, access-token gäller så länge) |
| Misstänkt läcka av systemet | Byt signeringsnyckel, återkalla alla refresh-tokens, byt databaslösenord och SMTP-/API-nycklar |
| Någon ber om sin data / radering | Användaren gör det själv i appen (Inställningar → Konto). Export och radering är fullständiga och testade |
| Dålig mening rapporterad | `/admin/rapporter` (roll admin): stäng av meningen för alla |

## 7. Kostnadsskydd och gränser

* **AI-förklaringar:** `EXPLAIN_DAILY_LIMIT` (per användare och dygn, standard 30), `EXPLAIN_GLOBAL_DAILY_LIMIT` (alla användare, rullande 24 timmar, standard 1000)
  och `EXPLAIN_MAX_CONCURRENT` (samtidiga leverantörsanrop, standard 4). Den globala gränsen är ditt tak för kostnaden: sänk den om du öppnar registreringen.
  Användarna måste ha bekräftat sin e-post för att kunna skapa nya förklaringar. Kvoten reserveras före anropet som en rad i `LlmUsages`; en rad som blev kvar
  efter en krasch räknas som använd (försiktigt). Kostnad per dygn: `select count(*), sum("InputTokens"), sum("OutputTokens") from "LlmUsages" where "Kind"='explain' and "At" > now() - interval '24 hours';`
* **Skrivande anrop:** `HUECO_USER_RATE_LIMIT` (standard 120 per minut och användare). Appens offlinekö väntar `Retry-After` och försöker igen, så en gräns
  som sätts för lågt ger bara långsammare synk, inte tappade svar. `/me/export` är begränsad till en per minut och användare.
* **OpenAPI** (`/openapi/v1.json`) serveras bara i Development. `scripts/gen-openapi.sh` kör Development och påverkas inte.

## 8. Felsökning

* **Inloggning ger 429 för alla:** proxy-förtroende saknas (`HUECO_TRUST_PROXY=true`) så att alla ser ut att komma från proxyn.
* **Återställningsmejl kommer inte:** SMTP-uppgifterna är fel (eller `EMAIL_ALLOW_LOG_IN_PRODUCTION=true` med `log`: länkarna hamnar då i API-loggen, `docker compose logs api`). Fel vid sändning loggas men visas aldrig för användaren.
* **`API:t startar inte i produktion`:** `Auth__SigningKey` (minst 32 tecken) eller `Email__Provider` saknas, eller `Email__Provider` är `log` utan `Email__AllowLogProviderInProduction=true`, med avsikt.
* **Användare får 429 på svar:** `Security__UserRateLimitPerMinute` är satt för lågt. Svaret har `Retry-After`.
* **Förklaring ger 403 `email_not_verified`:** användaren har inte bekräftat sin e-post (krävs för förklaringar). `429 busy` / `global_limit_reached`: se avsnitt 7.
* **Alla loggas ut efter omstart:** signeringsnyckeln är inte satt, och en tillfällig används (bara tillåtet i utveckling).
* **Tomt i appen:** databasen har inget innehåll ännu, kör importen (avsnitt 2).

## 9. Checklista innan registreringen öppnas för andra

- [ ] E-postleverans provad mot en riktig SMTP-server, `Auth__RequireVerifiedEmail=true`.
- [ ] `EXPLAIN_GLOBAL_DAILY_LIMIT` satt till ett tak du är beredd att betala för.
- [ ] `docker compose up -d --build` provat så att containern startar som icke-root och når ljudmappen.
- [ ] TLS och `HUECO_TRUST_PROXY=true` bakom en proxy du kontrollerar, port 8080 inte exponerad.
- [ ] Backup schemalagd **och** återställning provad med `--verify`.
- [ ] Licenser granskade: Tatoeba CC BY 2.0 FR (attribution finns i appen), frekvenslistan, ev. TTS-ljud (backlog D9, E7-06).
- [ ] Integritetspolicy och villkor på plats, juridiskt granskade (E11-06).
- [ ] CSP provad i riktig webbläsare med din riktiga domän och ljud-CDN (konsolen ska vara tom).
- [ ] En administratör finns och rapportvyn fungerar.
