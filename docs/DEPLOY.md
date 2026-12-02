# Köra Hueco på en egen server (HTTPS)

Mål: appen når du från mobilen på en riktig adress (`https://hueco.example.com`) och kan sparas på hemskärmen. En PWA kräver HTTPS, och med
den här uppsättningen sköter Caddy certifikatet (Let's Encrypt) automatiskt.

```
Internet ──80/443──► Caddy ──► API + PWA ──► Postgres ◄── backup (pg_dump varje natt)
                     (HTTPS)    (port 8080, ej publicerad)   (ingen publicerad port)
```

* **Bara Caddy lyssnar utåt** (80 och 443). API-containern och Postgres har inga publicerade portar.
* Alla filer ligger i repot: `docker-compose.prod.yml`, `deploy/Caddyfile`, `deploy/backup-loop.sh`, `.env.example`, `scripts/{smoke,backup-db,restore-db}.sh`.
* **Den här filen är skriven utan tillgång till Docker eller en riktig server.** Avsnitt 9 säger exakt vad som är provkört och vad som inte är det.
  Räkna med att något krånglar första gången och läs `docker compose logs` (avsnitt 8).

## 0. Vad du behöver

| Sak | Kommentar |
|---|---|
| En server | Billig VPS med **minst 2 GB RAM** (1 GB går med swap men är snålt: API:t får 512 MB, Postgres 512 MB, Caddy 128 MB) och 20 GB disk. Ubuntu 24.04. Alternativt en NAS (avsnitt 6). |
| Ett domännamn | Du måste kunna skapa en DNS-post. Ett underdomännamn räcker (`hueco.dindomän.se`). Gratis dynamisk DNS (DuckDNS m.fl.) går för hemmaserver. |
| En SMTP-server för mejl | Verifiering av e-post och lösenordsåterställning skickas som mejl. En gratis nivå hos en mejltjänst (Brevo, Mailgun, Resend, ditt vanliga mejlkonto) räcker. Prov utan: avsnitt 3. |
| Ett konto där koden finns | Servern ska kunna göra `git clone` av repot (privat repo: en *deploy key* eller ett token). |

## 1. VPS med Ubuntu 24.04

Alla kommandon som `root` (eller med `sudo`) om inget annat sägs.

### 1.1 Användare och SSH

```bash
adduser --disabled-password --gecos "" hueco
usermod -aG sudo hueco
install -d -m 700 -o hueco -g hueco /home/hueco/.ssh
cp ~/.ssh/authorized_keys /home/hueco/.ssh/authorized_keys     # samma nyckel som du loggade in med som root
chown hueco:hueco /home/hueco/.ssh/authorized_keys
echo 'hueco ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/hueco      # eller sätt ett lösenord med passwd hueco
```

Logga in som `hueco` i en **ny** terminal och kontrollera att `sudo -v` fungerar innan du stänger root-sessionen. Därefter
(valfritt men rekommenderat) stäng lösenordsinloggning: i `/etc/ssh/sshd_config.d/10-hueco.conf` skriv
`PasswordAuthentication no` och `PermitRootLogin no`, sedan `sudo systemctl reload ssh`.

### 1.2 Brandvägg (ufw)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp          # SSH. Gör detta FÖRE enable, annars låser du ute dig själv
sudo ufw allow 80/tcp          # Let's Encrypt (HTTP-01) och omdirigering till https
sudo ufw allow 443/tcp
sudo ufw allow 443/udp         # HTTP/3 (valfritt)
sudo ufw enable
sudo ufw status verbose
```

> **Docker går förbi ufw.** En port som Docker publicerar (`ports:`) öppnas i brandväggen av Docker själv, oavsett ufw. Därför står det
> inga `ports:` på `api` och `db` i `docker-compose.prod.yml`. Lägg aldrig till dem: ufw skulle *inte* skydda dig.
> Behöver du nå databasen, använd SSH-tunneln i avsnitt 4.

Ubuntu uppdaterar säkerhetsfixar själv: `sudo apt-get install -y unattended-upgrades`.

### 1.3 Docker

Följ Dockers egen guide för Ubuntu (https://docs.docker.com/engine/install/ubuntu/), eller i korthet:

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker hueco      # logga ut och in igen för att det ska gälla
docker compose version             # ska visa v2.x
```

Har VPS:en bara 1 GB RAM, lägg till swap så att bygget av API-bilden (`dotnet publish`, `npm`) inte får slut på minne:
`sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile` och lägg `/swapfile none swap sw 0 0` i `/etc/fstab`.

### 1.4 DNS

Hos din DNS-leverantör: en **A-post** (`hueco` → serverns IPv4-adress). Lägg bara till en **AAAA-post** (IPv6) om servern verkligen svarar på IPv6 på port 80/443,
annars försöker Let's Encrypt via IPv6 och misslyckas. Vänta tills det slår igenom och kontrollera från din dator:

```bash
dig +short hueco.example.com       # ska ge serverns IP
```

Utan rätt DNS-post kan Caddy **inte** få något certifikat. Det går att fela många gånger, men Let's Encrypt stänger av dig en stund efter ett antal misslyckanden, så kontrollera DNS först.

### 1.5 Hämta koden och fyll i `.env`

```bash
git clone <din-repo-url> hueco && cd hueco
mkdir -p work/audio backups          # ljudmappen (får vara tom) och säkerhetskopiorna. Skapa dem SJÄLV, annars skapar Docker dem som root
cp .env.example .env && chmod 600 .env

# Hemligheter (genereras på servern, och finns bara där):
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
sed -i "s|^HUECO_SIGNING_KEY=.*|HUECO_SIGNING_KEY=$(openssl rand -base64 48 | tr -d '\n')|" .env

# Resten fyller du i med en editor:
nano .env
```

Ändra i `.env` (det som står i `.env.example` med förklaringar):

```ini
COMPOSE_FILE=docker-compose.prod.yml     # avkommentera: då räcker `docker compose up -d` utan -f
HUECO_DOMAIN=hueco.example.com           # bara namnet, utan https://
HUECO_ADMIN_EMAIL=du@example.com         # blir administratör när adressen är bekräftad. Får registrera sig utan inbjudningskod (avsnitt 3)
HUECO_INVITE_CODE=…                      # inbjudningskoden du delar ut (avsnitt 3), minst 12 tecken: openssl rand -base64 12 | tr '+/' '-_'
HOST_UID=1000                            # `id -u` och `id -g`: gör att backupfilerna blir dina
HOST_GID=1000
EMAIL_PROVIDER=smtp
EMAIL_FROM=Hueco <no-reply@hueco.example.com>
EMAIL_SMTP_HOST=smtp.example.com
EMAIL_SMTP_PORT=587
EMAIL_SMTP_USER=…
EMAIL_SMTP_PASSWORD=…
```

**Hemligheterna:**

| Variabel | Skapas med | Anmärkning |
|---|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` | Hex (bara 0–9, a–f): tecknen `/ + =` från base64 krånglar i anslutningssträngar och URL:er. API:t vägrar platshållare som `postgres`. **Ändras inte i efterhand** utan att också byta lösenordet inne i databasen (databasen sätter det bara första gången volymen skapas). |
| `HUECO_SIGNING_KEY` | `openssl rand -base64 48` | Signerar inloggningarna. Byts den loggas alla ut. Den som känner nyckeln kan skapa en admin-token. |

| `HUECO_INVITE_CODE` (och `HUECO_INVITE_CODE_2`) | `openssl rand -base64 12 \| tr '+/' '-_'` | Inbjudningskoden. Minst 12 tecken, annars startar inte API:t. Se avsnitt 3 om hur du delar ut och byter den. |

Spara dem också i en lösenordshanterare: utan `.env` kan du inte starta om på en ny server (databasdumpen räcker för datan, men inte för nycklarna).

**`HUECO_TRUST_PROXY` behöver du inte sätta här.** `docker-compose.prod.yml` sätter `Security__TrustForwardedHeaders=true` fast, eftersom API:t
inte har någon publicerad port och därför bara nås via Caddy. Det är det villkor som gäller: sätt aldrig det värdet om API-porten går att nå direkt (då kan vem som helst förfalska sin
IP-adress och kringgå inloggningsgränsen). Lägg därför aldrig till `ports:` på `api`. Utan det värdet ser alla användare ut att komma från Caddy: delad inloggningsgräns och ingen HSTS.

### 1.6 Starta

```bash
docker compose up -d --build         # första gången tar bygget några minuter (npm + dotnet publish)
docker compose ps                    # vänta tills db, api, caddy är "healthy" (api kan ta ~40 s: den migrerar databasen)
docker compose logs -f caddy         # leta efter "certificate obtained successfully"; Ctrl-C avslutar loggvisningen
./scripts/smoke.sh https://hueco.example.com
```

`smoke.sh` ska sluta med `ALLT OK`. Den kontrollerar certifikat, http→https, `/healthz`, HSTS och säkerhetsrubriker, att `/api/v1/me` kräver inloggning,
att `/api/v1/about` är publik, att OpenAPI-specen inte serveras, JSON-404 för okända API-vägar, att startsidan serveras och att ingen `Server`-/`X-Powered-By`-rubrik läcker.

### 1.7 Första inloggning och hemskärmen

1. Öppna `https://hueco.example.com` på mobilen och **skapa ett konto** (e-post + lösenord, minst 10 tecken). Registreringen är stängd för andra än dig: använd adressen du satt som `HUECO_ADMIN_EMAIL` och **lämna fältet Inbjudningskod tomt** (se avsnitt 3). Mejlet med verifieringslänk ska komma inom en minut (avsnitt 3 om det inte gör det).
2. **iPhone (Safari):** dela-knappen → *Lägg till på hemskärmen*. **Android (Chrome):** menyn → *Installera app* / *Lägg till på startskärmen*. Det fungerar bara med giltigt https-certifikat.
3. Appen är tom tills du importerat innehåll (avsnitt 4).

> **Registreringen är stängd med inbjudningskod som standard** (`HUECO_REGISTRATION_MODE=invite`). Främlingar som hittar adressen kan alltså inte skapa konton som kostar AI-budget, fyller databasen
> eller skickar mejl via din domän. Läs avsnitt 3 om hur du skapar första administratören och delar ut koder, och `docs/DRIFT.md` (kostnadsskydd, checklista) innan du bjuder in andra.
> Mejlbekräftelse är påslagen som standard (`HUECO_REQUIRE_VERIFIED_EMAIL=true`).

## 2. Hemligheter, kort

```bash
openssl rand -hex 24         # POSTGRES_PASSWORD
openssl rand -base64 48      # HUECO_SIGNING_KEY
```

`.env` har rättigheter 600, ligger bara på servern och checkas aldrig in (`.gitignore`). Gå aldrig runt `:?`-kontrollerna i compose-filen genom att sätta platshållare.

## 3. E-post, administratör och prov utan SMTP

**SMTP (rätt väg):** `EMAIL_PROVIDER=smtp` plus `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT` (587 med STARTTLS är vanligast), `EMAIL_SMTP_USER`, `EMAIL_SMTP_PASSWORD`, `EMAIL_FROM`.
Efter ändring av `.env`: `docker compose up -d` (skapar om bara det som ändrats). Fel vid sändning visas aldrig för användaren utan loggas: `docker compose logs api | grep -i -E "smtp|e-post"`.
**Detta är inte provat mot någon riktig SMTP-server.**

**Prov utan SMTP (bara för dig själv):** sätt `EMAIL_PROVIDER=log` **och** `EMAIL_ALLOW_LOG_IN_PRODUCTION=true`. Då hamnar länkarna för verifiering och lösenordsåterställning i API-loggen:

```bash
docker compose logs api | grep -A4 "E-POST (log-läge)"
```

Kopiera länken ur loggen. Alla med åtkomst till servern kan då ta över konton, så använd det bara för ett eget prov och byt till `smtp` innan någon annan registrerar sig.
Krävs bekräftad e-post och du inte vill ha mejl alls under provet: `HUECO_REQUIRE_VERIFIED_EMAIL=false` i `.env` (sätt tillbaka sedan).

**Skapa en administratör:** sätt `HUECO_ADMIN_EMAIL=du@example.com` i `.env`, kör `docker compose up -d`, registrera dig med **exakt den adressen** och **bekräfta e-posten**
(utan verifiering ingen admin; rollen räknas ut vid varje anrop, så ingen ny inloggning behövs). Administratören ser rapporterade meningar under `/admin/rapporter`.

**Registrering och inbjudningskoder** (`HUECO_REGISTRATION_MODE`, standard `invite`; bakgrund i `docs/adr/0008-registrering-och-inbjudningskoder.md`):

| Läge | Betydelse |
|---|---|
| `invite` (standard på servern) | Skapa konto kräver en inbjudningskod. Fel eller saknad kod ger `403 invite_required`. |
| `closed` | Ingen ny registrering alls (`403 registration_closed`, även med rätt kod). Befintliga konton kan logga in som vanligt. |
| `open` | Alla som hittar adressen kan registrera sig. Bara för ett eget prov, och bara om du själv betalar för det. |

* **Första administratören i läget `invite` eller `closed`:** sätt `HUECO_ADMIN_EMAIL=du@example.com` i `.env`, kör `docker compose up -d`, öppna appen, välj *Skapa konto* och registrera dig med **exakt den adressen och utan kod**
  (adresser i `HUECO_ADMIN_EMAIL` får alltid registrera sig). Bekräfta sedan e-posten, så får kontot rollen admin. Registrerar någon din adress före dig får de ett konto som aldrig blir admin (rollen kräver bekräftad e-post),
  och du kommer in via *Glömt lösenord*, som också bekräftar adressen.
* **Skapa och dela ut en kod:** `openssl rand -base64 12 | tr '+/' '-_'` ger en kod på 16 tecken. Lägg den i `.env` som `HUECO_INVITE_CODE=…` och kör `docker compose up -d` (API:t startar om, ingen databasändring). Skicka koden till de du vill bjuda in
  **via en säker kanal** (krypterat meddelande, personligen), aldrig i ett öppet forum, en kanal som flera läser eller i en länk. Koden är en hemlighet: den som får den kan i sin tur ge den vidare.
  API:t vägrar att starta med en kod som är kortare än 12 tecken eller en känd platshållare (`byt-mig…`, `changeme…`), och skriver aldrig koden i loggar eller felmeddelanden.
* **En kod för många, inget engångsbruk:** samma kod fungerar för alla tills du byter den. Vill du hålla isär grupper (till exempel testgrupp och familj) ger du dem varsin kod: `HUECO_INVITE_CODE` och `HUECO_INVITE_CODE_2`.
* **Byta kod** (rutin, eller om koden läckt): lägg den nya i `HUECO_INVITE_CODE_2` (båda gäller en stund), kör `docker compose up -d`, och när alla du bjudit in hunnit registrera sig: flytta den nya till `HUECO_INVITE_CODE`, töm `_2` och kör `docker compose up -d` igen.
  Läckte koden: byt direkt och töm den gamla. **Redan skapade konton påverkas inte** av att koden byts, och det går inte att se vilken kod ett konto skapades med (kontona finns i tabellen `Users`, kolumnen `CreatedAt`).
* **Stänga helt:** `HUECO_REGISTRATION_MODE=closed` och `docker compose up -d`. Öppna igen genom att sätta tillbaka `invite`.
* Fältet *Inbjudningskod* visas i appen när läget är `invite`. Försök med fel kod räknas mot hastighetsgränsen mot `/auth/*` (10 per minut och IP), så koden går inte att gissa fram.

### 3.1 Dagliga påminnelser (webbpush)

Av som standard. När det är på får varje användare som valt det **ett** meddelande om dagen vid sin tid ("12 kort väntar på repetition. Ta en kort runda?"), aldrig om de redan övat idag, är pausade eller saknar bekräftad e-post. Design och regler: `docs/adr/0013-dagliga-paminnelser-webbpush-och-apns.md`.

1. **Skapa ett VAPID-nyckelpar** (en gång; kräver bara `openssl`). Adressen är kontakten push-tjänsterna (Apple, Google, Mozilla) får om något går fel, så använd en som du läser:

   ```bash
   bash scripts/gen-vapid.sh mailto:du@example.com >> .env
   ```

   Det lägger fyra rader sist i `.env`: `PUSH_ENABLED=true`, `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY` och `PUSH_SUBJECT`. Skriptet skriver bara till terminalen, aldrig till någon fil, och rör inget annat i `.env`.
   Kontrollera att `.env` fortfarande har rättigheter 600 (`chmod 600 .env`). **Den privata nyckeln är en hemlighet:** den får inte checkas in, loggas eller skickas runt. Lägg även en kopia i lösenordshanteraren.
2. **Starta om API:t:** `docker compose up -d`. Hälsokontroll: `docker compose logs api | grep -i "Påminnelseutskicket"` ska visa *"Påminnelseutskicket är igång (en kontroll i minuten)"*.
   - `PUSH_ENABLED=true` utan nycklar, med ett nyckelpar som inte hör ihop, eller med ett `PUSH_SUBJECT` som inte är `mailto:`/https gör att API:t **inte startar**, med ett fel som säger vad som saknas (`docker compose logs api`). Det är avsiktligt: hellre ett tydligt fel nu än påminnelser som tyst aldrig skickas.
   - Slå av igen: `PUSH_ENABLED=false` (eller ta bort raden) och `docker compose up -d`. Appen döljer då valet för alla och inget skickas; prenumerationerna ligger kvar.
3. **Användarna slår på det själva** i Inställningar, Övning, *Daglig påminnelse* (valet syns bara när servern har push på). På iPhone/iPad krävs iOS 16.4 eller senare **och att Hueco ligger på hemskärmen** (Dela, Lägg till på hemskärmen, öppna därifrån); i en vanlig Safari-flik visar appen i stället en förklaring.
4. **Nätverk och klocka:** servern måste kunna nå push-tjänsterna över utgående https (443): `*.push.apple.com`, `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`. `ufw` släpper utgående trafik som standard. Servern ska ha rätt klocka (NTP), eftersom VAPID-biljetten har en tidsgräns.
5. **Byta nycklar** (till exempel om den privata läckt): kör skriptet igen och ersätt raderna. Alla befintliga prenumerationer hör till den gamla publika nyckeln och slutar fungera (push-tjänsten avvisar dem och de städas bort efter fem misslyckade dagar); appen byter prenumeration automatiskt nästa gång den startas, men bara för användare som öppnar appen.
6. **Vad som lagras:** enhetens push-adress och nycklar (tabellen `PushSubscriptions`) samt valet (`ReminderPreferences`). Adresserna är hemligheter i praktiken och loggas aldrig. Allt raderas när kontot raderas.
7. **Provat och inte:** kryptering mot RFC 8291:s testvektor, VAPID, schemaläggning, 410/429/5xx och en falsk push-tjänst är provat i `dotnet test`. **Inte provat:** leverans via Apples, Googles eller Mozillas riktiga push-tjänster och visning på en riktig iPhone (hemskärmsapp, iOS 16.4+). Prova själv första gången: slå på påminnelsen på din telefon, sätt tiden till om två minuter, lås skärmen och vänta; tryck på notisen ska öppna Hueco på startsidan.

### 3.2 Frivilliga donationer ("bjud på en kaffe")

Av som standard. Sätter du en adress visar appen en lugn länk till din betalsida på tre ställen: ett kort på Om-sidan, en rad i Inställningar (Övrigt, Om) och en diskret, avfärdbar rad på Hem för den som haft kontot i minst 14 dagar och övat minst 10 dagar. Ingen betalning sker i Hueco: länken är en vanlig `<a target="_blank" rel="noopener noreferrer">`, ingenting bäddas in och ingen tredjepartskod laddas (CSP är oförändrad).

* **Slå på:** sätt `SUPPORT_URL=https://ko-fi.com/dittnamn` i `.env` (valfritt `SUPPORT_LABEL=Bjud på en kaffe`, högst 40 tecken, standard "Stötta Hueco") och `docker compose up -d`. Klienten läser adressen ur `GET /about` (`supportUrl`), så klienten behöver inte byggas om.
* **Slå av:** töm raden (eller ta bort den) och `docker compose up -d`. Ingenting visas då, och inget annat ändras.
* **Exempel:** `https://ko-fi.com/dittnamn`, `https://www.buymeacoffee.com/dittnamn`, eller en egen sida som visar ditt Swish-nummer eller en QR-kod (`https://example.se/stotta`).
* **Krav:** bara `https://`, högst 300 tecken, inga blanksteg, inga inloggningsuppgifter i adressen och ett värdnamn med punkt. Annars **startar API:t inte**, med ett fel som nämner `Support__Url` (`docker compose logs api`), enligt samma mönster som hemligheterna.
* **Bara webben:** länkar till externa betalsidor gäller webbversionen. Apple kräver i regel köp i appen för native-appar (App Store-riktlinjerna 3.1 och 3.2), så donationslänken ska **inte** följa med in i en framtida App Store-version utan ett eget, medvetet beslut (stäng av den i det bygget eller låt klienten dölja den i Capacitor).
* **Integritet:** Hueco skickar ingenting till betalsidan och spårar inte klick. När någon trycker på länken lämnar de appen och betalsidans egna villkor gäller.

## 4. Innehåll

**Innehåll laddas automatiskt vid första uppstart; manuell import behövs bara för nya innehållsversioner.** Docker-bilden innehåller innehållspaketet (`content/hueco-content-v1.tar.gz`, 10 MB). När
API:t startar mot en databas som saknar innehåll (ingen ordbok, färre än 1 000 frekvensluckor eller inga grammatikspår) packar det upp paketet och läser in det i **bakgrunden**: `/healthz`
svarar direkt (deployens hälsokontroll påverkas inte), och innehållet är på plats efter ca 20 sekunder. Appen visar "Innehållet laddas in" under tiden. Du behöver inte göra något; följ förloppet med
`docker compose logs -f hueco` (eller `api`): raderna börjar med `Innehåll saknas`, och slutar med `Innehållet är klart efter … s`. Detaljer, inställningar och licensfrågor: `docs/CONTENT.md`; att tvinga omimport eller stänga av: `docs/DRIFT.md`, avsnitt 2.

Det som följer (importern från en utvecklardator via SSH-tunnel) behövs bara om du vill läsa in en **nyare innehållsversion än den som ligger i bilden**, köra om enskilda steg eller bygga eget innehåll.
Importern körs då **från en utvecklardator** (den behöver .NET 10 SDK, och för riktig data nätverk, spaCy m.m. enligt `README.md`) och
skriver direkt till databasen på servern. Eftersom Postgres inte är publicerad använder du en **SSH-tunnel** och en tillfällig tilläggsfil som öppnar databasen på serverns *egen* loopback (127.0.0.1, inte internet).

**Steg 1: på servern:** öppna databasen för tunneln.

```bash
cd ~/hueco
docker compose -f docker-compose.prod.yml -f deploy/docker-compose.import.yml up -d db     # återskapar db-containern (datan ligger kvar i volymen)
```

**Steg 2: på din dator:** öppna tunneln i en terminal som får stå öppen (lokal port 15432 så att den inte krockar med en lokal Postgres):

```bash
ssh -N -L 15432:127.0.0.1:5432 hueco@hueco.example.com
```

**Steg 3: på din dator, i en annan terminal:** kör importen. Lösenordet är `POSTGRES_PASSWORD` ur serverns `.env` (`grep POSTGRES_PASSWORD ~/hueco/.env` där). Lägg det i en miljövariabel i stället för i kommandoraden, så hamnar det inte i skalhistoriken som synligt argument:

```bash
read -rs -p "POSTGRES_PASSWORD: " PGPW; echo
export ConnectionStrings__Cloze="Host=localhost;Port=15432;Database=cloze;Username=cloze;Password=$PGPW"

# Demo-innehåll (74 meningar, inget nätverk behövs): kort och snabbt, för att se att allt fungerar
dotnet run --project src/Cloze.Importer -c Release -- load --work seed/demo

# Riktigt innehåll: se README ("Importera"). Efter att stegen fetch/pair/lemmatize/rank/cloze/filter körts:
dotnet run --project src/Cloze.Importer -c Release -- load --work ./work
```

(`--connection "<strängen>"` fungerar också i stället för miljövariabeln.) Importen **migrerar databasen** om schemat är äldre, så kör den från samma version av koden som ligger på servern (`git pull` på båda).
Köra om importen är säkert: din FSRS-historik följer med (se `README.md`).

`load` drar också tillbaka luckor som inte längre ingår i urvalet eller bryter mot blocklistan (`RetiredAt`, ADR 0021): de raderas inte och historiken följer med, men de serveras inte som nya. En körning som skulle dra tillbaka mer än 30 % av luckorna stoppas
(`--force-retire` om siffran är rätt). Mot en befintlig databas utan ny import: `retire --blocklist --dry-run`, sedan utan `--dry-run`, och `ANALYZE "Clozes";` efteråt. Se `docs/DRIFT.md`, avsnitt 2b.

**Steg 4: stäng tunneln** (Ctrl-C) **och stäng databasen igen på servern:**

```bash
docker compose up -d db              # utan tilläggsfilen: portbindningen försvinner (COMPOSE_FILE ur .env)
docker compose ps                    # db ska inte längre visa någon port
```

Går något fel med anslutningen efteråt: `docker compose restart api`.

**Ljud** (valfritt, `audio`-steget i importen): kopiera mappen till servern och gör den läsbar för alla (containern kör som en annan användare, uid 1654):

```bash
rsync -a ./work/audio/ hueco@hueco.example.com:hueco/work/audio/
ssh hueco@hueco.example.com 'chmod -R a+rX ~/hueco/work/audio'
```

Utan ljudfiler fungerar Lyssna ändå med enhetens talsyntes.

*Alternativ utan tunnel (inte provat):* kopiera `work/` till servern och kör importens `load` i en engångscontainer på compose-nätet, till exempel
`docker run --rm --network hueco_backend -v "$PWD/work:/work" -v "$PWD/src:/src" mcr.microsoft.com/dotnet/sdk:10.0 dotnet run --project /src/Cloze.Importer -c Release -- load --work /work --connection "Host=db;Database=cloze;Username=cloze;Password=…"`.
Det bygger importern på servern (SDK-bilden är stor och bygget behöver ~1 GB minne), så tunneln är enklare.

## 5. Uppdatera, rulla tillbaka, drift

```bash
cd ~/hueco
./scripts/backup-db.sh                                  # en extra kopia först (docker-läge, ligger i ./backups)
docker tag hueco-api:local hueco-api:prev               # behåll föregående bild för snabb återgång
git pull
docker compose up -d --build                            # bygger om och byter ut det som ändrats; migrationer körs vid API:ts start
docker compose ps && ./scripts/smoke.sh https://hueco.example.com
```

**Rulla tillbaka**, om den nya versionen inte startar eller beter sig fel:

```bash
git checkout <föregående-commit-eller-tagg>
docker tag hueco-api:prev hueco-api:local
docker compose up -d --no-build api                     # startar den gamla bilden
```

Hann den nya versionen **migrera databasen**, kan den gamla koden inte alltid läsa den (`Down`-migrationer är bara bästa möjliga). Då: stoppa API:t och återställ kopian du tog före uppdateringen
(avsnitt 7: `docker compose stop api`, `./scripts/restore-db.sh --into backups/<fil> --yes`, starta den gamla versionen).

Vardag:

| Vill du | Kommando |
|---|---|
| Se status och hälsa | `docker compose ps` (kolumnen *STATUS* ska säga *healthy*) |
| Läsa loggar | `docker compose logs --tail 100 api` (`caddy`, `db`, `backup`; `-f` följer). Loggarna roteras (3 × 10 MB per tjänst) |
| Se minne och CPU | `docker stats --no-stream` |
| Starta om en tjänst | `docker compose restart api` |
| Ändra `.env` | redigera, sedan `docker compose up -d` |
| Stänga ner (datan ligger kvar) | `docker compose down` (**inte** `down -v`: `-v` raderar databasen och certifikaten) |
| Rensa gamla bilder | `docker image prune -f` |

Alla tjänster har `restart: unless-stopped` och startar alltså om efter en omstart av servern, och `depends_on` med `service_healthy` ser till att Caddy väntar på API:t och API:t på databasen.
Certifikat förnyas automatiskt av Caddy. **Volymen `caddy_data` innehåller certifikat och ACME-konto**: den följer med `docker compose down`, men inte med `down -v`.

## 6. NAS hemma (QNAP m.fl.): kort, med varningar

Det går, men det är mer som kan gå fel än på en VPS. Läs varningarna först.

**Varningar**

* **Operatörens nät måste släppa in trafik.** Har du CGNAT (delad IPv4-adress, vanligt på mobilt bredband och vissa fiberoperatörer) går det inte alls utan en tunneltjänst. Vissa operatörer blockerar port 80 eller 443.
* **Du öppnar ditt hemnät mot internet.** Använd en NAS som uppdateras, släpp bara igenom port 80 och 443 **till NAS:en**, stäng UPnP på routern, och lägg aldrig NAS:ens egen webbadmin eller SSH bakom samma portvidarebefordran.
* **Kontrollen utifrån:** från mobilen på *mobildata*, inte hemma-wifi: många routrar saknar NAT-loopback, så din egen domän svarar inte inifrån hemnätet.
* **Backuper på samma NAS räcker inte** (avsnitt 7). Disken är samma enda punkt.
* NAS:ar har ofta lite RAM och långsamma diskar; bygget av API-bilden (`docker compose up -d --build`) kan ta lång tid eller ta slut på minne. Bygg i så fall bilden på en annan dator
  (`docker build -t hueco-api:local .`, sedan `docker save | ssh nas docker load`) och kör `docker compose up -d --no-build`.

**Steg**

1. **Container Station** (QTS) eller QuTS hero: installera, aktivera SSH på NAS:en (Kontrollpanel → Nätverk och filtjänster → Telnet/SSH) och logga in. Docker Compose v2 (`docker compose`) måste finnas; äldre Container Station har bara `docker-compose` v1 och kan inte köra `docker-compose.prod.yml` (kontrollera `docker compose version`).
2. **Dynamisk DNS:** skapa ett namn hos en tjänst som DuckDNS eller No-IP, eller använd QNAP:s myQNAPcloud. Låt NAS:en eller routern uppdatera adressen när din IP byter. Använd det namnet som `HUECO_DOMAIN`.
3. **Portvidarebefordran i routern:** utifrån TCP **80 → NAS** och TCP **443 → NAS** (och UDP 443 om du vill ha HTTP/3).
4. **Portkrock på NAS:en:** QNAP:s egen webbadmin använder ofta 80/443/8080. Låt då Caddy lyssna på andra portar på NAS:en och peka routern dit:
   sätt `HUECO_HTTP_PORT=8081` och `HUECO_HTTPS_PORT=8444` i `.env`, och routern: utifrån 80 → NAS:ens 8081, utifrån 443 → NAS:ens 8444. Certifikatet hämtas ändå via port 80/443 utifrån, eftersom routern översätter portarna.
5. Följ sedan **avsnitt 1.5–1.7** (kloning, `.env`, start). Skapa mapparna som din NAS-användare: `HOST_UID`/`HOST_GID` ska vara din användares id (`id`), och `./backups` och `./work` måste ligga på en volym med skrivrättigheter (t.ex. under `/share/…`). Klona alltså till en delad mapp, inte till systemdisken.
6. Brandväggen: ufw finns inte på QNAP, använd NAS:ens egen *Säkerhetsrådgivare/Nätverksåtkomstskydd* och släpp bara det du behöver.

QNAP- och Container Station-stegen är **inte provade**; menynamn och versioner skiljer sig. Compose-filen är densamma som för VPS.

## 7. Säkerhetskopior

**Vad som sker automatiskt:** tjänsten `backup` tar en kopia (`pg_dump`, komprimerat format) en minut efter start och sedan **varje natt kl. 03:15 UTC** (`BACKUP_AT`),
och sparar de **14 senaste** (`BACKUP_KEEP`) i `./backups/hueco-<tid>.dump` (rättigheter 600, ägd av `HOST_UID`). Varje kopia kontrolleras innan den sparas: en tom eller trasig kopia ersätter aldrig en bra.
Healthcheck: `docker compose ps` visar `backup` som *unhealthy* om ingen kopia är yngre än 26 timmar. Följ den med `docker compose logs backup`.

**Det räcker inte.** Kopiorna ligger **på samma disk** som databasen: dör disken, servern eller leverantörskontot är båda borta. Lägg därför en kopia **på ett annat ställe** (bygger ingen automatik här: det är ditt val av mål):

```bash
# Alternativ 1: kopiera till din egen dator ibland (kör på DIN dator)
rsync -av hueco@hueco.example.com:hueco/backups/ ~/hueco-backups/

# Alternativ 2: rclone till molnlagring (S3, Backblaze B2, Google Drive m.fl.). Kopiorna innehåller personuppgifter: använd `rclone crypt` (krypterat mål)
rclone copy ~/hueco/backups remote:hueco-backups --max-age 48h     # lägg i cron på servern, t.ex. 03:45 varje natt
```

Kopiera också **`.env`** (utan den kan du inte starta om med samma nycklar), `work/audio` om du har ljud, och gärna volymen `caddy_data` (annars hämtas nytt certifikat, vilket går bra men har gränser hos Let's Encrypt).

**Prova att kopian går att återställa** (rör inte din riktiga databas; återställer till en tillfällig databas, jämför antal rader med nuvarande och raderar den):

```bash
./scripts/restore-db.sh --verify backups/hueco-20261130T031500Z.dump
```

Gör det efter att du satt upp allt, och sedan då och då. En kopia du aldrig provat är ingen kopia.

**Återställa på riktigt** (ersätter innehållet i databasen med kopian: allt som lagts till sedan dess försvinner):

```bash
docker compose stop api                                           # inget får skriva medan databasen byts
./scripts/restore-db.sh --into backups/hueco-20261130T031500Z.dump --yes
docker compose start api
```

Allt görs i en enda transaktion: går något fel är databasen oförändrad. Skriptet körs mot db-containern via `docker compose exec`, så inget behöver installeras på värden.

**Ny server från noll:** klona repot, lägg tillbaka `.env` och `backups/`, `docker compose up -d db`, återställ som ovan (`--into … --yes`), `docker compose up -d --build`, peka om DNS-posten och kör `smoke.sh`.

Skriptläge utan docker (t.ex. mot en Postgres du själv kör): `DATABASE_URL="postgres://cloze:lösen@host:5432/cloze" ./scripts/backup-db.sh` och motsvarande för `restore-db.sh`.

## 8. Felsökning

| Symptom | Orsak och åtgärd |
|---|---|
| Inget certifikat, `docker compose logs caddy` visar ACME-fel | DNS-posten pekar inte hit (`dig +short <domän>`), port 80 är stängd (ufw, leverantörens brandvägg, router) eller en AAAA-post pekar på en adress som inte svarar. Rätta, sedan `docker compose restart caddy`. |
| `docker compose up` säger `required variable … is missing` | En tom hemlighet eller `HUECO_DOMAIN`/`EMAIL_PROVIDER` saknas i `.env`. Det är avsiktligt. |
| `api` blir aldrig *healthy*, `docker compose logs api` | Startkontrollerna i API:t vägrar: signeringsnyckeln är kort/platshållare, databaslösenordet är en platshållare, `EMAIL_PROVIDER` är inte `smtp` (eller `log` utan `EMAIL_ALLOW_LOG_IN_PRODUCTION=true`). Texten säger vilket. Databasanslutning nekas: lösenordet i `.env` ändrades efter att databasen skapades (se tabellen i 1.5). |
| 502 från Caddy | API:t är nere eller startar fortfarande: `docker compose ps`, `docker compose logs api`. |
| `smoke.sh` klagar på HSTS | Trafiken går inte via Caddy, eller `Security__TrustForwardedHeaders` är inte `true` för API:t (docker-compose.prod.yml sätter den). |
| Alla får 429 vid inloggning | API:t ser alla som samma IP: den riktiga klientadressen når inte Caddy (till exempel en annan proxy eller en NAS-brandvägg som översätter källadressen framför Caddy). Titta i `docker compose logs api`. |
| API:t startar inte och nämner `Push__VapidPublicKey` / `Push__Subject` | `PUSH_ENABLED=true` men nycklarna saknas eller är fel (avsnitt 3.1). Skapa dem med `bash scripts/gen-vapid.sh mailto:du@example.com` eller sätt `PUSH_ENABLED=false`. |
| Inget mejl kommer | SMTP-uppgifterna (avsnitt 3). Fel vid sändning loggas av API:t men visas aldrig för användaren. |
| Appen är tom | Inget innehåll importerat (avsnitt 4). |
| "Lägg till på hemskärmen" saknas på mobilen | Sidan nås inte över giltig https, eller du öppnade den i en inbyggd webbläsare i en annan app. Öppna i Safari/Chrome. |
| Ljud saknas fast filerna finns | `chmod -R a+rX work/audio` (containern är inte root). |

## 9. Vad som är provat och inte

Skrivet och provat av en utvecklare **utan Docker-daemon, utan internet-uppkoppling från en riktig server och utan ett riktigt certifikat.** Allt nedan under "Provat" har körts på riktigt i den miljön; allt under "INTE provat" måste du verifiera själv första gången (börja med `docker compose up -d --build` och `docker compose ps`).

**Provat**

* `docker-compose.yml` och `docker-compose.prod.yml` är giltig YAML, och `docker compose config` accepterar dem med ifylld `.env` (och avvisar dem med tomma hemligheter). Provet hittade ett **fel i den gamla `docker-compose.yml`** (ett kolon i felmeddelandet för `EMAIL_PROVIDER` gjorde filen ogiltig YAML, så `docker compose up` hade aldrig startat); det är rättat.
* Renderad konfiguration: inga `ports` på `db`, `api`, `backup`; bara `caddy` publicerar 80/443; `db` ligger inte på Caddys nät; resursgränser, `restart: unless-stopped`, loggrotation och healthchecks finns på alla tjänster; tilläggsfilen för import ger bara en loopbackbindning på `db`.
* `deploy/Caddyfile` validerar med `caddy validate` (Caddy **2.6.2** ur Ubuntu, äldre än `caddy:2` i bilden; direktiven som används är oförändrade sedan 2.0) och **körs**: Caddy med intern CA framför ett API i `ASPNETCORE_ENVIRONMENT=Production` ger HTTPS med giltigt (lokalt betrott) certifikat, 308-omdirigering http→https, HSTS, CSP och övriga rubriker, ingen `Server`-rubrik, `/healthz`, och att startsidan serveras.
* **Proxyförtroendet:** mot en eko-server visade Caddy att ett förfalskat `X-Forwarded-For: 6.6.6.6, 7.7.7.7` och `X-Forwarded-Proto: http` från klienten skrivs över med klientens riktiga adress och `https` (och att en uppströms `Server`-rubrik tas bort). API:t läser sista värdet och skickar HSTS först när `TrustForwardedHeaders=true`; med `false` saknades HSTS (`smoke.sh` flaggade det).
  HSTS skickas inte för `localhost` (ASP.NET undantar det), så provet gjordes med ett annat namn.
* `scripts/smoke.sh`: alla kontroller gröna mot API:t i Production-läge över HTTP (`--insecure-local`), och mot det via lokal Caddy över HTTPS; rött när HSTS saknades och när inget svarade; vägrar `http://` utan flaggan.
* **Säkerhetskopior och återställning mot riktig Postgres 16** (databas med 3 användare, 20 kort, 20 repetitionsloggar, 74 luckor och meningar): dump, rotation (KEEP), avbrutet pg_dump lämnar ingen halvfärdig fil, `--verify` (antal rader lika, tillfällig databas raderas), korrupt fil avvisas, `--into` kräver `--yes`, återställning till en ny databas och över en ändrad databas ger identiskt innehåll (md5 över alla rader i Users, Cards, ReviewLogs). Nattloopen (`deploy/backup-loop.sh`) tar en kopia, räknar ut nästa tid och tar nästa kopia på schemat.
  Docker-läget (`docker compose exec`) provades mot en **låtsas-`docker`** som skickar kommandona till den lokala databasen: det provar skriptens logik, **inte Docker**.
* API:t som uid 1654 (som `app` i bilden) med rot-ägd, skrivskyddad programmapp, PWA-mapp och en världsläsbar ljudmapp: startar, svarar på `/healthz`, serverar startsidan och en ljudfil.
* Healthcheck-kommandona för `api` (bash `/dev/tcp`) och `backup` (`find -mmin`) fungerar lokalt (grönt mot hälsosam API, rött mot 401, mot ingen lyssnare och mot tom katalog).
* `shellcheck` på alla skript. `dotnet publish` av API:t.
* Importern (`load`) med `Port=`-anslutningssträng och ett slumpat databaslösenord.

**INTE provat (kräver Docker eller en riktig server)**

* `docker build` av bilden och `docker compose up`: att något av det faktiskt startar som containrar, att healthchecks blir *healthy* i bilderna (bash i `aspnet`-bilden, `wget` i `caddy`-bilden, `find` i `postgres`-bilden förutsätts), `cap_drop: ALL` och `no-new-privileges` för API-containern, att `./work/audio`- och `./backups`-bindningarna får rätt rättigheter.
* **Ett riktigt Let's Encrypt-certifikat** och att port 80/443 når Caddy från internet. Lokalt användes Caddys egen CA.
* Att API:t är nåbart bara via Caddy i det riktiga nätverket (följer av konfigurationen, men är inte provat med Docker).
* Mejl mot en riktig SMTP-server. Tjänsten `backup` som container (skripten är provade, inte containern). `docker compose exec`-vägen mot en riktig db-container.
* Tunnel-importen med riktig `ssh -L` (importern och anslutningssträngen är provade, tunneln inte). Rollback med `docker tag`. NAS/QNAP över huvud taget. Appen på riktig iPhone/Android, och CSP i riktig webbläsare med din domän.
* Off-site-kopiering (rclone/rsync): bara beskriven.
