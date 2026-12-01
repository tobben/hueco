#!/usr/bin/env bash
# Genererar docs/openapi.json ur den körande koden. Behöver ingen databas.
# CI kör detta och failar om filen inte stämmer (så att klientens typer aldrig glider isär från servern).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-5099}"
export ASPNETCORE_URLS="http://127.0.0.1:$PORT" ASPNETCORE_ENVIRONMENT=Development Database__MigrateOnStartup=false

dotnet build "$ROOT/src/Cloze.Api" -c Release -v q >/dev/null
dotnet "$ROOT/src/Cloze.Api/bin/Release/net10.0/Cloze.Api.dll" >/tmp/hueco-openapi.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
# Vänta tills API:t svarar (upp till två minuter: en belastad maskin eller CI-körare kan vara långsam), men ge upp direkt om processen dött.
READY=0
for _ in $(seq 1 240); do
  if curl -sf "http://127.0.0.1:$PORT/openapi/v1.json" -o /dev/null -m 2; then READY=1; break; fi
  if ! kill -0 "$PID" 2>/dev/null; then echo "gen-openapi: API-processen avslutades före start (port $PORT upptagen?). Se /tmp/hueco-openapi.log" >&2; tail -20 /tmp/hueco-openapi.log >&2 || true; exit 1; fi
  sleep 0.5
done
[ "$READY" = 1 ] || { echo "gen-openapi: API:t svarade inte på 2 minuter. Se /tmp/hueco-openapi.log" >&2; exit 1; }
# Skriv till en temporär fil och byt ut den först när allt lyckats, så att ett fel aldrig tömmer docs/openapi.json.
TMP="$(mktemp)"
curl -sf "http://127.0.0.1:$PORT/openapi/v1.json" | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin), indent=2, sort_keys=True, ensure_ascii=False))" > "$TMP"
[ -s "$TMP" ] || { echo "gen-openapi: tomt svar från API:t, lämnar docs/openapi.json orörd." >&2; rm -f "$TMP"; exit 1; }
mv "$TMP" "$ROOT/docs/openapi.json"
echo "docs/openapi.json: $(grep -c '"/api/v1' "$ROOT/docs/openapi.json") vägar"
