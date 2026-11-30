import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { getAuth } from '../lib/auth';
import { earnedIds, seedSeen, takeNew } from '../lib/achievementsSeen';
import { accuracy, dayWord, goalLine, levelLabel, roundReward, shieldsText, toNextText } from '../lib/game';
import { thousands } from '../lib/format';
import type { RoundSummary } from '../lib/roundResult';
import type { Achievement, Stats } from '../lib/types';
import { Medal } from './Icons';

/** Aktiv användare och kurs för sett-listan. */
function who(): { userId: string; courseId: number } | null {
  const a = getAuth();
  return a.user?.id ? { userId: a.user.id, courseId: a.me?.activeCourseId ?? 0 } : null;
}

/**
 * Vid rundans start: finns ingen lista över sedda prestationer på enheten sparas det som redan är uppnått som sett (utan firande).
 * Då firas efter rundan bara det rundan gav. Misslyckas anropet (offline) görs ingenting; då seedas listan efter rundan i stället och inget firas.
 */
export function seedAchievementBaseline(onBaseline?: (earned: string[]) => void): void {
  const w = who();
  if (!w) return;
  api.achievements().then((r) => { seedSeen(w.userId, w.courseId, r.items); onBaseline?.(earnedIds(r.items)); }).catch(() => undefined);
}

interface RewardData { stats: Stats | null; fresh: Achievement[] }

/**
 * Hämtar det rundans belöning behöver när rundan är slut: statistiken (poäng totalt, nivå, streak, dagens mål) och prestationerna.
 * Väntar tills rundans svar är bekräftade av servern (högst ett par sekunder), så att totalen räknar med sista svaret.
 * Misslyckas något visas helt enkelt mindre; sammanfattningen fungerar offline.
 */
export function useRoundReward(done: boolean, unconfirmed: number, baseline: string[] | null): { ready: boolean; data: RewardData } {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<RewardData>({ stats: null, fresh: [] });
  const [waited, setWaited] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!done) { started.current = false; setReady(false); setWaited(false); setData({ stats: null, fresh: [] }); return; }
    const t = setTimeout(() => setWaited(true), 2500);
    return () => clearTimeout(t);
  }, [done]);

  useEffect(() => {
    if (!done || started.current || (unconfirmed > 0 && !waited)) return;
    started.current = true;
    let live = true;
    void (async () => {
      const [s, a] = await Promise.allSettled([api.stats(), api.achievements()]);
      if (!live) return;
      const w = who();
      const fresh = a.status === 'fulfilled' && w ? takeNew(w.userId, w.courseId, a.value.items, baseline) : [];
      setData({ stats: s.status === 'fulfilled' ? s.value : null, fresh });
      setReady(true);
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, unconfirmed, waited]);

  return { ready, data };
}

/** Rundans belöning: träffsäkerhet, poäng och nivå, streak och dagens mål, nya prestationer. Lugn ton, ingen konfetti, ingen skuld. */
export function RoundRewardView({ sum, total, missed, data }: { sum: RoundSummary; total: number; missed: number; data: RewardData }) {
  const acc = accuracy(total, missed);
  const stats = data.stats;
  const reward = stats ? roundReward(stats.points.total, sum.points) : null;
  const [animate, setAnimate] = useState(false);
  // Baren startar på föregående nivåprocent och fylls till den nya (CSS-övergången är avstängd vid reducerad rörelse).
  useEffect(() => {
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const pct = reward ? (animate ? reward.toPct : reward.fromPct) : 0;

  return (
    <section className="reward" aria-labelledby="reward-h" data-testid="round-reward">
      <h2 className="eyebrow" id="reward-h">Din runda</h2>

      {data.fresh.map((a) => (
        <div className="r-block r-ach" key={a.id} data-testid="reward-achievement">
          <span className="ico"><Medal /></span>
          <div>
            <h3>Ny prestation: {a.name}</h3>
            <p>{a.description}</p>
          </div>
        </div>
      ))}

      {acc && <p className="r-line" data-testid="reward-accuracy">Träffsäkerhet: <b>{acc.text}</b></p>}

      {reward && (
        <div className="r-block" data-testid="reward-level">
          <div className="r-big" data-testid="reward-points">+{thousands(sum.points)} poäng</div>
          <div className="bar" role="progressbar" aria-label={`Framsteg på ${levelLabel(reward.levelAfter)}`} aria-valuetext={toNextText(reward.levelAfter)} aria-valuenow={reward.toPct} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${pct}%` }} />
          </div>
          <p className="r-line" data-testid="reward-next">
            {toNextText(reward.levelAfter)} <span className="muted">({levelLabel(reward.levelAfter)})</span>
          </p>
          {reward.leveledUp && <p className="r-line" data-testid="reward-levelup"><b>Ny nivå:</b> du är nu {levelLabel(reward.levelAfter).toLowerCase()}.</p>}
        </div>
      )}

      {stats && (
        <div className="r-block" data-testid="reward-streak">
          <p className="r-line">Streak: <b>{dayWord(stats.streak)}</b> i rad · {shieldsText(stats.shields)}</p>
          {goalLine(stats.goal) && <p className="r-line" data-testid="reward-goal">{goalLine(stats.goal)}</p>}
        </div>
      )}

      {!stats && <p className="muted r-line">Poäng, nivå och streak visas när du har nät igen.</p>}
    </section>
  );
}
