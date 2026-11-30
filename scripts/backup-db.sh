#!/usr/bin/env bash
# Säkerhetskopia av Hueco-databasen (pg_dump, komprimerat format) med rotation.
#
#   MODE=docker  ./scripts/backup-db.sh          # via docker compose (tjänsten "db"), standard om docker finns
#   MODE=direct  DATABASE_URL="postgres://cloze:lösen@localhost:5432/cloze" ./scripts/backup-db.sh
#   MODE=direct  PGHOST=db PGUSER=cloze PGPASSWORD=… PGDATABASE=cloze ./scripts/backup-db.sh   # libpq-variabler, inga URL-tecken att tänka på
#
# BACKUP_DIR (standard ./backups) och KEEP (antal kopior som sparas, standard 14) går att ändra.
# I produktion körs det här dagligen av tjänsten "backup" i docker-compose.prod.yml (deploy/backup-loop.sh), så du behöver inget cron-jobb.
# En säkerhetskopia som aldrig provats är ingen säkerhetskopia: kör scripts/restore-db.sh --verify då och då.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
KEEP="${KEEP:-14}"
case "$KEEP" in ''|*[!0-9]*|0) echo "FEL: KEEP måste vara ett heltal, minst 1 (fick '$KEEP')." >&2; exit 2;; esac
MODE="${MODE:-$(command -v docker >/dev/null 2>&1 && { [ -f "$ROOT/docker-compose.yml" ] || [ -f "$ROOT/docker-compose.prod.yml" ]; } && echo docker || echo direct)}"
mkdir -p "$BACKUP_DIR"
OUT="$BACKUP_DIR/hueco-$(date -u +%Y%m%dT%H%M%SZ).dump"
# En halvfärdig fil (avbrutet eller misslyckat pg_dump) ska aldrig bli kvar eller ersätta en bra kopia.
trap 'rm -f -- "$OUT.part"' EXIT

umask 077   # kopian innehåller personuppgifter: bara ägaren får läsa
if [ "$MODE" = "docker" ]; then
  # Använder COMPOSE_FILE ur .env (docker-compose.prod.yml på servern).
  (cd "$ROOT" && docker compose exec -T db pg_dump -U cloze -Fc cloze) > "$OUT.part"
elif [ -n "${DATABASE_URL:-}" ]; then
  pg_dump --format=custom "$DATABASE_URL" > "$OUT.part"
elif [ -n "${PGHOST:-}" ]; then
  pg_dump --format=custom > "$OUT.part"
else
  echo "FEL: sätt DATABASE_URL (postgres://användare:lösen@värd:5432/databas) eller PGHOST/PGUSER/PGPASSWORD/PGDATABASE." >&2; exit 2
fi

# En tom eller trasig fil får aldrig ersätta en bra kopia: kontrollera att arkivet går att läsa innan det byter namn.
# I docker-läge görs kontrollen i db-containern, så att värden inte behöver postgresql-client.
if [ "$MODE" = "docker" ]; then
  list_ok() { (cd "$ROOT" && docker compose exec -T db pg_restore --list) < "$OUT.part" > /dev/null 2>&1; }
else
  list_ok() { pg_restore --list "$OUT.part" > /dev/null 2>&1; }
fi
if ! list_ok; then
  echo "FEL: säkerhetskopian är tom eller korrupt, inget sparades." >&2; exit 1
fi
mv -- "$OUT.part" "$OUT"
chmod 600 "$OUT"
echo "Sparade $OUT ($(du -h "$OUT" | cut -f1))"

# Rotation: behåll de KEEP senaste.
# (SC2012: filnamnen är våra egna och innehåller bara bokstäver, siffror, bindestreck och punkt.)
# shellcheck disable=SC2012
ls -1t "$BACKUP_DIR"/hueco-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f --
