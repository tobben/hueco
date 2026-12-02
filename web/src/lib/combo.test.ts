import { describe, expect, it } from 'vitest';
import { COMBO_MIN, comboOf } from './combo';
import type { Rating } from './types';

describe('comboOf (rätt i rad längst bak i rundan)', () => {
  it('tom runda ger 0', () => { expect(comboOf([])).toBe(0); });
  it('räknar good och easy som rätt', () => { expect(comboOf(['good', 'easy', 'good'])).toBe(3); });
  it('hard och again bryter raden', () => {
    expect(comboOf(['good', 'good', 'hard'])).toBe(0);
    expect(comboOf(['good', 'good', 'again'])).toBe(0);
  });
  it('räknar bara svansen, inte rätt före ett miss', () => { expect(comboOf(['good', 'good', 'again', 'easy', 'good'])).toBe(2); });
  it('en lång rad räknas helt', () => { expect(comboOf(Array<Rating>(12).fill('good'))).toBe(12); });
  it('ett miss efter en lång rad nollar kombon, nästa rätt börjar om på 1', () => {
    const t: Rating[] = [...Array<Rating>(5).fill('good'), 'again'];
    expect(comboOf(t)).toBe(0);
    expect(comboOf([...t, 'good'])).toBe(1);
  });
  it('en svår i mitten av en rad ger bara det som kommer efter', () => { expect(comboOf(['easy', 'easy', 'hard', 'good', 'good', 'good', 'good'])).toBe(4); });
  it('kombon tänds först vid tre i rad', () => {
    expect(comboOf(['good', 'good']) >= COMBO_MIN).toBe(false);
    expect(comboOf(['good', 'good', 'good']) >= COMBO_MIN).toBe(true);
  });
});
