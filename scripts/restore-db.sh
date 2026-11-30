#!/usr/bin/env bash
# Återställ en säkerhetskopia (gjord med scripts/backup-db.sh eller tjänsten "backup").
#
#   ./scripts/restore-db.sh --verify backups/hueco-….dump
#       Provar kopian: återställer till en TILLFÄLLIG databas, jämför antal rader med nuvarande databas och raderar den.
#       Rör inte din riktiga databas.
#   ./scripts/restore-db.sh --into backups/hueco-….dump --yes
#       Ersätter innehållet i databasen. DESTRUKTIVT: ange --yes sist för att bekräfta. Allt eller inget (en transaktion).
#       Stoppa API:t först (docker compose stop api), så att inget skriver medan databasen byts.
#
# Två lägen (MODE):
#   docker  (standard när DATABASE_URL saknas och docker finns): kör psql/pg_restore inne i db-containern via docker compose.
#           Behöver inget installerat på värden och inget publicerat databasportnummer. Det här är läget på servern.
#   direct  (standard när DATABASE_URL är satt): DATABASE_URL="postgres://användare:lösen@värd:5432/databas" ./scripts/restore-db.sh …
#           Kräver psql, pg_restore och python3 på den här datorn. För --verify behövs rätt att skapa databaser
#           (ADMIN_URL, standard DATABASE_URL med databasen "postgres"). Lösenord med tecken som / + @ måste URL-kodas.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODE_ARG="${1:-}"; FILE="${2:-}"; YES="${3:-}"
usage() { sed -n '2,19p' "$0"; exit 2; }
[ -f "${FILE:-}" ] || usage
[ "$MODE_ARG" = "--verify" ] || [ "$MODE_ARG" = "--into" ] || usage

MODE="${MODE:-$([ -z "${DATABASE_URL:-}" ] && command -v docker >/dev/null 2>&1 && echo docker || echo direct)}"
[ "$MODE" = "docker" ] || : "${DATABASE_URL:?sätt DATABASE_URL, eller kör i docker-läge (MODE=docker) mot docker compose}"

# Byt databasnamn i en postgres://-URL, och läs ut databasnamnet.
withdb() { python3 - "$1" "$2" <<'PY'
import sys, urllib.parse as u
p = u.urlsplit(sys.argv[1]); print(u.urlunsplit((p.scheme, p.netloc, '/' + sys.argv[2], p.query, p.fragment)))
PY
}
dbname_of() { python3 -c 'import sys, urllib.parse as u; print(u.urlsplit(sys.argv[1]).path.lstrip("/"))' "$1"; }

# pg <verktyg> <databas> [argument...]: kör psql eller pg_restore mot en viss databas. Stdin går vidare (för pg_restore).
pg() {
  local tool="$1" db="$2"; shift 2
  if [ "$MODE" = "docker" ]; then
    (cd "$ROOT" && docker compose exec -T db "$tool" -U cloze --dbname "$db" "$@")
  elif [ "$db" = postgres ] && [ -n "${ADMIN_URL:-}" ]; then
    "$tool" --dbname "$ADMIN_URL" "$@"
  else
    "$tool" --dbname "$(withdb "$DATABASE_URL" "$db")" "$@"
  fi
}

if [ "$MODE" = "docker" ]; then CUR=cloze; else CUR="$(dbname_of "$DATABASE_URL")"; fi
TABLES=(Users Cards ReviewLogs Clozes Sentences)

count() { pg psql "$1" -Atc "SELECT count(*) FROM \"$2\"" < /dev/null; }
print_counts() {   # print_counts <databas> [jämför-databas]
  for t in "${TABLES[@]}"; do
    if [ -n "${2:-}" ]; then
      printf '  %-12s %10s %10s\n' "$t" "$(count "$1" "$t")" "$(count "$2" "$t")"
    else
      printf '  %-12s %10s\n' "$t" "$(count "$1" "$t")"
    fi
  done
}

if [ "$MODE_ARG" = "--verify" ]; then
  TMP="hueco_verify_$(date +%s)"
  trap 'pg psql postgres -qc "DROP DATABASE IF EXISTS \"$TMP\" WITH (FORCE)" </dev/null >/dev/null 2>&1 || true' EXIT
  pg psql postgres -qc "CREATE DATABASE \"$TMP\"" < /dev/null
  pg pg_restore "$TMP" --no-owner < "$FILE"
  echo "Återställd till tillfällig databas $TMP. Antal rader:"
  printf '  %-12s %10s %10s\n' "" "kopian" "nuvarande"
  print_counts "$TMP" "$CUR"
  echo "(Skillnad är normalt om appen använts sedan kopian togs. Felsök om en tabell saknas eller är tom fast den nuvarande inte är det.)"
  echo "OK: kopian går att återställa."
else
  [ "$YES" = "--yes" ] || { echo "Detta ERSÄTTER databasen '$CUR'. Kör igen med --yes sist för att bekräfta." >&2; exit 1; }
  pg pg_restore "$CUR" --clean --if-exists --no-owner --single-transaction --exit-on-error < "$FILE"
  echo "Återställt till '$CUR'. Antal rader:"
  print_counts "$CUR"
  echo "Starta API:t igen: docker compose start api"
fi
