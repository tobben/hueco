import type { ReactNode } from 'react';
import { Wordmark } from '../ui';

/** Skal för publika kontosidor (glömt lösenord, länkar i mejl, e-postspärren): samma språk som inloggningen, utan bottennav. `art` är en illustration (components/Illustrations.tsx). */
export function PublicPage({ title, subtitle, art, children }: { title: string; subtitle?: string; art?: ReactNode; children: ReactNode }) {
  return (
    <div className="app">
      <main className="page tall auth auth-page">
        <div className="auth-brand"><Wordmark animate /></div>
        {art && <div className="auth-art">{art}</div>}
        <div className="auth-head">
          <h1 className="auth-title">{title}</h1>
          {subtitle && <p className="auth-sub">{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
