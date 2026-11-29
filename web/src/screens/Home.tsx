import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { Arrow, Flame, Gear } from '../components/Icons';
import { SyncBadge } from '../components/SyncBadge';
import { dayPart, greeting, milestone, thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import { cacheSet, sessionCacheKey } from '../lib/queue';
import { updateSettings, useSettings } from '../lib/settings';
import type { CollectionInfo, Mode, Stats } from '../lib/types';

const MODES: { id: Mode; label: string }[] = [
  { id: 'choice', label: 'Flerval' },
  { id: 'type', label: 'Skriv' },
  { id: 'listen', label: 'Lyssna' }
];

export function Home() {
  const s = useSettings();
  const auth = useAuth();
  const courseId = auth.me?.activeCourseId;
  const nav = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);
  const [cols, setCols] = useState<CollectionInfo[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.stats().then(setStats).catch((e: Error) => setError(e.message));
    api.collections().then(setCols).catch(() => undefined);
  }, [courseId]);

  // Hämta rundan i förväg så att den går att spela offline.
  useEffect(() => {
    api.session(s.mode, 10).then((r) => cacheSet(sessionCacheKey(s.mode), r)).catch(() => undefined);
  }, [s.mode, courseId]);

  const goal = stats ? milestone(stats.learnedLemmas) : 500;
  const pct = stats ? Math.min(100, Math.round((stats.learnedLemmas / goal) * 100)) : 0;
  const first = (auth.me?.displayName ?? auth.user?.displayName ?? '').trim();
  const modes = s.sound ? MODES : MODES.filter((m) => m.id !== 'listen');

  // Ljud av: ett sparat Lyssna-val faller tillbaka på Flerval.
  useEffect(() => {
    if (!s.sound && s.mode === 'listen') updateSettings({ mode: 'choice' });
  }, [s.sound, s.mode]);

  return (
    <Shell>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="logo">hueco<span>_</span></div>
        <Link to="/installningar" className="icon-btn" aria-label="Inställningar"><Gear /></Link>
      </div>

      <div>
        <div className="muted" style={{ fontSize: 14 }}>{dayPart()}</div>
        <h1 className="hello">{greeting()}{first ? <>,<br />{first}.</> : '.'}</h1>
      </div>

      <SyncBadge />
      {error && <div className="notice" role="alert">{error}</div>}

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="eyebrow">Dagens runda</div>
            <div className="row" style={{ gap: 20, marginTop: 10, alignItems: 'flex-start' }}>
              <div><div className="big-num">{stats?.today.dueRemaining ?? '–'}</div><div className="muted" style={{ fontSize: 13, marginTop: 4 }}>att repetera</div></div>
              <div><div className="big-num" style={{ color: 'var(--accent-ink)' }}>{stats?.today.newRemaining ?? '–'}</div><div className="muted" style={{ fontSize: 13, marginTop: 4 }}>nya meningar</div></div>
            </div>
          </div>
          <div className="streak"><Flame />{stats?.streak ?? 0} {stats?.streak === 1 ? 'dag' : 'dagar'}</div>
        </div>
        <div className="seg" role="group" aria-label="Spelläge" style={{ gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }}>
          {modes.map((m) => (
            <button key={m.id} aria-pressed={s.mode === m.id} onClick={() => updateSettings({ mode: m.id })}>{m.label}</button>
          ))}
        </div>
        <button className="btn-primary" onClick={() => nav(`/runda/${s.mode}`)}>Starta runda · 10 kort <Arrow /></button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div className="sec-title">Inlärda ord</div>
          <div className="muted" style={{ fontSize: 13 }}>mot {thousands(goal)}</div>
        </div>
        <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 28, fontWeight: 600 }}>{stats ? thousands(stats.learnedLemmas) : '–'}</span>
          {stats && <span style={{ fontSize: 13, color: 'var(--good)' }}>+{stats.learnedThisWeek} denna vecka</span>}
        </div>
        <div className="bar" role="progressbar" aria-label="Framsteg mot nästa milstolpe" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
      </div>

      <div>
        <div className="sec-title" style={{ marginBottom: 8 }}>Samlingar</div>
        {cols.map((c) => (
          <div className="list-row" key={c.slug}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15 }}>{c.name}</div>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{thousands(c.seen)} av {thousands(c.total)} meningar</div>
            </div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{c.total ? Math.round((c.seen / c.total) * 100) : 0} %</div>
          </div>
        ))}
      </div>
    </Shell>
  );
}
