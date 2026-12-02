/** Byggdatum för webbappen (UTC) och formatering av versionsraden på Om-sidan. */

/** ISO-tid då web-bundeln byggdes, eller null om konstanten saknas (till exempel i ett verktyg som inte kör Vite). */
export const APP_BUILD_TIME: string | null = typeof __APP_BUILD_TIME__ === 'string' ? __APP_BUILD_TIME__ : null;

/** "2026-11-30" (UTC-datum) ur en ISO-tid, eller null om värdet saknas eller inte är en tid. */
export function buildDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

/** Byggnummer ur byggtiden, "20261202.1415" (UTC), eller null. Samma tid ger samma nummer; visas så att två telefoner går att jämföra. */
export function buildId(iso: string | null | undefined): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return null;
  const s = new Date(t).toISOString();
  return `${s.slice(0, 10).replace(/-/g, '')}.${s.slice(11, 13)}${s.slice(14, 16)}`;
}

/** Texten efter "Appen:" respektive "Servern:", eller "okänd byggtid" när byggtiden saknas. */
export function buildLabel(iso: string | null | undefined): string {
  const d = buildDate(iso);
  return d ? `byggd ${d} (UTC)` : 'okänd byggtid';
}
