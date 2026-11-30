import { Link } from 'react-router-dom';
import { levelLabel, shieldsText, toNextText, weekDays, weekProgress } from '../lib/game';
import type { Stats } from '../lib/types';
import { Shield } from './Icons';
import { WeekDots } from './WeekDots';

/**
 * Kompakt block på Hem (tre rader, ingen ram): nivå, framsteg till nästa nivå, och veckan som prickar med "3 av 4 dagar denna vecka". Hela raden är en länk till
 * Statistik (där detaljerna finns) och har en sammanfattande etikett för skärmläsare; prickar och stapel är dekoration.
 */
export function GameStrip({ stats, weeklyDays, shields = false }: { stats: Stats; weeklyDays: number; shields?: boolean }) {
  const days = weekDays(stats.perDay, stats.shields.savedDays);
  const week = weekProgress(days, weeklyDays);
  const label = `${levelLabel(stats.level)}`;
  const toNext = toNextText(stats.level);
  return (
    <Link to="/statistik" className="game-strip" data-testid="game-strip" aria-label={`${label}. ${toNext}. ${week.text}.${shields ? ` ${shieldsText(stats.shields)}.` : ''} Öppnar statistik.`}>
      <span className="gs-title" data-testid="level-summary">{label}</span>
      <span className="gs-bar">
        <span className="bar thin" aria-hidden="true"><div style={{ width: `${stats.level.pct}%` }} /></span>
        <span className="gs-sub">{toNext}</span>
      </span>
      <span className="gs-week" data-testid="week-summary">
        <WeekDots days={days} hidden />
        <span className="gs-sub">{week.text}</span>
      </span>
      {shields && <span className="gs-week" data-testid="strip-shields"><Shield /><span className="gs-sub">{shieldsText(stats.shields)}</span></span>}
    </Link>
  );
}
