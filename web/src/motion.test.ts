import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Rörelsereglerna för varv 3B (docs/DESIGN.md): bara transform/opacity i keyframes, allt rörligt bakom no-preference, ingen translateX, ingen slump. */
const motion = readFileSync(new URL('./motion.css', import.meta.url), 'utf8');
const round = readFileSync(new URL('./screens/round.css', import.meta.url), 'utf8');

function keyframes(css: string, names?: string[]): { name: string; props: string[]; body: string }[] {
  const out: { name: string; props: string[]; body: string }[] = [];
  const re = /@keyframes\s+([\w-]+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    let depth = 1; let i = re.lastIndex;
    while (depth > 0 && i < css.length) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
    const body = css.slice(re.lastIndex, i - 1);
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
    if (!names || names.includes(m[1])) out.push({ name: m[1], props: [...new Set(props)], body });
  }
  return out;
}

describe('rörelsesystemet (varv 3B)', () => {
  const kf = [...keyframes(motion), ...keyframes(round, ['rise-fill', 'rise-in'])];

  it('har keyframes att kontrollera', () => { expect(kf.length).toBeGreaterThanOrEqual(6); });

  it('keyframes animerar bara transform och opacity', () => {
    for (const k of kf) expect(k.props.filter((p) => p !== 'transform' && p !== 'opacity'), k.name).toEqual([]);
  });

  it('ingen translateX (ger sidscroll)', () => {
    for (const k of kf) expect(/translateX|translate3d\(\s*-?\d/.test(k.body), k.name).toBe(false);
  });

  it('inga slumpvärden i CSS eller kod för rörelsen', () => {
    for (const f of ['./ui/motion.tsx', './components/RoundReward.tsx', './screens/RoundFeedback.tsx', './screens/RoundSummary.tsx']) {
      expect(/Math\.random/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f).toBe(false);
    }
  });

  it('alla animation-egenskaper i motion.css ligger inom prefers-reduced-motion: no-preference (utom .ach-toast som döljs vid reduce)', () => {
    // Plocka bort @media-block med no-preference, och kontrollera att inget `animation:` finns kvar utanför dem.
    let rest = motion;
    for (;;) {
      const i = rest.search(/@media \(prefers-reduced-motion: no-preference\)\s*\{/);
      if (i < 0) break;
      let depth = 0; let j = rest.indexOf('{', i);
      do { if (rest[j] === '{') depth++; else if (rest[j] === '}') depth--; j++; } while (depth > 0 && j < rest.length);
      rest = rest.slice(0, i) + rest.slice(j);
    }
    rest = rest.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    expect(/animation\s*:/.test(rest)).toBe(false);
  });

  it('prestationstoasten döljs vid reducerad rörelse och är dekorativ i koden', () => {
    expect(/prefers-reduced-motion: reduce\)\s*\{\s*\.ach-toast\s*\{\s*display: none/.test(motion)).toBe(true);
    expect(/className="ach-toast"[^>]*aria-hidden="true"/.test(readFileSync(new URL('./components/RoundReward.tsx', import.meta.url), 'utf8'))).toBe(true);
  });
});
