import { useMemo, type CSSProperties } from 'react';

const COLORS = ['var(--accent)', 'var(--good)', 'var(--warn)', 'var(--text)'];

/** Användaren ber om mindre rörelse: ingen konfetti alls (CSS döljer den också). */
export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Återhållen belöning: `count` små former som lyfter och faller på cirka en sekund. Placera i en `position: relative`-behållare;
 * den ritas från behållarens överkant. Dekorativ (`aria-hidden`), tar inga tryck, och renderas inte alls vid reducerad rörelse.
 * `below`: sprutar ut under behållarens nederkant i stället för över dess innehåll (feedbackens utfallskort, så att konfettin aldrig täcker texten).
 * Deterministisk (ingen Math.random i render), så att den inte blinkar vid omritning.
 */
export function Confetti({ count = 14, below = false }: { count?: number; below?: boolean }) {
  const bits = useMemo(() => Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    const spread = (t - 0.5) * 2;
    return { '--x': `${12 + t * 76}%`, '--dx': `${Math.round(spread * 48 + ((i * 37) % 21) - 10)}px`, '--dy': `${70 + ((i * 53) % 60)}px`, '--r': `${(i % 2 ? 1 : -1) * (160 + ((i * 29) % 200))}deg`, '--c': COLORS[i % COLORS.length], '--d': `${(i % 5) * 40}ms` } as CSSProperties;
  }), [count]);
  if (reducedMotion()) return null;
  return <div className={`confetti${below ? ' below' : ''}`} aria-hidden="true">{bits.map((s, i) => <i key={i} style={s} />)}</div>;
}
