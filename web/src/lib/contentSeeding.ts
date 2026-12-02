import { useEffect, useRef, useState } from 'react';
import { api } from '../api';

/** Hur ofta klienten frågar servern medan innehållet laddas in. */
export const SEEDING_POLL_MS = 8000;

/**
 * Vid en tom databas laddar servern in innehållet i bakgrunden (`GET /about` → `content.seeding`, docs/CONTENT.md). Medan `enabled` är sant
 * frågar hooken servern och svarar `true` så länge inläsningen pågår. När den blivit klar anropas `onFinished` en gång (hämta om samlingarna,
 * slå upp ordet igen). Misslyckas anropet visas inget särskilt: skärmarna beter sig som förut.
 */
export function useContentSeeding(enabled: boolean, onFinished?: () => void): boolean {
  const [seeding, setSeeding] = useState(false);
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => {
    if (!enabled) { setSeeding(false); return; }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let was = false;
    const poll = () => {
      api.about()
        .then((a) => {
          if (!live) return;
          const now = a.content?.seeding === true;
          setSeeding(now);
          if (now) { was = true; timer = setTimeout(poll, SEEDING_POLL_MS); }
          else if (was) { was = false; finished.current?.(); }
        })
        .catch(() => { if (live && was) timer = setTimeout(poll, SEEDING_POLL_MS); });
    };
    poll();
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [enabled]);

  return enabled && seeding;
}
