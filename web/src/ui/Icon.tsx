import type { ComponentType, SVGProps } from 'react';
import * as I from '../components/Icons';
import { ICONS_2D } from '../components/IconsOnboarding';
import { ICONS_4C } from '../components/IconsPolish';

/**
 * Ikonsystemet: en enda källa för alla ikoner (inline SVG, 24-rutnät, `currentColor`, ingen extern font eller CDN).
 * Använd `<Icon name="flame" />` i nya skärmar; de enskilda komponenterna (`Flame`, `Arrow` …) finns kvar i components/Icons.tsx.
 * Ikoner är dekorativa (`aria-hidden`): ge alltid knappen eller raden en text eller `aria-label`.
 */
export const ICONS = {
  home: I.Home, collections: I.Collections, chart: I.Chart, gear: I.Gear, flame: I.Flame, 'flame-fill': I.FlameFill, arrow: I.Arrow, close: I.Close, back: I.Back,
  play: I.Play, speaker: I.Speaker, replay: I.Replay, calendar: I.Calendar, info: I.Info, check: I.Check, 'check-big': I.CheckBig, shield: I.Shield, medal: I.Medal, lock: I.Lock,
  pencil: I.Pencil, headphones: I.Headphones, choice: I.Choice, language: I.Language, waveform: I.Waveform, sparkle: I.Sparkle, target: I.Target, chevron: I.Chevron,
  almost: I.Almost, retry: I.Retry,
  /* Varv 2D: konto, onboarding, app-skal (components/IconsOnboarding.tsx) */
  ...ICONS_2D,
  /* Varv 4C: hjälp-frågetecken m.fl. (components/IconsPolish.tsx) */
  ...ICONS_4C
} as const satisfies Record<string, ComponentType<SVGProps<SVGSVGElement>>>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, ...rest }: { name: IconName } & SVGProps<SVGSVGElement>) {
  const C = ICONS[name];
  return <C {...rest} />;
}
