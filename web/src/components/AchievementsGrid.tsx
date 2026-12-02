import { useState } from 'react';
import { Lock } from './Icons';
import { AchIcon } from './IconsPolish';
import { ProgressBar, ProgressRing, Sheet } from '../ui';
import { achievementPct, sortAchievements } from '../lib/statsView';
import type { Achievement, Achievements } from '../lib/types';

/** Så många uppnådda respektive nästa prestationer som förhandsvisas på smal skärm. */
const PREVIEW_EARNED = 4;
const PREVIEW_NEXT = 4;

const dateText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });

/** Status som text, så att ingenting bärs av färg eller ikon ensam: "Uppnådd 2 dec 2026", "Låst · 12 av 30". */
export function achievementStatus(a: Achievement): string {
  return a.earned ? (a.earnedOn ? `Uppnådd ${dateText(a.earnedOn)}` : 'Uppnådd') : a.progress > 0 && a.target > 1 ? `Låst · ${a.progress} av ${a.target}` : 'Låst';
}

function Badge({ a, size }: { a: Achievement; size: number }) {
  const pct = achievementPct(a);
  return (
    <span className={`ach-badge${a.earned ? ' on' : ''}`}>
      <ProgressRing value={a.earned ? 100 : pct} size={size} stroke={size > 56 ? 6 : 4}>
        <span className={`ach-ico${a.earned ? ' on' : ''}`} data-ach={a.id}>{a.earned ? <AchIcon id={a.id} size={size * 0.5} /> : <Lock width={size * 0.4} height={size * 0.4} />}</span>
      </ProgressRing>
    </span>
  );
}

/**
 * Prestationer som ett rutnät (varv 2B): uppnådda först (senaste överst), sedan de låsta med mest gjort först. Varje ruta är en knapp
 * som öppnar ett Sheet med förklaringen och hur långt man kommit. Ikonen är dekoration; namn och status står som text (visuellt dold status i rutan).
 */
export function AchievementsGrid({ ach }: { ach: Achievements }) {
  const [open, setOpen] = useState<Achievement | null>(null);
  const [all, setAll] = useState(false);
  const items = sortAchievements(ach.items);
  // Smal skärm (varv 6A): en förhandsvisning av de fyra senaste uppnådda och de fyra närmaste; resten ligger i "Visa alla"-arket. Bred skärm visar alla (CSS).
  const preview = new Set([...items.filter((a) => a.earned).slice(0, PREVIEW_EARNED), ...items.filter((a) => !a.earned).slice(0, PREVIEW_NEXT)].map((a) => a.id));
  const rest = items.length - preview.size;
  return (
    <section className="card st-section" data-testid="achievements" aria-labelledby="ach-h">
      <div className="st-head">
        <h2 className="sec-title" id="ach-h">Prestationer</h2>
        <span className="muted st-count" data-testid="ach-count">{ach.earned} av {ach.total}</span>
      </div>
      <ul className="ach-grid">
        {items.map((a) => (
          <li key={a.id} className={`ach${a.earned ? '' : ' locked'}${preview.has(a.id) ? '' : ' ach-extra'}`} data-testid={`ach-${a.id}`} data-earned={a.earned}>
            <button type="button" className="ach-tile" onClick={() => setOpen(a)} aria-haspopup="dialog">
              <Badge a={a} size={52} />
              <span className="ach-name">{a.name}</span>
              <span className="sr-only">{achievementStatus(a)}</span>
            </button>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" className="btn-ghost ach-all" data-testid="ach-all" aria-haspopup="dialog" onClick={() => setAll(true)}>Visa alla {items.length}</button>
      )}
      {all && (
        <Sheet onClose={() => setAll(false)} labelledBy="ach-all-h" testId="ach-all-sheet" backdropTestId="ach-all-backdrop">
          {(close) => (
            <div className="ach-all-sheet">
              <h2 id="ach-all-h" className="ach-sheet-name">Alla prestationer · {ach.earned} av {ach.total}</h2>
              <ul className="ach-all-list">
                {items.map((a) => (
                  <li key={a.id}>
                    <button type="button" className={`ach-row${a.earned ? '' : ' locked'}`} data-testid={`ach-all-${a.id}`} onClick={() => { setAll(false); setOpen(a); }} aria-haspopup="dialog">
                      <Badge a={a} size={40} />
                      <span className="ach-row-main"><b>{a.name}</b><span className="muted">{achievementStatus(a)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn-ghost" onClick={close}>Stäng</button>
            </div>
          )}
        </Sheet>
      )}
      {open && (
        <Sheet onClose={() => setOpen(null)} labelledBy="ach-sheet-h" testId="ach-sheet" backdropTestId="ach-sheet-backdrop">
          {(close) => (
            <div className="ach-sheet">
              <Badge a={open} size={84} />
              <h2 id="ach-sheet-h" className="ach-sheet-name">{open.name}</h2>
              <p className="ach-sheet-d" data-testid="ach-sheet-desc">{open.description}</p>
              <p className="ach-sheet-s" data-testid="ach-sheet-status">{achievementStatus(open)}</p>
              {!open.earned && open.target > 1 && (
                <ProgressBar value={achievementPct(open)} label={`Hur långt du kommit med ${open.name}`} valueText={`${open.progress} av ${open.target}`} />
              )}
              <button type="button" className="btn-ghost" onClick={close}>Stäng</button>
            </div>
          )}
        </Sheet>
      )}
    </section>
  );
}
