#!/usr/bin/env bash
# Bygger ett innehållspaket (content/hueco-content-vN.tar.gz) ur importerns kedja och packar de filer som servern läser in vid uppstart
# (docs/CONTENT.md). Kör på en utvecklardator med nätverk, .NET 10 SDK, bzip2/tar och spaCy (README, "Importera"). EJ PROVKÖRT i sin helhet: stegen är
# desamma som i README ("Riktiga meningar när tatoeba.org inte går att nå"), men skriptet i sig har bara syntaxkontrollerats; kontrollera utskriften av
# varje steg och räkna om siffrorna i docs/CONTENT.md innan paketet committas.
#
#   scripts/build-content.sh [--version 2] [--work work-content] [--keep-llm]
#
#   --version N   paketets nummer (filnamn hueco-content-vN.tar.gz). Ändra sedan Content__Path/standardnamnet i ContentSeedOptions + Dockerfile.
#   --work DIR    arbetskatalog (standard work-content, ligger i .gitignore via work-*/)
#   --keep-llm    kör `filter` med LLM-betyg (kräver ANTHROPIC_API_KEY) i stället för `filter --no-llm`
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION=1
WORK="work-content"
FILTER=(--no-llm)
while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="$2"; shift 2 ;;
    --work) WORK="$2"; shift 2 ;;
    --keep-llm) FILTER=(); shift ;;
    *) echo "okänd flagga: $1" >&2; exit 2 ;;
  esac
done
[ "$VERSION" -ge 1 ] 2>/dev/null || { echo "--version måste vara ett heltal >= 1" >&2; exit 2; }
if [ ${#FILTER[@]} -eq 0 ] && [ -z "${ANTHROPIC_API_KEY:-}" ]; then echo "--keep-llm kräver ANTHROPIC_API_KEY" >&2; exit 2; fi

imp() { dotnet run --project "$ROOT/src/Cloze.Importer" -c Release -- "$@" --work "$WORK"; }
cd "$ROOT"
mkdir -p "$WORK"

echo "== 1/9 hämta Tatoeba-utdraget och frekvenslistan (doozan/spanish_data)"; imp fetch --source doozan
echo "== 2/9 para meningar (spanska författare med nivå >= 5, 3-20 ord, utan dubbletter)"; imp pair --source doozan
echo "== 3/9 lemmatisera (spaCy)"; imp lemmatize
echo "== 4/9 ranka lemman mot frekvenslistan"; imp rank
echo "== 5/9 välj luckor (innehållsreglerna, docs/CONTENT-QUALITY.md)"; imp cloze
echo "== 6/9 grammatikspår"; imp grammar
echo "== 7/9 kvalitetsfilter"; imp filter "${FILTER[@]}"
echo "== 8/9 ordbok för ordslagning (Wiktionary via doozan/spanish_data)"; imp fetch --source wiktionary; imp gloss
echo "== 9/9 kontrollera urvalet (audit scan) och packa"
imp audit scan | tail -30

OUT="$ROOT/content/hueco-content-v${VERSION}.tar.gz"
mkdir -p "$ROOT/content"
FILES=(pairs.jsonl quality.jsonl clozes.jsonl clozes.grammar.jsonl form_lemmas.json lemma_counts.json lemma_ranks.json glosses.jsonl)
for f in "${FILES[@]}"; do [ -s "$WORK/$f" ] || { echo "saknas eller tom: $WORK/$f" >&2; exit 1; }; done
# Samma innehåll ger samma arkiv (sorterade namn, fast ägare och tid); gzip -n tar bort namn och tid ur gzip-huvudet.
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime='2026-01-01 00:00:00 UTC' -C "$WORK" -cf - "${FILES[@]}" | gzip -n -9 > "$OUT"
ls -l "$OUT"
sha256sum "$OUT"
echo "Klart. Prova laddningen mot en tom Postgres (docs/CONTENT.md, 'Prova ett nytt paket') innan du committar paketet."
