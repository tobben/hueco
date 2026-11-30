#!/usr/bin/env python3
"""
Gör om doozan/spanish_data:s sentences.tsv (engelska–spanska par från Tatoeba, CC BY 2.0 FR) till importkedjans pairs.jsonl.
Används när Tatoebas egna nedladdningar inte går att nå. Resten av kedjan (lemmatize, rank, cloze, filter, load) är densamma.

  python3 -I scripts/pairs-from-doozan.py sentences.tsv <arbetskatalog>/pairs.jsonl [--min-level 5]

Filen har sex kolumner: engelska, spanska, attribution ("... #<engelskt id> (författare) & #<spanskt id> (författare)"),
engelsk författares nivå, spansk författares nivå (0 = okänd, 4–6 = Tatoebas självrapporterade nivåer), taggar.
Vi behåller bara meningar där den spanska författaren har minst nivå 5, och skriver Tatoeba-id och författare vidare
så att attributionen i appen blir korrekt.
"""
import json
import re
import sys

ATTRIBUTION = re.compile(r"#(\d+) \(([^)]*)\) & #(\d+) \(([^)]*)\)")


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 2
    src, dst = argv[1], argv[2]
    min_level = int(argv[argv.index("--min-level") + 1]) if "--min-level" in argv else 5
    seen_ids, seen_text = set(), set()
    kept = skipped = 0
    with open(src, encoding="utf-8") as f, open(dst, "w", encoding="utf-8") as out:
        for line in f:
            p = line.rstrip("\n").split("\t")
            if len(p) != 6:
                skipped += 1
                continue
            en, es, attribution, _en_level, es_level, _tags = p
            m = ATTRIBUTION.search(attribution)
            if not m or not en.strip() or not es.strip() or not es_level.isdigit() or int(es_level) < min_level:
                skipped += 1
                continue
            en_id, en_author, es_id, es_author = int(m[1]), m[2], int(m[3]), m[4]
            key = es.strip().casefold()
            if es_id in seen_ids or key in seen_text:
                skipped += 1
                continue
            seen_ids.add(es_id)
            seen_text.add(key)
            out.write(json.dumps({"id": es_id, "text": es.strip(), "translationId": en_id, "translation": en.strip(),
                                  "authorEs": es_author, "authorEn": en_author}, ensure_ascii=False) + "\n")
            kept += 1
    print(f"{kept} par skrivna, {skipped} hoppades över (nivå < {min_level}, dubbletter eller trasig rad)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
