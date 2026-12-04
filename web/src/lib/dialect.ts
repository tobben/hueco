import { kv, setSpeechDialect } from '../platform';
import { api } from '../api';
import { getAuth } from './auth';
import type { ServerSettings } from './types';

/**
 * Dialekt (ADR 0025): vilken spanska användaren vill lära sig. Styr talsyntesen (språkkod och röst); innehållet och rättningen är oförändrade.
 * Servern är sanningen (`SettingsDto.dialect`); en lokal kopia per konto gör att uppläsningen följer valet direkt, även offline och före första svaret från servern.
 */

export type Dialect = 'es-ES' | 'es-MX' | 'es-AR';

export const DIALECTS: { id: Dialect; label: string; hint: string }[] = [
  { id: 'es-ES', label: 'Spanien', hint: 'Rikspanska (vosotros)' },
  { id: 'es-MX', label: 'Latinamerika', hint: 'Neutral spanska, uttal från Mexiko' },
  { id: 'es-AR', label: 'Argentina', hint: 'Rioplatense (voseo)' }
];

export const isDialect = (v: unknown): v is Dialect => v === 'es-ES' || v === 'es-MX' || v === 'es-AR';
export const dialectLabel = (d: Dialect | null | undefined): string => DIALECTS.find((x) => x.id === d)?.label ?? 'Spanien';

/** Per konto, så att en delad enhet minns varje kontos val. */
const key = (): string => `hueco.dialect.${getAuth().user?.id ?? ''}`;

/** Lokalt sparad dialekt, eller null (ej valt = es-ES). */
export function loadDialect(): Dialect | null {
  try { const v = kv.get(key()); return isDialect(v) ? v : null; } catch { return null; }
}

function saveLocal(d: Dialect | null): void {
  try { if (d) kv.set(key(), d); else kv.remove(key()); } catch { /* bara en bekvämlighet per enhet */ }
}

/** Läser den lokala dialekten och ger den till talsyntesen. Anropas före uppläsning och när Hem och Inställningar startar. */
export function applyLocalDialect(): Dialect | null {
  const d = loadDialect();
  setSpeechDialect(d);
  return d;
}

/** Tar emot serverns värde (när inställningarna lästs): lokal kopia och talsyntes följer servern. Servern utan val (null) rör inte ett lokalt val som inte hunnit sparas. */
export function adoptServerDialect(s: Pick<ServerSettings, 'dialect'> | null | undefined): void {
  const d = s && isDialect(s.dialect) ? s.dialect : null;
  if (d) { saveLocal(d); setSpeechDialect(d); }
  else applyLocalDialect();
}

/**
 * Sparar valet: lokalt först (uppläsningen byter direkt), sedan på servern ovanpå serverns nuvarande inställningar. Kastar aldrig;
 * misslyckas anropet (offline) ligger valet kvar lokalt och skickas nästa gång `syncDialect` körs (servern utan val, lokalt val).
 */
export async function saveDialect(d: Dialect): Promise<ServerSettings | null> {
  saveLocal(d);
  setSpeechDialect(d);
  try { return await api.saveSettings({ ...(await api.settings()), dialect: d }); } catch { return null; }
}

/** Skickar ett lokalt val som servern ännu inte har (offline vid valet). Anropas när Hem läst inställningarna. */
export async function syncDialect(server: Pick<ServerSettings, 'dialect'> | null): Promise<ServerSettings | null> {
  const local = loadDialect();
  if (!server || !local || isDialect(server.dialect)) return null;
  return saveDialect(local);
}
