import { describe, expect, it } from 'vitest';
import { applyKnown, applyServerReview, masteryText, summarizeRound } from './roundResult';

describe('rundresultat', () => {
  it('tar nivå och poäng från serverns svar', () => {
    expect(applyServerReview(25, { masteryPct: 50, points: 16 })).toEqual({ masteryBefore: 25, masteryAfter: 50, points: 16 });
  });

  it('"kan redan" ger nivå 100 men ingen poäng', () => {
    expect(applyKnown(0, 100)).toEqual({ masteryBefore: 0, masteryAfter: 100 });
  });

  it('summerar poäng och hur många kort som steg i nivå', () => {
    const s = summarizeRound([
      { masteryBefore: 0, masteryAfter: 25, points: 8 },    // steg
      { masteryBefore: 50, masteryAfter: 50, points: 16 },  // samma nivå
      { masteryBefore: 25, masteryAfter: 25, points: 0 },   // fel svar: ingen poäng
      applyKnown(25, 100)                                   // steg, ingen poäng
    ]);
    expect(s).toEqual({ points: 24, levelUps: 2, unconfirmed: 0 });
  });

  it('räknar inte svar som servern ännu inte bekräftat (offline): varken poäng eller nivåökning', () => {
    const s = summarizeRound([
      { masteryBefore: 0, masteryAfter: 25, points: 8 },
      { masteryBefore: 0 },          // köat offline: inget känt
      { masteryBefore: 50, points: 99 } // även om poäng skulle finnas utan nivå räknas det inte, för det är inte bekräftat
    ]);
    expect(s).toEqual({ points: 8, levelUps: 1, unconfirmed: 2 });
  });

  it('tom runda ger nollor', () => {
    expect(summarizeRound([])).toEqual({ points: 0, levelUps: 0, unconfirmed: 0 });
  });

  it('en nivå som sjunker räknas inte som uppgång', () => {
    expect(summarizeRound([{ masteryBefore: 75, masteryAfter: 25, points: 0 }]).levelUps).toBe(0);
  });
});

describe('masteryText (för skärmläsare och utan färg)', () => {
  it('beskriver upp, ner, oförändrad och okänd', () => {
    expect(masteryText(25, 50)).toBe('Behärskning 50 % (upp från 25 %)');
    expect(masteryText(75, 25)).toBe('Behärskning 25 % (ner från 75 %)');
    expect(masteryText(50, 50)).toBe('Behärskning 50 % (oförändrad)');
    expect(masteryText(25, undefined)).toBe('Behärskning 25 %');
  });
});
