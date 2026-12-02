import { Component, type ReactNode } from 'react';
import { IllusOffline } from './Illustrations';
import { hardRefresh, updates } from '../platform';

/** Felet när en skärms chunk inte gick att hämta (offline, eller en ny version har tagit bort den gamla filen). */
export function isChunkError(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /dynamically imported module|Importing a module script failed|error loading dynamically|Loading chunk|Loading CSS chunk|Unable to preload CSS|Failed to fetch dynamically/i.test(m);
}

/**
 * "Ladda om": finns en ny version nedladdad (service worker väntar) tas den i bruk. Annars, vid ett chunkfel, görs en hård uppdatering
 * (rensa skalet, avregistrera workern, ladda om) om servern svarar: en saknad chunk efter en deploy betyder att skalet är gammalt.
 * Svarar inte servern (offline) laddas sidan bara om, så att det som finns i cachen inte rensas i onödan.
 */
export async function reloadApp(chunk = false): Promise<void> {
  try {
    if (updates.getState().available) return await updates.apply();
    if (chunk) {
      const r = await fetch('/sw.js', { cache: 'no-store' });
      if (r.ok) return await hardRefresh();
    }
  } catch { /* faller tillbaka på vanlig omladdning */ }
  window.location.reload();
}

/**
 * Fångar fel som skulle ge en vit sida. Visar en vänlig skärm med två vägar ut (försök igen, till startsidan) och rör aldrig data:
 * framsteg ligger på servern och i kön, inte i komponenternas tillstånd. Tryck på "Ladda om" laddar om hela appen.
 * Ändras `resetKey` (sidan byts) försvinner felet, så att ett trasigt val av skärm inte låser resten av appen.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { failed: boolean; chunk: boolean }> {
  state = { failed: false, chunk: false };
  static getDerivedStateFromError(e: unknown) { return { failed: true, chunk: isChunkError(e) }; }
  componentDidCatch(e: unknown) {
    console.error('Oväntat fel i gränssnittet', e);
    // En saknad chunk betyder ofta att en ny version är på väg: be service workern titta efter den, så att "Ladda om" tar den nya i bruk.
    if (isChunkError(e)) void updates.checkNow();
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false, chunk: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const chunk = this.state.chunk;
    return (
      <div className="app">
        <main className="page tall shell-center" role="alert" data-testid="crash" data-kind={chunk ? 'chunk' : 'error'}>
          <IllusOffline />
          <h1 className="auth-title">{chunk ? 'Sidan kunde inte hämtas' : 'Något gick snett'}</h1>
          <p className="auth-sub">
            {chunk
              ? 'Kolla nätet, eller så har appen precis uppdaterats. Ladda om så hämtas den senaste versionen. Dina framsteg är sparade.'
              : 'Det var inte ditt fel, och dina framsteg är sparade. Ladda om appen så är du snart igång igen.'}
          </p>
          <div className="auth-actions">
            <button className="btn-primary" type="button" onClick={() => void reloadApp(chunk)}>Ladda om</button>
            <a className="btn-ghost" href="/">Till startsidan</a>
          </div>
        </main>
      </div>
    );
  }
}
