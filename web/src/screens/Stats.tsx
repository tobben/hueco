import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { Calendar } from '../components/Icons';
import { ProgressCharts } from '../components/ProgressCharts';
import { thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import { cefrLabel, estimateText } from '../lib/learning';
import type { PlacementResult, Stats as S } from '../lib/types';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export function Stats() {
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState<PlacementResult[]>([]);
  const courseId = useAuth().me?.activeCourseId;
  useEffect(() => {
    setError(false);
    api.stats(true).then(setS).catch(() => setError(true));
    api.placementResults().then(setHistory).catch(() => setHistory([]));
  }, [courseId, attempt]);

  const days = s?.perDay ?? [];
  const max = Math.max(1, ...days.map((d) => d.count));
  const first = days[0]?.date ? new Date(days[0].date + 'T12:00:00') : null;
  const todayCount = days[days.length - 1]?.count ?? 0;

  return (
    <Shell tall>
      <h1 className="title">Statistik</h1>
      {error && !s && <LoadError message="Kunde inte hämta statistiken. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}
      {s && (
        <>
          <div className="tiles">
            <div className="tile"><b style={{ color: 'var(--accent-ink)' }}>{s.streak}</b><span>dagar i rad</span></div>
            <div className="tile"><b>{thousands(s.learnedLemmas)}</b><span>inlärda ord</span></div>
            <div className="tile"><b>{s.retentionPct == null ? "–" : `${s.retentionPct} %`}</b><span>minns (mål {s.targetRetentionPct})</span></div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 className="sec-title">Poäng</h2>
            <div className="tiles" data-testid="points-tiles">
              <div className="tile"><b>{thousands(s.points.today)}</b><span>idag</span></div>
              <div className="tile"><b>{thousands(s.points.week)}</b><span>7 dagar</span></div>
              <div className="tile"><b>{thousands(s.points.total)}</b><span>totalt</span></div>
            </div>
          </div>

          <div className="card" style={{ padding: 16, gap: 12, borderRadius: 16 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2 className="sec-title">Repetitioner per dag</h2>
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

          <ProgressCharts weeks={s.perWeek} />

          <div className="row" style={{ gap: 12, padding: '14px 16px', borderRadius: 14, border: '1px solid var(--border)' }}>
            <span className="muted"><Calendar /></span>
            <div style={{ flex: 1 }}>
              <h2 style={{ fontSize: 15, fontWeight: 400 }}>I morgon</h2>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{s.tomorrow.due} kort att repetera · {s.tomorrow.new} nya</div>
            </div>
          </div>

          {history.length > 0 && (
            <div className="card" style={{ padding: 16, gap: 10, borderRadius: 16 }} data-testid="placement-history">
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2 className="sec-title">Dina placeringstest</h2>
                <Link to="/placering" className="btn-text">Gör om</Link>
              </div>
              <div className="muted" style={{ fontSize: 13 }}>Senaste: <b style={{ color: 'var(--text)' }}>{estimateText(history[0].estimatedVocabulary)}</b> · {cefrLabel(history[0].cefr)}. Siffrorna är uppskattningar.</div>
              <ul className="history-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <span>{new Date(h.takenAt).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    <span><b>{estimateText(h.estimatedVocabulary)}</b> · {h.cefr}{h.partial ? ' (nedre gräns)' : ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {s.hardest.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h2 className="sec-title">Svårast just nu</h2>
              <div className="chips">{s.hardest.map((h) => <span className="chip" lang="es" key={h}>{h}</span>)}</div>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
