import { useEffect, useState, type RefObject } from 'react';
import { lifecycle } from '../platform';

export function prefersReducedMotion(): boolean {
  try { return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/**
 * Scroll-reveal: element med `data-reveal` får `data-in="1"` när de kommit in i bild (IntersectionObserver, bara transform/opacity i CSS).
 * Saknas IntersectionObserver, eller ber användaren om mindre rörelse, visas allt direkt. CSS döljer bara `[data-reveal]:not([data-in])`
 * inom `prefers-reduced-motion: no-preference`, så att innehållet aldrig kan bli osynligt av en miss här.
 */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) { items.forEach((i) => { i.dataset.in = '1'; }); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { (e.target as HTMLElement).dataset.in = '1'; io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    items.forEach((i) => io.observe(i));
    return () => io.disconnect();
  }, [root]);
}

/** Är elementet i bild (och fliken synlig)? Demon pausar annars, så att den inte kostar något utanför bild. */
export function useInView(ref: RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let visible = true, inside = true;
    const apply = () => setInView(visible && inside);
    const io = new IntersectionObserver((es) => { inside = es[es.length - 1].isIntersecting; apply(); }, { threshold: 0.15 });
    io.observe(el);
    // Appens livscykel (platform/lifecycle): demon pausar när fliken/appen går till bakgrunden.
    const offResume = lifecycle.onResume(() => { visible = true; apply(); });
    const offSuspend = lifecycle.onSuspend(() => { visible = false; apply(); });
    return () => { io.disconnect(); offResume(); offSuspend(); };
  }, [ref]);
  return inView;
}

/**
 * Lätt parallax och "glas"-huvud: ett passivt scroll-lyssnande (rAF-strypt) som sätter `--p` (0–1 över hjältens höjd) på hjälten och
 * `data-scrolled` på huvudet. CSS använder bara `--p` i `transform`. Ingen parallax vid reducerad rörelse.
 */
export function useScrollFx(hero: RefObject<HTMLElement | null>, header: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const h = hero.current, hd = header.current;
    const reduce = prefersReducedMotion();
    let raf = 0;
    const run = () => {
      raf = 0;
      const y = window.scrollY;
      if (hd) hd.dataset.scrolled = y > 8 ? '1' : '0';
      if (h && !reduce) h.style.setProperty('--p', Math.min(1, Math.max(0, y / Math.max(1, h.offsetHeight))).toFixed(3));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(run); };
    run();
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); if (raf) cancelAnimationFrame(raf); };
  }, [hero, header]);
}

/** Matchar en mediafråga (och följer den). Utan matchMedia: `fallback`. */
export function useMedia(query: string, fallback = false): boolean {
  const [m, setM] = useState(() => { try { return window.matchMedia(query).matches; } catch { return fallback; } });
  useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia(query); } catch { return; }
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return m;
}
