#!/usr/bin/env python3
"""Genererar referensvärden för FSRS-5 med det OFFICIELLA Python-paketet (open-spaced-repetition/py-fsrs), för att jämföra
C#-implementationen mot. Skriver tests/fixtures/fsrs-reference.json.

  python3 -m venv venv && venv/bin/pip install fsrs==5.1.1 && venv/bin/python tests/fixtures/make_fsrs_reference.py

Inställningar som gör att bara själva algoritmen jämförs: inga lärstegar (learning_steps/relearning_steps tomma), ingen fuzz,
standardvikterna och 90 % målretention. Gapen mellan repetitioner är antingen under ett dygn (kort tid) eller exakt hela dygn,
eftersom referensen räknar förflutna dagar som heltal (timedelta.days) medan appen räknar bråkdelar av dygn. Då är de ekvivalenta.
"""
import json, random, sys
from datetime import datetime, timedelta, timezone
import fsrs
from fsrs import Card, Rating, Scheduler

assert len(fsrs.DEFAULT_PARAMETERS) == 19, "förväntade FSRS-5 (19 vikter)"
random.seed(20261129)
scheduler = Scheduler(learning_steps=(), relearning_steps=(), enable_fuzzing=False)

SHORT_GAPS = [0, 1, 6, 23]                      # timmar (<24)
DAY_GAPS = [24 * d for d in (1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233)]
RATINGS = [1, 2, 3, 3, 3, 4]                    # lite fler Good

def sequence(length, mode):
    steps, t, card = [], datetime(2026, 1, 1, tzinfo=timezone.utc), Card()
    for i in range(length):
        if i == 0:
            gap = 0
        elif mode == 'short':
            gap = random.choice(SHORT_GAPS)
        elif mode == 'mixed':
            gap = random.choice(SHORT_GAPS + DAY_GAPS)
        else:                                   # 'ontime': repetera ungefär när kortet förfaller (hela dygn)
            gap = max(24, (card.due - t).days * 24) if card.due else 24
        t = t + timedelta(hours=gap)
        rating = random.choice(RATINGS)
        if mode == 'again-heavy': rating = random.choice([1, 1, 3, 4])
        if mode == 'easy-heavy': rating = random.choice([3, 4, 4, 4])
        card, _ = scheduler.review_card(card, Rating(rating), t)
        steps.append({
            'rating': rating, 'gapHours': gap,
            'stability': card.stability, 'difficulty': card.difficulty,
            'intervalDays': (card.due - t).days,
        })
    return {'mode': mode, 'steps': steps}

modes = ['short', 'mixed', 'ontime', 'again-heavy', 'easy-heavy']
seqs = [sequence(random.randint(3, 22), modes[i % len(modes)]) for i in range(150)]
out = {'source': 'py-fsrs 5.1.1 (FSRS-5, 19 vikter), inga lärstegar, ingen fuzz, 90 % retention', 'sequences': seqs}
json.dump(out, open(sys.argv[1] if len(sys.argv) > 1 else 'tests/fixtures/fsrs-reference.json', 'w'), indent=1)
print(len(seqs), 'sekvenser,', sum(len(s['steps']) for s in seqs), 'steg')
