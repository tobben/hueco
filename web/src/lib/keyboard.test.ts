import { describe, expect, it } from 'vitest';
import { keyboardInset, revealDelta } from './keyboard';

describe('keyboardInset', () => {
  it('ger tangentbordets höjd när den visuella vyn krympt', () => {
    expect(keyboardInset(667, 367, 0)).toBe(300);
  });
  it('räknar in att vyn kan vara förskjuten uppåt', () => {
    expect(keyboardInset(667, 337, 30)).toBe(300);
  });
  it('ignorerar små skillnader (adressfält)', () => {
    expect(keyboardInset(667, 600, 0)).toBe(0);
    expect(keyboardInset(844, 844, 0)).toBe(0);
  });
});

describe('revealDelta', () => {
  it('rullar inte när fältet och knappen redan syns', () => {
    expect(revealDelta(200, 500, 0, 600)).toBe(0);
  });
  it('rullar nedåt precis så mycket att knappen syns (med marginal)', () => {
    expect(revealDelta(300, 700, 0, 600)).toBe(108);
  });
  it('låter fältet gå före: rullar aldrig så långt att fältet hamnar ovanför synlig yta', () => {
    // knappen skulle kräva 400 px, men fältet ligger bara 100 px från överkanten
    expect(revealDelta(100, 1000, 0, 600)).toBe(92);
  });
  it('hämtar tillbaka ett fält som hamnat ovanför synlig yta', () => {
    expect(revealDelta(-40, 300, 0, 600)).toBe(-48);
  });
  it('tar hänsyn till att visuella vyn är förskjuten', () => {
    expect(revealDelta(400, 500, 300, 600)).toBe(0);
    expect(revealDelta(310, 700, 300, 600)).toBe(2);
  });
});
