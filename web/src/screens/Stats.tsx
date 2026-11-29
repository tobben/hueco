import { useEffect, useState } from 'react';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { Calendar } from '../components/Icons';
import { thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import type { Stats as S } from '../lib/types';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export function Stats() {
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState('');
  const courseId = useAuth().me?.activeCourseId;
  useEffect(() => {
    api.stats().then(setS).catch((e: Error) => setError(e.message));
  }, [courseId]);

  const days = s?.perDay ?? [];
  const max = Math.max(1, ...days.map((d) => d.count));
  const first = days[0]?.date ? new Date(days[0].date + 'T12:00:00') : null;
  const todayCount = days[days.length - 1]?.count ?? 0;

  return (
    <Shell tall>
      <h1 className="title">Statistik</h1>
      {error && <div className="notice" role="alert">{error}</div>}
      {s && (
        <>
          <div className="tiles">
            <div className="tile"><b style={{ color: 'var(--accent-ink)' }}>{s.streak}</b><span>dagar i rad</span></div>
            <div className="tile"><b>{thousands(s.learnedLemmas)}</b><span>inlärda ord</span></div>
            <div className="tile"><b>{s.retentionPct == null ? "–" : `${s.retentionPct} %`}</b><span>minns (mål {s.targetRetentionPct})</span></div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="sec-title">Poäng</div>
            <div className="tiles" data-testid="points-tiles">
              <div className="tile"><b>{thousands(s.points.today)}</b><span>idag</span></div>
              <div className="tile"><b>{thousands(s.points.week)}</b><span>7 dagar</span></div>
              <div className="tile"><b>{thousands(s.points.total)}</b><span>totalt</span></div>
            </div>
          </div>

          <div className="card" style={{ padding: 16, gap: 12, borderRadius: 16 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
              <div className="sec-title">Repetitioner per dag</div>
              <div className="muted" style={{ fontSize: 12 }}>30 dagar</div>
            </div>
            <div className="bars" role="img" aria-label={`Stapeldiagram: repetitioner per dag de senaste 30 dagarna, idag ${todayCount}`}>
              {days.map((d, i) => (
                <div key={d.date} className={i === days.length - 1 ? 'today' : ''} style={{ height: Math.max(2, Math.round((d.count / max) * 110)) }} />
              ))}
            </div>
            <div className="row muted" style={{ justifyContent: 'space-between', fontSize: 12 }}>
              <span>{first ? `${first.getDate()} ${MONTHS[first.getMonth()]}` : ''}</span>
              <span>Idag · <b style={{ color: 'var(--text)' }}>{todayCount}</b></span>
            </div>
          </div>

          <div className="row" style={{ gap: 12, padding: '14px 16px', borderRadius: 14, border: '1px solid var(--border)' }}>
            <span className="muted"><Calendar /></span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 15 }}>I morgon</div>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{s.tomorrow.due} kort att repetera · {s.tomorrow.new} nya</div>
            </div>
          </div>

          {s.hardest.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="sec-title">Svårast just nu</div>
              <div className="chips">{s.hardest.map((h) => <span className="chip" key={h}>{h}</span>)}</div>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
