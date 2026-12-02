import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Sidtitel per skärm och fokus på sidans rubrik efter navigering. Utan det ligger fokus kvar i ett element som försvunnit (skärmläsaren
 * säger ingenting när sidan byts) och fliken heter alltid bara "Hueco". Hem heter "Hueco", övriga "Skärm · Hueco".
 */
const TITLES: Array<[RegExp, string]> = [
  [/^\/logga-in/, 'Logga in'], [/^\/glomt-losenord/, 'Glömt lösenord'], [/^\/aterstall-losenord/, 'Nytt lösenord'], [/^\/verifiera-epost/, 'Bekräfta e-post'],
  [/^\/bekrafta-epost/, 'Bekräfta ny e-post'], [/^\/verifiera/, 'Bekräfta e-post'], [/^\/om/, 'Om Hueco'], [/^\/samlingar/, 'Samlingar'], [/^\/mina-ord/, 'Mina ord'],
  [/^\/bojning/, 'Böj verbet'], [/^\/statistik/, 'Statistik'], [/^\/vecka/, 'Så gick din vecka'], [/^\/runda/, 'Runda'], [/^\/admin/, 'Rapporter'],
  [/^\/placering/, 'Hitta din nivå'], [/^\/installningar/, 'Inställningar']
];

export function pageTitle(pathname: string): string {
  if (pathname === '/') return 'Hueco';
  const hit = TITLES.find(([re]) => re.test(pathname));
  return `${hit ? hit[1] : 'Sidan finns inte'} · Hueco`;
}

export function RouteA11y() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    document.title = pageTitle(pathname);
    // Första visningen: lämna fokus åt webbläsaren. Därefter: finns inget fokus kvar (det tryckta elementet är borta), flytta det till rubriken.
    if (first.current) { first.current = false; return; }
    let tries = 0, raf = 0;
    const tick = () => {
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected && !a.closest('nav')) return;   // skärmen satte fokus själv (fält, knapp): rör det inte
      // (ligger fokus kvar i menyn, där man tryckte, flyttas det till rubriken)
      const h = document.querySelector<HTMLElement>('main h1');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); return; }
      if (++tries < 120) raf = requestAnimationFrame(tick);                          // skärmens chunk hämtas: vänta in rubriken (max ca 2 s)
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pathname]);
  return null;
}

/** "Hoppa till innehållet": första fokusmålet, syns bara vid fokus och flyttar fokus till huvudinnehållet (main). */
export function SkipLink() {
  return (
    <a
      className="skip-link"
      href="#main"
      onClick={(e) => {
        e.preventDefault();
        const m = document.querySelector<HTMLElement>('main');
        if (!m) return;
        m.tabIndex = -1;
        m.focus();
        m.scrollIntoView({ block: 'start' });
      }}
    >
      Hoppa till innehållet
    </a>
  );
}
