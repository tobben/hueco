#!/usr/bin/env bash
# Före/efter-mätning av innehållet (docs/CONTENT-QUALITY.md). Kör urvalet två gånger över samma korpus, en gång med de gamla reglerna (--legacy,
# byte för byte samma resultat som före E16) och en gång med innehållsreglerna, och skriver ut de automatiska kontrollerna (audit scan) för båda.
#
#   ./scripts/content-audit.sh <arbetskatalog>                      # katalogen med pairs.jsonl, tokens.jsonl, lemma_ranks.json (raw/es-en.data om den finns)
#   VERDICTS=docs/content-quality/verdicts-q3-2026.tsv ./scripts/content-audit.sh <arbetskatalog>   # skriver också felandel per kategori ur en bedömningsfil
#
# Ändrar inget i arbetskatalogen (allt skrivs till en temporär katalog som tas bort) och behöver inget nätverk. Importern byggs först.
set -euo pipefail

WORK="${1:?ange arbetskatalogen (pairs.jsonl, tokens.jsonl, lemma_ranks.json)}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

dotnet build "$ROOT/src/Cloze.Importer" -c Release -o "$TMP/bin" --nologo -v q >/dev/null
IMPORTER=(dotnet "$TMP/bin/Cloze.Importer.dll")

for variant in before after; do
  d="$TMP/$variant"
  mkdir -p "$d/raw"
  for f in pairs.jsonl tokens.jsonl lemma_ranks.json form_lemmas.json lemma_counts.json; do
    [ -e "$WORK/$f" ] && ln -s "$(cd "$WORK" && pwd)/$f" "$d/$f"
  done
  [ -e "$WORK/raw/es-en.data" ] && ln -s "$(cd "$WORK" && pwd)/raw/es-en.data" "$d/raw/es-en.data"
  flags=()
  [ "$variant" = before ] && flags=(--legacy)
  "${IMPORTER[@]}" cloze --work "$d" "${flags[@]}" >/dev/null
  "${IMPORTER[@]}" grammar --work "$d" "${flags[@]}" >/dev/null
  echo "=== $variant ($([ "$variant" = before ] && echo 'gamla regler, --legacy' || echo 'innehållsregler')) ==="
  "${IMPORTER[@]}" audit scan --work "$d"
  if [ -n "${VERDICTS:-}" ]; then
    "${IMPORTER[@]}" audit report --work "$d" --verdicts "$ROOT/$VERDICTS" 2>/dev/null || "${IMPORTER[@]}" audit report --work "$d" --verdicts "$VERDICTS"
  fi
done
