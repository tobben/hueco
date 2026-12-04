import type { SVGProps } from 'react';

/**
 * Ikoner för varv 2C (Samlingar, Mina ord, Böj verbet, Inställningar). Egen fil så att `Icons.tsx` och registret i `ui/Icon.tsx`
 * inte ändras (sammanslagning med de andra designspåren). Samma regler som övriga ikoner: 24-rutnät, streck 1,8, `currentColor`, `aria-hidden`.
 */
const PATHS = {
  // Samlingar och genvägar
  library: 'M5 4h5a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H5zM19 4h-5a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h5z',
  bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z',
  verb: 'M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16zM14 7l3 3M12 21h8',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12M10 11v6M14 11v6',
  plus: 'M12 5v14M5 12h14',
  star: 'M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8L9.6 9z',
  // Grammatikspår (ADR 0011): en form per spår, aldrig bara färg
  'g-preteritum': 'M12 4a8 8 0 1 1-8 8M4 4v4h4M12 8v4l3 2',
  'g-imperfekt': 'M4 12a5 5 0 0 1 8-4l1 1M20 12a5 5 0 0 1-8 4l-1-1M13 6v3h-3M11 18v-3h3',
  'g-participio': 'M5 8l7-4 7 4v8l-7 4-7-4zM5 8l7 4 7-4M12 12v8M9 15l2 2 4-4',
  'g-futurum': 'M3 17h18M7 17a5 5 0 0 1 10 0M12 4v4M5.5 8.5L8 11M18.5 8.5L16 11',
  'g-konditionalis': 'M7 17a4 4 0 0 1-.7-7.9A5.5 5.5 0 0 1 17 8.5a3.8 3.8 0 0 1 .5 7.5H7zM12 12.5v.01M12 10v1',
  'g-konjunktiv': 'M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6zM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z',
  'g-imperativ': 'M4 10v4h3l7 4V6L7 10zM17 9.5a4 4 0 0 1 0 5',
  'g-gerundio': 'M4 12h2M9 12h2M14 12h2M19 12h1M12 5v2M12 17v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4',
  'g-ser-estar': 'M4 8h14l-3-3M20 16H6l3 3',
  'g-por-para': 'M5 20V4M5 5h11l-2 3.5 2 3.5H5M5 20h4',
  // Inställningar
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 5v4M7 15v4',
  palette: 'M12 4a8 8 0 0 0 0 16c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.5-1-2.6 0-.9.7-1.7 1.8-1.7H17a3 3 0 0 0 3-3C20 7.2 16.4 4 12 4zM8 11v.01M11 8v.01M15 8.5v.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  download: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14',
  dots: 'M6 12v.01M12 12v.01M18 12v.01',
  bell: 'M6 17h12l-1.5-2.5V10a4.5 4.5 0 0 0-9 0v4.5zM10 20a2 2 0 0 0 4 0',
  volume: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  key: 'M14 10a4 4 0 1 0-3.4 4L12 15.5h2v2h2v2h2.5v-2.4zM8 10v.01',
  logout: 'M9 4H5v16h4M15 8l4 4-4 4M19 12H9',
  shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',
  eyeoff: 'M4 4l16 16M10.6 6.2A9 9 0 0 1 12 6c4.5 0 8 4 9 6a14 14 0 0 1-3 3.7M6.7 7.3A14 14 0 0 0 3 12c1 2 4.5 6 9 6a8.5 8.5 0 0 0 3.2-.6',
  chart: 'M5 20V11M12 20V4M19 20v-6',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  card: 'M4 6h16v12H4zM4 10h16',
  info: 'M12 8v.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  warn: 'M12 4l9 16H3zM12 10v4M12 17v.01',
  goal: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12l7-7M17 3v3h3',
  chat: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  flag: 'M5 21V4M5 5h12l-2.5 4 2.5 4H5',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  swap: 'M4 8h14l-3-3M20 16H6l3 3',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
} as const;

export type Icon2CName = keyof typeof PATHS;

/** Spårets ikon: ett namn per grammatikspår (slug utan `gram-`). Okänt spår får en neutral bok. */
const TRACK: Record<string, Icon2CName> = {
  preteritum: 'g-preteritum', imperfekt: 'g-imperfekt', participio: 'g-participio', futurum: 'g-futurum', konditionalis: 'g-konditionalis',
  'presens-konjunktiv': 'g-konjunktiv', imperativ: 'g-imperativ', gerundio: 'g-gerundio', 'ser-estar': 'g-ser-estar', 'por-para': 'g-por-para',
  'imperfekt-konjunktiv': 'g-konjunktiv', 'preteritum-imperfekt': 'g-imperfekt'
};
export const trackIcon = (slug: string): Icon2CName => TRACK[slug.replace(/^gram-/, '')] ?? 'library';

export function Ico({ name, size = 22, ...rest }: { name: Icon2CName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}
