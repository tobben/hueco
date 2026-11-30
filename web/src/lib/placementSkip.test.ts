import { describe, expect, it } from 'vitest';
import { isPlacementSkipped, skipPlacement } from './placementSkip';
import { statusMessage } from '../api';

describe('placementSkip', () => {
  it('är avfärdat per användare', () => {
    expect(isPlacementSkipped('u-1')).toBe(false);
    skipPlacement('u-1');
    expect(isPlacementSkipped('u-1')).toBe(true);
    expect(isPlacementSkipped('u-2')).toBe(false);
  });
  it('tål saknad användare', () => {
    skipPlacement(null);
    expect(isPlacementSkipped(undefined)).toBe(false);
  });
});

describe('statusMessage', () => {
  it('visar aldrig råa statuskoder', () => {
    expect(statusMessage(502)).toBe('Servern har problem just nu. Försök igen om en stund.');
    expect(statusMessage(404)).toBe('Något gick fel. Försök igen.');
    expect(statusMessage(502)).not.toMatch(/\d/);
  });
});
