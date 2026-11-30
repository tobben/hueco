#!/usr/bin/env bash
# Kör hela importkedjan på den syntetiska fixturen (ingen Tatoeba-nedladdning).
# Kräver: dotnet, en Postgres (--connection), och Python med spaCy + es_core_news_md (PYTHON=sökväg).
# Frekvenslistan hämtas från GitHub om den saknas. Steget "filter" körs med --no-llm --no-heuristics och "audio" hoppas över.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${WORK:-$ROOT/work-fixture}"
PYTHON="${PYTHON:-python3}"
CONN="${ConnectionStrings__Cloze:-Host=localhost;Port=5433;Database=cloze;Username=cloze;Password=cloze}"
IMP=(dotnet run --project "$ROOT/src/Cloze.Importer" -c Release --no-launch-profile --)

mkdir -p "$WORK/raw"
cp "$ROOT/tests/fixtures/tatoeba/"* "$WORK/raw/"
[ -f "$WORK/raw/es_50k.txt" ] || curl -fsSL "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/es/es_50k.txt" -o "$WORK/raw/es_50k.txt"

"${IMP[@]}" pair --work "$WORK"
"${IMP[@]}" lemmatize --work "$WORK" --python "$PYTHON"
"${IMP[@]}" rank --work "$WORK"
"${IMP[@]}" cloze --work "$WORK"
"${IMP[@]}" filter --work "$WORK" --no-llm --no-heuristics
"${IMP[@]}" load --work "$WORK" --connection "$CONN"
