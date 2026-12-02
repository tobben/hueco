import { Link } from 'react-router-dom';
import './feedback.css';

/** Flikar överst på administratörens sidor: rapporter om meningar och feedback från användare. */
export function AdminTabs({ current }: { current: 'reports' | 'feedback' }) {
  return (
    <nav className="fb-admin-tabs" aria-label="Administration">
      <Link to="/admin/rapporter" aria-current={current === 'reports' ? 'page' : undefined}>Rapporter</Link>
      <Link to="/admin/feedback" aria-current={current === 'feedback' ? 'page' : undefined} data-testid="admin-tab-feedback">Feedback</Link>
    </nav>
  );
}
