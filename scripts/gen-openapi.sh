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
for _ in $(seq 1 40); do curl -sf "http://127.0.0.1:$PORT/healthz" -o /dev/null -m 1 && break || true; curl -sf "http://127.0.0.1:$PORT/openapi/v1.json" -o /dev/null -m 1 && break; sleep 0.5; done
curl -sf "http://127.0.0.1:$PORT/openapi/v1.json" | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin), indent=2, sort_keys=True, ensure_ascii=False))" > "$ROOT/docs/openapi.json"
echo "docs/openapi.json: $(grep -c '"/api/v1' "$ROOT/docs/openapi.json") vägar"
