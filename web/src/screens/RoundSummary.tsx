import { Link } from 'react-router-dom';
import { Almost, Check, FlameFill, Retry } from '../components/Icons';
import { Confetti, CountUp, ProgressRing } from '../ui';
import { useEffect, useState } from 'react';
import { GoalPlanCard } from '../components/GoalPlan';
import { loadLocal, shouldAsk } from '../lib/goalPlan';
import { haptics } from '../platform';
import { SyncBadge } from '../components/SyncBadge';
import { RoundRewardView } from '../components/RoundReward';
import { roundQuery } from '../lib/activeCollection';
import { thousands } from '../lib/format';
import { dayWord } from '../lib/game';
import type { RoundSummary as Sum, ServerOutcome } from '../lib/roundResult';
import type { Card, Mode, Rating, Stats, Achievement } from '../lib/types';

type RewardData = { stats: Stats | null; fresh: Achievement[] };

/**
 * Rundans slut som belöning (varv 2A): en ring med andelen rätt och siffran i mitten, rubrik, poängen stora, streaken som en flamma,
 * orden du lärde dig, och först sedan detaljerna (Din runda). Konfetti bara när minst hälften blev rätt, och aldrig vid reducerad rörelse.
 */
export function RoundDone({ cards, tally, outcomes, sum, reward, ready, first, mode, smart, focus, errorKind, onAgain }: {
  cards: Card[]; tally: Rating[]; outcomes: ServerOutcome[]; sum: Sum; reward: RewardData; ready: boolean; first: boolean; mode: Mode;
  smart: boolean; focus: 'hard' | null; errorKind: string | null; onAgain: () => void;
}) {
  const good = tally.filter((r) => r === 'good' || r === 'easy').length;
  const hard = tally.filter((r) => r === 'hard').length;
  const again = tally.filter((r) => r === 'again').length;
  const total = tally.length;
  const pct = total ? Math.round((good / total) * 100) : 0;
  // Orden som lärdes: nya meningar som blev rätt, och kort som steg i behärskning (utan dubbletter).
  const learned: string[] = [];
  cards.forEach((c, i) => {
    const r = tally[i];
    const o = outcomes[i];
    const up = !!o && o.masteryAfter !== undefined && o.masteryAfter > o.masteryBefore;
    if ((r === 'good' || r === 'easy') && (c.isNew || up) && !learned.includes(c.lemma)) learned.push(c.lemma);
  });
  const streak = reward.stats?.streak ?? 0;
  // Mål och plan (ADR 0024): bara efter första rundan, och bara om frågorna inte redan besvarats eller hoppats över på den här enheten.
  const [askGoal] = useState(() => first && shouldAsk(loadLocal()));
  useEffect(() => { if (pct >= 50) haptics.notification('success'); }, [pct]);
  const context = focus === 'hard' ? 'Extra övning' : smart ? 'Dagens runda' : errorKind ? 'Träna dina vanligaste fel' : null;
  const emblem = (
    <div className="done-emblem done-emblem-big">
      {pct >= 50 && <Confetti count={20} />}
      <ProgressRing value={pct} size={148} stroke={12}>
        <span className="done-score"><b><CountUp value={good} duration={900} delay={250} /></b><span>/{total}</span></span>
      </ProgressRing>
    </div>
  );

  if (first) {
    return (
      <main className="screen done-screen">
        <div className="center done-center">
          {emblem}
          <h1 className="title done-title" tabIndex={-1} data-focus-target="" data-testid="first-done">Snyggt, där satt den första rundan!</h1>
          <p className="done-line" data-testid="first-done-line">{good} av {total} rätt. {again === 0 ? 'Inga missar. ' : ''}Ord du missade kommer tillbaka snart, så att de fastnar.</p>
          {sum.points > 0 && (
            <div className="done-points" data-testid="first-points">
              <div className="done-big"><b><CountUp value={sum.points} format={thousands} duration={900} delay={450} /></b><span>poäng i första rundan</span></div>
            </div>
          )}
          <div className="done-chips" role="group" aria-label="Rundans resultat">
            <span className="done-chip good"><Check width={18} height={18} /><b>{good}</b> rätt</span>
            {hard > 0 && <span className="done-chip warn"><Almost width={18} height={18} /><b>{hard}</b> svåra</span>}
            {again > 0 && <span className="done-chip bad"><Retry width={18} height={18} /><b>{again}</b> missade</span>}
          </div>
          {sum.unconfirmed > 0 && <p className="muted done-small">{sum.unconfirmed} svar väntar på synk. Poäng visas när de är skickade.</p>}
          {ready && <RoundRewardView sum={sum} total={total} missed={again} data={reward} />}
          {askGoal && <GoalPlanCard />}
        </div>
        <div className="sticky-next done-actions">
          <Link to={`/runda/${mode}${roundQuery(null, { smart: true })}`} className="btn-primary" data-testid="first-next">Dagens runda</Link>
          <Link to="/" className="btn-ghost">Till startsidan</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="screen done-screen">
      <div className="center done-center">
        {emblem}
        <h1 className="title done-title" tabIndex={-1} data-focus-target="">Bra jobbat!</h1>
        <p className="muted done-context">{context}{context ? ' · ' : ''}{total} kort i rundan</p>

        <div className="done-points" data-testid="round-summary">
          <div className="done-big"><b><CountUp value={sum.points} format={thousands} duration={900} delay={450} /></b><span>poäng i rundan</span></div>
          <div className="done-levels"><b>{sum.levelUps}</b>{' '}<span>kort steg i nivå</span></div>
        </div>

        <div className="done-chips" role="group" aria-label="Rundans resultat">
          <span className="done-chip good"><Check width={18} height={18} /><b>{good}</b> rätt</span>
          <span className="done-chip warn"><Almost width={18} height={18} /><b>{hard}</b> svåra</span>
          <span className="done-chip bad"><Retry width={18} height={18} /><b>{again}</b> missade</span>
          {streak > 0 && <span className="done-chip streak flame-lit" data-testid="done-streak"><FlameFill width={18} height={18} /><b>{dayWord(streak)}</b> i rad</span>}
        </div>

        {sum.unconfirmed > 0 && <p className="muted done-small">{sum.unconfirmed} svar väntar på synk. Poäng och nivå visas när de är skickade.</p>}

        {learned.length > 0 && (
          <section className="learned" aria-labelledby="learned-h" data-testid="learned">
            <h2 className="eyebrow" id="learned-h">Orden du övade och lärde dig</h2>
            <ul className="learned-list">
              {learned.slice(0, 8).map((w) => <li key={w} lang="es" className="chip">{w}</li>)}
              {learned.length > 8 && <li className="chip more" lang="sv">+{learned.length - 8} till</li>}
            </ul>
          </section>
        )}

        {ready && <RoundRewardView sum={sum} total={total} missed={again} data={reward} />}
        <SyncBadge />
      </div>
      <div className="sticky-next done-actions">
        <button className="btn-primary" onClick={onAgain}>{focus === 'hard' ? 'Mer extra övning' : smart ? 'Dagens runda igen' : errorKind ? 'Mer träning på det här' : 'En runda till'}</button>
        <Link to="/" className="btn-ghost">Till startsidan</Link>
      </div>
    </main>
  );
}
