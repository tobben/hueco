import { useMedia } from './hooks';
import { CHART, CHART_COMPACT, decayPath, reviewSchedule, sawtoothPath, xFor, yFor } from './logic';

/** Egna illustrationer (inline SVG, färger ur tokens via CSS-klasser `.lp-a-*`). Dekorativa; rubriken bredvid bär budskapet. */

/** Steg 1: en mening med en lucka som fylls. */
export function ArtGap() {
  return (
    <svg className="lp-art" viewBox="0 0 240 150" fill="none" aria-hidden="true">
      <rect className="lp-a-paper" x="14" y="18" width="212" height="114" rx="18" />
      <rect className="lp-a-bar" x="34" y="42" width="64" height="9" rx="4.5" />
      <rect className="lp-a-bar" x="106" y="42" width="40" height="9" rx="4.5" />
      <rect className="lp-a-bar" x="34" y="66" width="38" height="9" rx="4.5" />
      <g className="lp-a-gapg">
        <rect className="lp-a-gap" x="80" y="56" width="74" height="28" rx="9" />
        <path className="lp-a-gapline" d="M80 84h74" />
        <text className="lp-a-word" x="117" y="77" textAnchor="middle" fontSize="19">vimos</text>
      </g>
      <rect className="lp-a-bar" x="162" y="66" width="44" height="9" rx="4.5" />
      <rect className="lp-a-bar" x="34" y="98" width="52" height="9" rx="4.5" />
      <rect className="lp-a-bar" x="94" y="98" width="30" height="9" rx="4.5" />
    </svg>
  );
}

/** Steg 2: repetitioner med växande mellanrum. */
export function ArtSpaced() {
  const s = reviewSchedule(5);
  const x = (d: number) => 24 + (Math.log(1 + d / 2) / Math.log(1 + 37.4 / 2)) * 192;
  return (
    <svg className="lp-art" viewBox="0 0 240 150" fill="none" aria-hidden="true">
      <rect className="lp-a-paper" x="14" y="18" width="212" height="114" rx="18" />
      <path className="lp-a-axis" d="M24 96h192" />
      {s.slice(0, -1).map((r, i) => (
        <path key={i} className="lp-a-arc" d={`M${x(r.day)} 88 Q${(x(r.day) + x(s[i + 1].day)) / 2} ${58 - i * 3} ${x(s[i + 1].day)} 88`} />
      ))}
      {s.map((r, i) => (
        <g key={i} className="lp-a-dot" style={{ ['--i' as string]: i }}>
          <circle cx={x(r.day)} cy="96" r={6 + i * 0.6} />
        </g>
      ))}
      <text className="lp-a-lab" x="24" y="120" textAnchor="start" fontSize="11">idag</text>
      <text className="lp-a-lab" x="216" y="120" textAnchor="end" fontSize="11">längre och längre</text>
    </svg>
  );
}

/** Steg 3: allt fler av orden i en text känner du igen. */
export function ArtUnderstand() {
  const lines: number[][] = [[26, 40, 18, 34], [34, 22, 44, 20], [18, 38, 30, 28]];
  let k = 0;
  return (
    <svg className="lp-art" viewBox="0 0 240 150" fill="none" aria-hidden="true">
      <rect className="lp-a-paper" x="14" y="18" width="212" height="114" rx="18" />
      {lines.map((ws, r) => {
        let cx = 32;
        return ws.map((w, c) => {
          const el = <rect key={`${r}-${c}`} className="lp-a-w" style={{ ['--i' as string]: k++ }} x={cx} y={40 + r * 24} width={w} height="12" rx="6" />;
          cx += w + 8;
          return el;
        });
      })}
      <rect className="lp-a-track" x="32" y="112" width="176" height="8" rx="4" />
      <rect className="lp-a-fill" x="32" y="112" width="176" height="8" rx="4" />
    </svg>
  );
}

/** Glömskekurvan: utan repetition mot repetition i rätt ögonblick. Schematisk (FSRS-5-formeln), inte användardata. Etiketterna är HTML över SVG:n så att de har samma storlek på alla bredder. */
export function ForgettingChart() {
  const g = useMedia('(max-width: 639px)') ? CHART_COMPACT : CHART;
  const saw = sawtoothPath(g, 5);
  const grid = [1, 0.9, 0.5];
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="lp-chartbox" style={{ aspectRatio: `${g.w} / ${g.h}` }}>
      <svg className="lp-chart" viewBox={`0 0 ${g.w} ${g.h}`} role="img" aria-labelledby="lp-chart-t lp-chart-d">
        <title id="lp-chart-t">Hur minnet av ett ord sjunker över tid, med och utan repetition</title>
        <desc id="lp-chart-d">Utan repetition sjunker minnet snabbt och planar ut lågt. Med repetition just när minnet sjunkit till ungefär nittio procent blir varje ny kurva flackare, så att ordet ligger kvar.</desc>
        {grid.map((r) => <line key={r} className={r === 0.9 ? 'lp-c-target' : 'lp-c-grid'} x1={g.padL} x2={g.w - g.padR} y1={yFor(r, g)} y2={yFor(r, g)} />)}
        <path className="lp-c-decay" d={decayPath(g)} pathLength={1} />
        <path className="lp-c-saw" d={saw.path} pathLength={1} />
        {saw.marks.map((m, i) => <circle key={i} className="lp-c-mark" cx={m.x} cy={m.y} r={5.5} style={{ ['--i' as string]: i }} />)}
      </svg>
      {grid.map((r) => <span key={r} className="lp-c-lab y" aria-hidden="true" style={{ top: pct(yFor(r, g), g.h), left: 0, width: pct(g.padL, g.w), textAlign: 'right', transform: 'translateY(-50%)' }}>{Math.round(r * 100)} %</span>)}
      {[0, 15, 30, 45].map((d) => <span key={d} className="lp-c-lab x" aria-hidden="true" style={{ left: pct(xFor(d, g), g.w), ['--tx' as string]: d === 0 ? '0' : d === 45 ? '-100%' : '-50%' }}>{d === 0 ? 'idag' : d === 45 ? '45 dagar' : `${d} dagar`}</span>)}
    </div>
  );
}
