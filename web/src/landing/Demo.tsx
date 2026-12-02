import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../ui';
import { Confetti } from '../ui/Confetti';
import { DEMO_CARDS, DEMO_LOOP_MS, DEMO_POINTS, DEMO_TIMELINE, demoAt, type DemoPhase } from './logic';
import { prefersReducedMotion, useInView } from './hooks';

/** En telefonram i ren CSS. Storleken styrs av `--pw` (bredd); allt inuti är i `em` och skalar med den. `crop` klipper ramen nedtill (för skärmbilder i rutnätet). */
export function Phone({ children, crop, className = '' }: { children: ReactNode; crop?: boolean; className?: string }) {
  return (
    <div className={`lp-phone${crop ? ' crop' : ''} ${className}`} aria-hidden="true">
      <div className="lp-phone-island" />
      <div className="lp-phone-screen">{children}</div>
    </div>
  );
}

const ORDER: DemoPhase[] = ['ask', 'pick', 'right', 'learn', 'out'];
const reached = (phase: DemoPhase, at: DemoPhase) => ORDER.indexOf(phase) >= ORDER.indexOf(at);

/** Autospelande mini-runda: faserna kommer ur `logic.ts`. Pausar utanför bild och när fliken är dold; vid reducerad rörelse en still bild (rätt svar, behärskning stiger). */
function useDemo(host: React.RefObject<HTMLElement | null>, still: boolean) {
  const reduce = prefersReducedMotion();
  const inView = useInView(host);
  const active = inView && !reduce && !still;
  const [s, setS] = useState<{ card: number; phase: DemoPhase }>({ card: still ? 1 : 0, phase: reduce || still ? 'learn' : 'ask' });
  useEffect(() => {
    if (!active) return;
    const start = performance.now();
    const marks = DEMO_TIMELINE.map((t) => t.at).concat(DEMO_LOOP_MS);
    let timer = 0;
    const tick = () => {
      const e = performance.now() - start;
      const next = demoAt(e);
      setS((p) => (p.card === next.card && p.phase === next.phase ? p : next));
      const inLoop = e % DEMO_LOOP_MS;
      const upcoming = marks.find((m) => m > inLoop + 1) ?? DEMO_LOOP_MS;
      timer = window.setTimeout(tick, Math.max(16, upcoming - inLoop + 4));
    };
    setS({ card: 0, phase: 'ask' });
    tick();
    return () => window.clearTimeout(timer);
  }, [active]);
  return s;
}

/** `still`: en stilla bild (rätt svar, behärskning stiger) i stället för den spelande rundan, till exempel i "Så ser det ut". */
export function RoundDemo({ still = false }: { still?: boolean }) {
  const host = useRef<HTMLDivElement | null>(null);
  const { card, phase } = useDemo(host, still);
  const c = DEMO_CARDS[card];
  const filled = reached(phase, 'right');
  const progress = (3 + card + (filled ? 1 : 0)) / 10;
  return (
    <div className="lp-demo" data-phase={phase} data-card={card} ref={host}>
      <div className="lp-d-top">
        <span className="lp-d-x"><Icon name="close" width={16} height={16} /></span>
        <div className="lp-d-bar"><i style={{ transform: `scaleX(${progress})` }} /></div>
        <span className="lp-d-streak"><Icon name="flame-fill" width={14} height={14} />12</span>
      </div>
      <div className="lp-d-meta"><Icon name="choice" width={14} height={14} /><span>Flerval</span><span className="lp-d-dot" />{c.track}</div>
      <div className="lp-d-card" key={card}>
        <p className="lp-d-sent" lang="es">
          {c.before}{' '}
          <span className={`lp-gap${filled ? ' filled' : ''}`}><span className="lp-gap-word">{c.answer}</span></span>{' '}
          {c.after}
        </p>
        <p className="lp-d-tr" lang="en">{c.translation}</p>
      </div>
      <div className="lp-d-stage">
        <div className="lp-d-options">
          {c.options.map((o) => (
            <span key={o} className={`lp-d-opt${o === c.answer && reached(phase, 'pick') ? ' hit' : ''}`} lang="es">{o}</span>
          ))}
        </div>
        <div className="lp-d-fb">
          {filled && !still && <Confetti count={12} />}
          <div className="lp-d-fb-head">
            <span className="lp-d-fb-ico"><Icon name="check-big" width={22} height={22} /></span>
            <div>
              <div className="lp-d-fb-title">Rätt!</div>
              <div className="lp-d-fb-pts">+{DEMO_POINTS} poäng</div>
            </div>
          </div>
          <div className="lp-d-mastery">
            <div className="lp-d-mastery-row"><span>Behärskning</span><b>{c.from * 25} → {c.to * 25} %</b></div>
            <div className="lp-d-steps">
              {[1, 2, 3, 4].map((n) => (
                <i key={n} className={n <= c.from ? 'was' : n === c.to ? 'gain' : 'todo'} />
              ))}
            </div>
          </div>
          <p className="lp-d-next">Du får se ordet igen precis innan du glömmer det.</p>
        </div>
      </div>
    </div>
  );
}
