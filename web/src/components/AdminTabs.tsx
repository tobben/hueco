import { Link } from 'react-router-dom';
import './feedback.css';

/** Flikar överst på administratörens sidor: rapporter om meningar, feedback från användare och produktmått (ADR 0027). */
export function AdminTabs({ current }: { current: 'reports' | 'feedback' | 'metrics' }) {
  return (
    <nav className="fb-admin-tabs" aria-label="Administration">
      <Link to="/admin/rapporter" aria-current={current === 'reports' ? 'page' : undefined}>Rapporter</Link>
      <Link to="/admin/feedback" aria-current={current === 'feedback' ? 'page' : undefined} data-testid="admin-tab-feedback">Feedback</Link>
      <Link to="/admin/matt" aria-current={current === 'metrics' ? 'page' : undefined} data-testid="admin-tab-metrics">Mått</Link>
    </nav>
  );
}
