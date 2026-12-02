import type { SVGProps } from 'react';

/* Varv 2D: ikoner för konto, onboarding och app-skal. 24-rutnät, streck 1,8, currentColor, dekorativa (aria-hidden).
   Registreras i ICONS (ui/Icon.tsx) via ICONS_2D, så `<Icon name="eye" />` fungerar som för övriga. */
const base = (p: SVGProps<SVGSVGElement>, size = 22): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...p
});

export const Eye = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></svg>);
export const EyeOff = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)}><path d="M9.9 5.7a9 9 0 0 1 2.1-.2c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.8M6.2 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.5 0 2.8-.4 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2M4 4l16 16" /></svg>);
/** iOS Dela-symbolen: ruta med pil uppåt. */
export const Share = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M12 15V3.5M8.2 7.2L12 3.5l3.8 3.7" /><path d="M8 10.5H6.5A1.5 1.5 0 0 0 5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7a1.5 1.5 0 0 0-1.5-1.5H16" /></svg>);
/** "Lägg till på hemskärmen": ruta med plus. */
export const AddSquare = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><rect x="4" y="4" width="16" height="16" rx="4.5" /><path d="M12 8.5v7M8.5 12h7" /></svg>);
export const Mail = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><rect x="3" y="5.5" width="18" height="13" rx="3" /><path d="M4 8l8 5.5L20 8" /></svg>);
export const Clock = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3 2" /></svg>);
export const Heart = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.6 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" /></svg>);
export const Alert = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M12 4l9 16H3z" /><path d="M12 10v4.5M12 17.6v.01" /></svg>);
export const Key = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3M14 9l2 2" /></svg>);
/** Fylld hem-ikon till aktiv flik (formen skiljer aktiv från inaktiv, inte bara färgen). */
export const HomeFill = (p: SVGProps<SVGSVGElement>) => (<svg {...base({ fill: 'currentColor', ...p })}><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>);

export const ICONS_2D = { eye: Eye, 'eye-off': EyeOff, share: Share, 'add-square': AddSquare, mail: Mail, clock: Clock, heart: Heart, alert: Alert, key: Key, 'home-fill': HomeFill } as const;
