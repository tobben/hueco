"""Bevisar att Anki själv kan läsa en Hueco-exportfil: importerar den i en tom samling med Ankis eget importbibliotek
(pip-paketet `anki`, samma Rust-kod som skrivbordsprogrammet) och skriver ut resultatet som JSON.

Uppsättning (en gång):
    python3 -m venv /tmp/ankienv && /tmp/ankienv/bin/pip install anki
Användning:
    /tmp/ankienv/bin/python -I scripts/anki-import-check.py hueco-anki.txt [--twice]
--twice importerar filen en gång till i samma samling och rapporterar den andra importens utfall (GUID ska ge uppdateringar, inte dubbletter).
Backendtestet AnkiCompatibilityTests kör det här när HUECO_ANKI_PYTHON pekar på Python i venv:en.
"""
import json
import os
import sys
import tempfile

from anki.collection import Collection
from anki.import_export_pb2 import ImportCsvRequest


def import_once(col, path):
    meta = col.get_csv_metadata(path, None)
    log = col.import_csv(ImportCsvRequest(path=path, metadata=meta))
    return {
        "new": len(log.log.new), "updated": len(log.log.updated), "duplicate": len(log.log.duplicate),
        "conflicting": len(log.log.conflicting), "first_field_match": len(log.log.first_field_match),
    }


def main():
    path = sys.argv[1]
    col = Collection(os.path.join(tempfile.mkdtemp(), "c.anki2"))
    out = {"first": import_once(col, path)}
    if "--twice" in sys.argv:
        out["second"] = import_once(col, path)
    notes = []
    for nid in col.find_notes(""):
        n = col.get_note(nid)
        notes.append({
            "notetype": n.note_type()["name"], "guid": n.guid, "fields": dict(n.items()), "tags": n.tags,
            "decks": sorted({col.decks.name(c.did) for c in n.cards()}), "cards": len(n.cards()),
        })
    out.update(notes=notes, card_count=col.card_count(), note_count=col.note_count())
    print(json.dumps(out, ensure_ascii=False))


main()
