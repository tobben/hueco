#!/usr/bin/env bash
# Säkerhetskopia av Hueco-databasen (pg_dump, komprimerat format) med rotation.
#
#   MODE=docker  ./scripts/backup-db.sh          # via docker compose (tjänsten "db"), standard om docker finns
#   MODE=direct  DATABASE_URL="postgres://cloze:lösen@localhost:5432/cloze" ./scripts/backup-db.sh
#
# BACKUP_DIR (standard ./backups) och KEEP (standard 14 senaste) går att ändra.
# Schemalägg med cron, till exempel varje natt:  15 3 * * *  cd /sökväg/hueco && ./scripts/backup-db.sh
# En säkerhetskopia som aldrig provats är ingen säkerhetskopia: kör scripts/restore-db.sh --verify då och då.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
KEEP="${KEEP:-14}"
MODE="${MODE:-$(command -v docker >/dev/null 2>&1 && [ -f "$ROOT/docker-compose.yml" ] && echo docker || echo direct)}"
mkdir -p "$BACKUP_DIR"
OUT="$BACKUP_DIR/hueco-$(date -u +%Y%m%dT%H%M%SZ).dump"

if [ "$MODE" = "docker" ]; then
  (cd "$ROOT" && docker compose exec -T db pg_dump -U cloze -Fc cloze) > "$OUT.part"
else
  : "${DATABASE_URL:?sätt DATABASE_URL (postgres://användare:lösen@värd:5432/databas)}"
  pg_dump --format=custom "$DATABASE_URL" > "$OUT.part"
fi

# En tom eller trasig fil får aldrig ersätta en bra kopia: kontrollera att arkivet går att läsa innan det byter namn.
if ! pg_restore --list "$OUT.part" > /dev/null 2>&1; then
  rm -f "$OUT.part"; echo "FEL: säkerhetskopian är tom eller korrupt, inget sparades." >&2; exit 1
fi
mv "$OUT.part" "$OUT"
chmod 600 "$OUT"   # innehåller personuppgifter
echo "Sparade $OUT ($(du -h "$OUT" | cut -f1))"

# Rotation: behåll de KEEP senaste.
ls -1t "$BACKUP_DIR"/hueco-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f --
