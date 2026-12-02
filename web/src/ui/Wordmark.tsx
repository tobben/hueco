import glyphs from './brandGlyphs.json';

const { d, bar, view } = glyphs.mark;
/** Ordmärkets proportion (bredd / höjd): en höjd i em ger bredden i em. */
export const WORDMARK_RATIO = view[2] / view[3];

/**
 * Ordmärket "hueco_": bokstäverna är ritade som banor (Source Serif 4, vikt 600), så det ser likadant ut före och efter att typsnittet laddats,
 * och understrecket är luckan i saffran. Storleken följer teckenstorleken på omgivningen (`.logo` sätter den): höjden är 0,761 em.
 * `animate`: luckan fylls (en gång, bara när rörelse är tillåten). Alternativtexten är "hueco" (understrecket är dekor).
 */
export function Wordmark({ animate = false, className }: { animate?: boolean; className?: string }) {
  return (
    <div className={`logo wordmark${className ? ' ' + className : ''}`} role="img" aria-label="hueco">
      <svg viewBox={view.join(' ')} width={`${(view[2] / 1000).toFixed(3)}em`} height={`${(view[3] / 1000).toFixed(3)}em`} aria-hidden="true" focusable="false">
        <path className="wordmark-ink" d={d} />
        <rect className={`wordmark-gap${animate ? ' wordmark-fill' : ''}`} x={bar.x} y={bar.y} width={bar.w} height={bar.h} rx={bar.h / 2} />
      </svg>
    </div>
  );
}
