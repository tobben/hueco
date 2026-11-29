# Drift och underhåll

Praktisk handbok för att köra Hueco. Allt här är provat där det står, annars markerat. Se även `README.md` (konfiguration) och `docs/adr/`.

## 1. Första uppsättningen (docker compose)

```bash
cp .env.example .env
# Redigera .env: POSTGRES_PASSWORD, HUECO_SIGNING_KEY (openssl rand -base64 48), HUECO_PUBLIC_URL,
# och e-post (EMAIL_PROVIDER=smtp + EMAIL_SMTP_HOST m.fl.)
docker compose up -d --build
```

* Databasen migreras automatiskt vid uppstart. API:t och PWA:n svarar på porten `8080`. `GET /healthz` ger `{"status":"ok"}`.
* **Provat:** API:t, migrationer från tom databas och från äldre schema, PWA:n via API:t, mot riktig Postgres 16.
  **Inte provat här:** `docker build` och `docker compose up` (Docker-daemon saknades), och e-postleverans mot en riktig SMTP-server.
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

## 7. Felsökning

* **Inloggning ger 429 för alla:** proxy-förtroende saknas (`HUECO_TRUST_PROXY=true`) så att alla ser ut att komma från proxyn.
* **Återställningsmejl kommer inte:** `EMAIL_PROVIDER` står kvar på `log` (länkarna hamnar i API-loggen, `docker compose logs api`), eller SMTP-uppgifterna är fel. Fel vid sändning loggas men visas aldrig för användaren.
* **`API:t startar inte i produktion`:** `Auth__SigningKey` (minst 32 tecken) eller `Email__Provider` saknas, med avsikt.
* **Alla loggas ut efter omstart:** signeringsnyckeln är inte satt, och en tillfällig används (bara tillåtet i utveckling).
* **Tomt i appen:** databasen har inget innehåll ännu, kör importen (avsnitt 2).

## 8. Checklista innan registreringen öppnas för andra

- [ ] E-postleverans provad mot en riktig SMTP-server, `Auth__RequireVerifiedEmail=true`.
- [ ] TLS och `HUECO_TRUST_PROXY=true` bakom en proxy du kontrollerar, port 8080 inte exponerad.
- [ ] Backup schemalagd **och** återställning provad med `--verify`.
- [ ] Licenser granskade: Tatoeba CC BY 2.0 FR (attribution finns i appen), frekvenslistan, ev. TTS-ljud (backlog D9, E7-06).
- [ ] Integritetspolicy och villkor på plats, juridiskt granskade (E11-06).
- [ ] CSP provad i riktig webbläsare med din riktiga domän och ljud-CDN (konsolen ska vara tom).
- [ ] En administratör finns och rapportvyn fungerar.
