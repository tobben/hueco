#!/usr/bin/env bash
# Återställ en säkerhetskopia (gjord med scripts/backup-db.sh).
#
#   ./scripts/restore-db.sh --verify backups/hueco-….dump
#       Provar kopian: återställer till en TILLFÄLLIG databas, jämför antal rader och raderar den. Rör inte din riktiga databas.
#   DATABASE_URL="postgres://…/cloze" ./scripts/restore-db.sh --into backups/hueco-….dump
#       Ersätter innehållet i den databas URL:en pekar på. DESTRUKTIVT: ange --yes för att bekräfta.
#
# För --verify behövs en URL med rätt att skapa databaser (ADMIN_URL, standard DATABASE_URL med databasen "postgres").
set -euo pipefail
MODE="${1:-}"; FILE="${2:-}"; YES="${3:-}"
[ -f "${FILE:-}" ] || { sed -n '2,12p' "$0"; exit 2; }
: "${DATABASE_URL:?sätt DATABASE_URL}"

# Byt databasnamn i en postgres://-URL.
withdb() { python3 - "$1" "$2" <<'PY'
import sys, urllib.parse as u
p = u.urlsplit(sys.argv[1]); print(u.urlunsplit((p.scheme, p.netloc, '/' + sys.argv[2], p.query, p.fragment)))
PY
}

if [ "$MODE" = "--verify" ]; then
  ADMIN_URL="${ADMIN_URL:-$(withdb "$DATABASE_URL" postgres)}"
  TMP="hueco_verify_$(date +%s)"
  psql "$ADMIN_URL" -qc "CREATE DATABASE \"$TMP\""
  trap 'psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS \"$TMP\" WITH (FORCE)" >/dev/null 2>&1 || true' EXIT
  pg_restore --no-owner --dbname "$(withdb "$DATABASE_URL" "$TMP")" "$FILE"
  echo "Återställd till tillfällig databas $TMP. Antal rader:"
  for t in Users Cards ReviewLogs Clozes Sentences; do
    printf '  %-12s %s\n' "$t" "$(psql "$(withdb "$DATABASE_URL" "$TMP")" -Atc "SELECT count(*) FROM \"$t\"")"
  done
  echo "OK: kopian går att återställa."
elif [ "$MODE" = "--into" ]; then
  [ "$YES" = "--yes" ] || { echo "Detta ERSÄTTER databasen. Kör igen med --yes sist för att bekräfta." >&2; exit 1; }
  pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" "$FILE"
  echo "Återställt."
else
  sed -n '2,12p' "$0"; exit 2
fi
