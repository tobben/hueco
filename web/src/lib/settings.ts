import { useSyncExternalStore } from 'react';
import { kv } from '../platform';
import type { Mode } from './types';

export type ThemePref = 'auto' | 'dark' | 'light';

export interface LocalSettings {
  /** Avancerat: API-adress när appen inte serveras från samma ursprung (hosting, native). */
  apiBase: string;
  theme: ThemePref;
  accent: string;
  mode: Mode;
  /** Ljud på/av. Av = inget ljud spelas och Lyssna-läget döljs. */
  sound: boolean;
  /** Visa den engelska översättningen på frågekortet. Av = bara den spanska meningen (svårare övning); efter svaret visas den alltid. */
  showTranslation: boolean;
  /** Visa varför ett kort kom med i Dagens runda ("repetition", "svag punkt: …"). Av = ingen förklaringsrad på kortet. */
  showReason: boolean;
  /** Språk för AI-förklaringar. Lokalt val, standard svenska. */
  explainLanguage: 'sv' | 'en';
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
  theme: 'auto',
  accent: ACCENTS[0],
  mode: 'choice',
  sound: true,
  showTranslation: true,
  showReason: true,
  explainLanguage: 'sv'
};

function load(): LocalSettings {
  try {
    const raw = kv.get(KEY);
    if (raw) {
      // Äldre versioner sparade apiKey och name här. De används inte längre och plockas bort.
      const { apiKey: _k, name: _n, ...rest } = JSON.parse(raw) as Record<string, unknown>;
      void _k; void _n;
      return { ...defaults, ...rest };
    }
  } catch {
    /* ignorera */
  }
  return { ...defaults };
}

let current: LocalSettings = load();
const listeners = new Set<() => void>();

export function getSettings(): LocalSettings {
  return current;
}

export function updateSettings(patch: Partial<LocalSettings>) {
  current = { ...current, ...patch };
  try {
    kv.set(KEY, JSON.stringify(current));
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

/** Sidans bakgrund per tema (= --bg i styles.css). Statusfältet/adressfältet i Safari följer theme-color. */
export const THEME_COLORS = { dark: '#111315', light: '#FAF8F4' } as const;

/** theme-color för valt tema: "auto" lämnar de två mediafrågorna i index.html orörda, annars tvingas båda till det valda temat. */
export function themeColors(theme: ThemePref): { dark: string; light: string } {
  if (theme === 'dark') return { dark: THEME_COLORS.dark, light: THEME_COLORS.dark };
  if (theme === 'light') return { dark: THEME_COLORS.light, light: THEME_COLORS.light };
  return { ...THEME_COLORS };
}

export function applyTheme(s: LocalSettings) {
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  const c = themeColors(s.theme);
  document.querySelector('meta[name="theme-color"][media*="dark"]')?.setAttribute('content', c.dark);
  document.querySelector('meta[name="theme-color"][media*="light"]')?.setAttribute('content', c.light);
  root.style.setProperty('--accent', s.accent);
  root.style.setProperty('--accent-ink-light', ACCENT_INK[s.accent] ?? '#8F6200');
}
