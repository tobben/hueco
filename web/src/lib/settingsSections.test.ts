import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_OPEN, initialOpen, loadChoices, parseChoices, saveChoices, sectionForHash } from './settingsSections';

describe('inställningsavsnitt: standardläge', () => {
  it('Övning och Utseende och ljud är öppna, resten hopfällda', () => {
    expect(initialOpen({})).toEqual({ ovning: true, utseende: true, konto: false, data: false, ovrigt: false });
    expect(DEFAULT_OPEN.konto).toBe(false);
  });
  it('användarens val vinner över standard, åt båda hållen', () => {
    expect(initialOpen({ ovning: false, konto: true })).toMatchObject({ ovning: false, utseende: true, konto: true });
  });
});

describe('inställningsavsnitt: hash och obekräftad e-post öppnar rätt avsnitt', () => {
  it('#konto öppnar Konto även om användaren stängde det', () => {
    expect(initialOpen({ konto: false }, { hash: '#konto' }).konto).toBe(true);
  });
  it('djuplänkar hör till sitt avsnitt, versaler spelar ingen roll, okänd hash ändrar inget', () => {
    expect(sectionForHash('#anki')).toBe('data');
    expect(sectionForHash('#Mina-data')).toBe('data');
    expect(sectionForHash('#niva')).toBe('ovrigt');
    expect(sectionForHash('#finns-inte')).toBeNull();
    expect(sectionForHash('#constructor')).toBeNull();
    expect(sectionForHash('')).toBeNull();
    expect(initialOpen({}, { hash: '#finns-inte' })).toEqual(DEFAULT_OPEN);
  });
  it('obekräftad e-post öppnar Konto, bekräftad gör det inte', () => {
    expect(initialOpen({}, { emailUnverified: true }).konto).toBe(true);
    expect(initialOpen({}, { emailUnverified: false }).konto).toBe(false);
  });
});

describe('inställningsavsnitt: minne per enhet', () => {
  beforeEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });
  it('tål trasig, felaktig eller saknad lagrad text', () => {
    expect(parseChoices(null)).toEqual({});
    expect(parseChoices('{trasigt')).toEqual({});
    expect(parseChoices('[1,2]')).toEqual({});
    expect(parseChoices('{"konto":"ja","data":true,"okänd":true}')).toEqual({ data: true });
  });
  it('sparar och läser tillbaka valen (minnesfallback utan localStorage)', () => {
    saveChoices({ ovning: false, data: true });
    expect(loadChoices()).toEqual({ ovning: false, data: true });
  });
  it('kastar inte när lagringen kastar', () => {
    (globalThis as { localStorage?: unknown }).localStorage = { getItem() { throw new Error('nekad'); }, setItem() { throw new Error('nekad'); }, removeItem() { /* */ } };
    expect(() => saveChoices({ konto: true })).not.toThrow();
    expect(() => loadChoices()).not.toThrow();
  });
});
