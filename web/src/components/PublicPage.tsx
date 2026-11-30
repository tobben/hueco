import type { ReactNode } from 'react';

/** Skal för publika kontosidor (glömt lösenord, länkar i mejl): samma språk som inloggningen, utan bottennav. */
export function PublicPage({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="app">
      <main className="page tall auth">
        <div className="logo">hueco<span>_</span></div>
        <div>
          <h1 className="title">{title}</h1>
          {subtitle && <p className="muted" style={{ marginTop: 6, fontSize: '0.8235rem' }}>{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
