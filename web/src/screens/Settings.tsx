import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Back } from '../components/Icons';
import { getAuth, setMe, signOut, useAuth } from '../lib/auth';
import { flushQueue, purgeUser } from '../lib/queue';
import { files } from '../platform';
import { ACCENTS, updateSettings, useSettings, type ThemePref } from '../lib/settings';
import type { ServerSettings } from '../lib/types';

const ACCENT_NAMES: Record<string, string> = { '#F2B544': 'Gul', '#FF8A65': 'Korall', '#7CC4F5': 'Blå', '#B8A6FF': 'Violett' };
const VOICES = [
  { id: 'es-ES-ElviraNeural', label: 'es-ES (Spanien)' },
  { id: 'es-MX-DaliaNeural', label: 'es-MX (Mexiko)' }
];

export function Settings() {
  const s = useSettings();
  const auth = useAuth();
  const nav = useNavigate();
  const [srv, setSrv] = useState<ServerSettings | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api.settings().then(setSrv).catch((e: Error) => setError(e.message));
  }, [s.apiBase]);

  async function save() {
    if (!srv) return;
    setMsg(''); setError('');
    try {
      setSrv(await api.saveSettings(srv));
      setMsg('Sparat.');
      void flushQueue();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  // --- konto ---
  const [name, setName] = useState(auth.me?.displayName ?? auth.user?.displayName ?? '');
  const [accMsg, setAccMsg] = useState('');
  const [accErr, setAccErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (auth.me) setName(auth.me.displayName); }, [auth.me]);

  async function saveName() {
    setAccMsg(''); setAccErr('');
    try {
      setMe(await api.updateMe(name.trim()));
      setAccMsg('Namnet är sparat.');
    } catch (e) { setAccErr((e as Error).message); }
  }
  async function logout() {
    await api.logout(getAuth().refreshToken);
    signOut();
    nav('/logga-in', { replace: true, state: { from: '/' } });
  }
  async function logoutAll() {
    setAccErr('');
    try {
      await api.logoutAll();
      signOut();
      nav('/logga-in', { replace: true, state: { from: '/' } });
    } catch (e) { setAccErr((e as Error).message); }
  }
  async function exportData() {
    setAccMsg(''); setAccErr('');
    try {
      const blob = await api.exportMe();
      files.save('hueco-min-data.json', blob);
      setAccMsg('Din data är hämtad.');
    } catch (e) { setAccErr((e as Error).message); }
  }
  async function deleteAccount() {
    const userId = getAuth().user?.id;
    setAccMsg(''); setAccErr(''); setBusy(true);
    try {
      await api.deleteMe(pw);
      if (userId) await purgeUser(userId);
      signOut();
      nav('/logga-in', { replace: true, state: { from: '/' } });
    } catch (e) {
      setAccErr((e as Error).message); // 403: "Fel lösenord. Kontot är inte raderat."
    } finally { setBusy(false); }
  }

  const num = (v: string, d: number) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);

  return (
    <div className="app">
      <main className="page tall">
        <div className="row" style={{ gap: 8 }}>
          <Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link>
          <h1 className="title">Inställningar</h1>
        </div>

        <div className="sec-title">Konto</div>
        <div className="field">
          <span className="lab">Inloggad som</span>
          <div id="acc-email" style={{ fontSize: 16, overflowWrap: 'anywhere' }}>{auth.user?.email}</div>
        </div>
        <div className="field">
          <label htmlFor="dname">Visningsnamn (visas i hälsningen)</label>
          <input id="dname" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="btn-ghost" onClick={saveName} disabled={!name.trim() || name.trim() === (auth.me?.displayName ?? '')}>Spara namn</button>
        {accErr && <div className="notice" role="alert">{accErr}</div>}
        {accMsg && <div className="toast" role="status">{accMsg}</div>}
        <div className="row" style={{ gap: 10 }}>
          <button className="btn-ghost" style={{ flex: 1 }} onClick={logout}>Logga ut</button>
          <button className="btn-ghost" style={{ flex: 1 }} onClick={logoutAll}>Logga ut överallt</button>
        </div>
        <button className="btn-ghost" onClick={exportData}>Hämta min data</button>
        {!confirmDelete ? (
          <button className="btn-text" style={{ alignSelf: 'flex-start' }} onClick={() => setConfirmDelete(true)}>Radera mitt konto…</button>
        ) : (
          <div className="danger-zone" role="group" aria-labelledby="del-h">
            <div className="sec-title" id="del-h">Radera kontot</div>
            <p>Det här raderar ditt konto och <b>all din data</b> permanent: framsteg, repetitioner och inställningar. Det går inte att ångra.</p>
            <div className="field">
              <label htmlFor="delpw">Skriv ditt lösenord för att bekräfta</label>
              <input id="delpw" type="password" value={pw} autoComplete="current-password" onChange={(e) => setPw(e.target.value)} />
            </div>
            <button className="btn-danger" disabled={!pw || busy} onClick={deleteAccount}>{busy ? 'Raderar…' : 'Radera permanent'}</button>
            <button className="btn-text" onClick={() => { setConfirmDelete(false); setPw(''); setAccErr(''); }}>Avbryt</button>
          </div>
        )}

        <div className="sec-title" style={{ marginTop: 8 }}>Utseende</div>
        <div className="field">
          <span className="lab" id="theme-l">Tema</span>
          <div className="seg" role="group" aria-labelledby="theme-l">
            {(['auto', 'dark', 'light'] as ThemePref[]).map((t) => (
              <button key={t} aria-pressed={s.theme === t} onClick={() => updateSettings({ theme: t })}>{{ auto: 'Automatiskt', dark: 'Mörkt', light: 'Ljust' }[t]}</button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="lab" id="sound-l">Ljud</span>
          <div className="seg two" role="group" aria-labelledby="sound-l">
            <button aria-pressed={s.sound} onClick={() => updateSettings({ sound: true })}>På</button>
            <button aria-pressed={!s.sound} onClick={() => updateSettings({ sound: false })}>Av</button>
          </div>
          <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>Av: inget ljud spelas och Lyssna-läget döljs. Flerval och Skriv fungerar som vanligt.</div>
        </div>
        <div className="field">
          <span className="lab" id="acc-l">Accentfärg</span>
          <div className="swatches" role="group" aria-labelledby="acc-l">
            {ACCENTS.map((a) => (
              <button key={a} className="swatch" style={{ background: a }} aria-label={ACCENT_NAMES[a]} aria-pressed={s.accent === a} onClick={() => updateSettings({ accent: a })} />
            ))}
          </div>
        </div>

        <div className="sec-title" style={{ marginTop: 8 }}>Träning</div>
        {error && <div className="notice" role="alert">{error}</div>}
        {srv && (
          <>
            <div className="field">
              <label htmlFor="newpd">Nya meningar per dag</label>
              <input id="newpd" type="number" min={0} max={200} value={srv.newPerDay} onChange={(e) => setSrv({ ...srv, newPerDay: num(e.target.value, 20) })} />
            </div>
            <div className="field">
              <label htmlFor="maxr">Högst repetitioner per dag</label>
              <input id="maxr" type="number" min={0} max={1000} value={srv.maxReviewsPerDay} onChange={(e) => setSrv({ ...srv, maxReviewsPerDay: num(e.target.value, 200) })} />
            </div>
            <div className="field">
              <label htmlFor="ret">Målretention (%)</label>
              <select id="ret" value={Math.round(srv.targetRetention * 100)} onChange={(e) => setSrv({ ...srv, targetRetention: parseInt(e.target.value, 10) / 100 })}>
                {[80, 85, 90, 92, 95].map((v) => <option key={v} value={v}>{v} %</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="voice">Röst</label>
              <select id="voice" value={srv.preferredVoice} onChange={(e) => setSrv({ ...srv, preferredVoice: e.target.value })}>
                {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                {!VOICES.some((v) => v.id === srv.preferredVoice) && <option value={srv.preferredVoice}>{srv.preferredVoice}</option>}
              </select>
            </div>
            <button className="btn-primary" onClick={save}>Spara</button>
            {msg && <div className="toast" role="status">{msg}</div>}
          </>
        )}
        <details className="adv">
          <summary>Avancerat</summary>
          <div className="field">
            <label htmlFor="base">API-adress (tom = samma server)</label>
            <input id="base" value={s.apiBase} placeholder="https://hueco.example.com" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => updateSettings({ apiBase: e.target.value })} />
          </div>
        </details>
        <Link to="/om" style={{ marginTop: 8, minHeight: 44, display: 'flex', alignItems: 'center' }}>Om Hueco och källor</Link>
      </main>
    </div>
  );
}
