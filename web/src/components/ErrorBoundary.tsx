import { Component, type ReactNode } from 'react';
import { IllusOffline } from './Illustrations';

/**
 * Fångar fel som skulle ge en vit sida. Visar en vänlig skärm med två vägar ut (försök igen, till startsidan) och rör aldrig data:
 * framsteg ligger på servern och i kön, inte i komponenternas tillstånd. Tryck på "Ladda om" laddar om hela appen.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error('Oväntat fel i gränssnittet', e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app">
        <main className="page tall shell-center" role="alert" data-testid="crash">
          <IllusOffline />
          <h1 className="auth-title">Något gick snett</h1>
          <p className="auth-sub">Det var inte ditt fel, och dina framsteg är sparade. Ladda om appen så är du snart igång igen.</p>
          <div className="auth-actions">
            <button className="btn-primary" type="button" onClick={() => window.location.reload()}>Ladda om</button>
            <a className="btn-ghost" href="/">Till startsidan</a>
          </div>
        </main>
      </div>
    );
  }
}
