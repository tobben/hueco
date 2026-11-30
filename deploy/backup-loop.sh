#!/usr/bin/env bash
# Körs av tjänsten "backup" i docker-compose.prod.yml: en säkerhetskopia strax efter start och sedan varje dygn vid BACKUP_AT (UTC, HH:MM).
# Själva kopieringen görs av scripts/backup-db.sh (pg_dump, kontroll att arkivet går att läsa, rotation av de KEEP senaste).
# Misslyckas en körning loggas felet och nästa försök görs nästa dygn. Tjänstens healthcheck blir "unhealthy" om ingen kopia är yngre än 26 timmar.
set -u
BACKUP_AT="${BACKUP_AT:-03:15}"
FIRST_DELAY="${FIRST_DELAY:-60}"
case "$BACKUP_AT" in [0-2][0-9]:[0-5][0-9]) ;; *) echo "FEL: BACKUP_AT måste vara HH:MM, fick '$BACKUP_AT'" >&2; exit 2;; esac

run() {
  echo "$(date -u +%FT%TZ) Säkerhetskopierar..."
  /bin/bash /scripts/backup-db.sh || echo "$(date -u +%FT%TZ) MISSLYCKADES" >&2
}

# Första kopian en minut efter start (db är redan friskt, men migrationerna kan hålla på): det ger ett friskt healthcheck direkt.
sleep "$FIRST_DELAY"
run
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "today $BACKUP_AT" +%s)
  [ "$next" -le "$now" ] && next=$(date -u -d "tomorrow $BACKUP_AT" +%s)
  echo "$(date -u +%FT%TZ) Nästa kopia $(date -u -d "@$next" +%FT%TZ)"
  sleep $((next - now))
  run
done
