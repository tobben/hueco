import type { SVGProps } from 'react';

/**
 * Varv 4C: ikoner som lagts till för finputsningen (egen fil, registrerade i `ui/Icon.tsx` via `ICONS_4C`), plus prestationsikonerna.
 * Samma regler som övriga ikoner: 24-rutnät, streck 1,8, `currentColor`, `aria-hidden`.
 */
const base = (p: SVGProps<SVGSVGElement>, size = 22): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...p
});

/** Hjälp: frågetecken i cirkel (utropstecknet i `info` läses som varning). */
export const Help = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)} strokeWidth={2}><circle cx="12" cy="12" r="9" /><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.9M12 16.8v.01" /></svg>);
export const ChevronDown = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)} strokeWidth={2}><path d="M6 9l6 6 6-6" /></svg>);

export const ICONS_4C = { help: Help, 'chevron-down': ChevronDown } as const;

/** En form per prestation (id från servern). Ett litet, konsekvent ikonsystem: samma rutnät och streck som resten av appen. */
export const ACH_PATHS: Record<string, string> = {
  'first-correct': 'M6 21V4M6 5h11l-2 3.5L17 12H6',
  'words-10': 'M12 20v-8M12 12c0-4 3-6 7-6 0 4-3 6-7 6zM12 15c0-3-2-5-6-5 0 3 2 5 6 5z',
  'words-50': 'M5 5h10a2 2 0 0 1 2 2v12H7a2 2 0 0 1-2-2zM17 9h2v10h-2M8.5 9h5',
  'words-100': 'M3 6c3-1 6-1 9 1v13c-3-2-6-2-9-1zM21 6c-3-1-6-1-9 1v13c3-2 6-2 9-1z',
  'words-500': 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 20h8',
  'streak-3': 'M12 3c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z',
  'streak-7': 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  'streak-30': 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z',
  'streak-100': 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  'first-translate': 'M4 5h9M8.5 3v2M6 5c0 4 3 7 6 8M11 5c-1 4-3 6-6 8M13 20l4-9 4 9M14.5 17h5',
  'first-dictate': 'M4 13v2a2 2 0 0 0 2 2h1v-6H6a2 2 0 0 0-2 2zM20 13v2a2 2 0 0 1-2 2h-1v-6h1a2 2 0 0 1 2 2zM4 13a8 8 0 0 1 16 0',
  'perfect-run': 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01',
  'thousand-day': 'M13 3L5 13h6l-1 8 8-10h-6z',
  comeback: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.5-7 10-7 10z',
  'shield-used': 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4'
};
const FALLBACK = 'M12 9a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8.5 3.5L12 9l3.5-5.5';

export function AchIcon({ id, size = 24 }: { id: string; size?: number }) {
  return <svg {...base({}, size)} data-ach-icon={id}><path d={ACH_PATHS[id] ?? FALLBACK} /></svg>;
}
