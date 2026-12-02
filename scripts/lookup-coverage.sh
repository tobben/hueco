#!/usr/bin/env bash
# Mäter hur stor andel av ordformerna i appens egna meningar som GET /lookup löser (ADR 0023), före och efter fallback-kedjan.
#
#   ./scripts/lookup-coverage.sh "<Postgres-anslutning>" [--out olosta.tsv] [--top 15] [--course 1]
#
# Anslutningen pekar på en databas där innehållet redan är inläst (importer load, eller servern med Content__AutoImport). Skriptet ändrar inget:
# det läser meningar, ordbok (WordGlosses) och kända former (KnownForms), delar meningarna i ord som klienten gör (versal bara mitt i meningen)
# och kör samma LookupResolver som API:t, direkt i minnet (så att gränsen på 60 uppslag per minut inte spelar roll).
# Skriver lösta andelar per regel och de olösta formerna grupperade efter orsak. Med --out skrivs de olösta formerna till en TSV (form, antal, orsak, förslag).
set -euo pipefail

CONN="${1:?ange Postgres-anslutningen som första argument}"
shift
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec dotnet run --project "$ROOT/src/Cloze.Importer" -c Release -- lookup-coverage --connection "$CONN" "$@"
