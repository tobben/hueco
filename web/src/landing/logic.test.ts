import { describe, expect, it } from 'vitest';
import { CHART, DEMO_CARDS, DEMO_LOOP_MS, DEMO_TIMELINE, FAQ, LADDER, decayPath, demoAt, phaseAt, retrievability, reviewSchedule, rootView, rungHeight, sawtoothPath, sv } from './logic';

describe('rootView', () => {
  it('inloggad ser Hem, oavsett installation', () => {
    expect(rootView(true, false)).toBe('home');
    expect(rootView(true, true)).toBe('home');
  });
  it('utloggad besökare i webbläsaren ser landningssidan', () => expect(rootView(false, false)).toBe('landing'));
  it('utloggad i installerad app går direkt till inloggning', () => expect(rootView(false, true)).toBe('login'));
});

describe('glömskekurvan', () => {
  it('är 90 % när tiden är lika med stabiliteten (FSRS-5)', () => {
    for (const s of [0.5, 1, 7, 90]) expect(retrievability(s, s)).toBeCloseTo(0.9, 10);
  });
  it('är 100 % vid dag 0 och sjunker monotont', () => {
    expect(retrievability(0, 3)).toBe(1);
    expect(retrievability(10, 3)).toBeLessThan(retrievability(5, 3));
  });
  it('högre stabilitet ger långsammare glömska', () => expect(retrievability(10, 20)).toBeGreaterThan(retrievability(10, 2)));
  it('schemat: varje repetition ligger en stabilitet efter den förra och intervallen växer', () => {
    const s = reviewSchedule(5);
    expect(s[0]).toEqual({ day: 0, stability: 2 });
    for (let i = 1; i < s.length; i++) {
      expect(s[i].day).toBeCloseTo(s[i - 1].day + s[i - 1].stability, 10);
      expect(s[i].stability).toBeGreaterThan(s[i - 1].stability);
    }
    expect(s[4].day).toBeLessThan(CHART.days);
  });
  it('banorna är giltiga SVG-banor inom diagrammet', () => {
    expect(decayPath().startsWith('M')).toBe(true);
    const saw = sawtoothPath();
    expect(saw.marks).toHaveLength(5);
    const nums = saw.path.match(/-?\d+(\.\d+)?/g)!.map(Number);
    for (let i = 0; i < nums.length; i += 2) {
      expect(nums[i]).toBeGreaterThanOrEqual(0);
      expect(nums[i]).toBeLessThanOrEqual(CHART.w);
      expect(nums[i + 1]).toBeGreaterThanOrEqual(0);
      expect(nums[i + 1]).toBeLessThanOrEqual(CHART.h);
    }
  });
});

describe('Din väg', () => {
  it('trösklarna är de uppmätta ur ADR 0012 och stigande', () => {
    expect(LADDER.map((r) => r.words)).toEqual([50, 525, 2008, 4772]);
    expect(LADDER.map((r) => r.pct)).toEqual([56.2, 80, 90, 95]);
    expect(LADDER.map(rungHeight)).toEqual([...LADDER.map(rungHeight)].sort((a, b) => a - b));
    expect(rungHeight(LADDER[3])).toBe(1);
  });
  it('svenska tusentalsavgränsare med smalt mellanrum', () => expect(sv(4772)).toBe('4 772'));
});

describe('demon', () => {
  it('tidslinjen är stigande och ryms i loopen', () => {
    for (let i = 1; i < DEMO_TIMELINE.length; i++) expect(DEMO_TIMELINE[i].at).toBeGreaterThan(DEMO_TIMELINE[i - 1].at);
    expect(DEMO_TIMELINE[DEMO_TIMELINE.length - 1].at).toBeLessThan(DEMO_LOOP_MS);
  });
  it('faser och kortbyte', () => {
    expect(phaseAt(0)).toBe('ask');
    expect(phaseAt(2800)).toBe('right');
    expect(demoAt(0)).toEqual({ card: 0, phase: 'ask' });
    expect(demoAt(DEMO_LOOP_MS + 50)).toEqual({ card: 1, phase: 'ask' });
    expect(demoAt(2 * DEMO_LOOP_MS + 50).card).toBe(0);
    expect(demoAt(-5)).toEqual({ card: 0, phase: 'ask' });
  });
  it('rätt svar finns bland alternativen exakt en gång', () => {
    for (const c of DEMO_CARDS) {
      expect(c.options.filter((o) => o === c.answer)).toHaveLength(1);
      expect(c.options).toHaveLength(4);
      expect(c.to).toBe(c.from + 1);
    }
  });
});

describe('FAQ', () => {
  it('har 4–6 frågor och inga påhittade löften eller siffror', () => {
    expect(FAQ.length).toBeGreaterThanOrEqual(4);
    expect(FAQ.length).toBeLessThanOrEqual(6);
    for (const f of FAQ) expect(f.q + f.a).not.toMatch(/tusentals (nöjda|användare)|gratis för alltid|alltid gratis|miljoner/i);
  });
});
