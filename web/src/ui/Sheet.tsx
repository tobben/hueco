import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Bottenark (modal dialog). Fokus flyttas in, Tab stannar i arket, Escape och tryck utanför stänger, fokus går tillbaka till det man tryckte på,
 * och resten av sidan (#root) görs `inert` medan arket är öppet. Renderas i en portal i `body`. Griphandtag, 28 px radie, `--e3`, safe area nedtill.
 * `labelledBy` måste peka på en rubrik inuti arket.
 */
export function Sheet({ onClose, labelledBy, testId, backdropTestId, className, children }: { onClose: () => void; labelledBy: string; testId?: string; backdropTestId?: string; className?: string; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));

  const close = useCallback(() => {
    onClose();
    const el = opener.current;
    // Efter stängningen: tillbaka till det man tryckte på (finns det kvar), annars lämnas fokus där webbläsaren lägger det.
    if (el && el.isConnected) setTimeout(() => el.focus(), 0);
  }, [onClose]);

  useEffect(() => {
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    panel.current?.focus();
    return () => root?.removeAttribute('inert');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const f = [...panel.current.querySelectorAll<HTMLElement>('button, a[href], textarea, input, select')].filter((x) => !x.hasAttribute('disabled'));
      if (f.length === 0) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);

  return createPortal(
    <div className="sheet-backdrop" onClick={close} data-testid={backdropTestId}>
      <div className={className ? `sheet ${className}` : 'sheet'} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1} ref={panel} onClick={(e) => e.stopPropagation()} data-testid={testId}>
        {typeof children === 'function' ? children(close) : children}
      </div>
    </div>,
    document.body
  );
}
