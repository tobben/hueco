import type { SVGProps } from 'react';

const base = (p: SVGProps<SVGSVGElement>, size = 22): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...p
});

export const Home = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>);
export const Collections = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 13h8M8 17h5" /></svg>);
export const Chart = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)} strokeLinejoin={undefined}><path d="M5 20V11M12 20V4M19 20v-6" /></svg>);
export const Gear = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" /></svg>);
export const Flame = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 14)} strokeWidth={2}><path d="M12 3c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z" /></svg>);
export const Arrow = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 18)} strokeWidth={2.2}><path d="M5 12h14M13 6l6 6-6 6" /></svg>);
export const Close = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)} strokeWidth={2}><path d="M6 6l12 12M18 6L6 18" /></svg>);
export const Back = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)} strokeWidth={2}><path d="M15 6l-6 6 6 6" /></svg>);
export const Play = (p: SVGProps<SVGSVGElement> & { size?: number }) => (<svg {...base({ ...p, fill: 'currentColor', stroke: 'none' }, p.size ?? 44)}><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.5-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z" /></svg>);
export const Speaker = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 18)}><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16.5 8.5a5 5 0 0 1 0 7" /></svg>);
export const Replay = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 16)} strokeWidth={2}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>);
export const Calendar = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>);
export const Info = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)} strokeWidth={2}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></svg>);
export const Check = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p)} strokeWidth={2}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></svg>);
export const Shield = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 14)} strokeWidth={2}><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /></svg>);
export const Medal = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)} strokeWidth={2}><circle cx="12" cy="14" r="5.5" /><path d="M8.5 3.5L12 9l3.5-5.5M12 11.5v5" /></svg>);
export const Lock = (p: SVGProps<SVGSVGElement>) => (<svg {...base(p, 20)} strokeWidth={2}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>);
