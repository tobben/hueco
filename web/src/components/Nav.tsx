import { Link, NavLink } from 'react-router-dom';
import { Chart, Collections, Gear, Home } from './Icons';
import { Icon } from '../ui/Icon';
import { Q, useMedia } from '../lib/layout';
import { useRailStats } from '../lib/railStats';
import { levelLabel, toNextText } from '../lib/game';

/**
 * Appens huvudmeny. På smal skärm (under 600 px) är den bottenmenyn med tre flikar. Från 600 px blir samma element en sidolist (src/wide.css, "Varv 4B"):
 * loggan överst, flikarna, och längst ner en sammanfattning (streak, nivå) och Inställningar. Det extra (logga, sammanfattning, Inställningar) är dolt
 * med `display: none` under 600 px, så bottenmenyn är oförändrad. `railOnly`: skärmar som aldrig har bottenmeny (Inställningar) visar bara sidolisten.
 */
export function Nav({ railOnly = false }: { railOnly?: boolean }) {
  const rail = useMedia(Q.tablet);
  const stats = useRailStats(rail);
  return (
    <nav className={railOnly ? 'nav rail-only' : 'nav'} aria-label="Huvudmeny">
      <div className="nav-brand logo" aria-hidden="true">hueco<span>_</span></div>
      <NavLink to="/" end><Home />Hem</NavLink>
      <NavLink to="/samlingar"><Collections />Samlingar</NavLink>
      <NavLink to="/statistik"><Chart />Statistik</NavLink>
      <div className="nav-foot">
        {stats && (
          <Link to="/statistik" className="nav-sum" data-testid="rail-summary"
            aria-label={`${stats.streak} ${stats.streak === 1 ? 'dag' : 'dagar'} i rad. ${levelLabel(stats.level)}. ${toNextText(stats.level)}. Öppnar statistik.`}>
            <span className="nav-streak"><Icon name="flame-fill" width={16} height={16} /><b className="num">{stats.streak}</b><span className="nav-streak-d">{stats.streak === 1 ? 'dag' : 'dagar'}</span></span>
            <span className="nav-lvl">
              <span className="nav-lvl-t">{levelLabel(stats.level)}</span>
              <span className="bar thin" aria-hidden="true"><div style={{ width: `${stats.level.pct}%` }} /></span>
              <span className="nav-lvl-s">{toNextText(stats.level)}</span>
            </span>
          </Link>
        )}
        <NavLink to="/installningar" className="nav-set"><Gear />Inställningar</NavLink>
      </div>
    </nav>
  );
}
