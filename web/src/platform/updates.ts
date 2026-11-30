/**
 * Uppdatering av den installerade appen (service worker). iOS-hemskärmsappar kollar sällan efter nya versioner på egen hand
 * (appen suspenderas i stället för att startas om), så vi:
 *  - kollar efter ny version när appen återupptas och med jämna mellanrum medan den är öppen,
 *  - visar "Ny version finns" i stället för att ladda om mitt i en runda (registerType 'prompt'),
 *  - låter användaren ladda om när det passar; en halvfärdig runda sparas efter varje svar och tas upp igen.
 */
export interface UpdateState {
  /** En ny version är nedladdad och väntar på att tas i bruk. */
  available: boolean;
}

export interface RegistrationLike {
  update(): Promise<unknown>;
}

export interface UpdateChannel {
  getState(): UpdateState;
  onChange(fn: () => void): () => void;
  /** Anropas av registreringen när en ny version väntar. */
  markAvailable(apply: (reload?: boolean) => Promise<void>): void;
  setRegistration(reg: RegistrationLike | undefined): void;
  /** Kollar efter ny version nu. Svarar sant om anropet gick (false vid fel/offline). */
  checkNow(): Promise<boolean>;
  /** Tar den nya versionen i bruk och laddar om sidan. Gör inget om ingen väntar. */
  apply(): Promise<void>;
  /** Dölj prompten till nästa gång en ny version hittas (appen laddas ändå om vid nästa kallstart). */
  dismiss(): void;
}

export function createUpdateChannel(): UpdateChannel {
  let state: UpdateState = { available: false };
  let applyFn: ((reload?: boolean) => Promise<void>) | null = null;
  let reg: RegistrationLike | undefined;
  const listeners = new Set<() => void>();
  const set = (available: boolean) => {
    if (state.available === available) return;
    state = { available };
    listeners.forEach((l) => l());
  };
  return {
    getState: () => state,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    markAvailable(apply) {
      applyFn = apply;
      set(true);
    },
    setRegistration(r) {
      reg = r;
    },
    async checkNow() {
      if (!reg) return false;
      try {
        await reg.update();
        return true;
      } catch {
        return false; // offline eller servern nere: inget fel för användaren
      }
    },
    async apply() {
      if (!applyFn) return;
      await applyFn(true);
    },
    dismiss() {
      set(false);
    }
  };
}

export const updates: UpdateChannel = createUpdateChannel();

/** Hur ofta en öppen app kollar efter ny version. */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
