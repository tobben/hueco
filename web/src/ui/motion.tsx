import { useEffect, useRef, type CSSProperties } from 'react';
import { reducedMotion } from './Confetti';

/** Får vi röra oss? Samma fråga som CSS ställer med `prefers-reduced-motion: no-preference`. */
export function motionOk(): boolean {
  return !reducedMotion();
}

/** Väntar `ms` millisekunder (korta, avsiktliga övergångar; används aldrig vid reducerad rörelse). */
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Tal som räknas upp. Den riktiga DOM-texten är ALLTID slutvärdet (skärmläsare, sökning och e2e läser det), och bara
 * dess färg görs genomskinlig under själva uppräkningen; det som syns är ett `::after`-lager (se motion.css) vars innehåll
 * läses från `data-now`. Ingen slump och ingen layoutändring: lagret har exakt textens plats. Vid reducerad rörelse
 * (och när `from === value`) sker ingenting alls.
 */
export function CountUp({ value, from = 0, format = (n) => String(n), duration = 700, delay = 0, className, style }: {
  value: number; from?: number; format?: (n: number) => string; duration?: number; delay?: number; className?: string; style?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion() || from === value || typeof requestAnimationFrame !== 'function') return;
    el.style.setProperty('--cu-c', getComputedStyle(el).color);
    el.dataset.now = format(from);
    el.classList.add('cu-run');
    let raf = 0;
    let t0 = 0;
    const tick = (now: number) => {
      if (!t0) t0 = now;
      const t = Math.min(1, Math.max(0, (now - t0 - delay) / duration));
      el.dataset.now = format(Math.round(from + (value - from) * easeOut(t)));
      if (t < 1) raf = requestAnimationFrame(tick);
      else { el.classList.remove('cu-run'); el.style.removeProperty('--cu-c'); }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); el.classList.remove('cu-run'); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, from, duration, delay]);
  return <span ref={ref} className={`cu${className ? ' ' + className : ''}`} style={style}>{format(value)}</span>;
}
