/**
 * Appens livscykel. iOS suspenderar en bakgrundsapp helt (timers och nätverk fryser) och kan lägga sidan i bfcache, så en
 * "återupptagen" app får varken `load` eller `online`. Det som går att lita på är `visibilitychange` och `pageshow`.
 * Här samlas de till två enkla händelser: `resume` (appen är synlig igen) och `suspend` (appen lämnar förgrunden).
 */
export type LifecycleReason = 'visible' | 'pageshow' | 'focus' | 'online';

interface Target {
  addEventListener(type: string, fn: (e: Event) => void): void;
  removeEventListener(type: string, fn: (e: Event) => void): void;
}
interface Doc extends Target {
  visibilityState?: string;
}

export interface LifecycleSources {
  win: Target | undefined;
  doc: Doc | undefined;
  now: () => number;
}

const defaults = (): LifecycleSources => ({
  win: typeof window !== 'undefined' ? (window as unknown as Target) : undefined,
  doc: typeof document !== 'undefined' ? (document as unknown as Doc) : undefined,
  now: () => Date.now()
});

/** Samtidiga återupptagningar (visibilitychange + pageshow + focus kommer ofta tätt) slås ihop till en. */
export const RESUME_DEBOUNCE_MS = 750;

export interface Lifecycle {
  /** Anropas när appen blir synlig igen. `awayMs` är hur länge den var borta (0 om okänt). Returnerar en avregistrering. */
  onResume(fn: (info: { reason: LifecycleReason; awayMs: number }) => void): () => void;
  /** Anropas när appen går till bakgrunden eller sidan göms (pagehide). */
  onSuspend(fn: () => void): () => void;
  /** Bara för tester och rivning. */
  dispose(): void;
}

export function createLifecycle(src: Partial<LifecycleSources> = {}): Lifecycle {
  const { win, doc, now } = { ...defaults(), ...src };
  const resumeFns = new Set<(info: { reason: LifecycleReason; awayMs: number }) => void>();
  const suspendFns = new Set<() => void>();
  let hiddenAt: number | null = null;
  let lastResume = -Infinity;

  const hidden = () => {
    if (hiddenAt === null) hiddenAt = now();
    suspendFns.forEach((f) => f());
  };
  const resume = (reason: LifecycleReason) => {
    const t = now();
    if (t - lastResume < RESUME_DEBOUNCE_MS) return;
    lastResume = t;
    const awayMs = hiddenAt === null ? 0 : t - hiddenAt;
    hiddenAt = null;
    resumeFns.forEach((f) => f({ reason, awayMs }));
  };

  const onVisibility = () => (doc?.visibilityState === 'hidden' ? hidden() : resume('visible'));
  const onPageShow = (e: Event) => { if ((e as Event & { persisted?: boolean }).persisted) resume('pageshow'); };
  const onPageHide = () => hidden();
  const onFocus = () => resume('focus');
  const onOnline = () => resume('online');

  doc?.addEventListener('visibilitychange', onVisibility);
  win?.addEventListener('pageshow', onPageShow);
  win?.addEventListener('pagehide', onPageHide);
  win?.addEventListener('focus', onFocus);
  win?.addEventListener('online', onOnline);

  return {
    onResume(fn) {
      resumeFns.add(fn);
      return () => resumeFns.delete(fn);
    },
    onSuspend(fn) {
      suspendFns.add(fn);
      return () => suspendFns.delete(fn);
    },
    dispose() {
      doc?.removeEventListener('visibilitychange', onVisibility);
      win?.removeEventListener('pageshow', onPageShow);
      win?.removeEventListener('pagehide', onPageHide);
      win?.removeEventListener('focus', onFocus);
      win?.removeEventListener('online', onOnline);
      resumeFns.clear();
      suspendFns.clear();
    }
  };
}

export const lifecycle: Lifecycle = createLifecycle();
