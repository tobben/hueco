import { useSyncExternalStore } from 'react';
import type { Mode } from './types';

export type ThemePref = 'auto' | 'dark' | 'light';

export interface LocalSettings {
  apiBase: string;
  apiKey: string;
  name: string;
  theme: ThemePref;
  accent: string;
  mode: Mode;
  /** Ljud på/av. Av = inget ljud spelas och Lyssna-läget döljs. */
  sound: boolean;
}

export const ACCENTS = ['#F2B544', '#FF8A65', '#7CC4F5', '#B8A6FF'] as const;
/** Textfärg för accent på ljus botten (kontrast ≥ 4,5:1). */
export const ACCENT_INK: Record<string, string> = {
  '#F2B544': '#8F6200',
  '#FF8A65': '#A8431F',
  '#7CC4F5': '#1F6A9E',
  '#B8A6FF': '#5B43C9'
};

const KEY = 'hueco.settings';
const defaults: LocalSettings = {
  apiBase: '',
  apiKey: '',
  name: '',
  theme: 'auto',
  accent: ACCENTS[0],
  mode: 'choice',
  sound: true
};

function load(): LocalSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    /* ignorera */
  }
  return { ...defaults };
}

let current: LocalSettings = typeof localStorage === 'undefined' ? { ...defaults } : load();
const listeners = new Set<() => void>();

export function getSettings(): LocalSettings {
  return current;
}

export function updateSettings(patch: Partial<LocalSettings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignorera */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSettings(): LocalSettings {
  return useSyncExternalStore(subscribe, getSettings, getSettings);
}

export function applyTheme(s: LocalSettings) {
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.style.setProperty('--accent', s.accent);
  root.style.setProperty('--accent-ink-light', ACCENT_INK[s.accent] ?? '#8F6200');
}
