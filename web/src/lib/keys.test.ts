import { describe, expect, it } from 'vitest';
import { choiceKeyAction } from './keys';

describe('choiceKeyAction', () => {
  it('väljer alternativ med 1–4 och ignorerar siffror utan alternativ', () => {
    expect(choiceKeyAction({ key: '1' }, 4, false)).toEqual({ type: 'pick', index: 0 });
    expect(choiceKeyAction({ key: '4' }, 4, false)).toEqual({ type: 'pick', index: 3 });
    expect(choiceKeyAction({ key: '5' }, 4, false)).toBeNull();
    expect(choiceKeyAction({ key: '3' }, 2, false)).toBeNull();
  });
  it('mellanslag spelar upp bara när meningen har ljud', () => {
    expect(choiceKeyAction({ key: ' ' }, 4, true)).toEqual({ type: 'play' });
    expect(choiceKeyAction({ key: ' ' }, 4, false)).toBeNull();
  });
  it('0 visar svaret', () => {
    expect(choiceKeyAction({ key: '0' }, 4, false)).toEqual({ type: 'reveal' });
  });
  it('rör inte webbläsarens egna genvägar eller upprepade tangenter', () => {
    expect(choiceKeyAction({ key: '1', ctrlKey: true }, 4, false)).toBeNull();
    expect(choiceKeyAction({ key: '1', metaKey: true }, 4, false)).toBeNull();
    expect(choiceKeyAction({ key: '1', altKey: true }, 4, false)).toBeNull();
    expect(choiceKeyAction({ key: '1', repeat: true }, 4, false)).toBeNull();
  });
  it('ignorerar tangenter i textfält', () => {
    const input = { tagName: 'INPUT' } as unknown as EventTarget;
    expect(choiceKeyAction({ key: '1', target: input }, 4, false)).toBeNull();
    expect(choiceKeyAction({ key: ' ', target: input }, 4, true)).toBeNull();
  });
  it('andra tangenter är inga genvägar', () => {
    expect(choiceKeyAction({ key: 'a' }, 4, true)).toBeNull();
    expect(choiceKeyAction({ key: 'Enter' }, 4, true)).toBeNull();
  });
});
