import { useEffect, type RefObject } from 'react';

/**
 * Skärmtangentbord på mobil. På iOS ändras inte layoutvyn när tangentbordet öppnas, bara `visualViewport`, så fält och knappar
 * längst ner hamnar bakom tangentbordet. Här räknas tangentbordets höjd ut (som extra utrymme under innehållet) och hur långt
 * sidan behöver rullas för att fältet och "Svara"-knappen ska synas. Rena funktioner, så att de går att provas utan webbläsare.
 */

/** Under den här höjden räknas visuella vyns skillnad inte som tangentbord (adressfält som fälls in och ut o.d.). */
export const KEYBOARD_MIN_PX = 120;

/** Tangentbordets höjd: skillnaden mellan fönstrets höjd och det som är synligt (0 om det är mindre än tröskeln). */
export function keyboardInset(innerHeight: number, vvHeight: number, vvOffsetTop: number): number {
  const inset = innerHeight - vvHeight - vvOffsetTop;
  return inset >= KEYBOARD_MIN_PX ? Math.round(inset) : 0;
}

/**
 * Hur många px sidan ska rullas nedåt (positivt) eller uppåt (negativt) så att knappen syns längst ner i den synliga ytan
 * utan att fältet hamnar utanför överkanten. Fältet har företräde. 0 betyder att inget behöver göras (inget hopp).
 */
export function revealDelta(fieldTop: number, buttonBottom: number, vvTop: number, vvBottom: number, margin = 8): number {
  const top = vvTop + margin;
  const bottom = vvBottom - margin;
  let dy = 0;
  if (buttonBottom > bottom) dy = buttonBottom - bottom;
  if (fieldTop - dy < top) dy = fieldTop - top; // fältet får aldrig hamna ovanför synlig yta
  if (dy === 0 && fieldTop < top) dy = fieldTop - top;
  return Math.round(dy);
}

/**
 * Håller fältet och knappen synliga medan skärmtangentbordet är uppe. Flyttar aldrig fokus och rullar bara när något är skymt.
 * Sätter `--kb` (tangentbordets höjd) på `document.documentElement`, som `.screen.kb-open` använder som extra utrymme längst ner.
 */
export function useKeyboardReveal(field: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    let raf = 0;
    const root = document.documentElement;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const inset = keyboardInset(window.innerHeight, vv.height, vv.offsetTop);
        root.style.setProperty('--kb', `${inset}px`);
        root.classList.toggle('kb-open', inset > 0);
        const f = field.current;
        const b = button.current;
        if (!f || !b || document.activeElement !== f || inset === 0) return;
        const dy = revealDelta(f.getBoundingClientRect().top, b.getBoundingClientRect().bottom, vv.offsetTop, vv.offsetTop + vv.height);
        if (dy !== 0) window.scrollBy({ top: dy, behavior: 'auto' });
      });
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    const f = field.current;
    f?.addEventListener('focus', update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      f?.removeEventListener('focus', update);
      root.style.removeProperty('--kb');
      root.classList.remove('kb-open');
    };
  }, [field, button]);
}
