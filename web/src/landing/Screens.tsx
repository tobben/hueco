import { Badge, Icon, ProgressBar, ProgressRing } from '../ui';
import { WeekDots } from '../components/WeekDots';
import type { WeekDay } from '../lib/game';
import { LADDER, sv } from './logic';

/** Skärmbilder till rutnätet. Byggda av appens egna delar (Badge, ProgressBar, ProgressRing, WeekDots, Icon) och dess tokens, med exempeldata (sidan säger det). Dekorativa: rubriken bredvid bär budskapet. */

export function ScreenToday() {
  return (
    <div className="lp-s">
      <div className="lp-s-top"><span className="lp-s-h">Hej!</span><span className="lp-d-streak"><Icon name="flame-fill" width={14} height={14} />12</span></div>
      <div className="lp-s-hero">
        <div className="lp-s-eyebrow">Dagens runda</div>
        <div className="lp-s-big">10 kort</div>
        <ul className="lp-s-reasons">
          <li><span className="lp-s-ico"><Icon name="replay" width={14} height={14} /></span>6 att repetera</li>
          <li><span className="lp-s-ico"><Icon name="target" width={14} height={14} /></span>2 svaga punkter</li>
          <li><span className="lp-s-ico"><Icon name="sparkle" width={14} height={14} /></span>2 nya ord</li>
        </ul>
        <div className="lp-s-btn">Starta</div>
      </div>
      <div className="lp-s-card lp-s-goal-card">
        <div className="lp-s-trow"><span>Dagens mål</span><b>60 av 100 poäng</b></div>
        <ProgressBar value={60} thin label="Dagens mål, exempel" />
      </div>
      <div className="lp-s-row"><span className="lp-s-shield"><Icon name="shield" width={14} height={14} />Streakskydd 2</span><WeekDots hidden days={WEEK} /></div>
    </div>
  );
}

export const WEEK: WeekDay[] = ['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön'].map((short, i) => ({
  date: `2026-01-${String(5 + i).padStart(2, '0')}`, name: short, short,
  played: [0, 1, 3, 4].includes(i), saved: i === 2, today: i === 4, future: i > 4
}));

/** Den uppmätta täckningskurvan (ADR 0012) som punkter: antal vanligaste grundformer mot andel av texten. */
const CURVE: Array<[number, number]> = [[50, 56.2], [525, 80], [1000, 85], [2008, 90], [4772, 95]];
/** Täckningskurvan med målen 80, 90 och 95 procent (används i telefonens Statistik och i surfplattans). */
export function CoverageCurve() {
  const w = 220, h = 96, x0 = 6, x1 = w - 6;
  const X = (words: number) => x0 + (Math.log(words / 30) / Math.log(6000 / 30)) * (x1 - x0);
  const Y = (pct: number) => h - 8 - ((pct - 45) / 55) * (h - 22);
  const d = CURVE.map(([a, b], i) => `${i ? 'L' : 'M'}${X(a).toFixed(1)} ${Y(b).toFixed(1)}`).join('');
  return (
    <>
      <svg viewBox={`0 0 ${w} ${h}`} className="lp-s-curve" role="presentation">
        {[80, 90, 95].map((p) => <line key={p} x1={x0} x2={x1} y1={Y(p)} y2={Y(p)} className="lp-s-goal" />)}
        <path d={d} className="lp-s-line" />
        <circle cx={X(90)} cy={Y(62)} r="4.5" className="lp-s-you" />
      </svg>
      <div className="lp-s-goals">{LADDER.slice(1).map((r) => <span key={r.pct}><b>{r.pct} %</b><small>{sv(r.words < 1000 ? r.words : Math.round(r.words / 100) * 100)} ord</small></span>)}</div>
    </>
  );
}
export function ScreenStats() {
  return (
    <div className="lp-s">
      <div className="lp-s-top"><span className="lp-s-h">Statistik</span></div>
      <div className="lp-s-card lp-s-cover">
        <ProgressRing value={62} size={68} stroke={8}><span className="lp-s-ringnum">62<small>%</small></span></ProgressRing>
        <div>
          <div className="lp-s-eyebrow">Du förstår ca</div>
          <div className="lp-s-big">62 % <span className="lp-s-sm">av vanlig spanska</span></div>
        </div>
      </div>
      <div className="lp-s-card"><CoverageCurve /></div>
    </div>
  );
}

const TRACKS: Array<[string, number]> = [['Pretérito indefinido', 72], ['Imperfecto', 54], ['Presente de subjuntivo', 31], ['ser och estar', 63]];
export function ScreenGrammar() {
  return (
    <div className="lp-s">
      <div className="lp-s-top"><span className="lp-s-h">Grammatik</span><Badge tone="accent">10 spår</Badge></div>
      <ul className="lp-s-tracks">
        {TRACKS.map(([name, v]) => (
          <li key={name}>
            <div className="lp-s-trow"><span>{name}</span><b>{v} %</b></div>
            <ProgressBar value={v} thin label={`${name}, exempel`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const FORMS: Array<[string, string]> = [['yo', 'tengo'], ['tú', 'tienes'], ['él', 'tiene'], ['nosotros', 'tenemos']];
export function ScreenConjugate() {
  return (
    <div className="lp-s">
      <div className="lp-s-top"><span className="lp-s-h">Böj verbet</span><Badge tone="neutral">presente</Badge></div>
      <div className="lp-s-verb" lang="es">tener</div>
      <ul className="lp-s-forms" lang="es">
        {FORMS.map(([p, f], i) => (
          <li key={p}><span className="lp-s-pron">{p}</span>{i === 0 ? <span className="lp-gap filled"><span className="lp-gap-word">{f}</span></span> : <span className="lp-s-form">{f}</span>}</li>
        ))}
      </ul>
    </div>
  );
}

export function ScreenWeek() {
  return (
    <div className="lp-s">
      <div className="lp-s-top"><span className="lp-s-h">Så gick din vecka</span></div>
      <div className="lp-s-card lp-s-center">
        <WeekDots days={WEEK} labels />
      </div>
      <div className="lp-s-stats">
        <div><b>86</b><small>svar</small></div>
        <div><b>14</b><small>nya ord</small></div>
        <div><b>+3</b><small>procentenheter</small></div>
      </div>
    </div>
  );
}

export function ScreenLookup() {
  return (
    <div className="lp-s">
      <p className="lp-s-sent" lang="es">Ayer <span className="lp-gap filled"><span className="lp-gap-word">vimos</span></span> una película.</p>
      <div className="lp-s-sheet">
        <div className="lp-s-grab" />
        <div className="lp-s-word" lang="es">vimos</div>
        <div className="lp-s-pos">böjning av <b lang="es">ver</b> · verb</div>
        <div className="lp-s-gloss" lang="en">to see, to watch</div>
        <div className="lp-s-src">Wiktionary, CC BY-SA 3.0</div>
      </div>
    </div>
  );
}

/** Streak med streakskydd: stor flamma, skydden och veckan med en räddad dag (streckad ring). */
export function StreakVisual() {
  return (
    <div className="lp-streakv">
      <div className="lp-streakv-top">
        <span className="lp-streakv-flame"><Icon name="flame-fill" width={34} height={34} /></span>
        <div><div className="lp-streakv-n">12</div><div className="lp-streakv-l">dagars streak</div></div>
        <span className="lp-streakv-shields"><Icon name="shield" width={16} height={16} />2 streakskydd</span>
      </div>
      <WeekDots hidden labels days={WEEK} />
      <p className="lp-streak-note"><span className="lp-dash" />Streckad ring: dagen räddades av ett streakskydd</p>
    </div>
  );
}
