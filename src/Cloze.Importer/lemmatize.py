#!/usr/bin/env python3
"""Steg 3 i importen: lemma och ordklass med spaCy (es_core_news_md). Körs bara vid import.

  lemmatize.py sentences <pairs.jsonl> <tokens.jsonl>
      En rad per mening: {"id": 1, "tokens": [{"text", "lemma", "pos", "morph", "start", "end", "isAlpha", "ent"}]}
  lemmatize.py words <frequency.txt> <form_lemmas.json> [--top N]
      Frekvenslistan ("ord antal" per rad) -> {"form": "lemma"}; används för att räkna frekvens per lemma.
"""
import json
import sys

MODEL = "es_core_news_md"


def lemma_of(token):
    """spaCy lemmatiserar klitiska former som "levantarme" till "levantar yo". Vi vill ha själva verbet."""
    lemma = token.lemma_.lower().strip()
    return lemma.split()[0] if lemma else token.text.lower()


def load_nlp(disable):
    try:
        import spacy
    except ImportError:
        sys.exit("spaCy saknas: pip install spacy && python -m spacy download " + MODEL)
    try:
        return spacy.load(MODEL, disable=disable)
    except OSError:
        sys.exit(f"Modellen {MODEL} saknas: python -m spacy download {MODEL}")


def sentences(src, dst):
    nlp = load_nlp(["parser"])
    rows = [json.loads(l) for l in open(src, encoding="utf-8") if l.strip()]
    with open(dst, "w", encoding="utf-8") as out:
        for row, doc in zip(rows, nlp.pipe((r["text"] for r in rows), batch_size=256)):
            tokens = [
                {
                    "text": t.text,
                    "lemma": lemma_of(t),
                    "pos": t.pos_,
                    "morph": str(t.morph),
                    "start": t.idx,
                    "end": t.idx + len(t.text),
                    "isAlpha": t.is_alpha,
                    "ent": t.ent_type_,
                }
                for t in doc
            ]
            out.write(json.dumps({"id": row["id"], "tokens": tokens}, ensure_ascii=False) + "\n")


def words(src, dst, top):
    nlp = load_nlp(["parser", "ner"])
    forms = []
    for line in open(src, encoding="utf-8"):
        parts = line.split()
        if len(parts) >= 2 and parts[0].isalpha():
            forms.append(parts[0].lower())
        if len(forms) >= top:
            break
    mapping = {}
    for form, doc in zip(forms, nlp.pipe(forms, batch_size=1000)):
        if len(doc) == 1:
            mapping[form] = lemma_of(doc[0])
    with open(dst, "w", encoding="utf-8") as out:
        json.dump(mapping, out, ensure_ascii=False)


if __name__ == "__main__":
    argv = sys.argv[1:]
    if len(argv) >= 3 and argv[0] == "sentences":
        sentences(argv[1], argv[2])
    elif len(argv) >= 3 and argv[0] == "words":
        top = int(argv[argv.index("--top") + 1]) if "--top" in argv else 50000
        words(argv[1], argv[2], top)
    else:
        sys.exit(__doc__)
