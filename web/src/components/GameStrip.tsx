import { Link } from 'react-router-dom';
import { levelLabel, shieldsText, toNextText, weekDays, weekProgress } from '../lib/game';
import type { Stats } from '../lib/types';
import { Shield } from './Icons';
import { Icon } from '../ui';
import { WeekDots } from './WeekDots';

/**
 * Kompakt block på Hem (två rader, ingen ram): streak och nivå med framsteg till nästa nivå på samma rad, och veckan som prickar med "3 av 4 dagar denna vecka". Hela raden är en länk till
 * Statistik (där detaljerna finns) och har en sammanfattande etikett för skärmläsare; prickar och stapel är dekoration.
 */
export function GameStrip({ stats, weeklyDays, shields = false, streak }: { stats: Stats; weeklyDays: number; shields?: boolean; streak?: number }) {
  const days = weekDays(stats.perDay, stats.shields.savedDays);
  const week = weekProgress(days, weeklyDays);
  const label = `${levelLabel(stats.level)}`;
  const toNext = toNextText(stats.level);
  const streakText = streak === undefined ? '' : `${streak} ${streak === 1 ? 'dag' : 'dagar'}`;
  return (
    <Link to="/statistik" className="game-strip" data-testid="game-strip" aria-label={`${streakText ? `Streak: ${streakText}. ` : ''}${label}. ${toNext}. ${week.text}.${shields ? ` ${shieldsText(stats.shields)}.` : ''} Öppnar statistik.`}>
      <span className="gs-main">
        {streak !== undefined && <span className="streak" data-testid="streak"><Icon name="flame-fill" />{streakText}</span>}
        <span className="gs-level">
          <span className="gs-title" data-testid="level-summary">{label.split(' · ')[0]}{label.includes(' · ') && <span className="gs-name"> · {label.split(' · ').slice(1).join(' · ')}</span>}</span>
          <span className="bar thin" aria-hidden="true"><div style={{ width: `${stats.level.pct}%` }} /></span>
          <span className="gs-sub">{toNext}</span>
        </span>
      </span>
      <span className="gs-week" data-testid="week-summary">
        <WeekDots days={days} hidden />
        <span className="gs-sub">{week.text}</span>
      </span>
      {shields && <span className="gs-week" data-testid="strip-shields"><Shield /><span className="gs-sub">{shieldsText(stats.shields)}</span></span>}
    </Link>
  );
}
