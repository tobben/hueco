import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { AnkiExport } from '../components/AnkiExport';
import { DeviceStorage } from '../components/DeviceStorage';
import { ReminderSettings } from '../components/ReminderSettings';
import { Back, Check, Info } from '../components/Icons';
import { EmailBanner } from '../components/EmailBanner';
import { HiddenList } from '../components/HiddenList';
import { SettingsSection } from '../components/SettingsSection';
import { Nav } from '../components/Nav';
import { Q, useMedia } from '../lib/layout';
import { NumberStepper } from '../components/NumberStepper';
import { ActionRow, Group, GroupRow, Row, SwitchRow } from '../components/SettingsRows';
import { SupportSettingsRow } from '../components/SupportCard';
import { openFeedback } from '../lib/feedback';
import { validateEmail, validatePasswordPair } from '../lib/forms';
import { getAuth, setMe, signOut, useAuth } from '../lib/auth';
import { keptNotice, leaveAccount } from '../lib/leaveAccount';
import { flushQueue, purgeUser } from '../lib/queue';
import { files } from '../platform';
import { actionErrorMessage, estimateText } from '../lib/learning';
import { initialOpen, loadChoices, saveChoices, sectionForHash, type SectionId } from '../lib/settingsSections';
import { DIALECTS, isDialect, saveDialect, adoptServerDialect, type Dialect } from '../lib/dialect';
import { ACCENTS, updateSettings, useSettings, type ThemePref } from '../lib/settings';
import type { ServerSettings } from '../lib/types';
import './settings.css';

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
    api.settings().then((r) => { setSrv(r); adoptServerDialect(r); }).catch((e: Error) => setError(e.message));
  }, [s.apiBase]);

  /** Dialekten sparas direkt (som de lokala valen), utan att röra andra osparade ändringar på sidan. */
  function pickDialect(d: Dialect) {
    setSrv((cur) => (cur ? { ...cur, dialect: d } : cur));
    void saveDialect(d);
  }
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
  // --- nivå ---
  const course = auth.me?.courses.find((c) => c.id === auth.me?.activeCourseId) ?? auth.me?.courses[0];
  const [rankMsg, setRankMsg] = useState('');
  const [rankErr, setRankErr] = useState('');
  async function resetStartRank() {
    if (!course) return;
    setRankMsg(''); setRankErr('');
    try {
      await api.setStartRank(course.id, 0);
      setMe(await api.me());
      setRankMsg('Nya ord börjar nu från början igen.');
    } catch (e) { setRankErr(actionErrorMessage(e)); }
  }
  // --- konto ---
  const [name, setName] = useState(auth.me?.displayName ?? auth.user?.displayName ?? '');
  const [accMsg, setAccMsg] = useState('');
  const [accErr, setAccErr] = useState('');
  const [dataMsg, setDataMsg] = useState('');
  const [dataErr, setDataErr] = useState('');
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
  // --- byt lösenord ---
  const [pwOpen, setPwOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [repPw, setRepPw] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setPwMsg(''); setPwErr('');
    if (!curPw) { setPwErr('Skriv ditt nuvarande lösenord.'); return; }
    const invalid = validatePasswordPair(newPw, repPw);
    if (invalid) { setPwErr(invalid); return; }
    setPwBusy(true);
    try {
      // Svaret är en ny session som ersätter de lagrade tokens, så att den här enheten inte loggas ut.
      await api.changePassword(curPw, newPw);
      setPwMsg('Lösenordet är bytt. Dina andra enheter är utloggade.');
      setPwOpen(false); setCurPw(''); setNewPw(''); setRepPw('');
      void flushQueue();
    } catch (err) { setPwErr((err as Error).message); }
    finally { setPwBusy(false); }
  }

  // --- byt e-post ---
  const [emOpen, setEmOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emPw, setEmPw] = useState('');
  const [emMsg, setEmMsg] = useState('');
  const [emErr, setEmErr] = useState('');
  const [emBusy, setEmBusy] = useState(false);

  async function changeEmail(e: FormEvent) {
    e.preventDefault();
    setEmMsg(''); setEmErr('');
    const invalid = validateEmail(newEmail);
    if (invalid) { setEmErr(invalid); return; }
    if (!emPw) { setEmErr('Skriv ditt lösenord för att bekräfta.'); return; }
    setEmBusy(true);
    try {
      await api.changeEmail(newEmail.trim(), emPw);
      setEmMsg('Vi har skickat en länk till den nya adressen. Adressen byts när du öppnar den.');
      setEmOpen(false); setNewEmail(''); setEmPw('');
    } catch (err) { setEmErr((err as Error).message); }
    finally { setEmBusy(false); }
  }

  // Utloggning rensar cache, sparad runda och vald samling, men behåller osynkade svar (se lib/leaveAccount.ts).
  async function leave(everywhere: boolean) {
    setAccErr('');
    try {
      const { kept } = await leaveAccount(everywhere);
      nav('/logga-in', { replace: true, state: { from: '/', notice: keptNotice(kept) } });
    } catch (e) { setAccErr((e as Error).message); }
  }
  const logout = () => leave(false);
  const logoutAll = () => leave(true);
  async function exportData() {
    setDataMsg(''); setDataErr('');
    try {
      const blob = await api.exportMe();
      const saved = await files.save('hueco-min-data.json', blob);
      if (saved !== 'cancelled') setDataMsg('Din data är hämtad.');
    } catch (e) { setDataErr((e as Error).message); }
  }
  async function deleteAccount() {
    const userId = getAuth().user?.id;
    setDataMsg(''); setDataErr(''); setBusy(true);
    try {
      await api.deleteMe(pw);
      if (userId) await purgeUser(userId);
      signOut();
      nav('/logga-in', { replace: true, state: { from: '/' } });
    } catch (e) {
      setDataErr((e as Error).message); // 403: "Fel lösenord. Kontot är inte raderat."
    } finally { setBusy(false); }
  }

  const num = (v: string, d: number) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);

  // --- avsnitt: öppet/stängt ---
  const location = useLocation();
  /** Från 900 px visas alla avsnitt öppna i två kolumner (ingen hopfällning); det sparade öppet/stängt-valet rörs inte. */
  const wide = useMedia(Q.wide);
  const [choices, setChoices] = useState(loadChoices);
  const [open, setOpen] = useState(() => initialOpen(choices, { hash: location.hash, emailUnverified: auth.me?.emailVerified === false }));
  function toggle(id: SectionId) {
    const next = !open[id];
    setOpen((o) => ({ ...o, [id]: next }));
    const c = { ...choices, [id]: next };
    setChoices(c);
    saveChoices(c);
  }
  // En hash-länk (#konto) öppnar sitt avsnitt och scrollar dit, också när hashen ändras medan sidan är öppen.
  useEffect(() => {
    const target = sectionForHash(location.hash);
    if (!target) return;
    setOpen((o) => (o[target] ? o : { ...o, [target]: true }));
    const el = document.getElementById(location.hash.slice(1).toLowerCase());
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
  }, [location.hash]);
  // Obekräftad e-post (me hämtas ibland efter första visningen): Konto visas öppet, utan att sparas som ett val.
  const unverified = auth.me?.emailVerified === false;
  useEffect(() => { if (unverified) setOpen((o) => (o.konto ? o : { ...o, konto: true })); }, [unverified]);

  const themeName = { auto: 'Automatiskt tema', dark: 'Mörkt', light: 'Ljust' }[s.theme];
  const summaries: Record<SectionId, string> = {
    ovning: srv ? `${srv.roundSize} meningar per runda · ${srv.dailyGoalPoints > 0 ? `mål ${srv.dailyGoalPoints} p` : 'inget dagligt mål'}` : 'Rundor, mål och rättning',
    utseende: `${themeName} · ${ACCENT_NAMES[s.accent] ?? 'Egen färg'} · ljud ${s.sound ? 'på' : 'av'}`,
    konto: auth.user?.email ?? 'E-post, lösenord och namn',
    data: 'Export, Anki och lagring',
    ovrigt: 'Nivå, förklaringar och om appen'
  };

  return (
    <div className="app has-nav">
      <main className="page tall wide set-page">
        <div className="row" style={{ gap: 8 }}>
          <Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link>
          <h1 className="title">Inställningar</h1>
        </div>

        <EmailBanner open />

        <div className="set-cols">
        <div className="set-col">
        <SettingsSection id="ovning" title="Övning" icon="sliders" summary={summaries.ovning} open={wide || open.ovning} fixed={wide} onToggle={() => toggle('ovning')}>
          {error && <div className="notice" role="alert">{error}</div>}
          {srv && (
            <>
              <Group title="Rundan">
                <NumberStepper label="Meningar per runda" min={5} max={50} value={srv.roundSize} onChange={(v) => setSrv({ ...srv, roundSize: v })} hint="Så många kort får du i varje runda (5–50)." />
                <Row label="Dagligt mål (poäng)" htmlFor="goal" hintId="goal-h" hint="0 = inget mål. Visas på startsidan.">
                  <input id="goal" className="sr-num" type="number" inputMode="numeric" min={0} max={10000} value={srv.dailyGoalPoints} onChange={(e) => setSrv({ ...srv, dailyGoalPoints: Math.max(0, Math.min(10000, num(e.target.value, 0))) })} aria-describedby="goal-h" />
                </Row>
                <NumberStepper label="Veckomål (dagar per vecka)" value={srv.weeklyDays ?? 4} min={1} max={7} onChange={(v) => setSrv({ ...srv, weeklyDays: v })} hint="Visas som sju prickar på startsidan." />
              </Group>
              <Group title="Rättning och kort">
                <GroupRow label="Accenter" labelId="accents-l" hintId="accents-h" hint={<span data-testid="accents-hint">
                  {srv.accents === 'strict'
                    ? 'Strikt: saknad accent räknas som nästan rätt (betyget Svårt).'
                    : 'Förlåtande: saknad accent räknas som rätt. Undantag: när accenten ändrar betydelsen (esta/está, si/sí).'}
                </span>}>
                  <div className="seg two" role="group" aria-labelledby="accents-l" aria-describedby="accents-h">
                    <button aria-pressed={srv.accents !== 'strict'} onClick={() => setSrv({ ...srv, accents: 'forgiving' })}>Förlåtande</button>
                    <button aria-pressed={srv.accents === 'strict'} onClick={() => setSrv({ ...srv, accents: 'strict' })}>Strikt</button>
                  </div>
                </GroupRow>
                <SwitchRow label="Översättning på frågan" checked={s.showTranslation} onChange={(v) => updateSettings({ showTranslation: v })}
                  hint="Av: bara den spanska meningen syns. Efter svaret visas översättningen alltid." />
                <SwitchRow label="Varför kortet kom med" checked={s.showReason} onChange={(v) => updateSettings({ showReason: v })} />
              </Group>
              <details className="sg-more">
                <summary>Fler övningsval</summary>
                <div className="sg-list">
                  <NumberStepper label="Högst så många repetitioner per runda" min={0} max={50} value={srv.maxReviewsPerRound} onChange={(v) => setSrv({ ...srv, maxReviewsPerRound: v })} hint="0 = bara nya meningar. Resten av rundan fylls med nya meningar." />
                  <Row label="Nya meningar per dag" htmlFor="newpd">
                    <input id="newpd" className="sr-num" type="number" min={0} max={200} value={srv.newPerDay} onChange={(e) => setSrv({ ...srv, newPerDay: num(e.target.value, 20) })} />
                  </Row>
                  <Row label="Högst repetitioner per dag" htmlFor="maxr">
                    <input id="maxr" className="sr-num" type="number" min={0} max={1000} value={srv.maxReviewsPerDay} onChange={(e) => setSrv({ ...srv, maxReviewsPerDay: num(e.target.value, 200) })} />
                  </Row>
                  <Row label="Målretention (%)" htmlFor="ret">
                    <select id="ret" className="sr-select" value={Math.round(srv.targetRetention * 100)} onChange={(e) => setSrv({ ...srv, targetRetention: parseInt(e.target.value, 10) / 100 })}>
                      {[80, 85, 90, 92, 95].map((v) => <option key={v} value={v}>{v} %</option>)}
                    </select>
                  </Row>
                  <Row label="Röst" htmlFor="voice">
                    <select id="voice" className="sr-select" value={srv.preferredVoice} onChange={(e) => setSrv({ ...srv, preferredVoice: e.target.value })}>
                      {VOICES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                      {!VOICES.some((v) => v.id === srv.preferredVoice) && <option value={srv.preferredVoice}>{srv.preferredVoice}</option>}
                    </select>
                  </Row>
                  <GroupRow label="Vilken spanska? (uppläsningen)" labelId="dialect-l">
                    <div className="seg" role="group" aria-labelledby="dialect-l" data-testid="dialect-seg">
                      {DIALECTS.map((d) => <button key={d.id} aria-pressed={(isDialect(srv.dialect) ? srv.dialect : 'es-ES') === d.id} onClick={() => pickDialect(d.id)} data-testid={`dialect-${d.id}`}>{d.label}</button>)}
                    </div>
                  </GroupRow>
                </div>
              </details>
              <button className="btn-primary" onClick={save}>Spara</button>
              {msg && <div className="toast" role="status">{msg}</div>}
            </>
          )}
          <ReminderSettings />
        </SettingsSection>

        <SettingsSection id="utseende" title="Utseende och ljud" icon="palette" summary={summaries.utseende} open={wide || open.utseende} fixed={wide} onToggle={() => toggle('utseende')}>
          <Group>
            <GroupRow label="Tema" labelId="theme-l">
              <div className="seg" role="group" aria-labelledby="theme-l">
                {(['auto', 'dark', 'light'] as ThemePref[]).map((t) => (
                  <button key={t} aria-pressed={s.theme === t} onClick={() => updateSettings({ theme: t })}>{{ auto: 'Automatiskt', dark: 'Mörkt', light: 'Ljust' }[t]}</button>
                ))}
              </div>
            </GroupRow>
            <GroupRow label="Accentfärg" labelId="acc-l">
              <div className="swatches" role="group" aria-labelledby="acc-l">
                {ACCENTS.map((a) => (
                  <button key={a} className="swatch" style={{ background: a }} aria-label={ACCENT_NAMES[a]} aria-pressed={s.accent === a} onClick={() => updateSettings({ accent: a })} />
                ))}
              </div>
            </GroupRow>
            <SwitchRow label="Ljud" checked={s.sound} onChange={(v) => updateSettings({ sound: v })} hint="Av: inget ljud spelas och Lyssna-läget döljs." />
          </Group>
        </SettingsSection>

        </div>
        <div className="set-col">
        <SettingsSection id="konto" title="Konto" icon="user" summary={summaries.konto} open={wide || open.konto} fixed={wide} onToggle={() => toggle('konto')}>
          <Group>
            <Row label="Inloggad som" stack>
              <div id="acc-email" className="sr-email">{auth.user?.email}</div>
              {auth.me && (auth.me.emailVerified
                ? <span className="status-badge ok" data-testid="verified-status"><Check width={16} height={16} />E-postadressen är bekräftad</span>
                : <span className="status-badge no" data-testid="verified-status"><Info width={16} height={16} />E-postadressen är inte bekräftad</span>)}
            </Row>
            <Row label="Visningsnamn (visas i hälsningen)" htmlFor="dname" stack>
              <input id="dname" className="sr-text" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
              <button className="btn-ghost sm-ghost" onClick={saveName} disabled={!name.trim() || name.trim() === (auth.me?.displayName ?? '')}>Spara namn</button>
            </Row>
          </Group>
          {accErr && <div className="notice" role="alert">{accErr}</div>}
          {accMsg && <div className="toast" role="status">{accMsg}</div>}
          <Group title="Inloggning">
            <ActionRow icon="logout" label="Logga ut" onClick={logout} />
            <ActionRow icon="logout" label="Logga ut överallt" onClick={logoutAll} />
            {!pwOpen && <ActionRow icon="key" label="Byt lösenord" onClick={() => { setPwOpen(true); setPwMsg(''); }} />}
            {!emOpen && <ActionRow icon="mail" label="Byt e-postadress" onClick={() => { setEmOpen(true); setEmMsg(''); }} />}
          </Group>
          {pwMsg && <div className="toast" role="status">{pwMsg}</div>}
          {pwOpen && (
            <form className="sub-section" aria-labelledby="pw-h" onSubmit={changePassword} noValidate>
              <h3 className="sec-title" id="pw-h">Byt lösenord</h3>
              <div className="field"><label htmlFor="cp-cur">Nuvarande lösenord</label><input id="cp-cur" type="password" value={curPw} autoComplete="current-password" onChange={(e) => setCurPw(e.target.value)} /></div>
              <div className="field"><label htmlFor="cp-new">Nytt lösenord</label><input id="cp-new" type="password" value={newPw} autoComplete="new-password" onChange={(e) => setNewPw(e.target.value)} /><span className="hint">Minst 10 tecken. Dina andra enheter loggas ut.</span></div>
              <div className="field"><label htmlFor="cp-rep">Upprepa nya lösenordet</label><input id="cp-rep" type="password" value={repPw} autoComplete="new-password" onChange={(e) => setRepPw(e.target.value)} /></div>
              {pwErr && <div className="notice" role="alert">{pwErr}</div>}
              <button className="btn-primary" type="submit" disabled={pwBusy}>{pwBusy ? 'Sparar…' : 'Byt lösenord'}</button>
              <button className="btn-text" type="button" onClick={() => { setPwOpen(false); setPwErr(''); setCurPw(''); setNewPw(''); setRepPw(''); }}>Avbryt</button>
            </form>
          )}
          {emMsg && <div className="toast" role="status">{emMsg}</div>}
          {emOpen && (
            <form className="sub-section" aria-labelledby="em-h" onSubmit={changeEmail} noValidate>
              <h3 className="sec-title" id="em-h">Byt e-postadress</h3>
              <div className="field"><label htmlFor="ce-new">Ny e-postadress</label><input id="ce-new" type="email" value={newEmail} autoComplete="email" inputMode="email" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setNewEmail(e.target.value)} /><span className="hint">Vi skickar en länk till den nya adressen. Den byts först när du öppnar länken.</span></div>
              <div className="field"><label htmlFor="ce-pw">Ditt lösenord</label><input id="ce-pw" type="password" value={emPw} autoComplete="current-password" onChange={(e) => setEmPw(e.target.value)} /></div>
              {emErr && <div className="notice" role="alert">{emErr}</div>}
              <button className="btn-primary" type="submit" disabled={emBusy}>{emBusy ? 'Skickar…' : 'Skicka bekräftelselänk'}</button>
              <button className="btn-text" type="button" onClick={() => { setEmOpen(false); setEmErr(''); setNewEmail(''); setEmPw(''); }}>Avbryt</button>
            </form>
          )}
        </SettingsSection>

        <SettingsSection id="data" title="Mina data" icon="download" summary={summaries.data} open={wide || open.data} fixed={wide} onToggle={() => toggle('data')}>
          <Group title="Dina uppgifter">
            <ActionRow icon="download" label="Hämta min data" onClick={exportData} />
          </Group>
          {dataErr && <div className="notice" role="alert">{dataErr}</div>}
          {dataMsg && <div className="toast" role="status">{dataMsg}</div>}
          <div id="anki"><AnkiExport /></div>
          <DeviceStorage />
          {!confirmDelete ? (
            <Group title="Farozon">
              <ActionRow icon="trash" tone="danger" label="Radera mitt konto…" onClick={() => setConfirmDelete(true)} />
            </Group>
          ) : (
            <div className="danger-zone" role="group" aria-labelledby="del-h">
              <h3 className="sec-title" id="del-h">Radera kontot</h3>
              <p>Det här raderar ditt konto och <b>all din data</b> permanent: framsteg, repetitioner och inställningar. Det går inte att ångra.</p>
              <div className="field">
                <label htmlFor="delpw">Skriv ditt lösenord för att bekräfta</label>
                <input id="delpw" type="password" value={pw} autoComplete="current-password" onChange={(e) => setPw(e.target.value)} />
              </div>
              <button className="btn-danger" disabled={!pw || busy} onClick={deleteAccount}>{busy ? 'Raderar…' : 'Radera permanent'}</button>
              <button className="btn-text" onClick={() => { setConfirmDelete(false); setPw(''); setDataErr(''); }}>Avbryt</button>
            </div>
          )}
        </SettingsSection>

        <SettingsSection id="ovrigt" title="Övrigt" icon="dots" summary={summaries.ovrigt} open={wide || open.ovrigt} fixed={wide} onToggle={() => toggle('ovrigt')}>
          <Group title="Nivå" heading id="niva">
            {course && (
              <div className="sub-section sr-level" data-testid="level-section">
                <div className="sr-level-line">
                  {course.estimatedVocabulary != null ? <>Din uppskattade nivå: <b>{estimateText(course.estimatedVocabulary)}</b>{course.cefr ? ` (${course.cefr})` : ''}.</> : 'Du har inte gjort något placeringstest än.'}
                </div>
                <div className="muted sr-level-sub" data-testid="start-rank">Nya ord börjar vid frekvensrang {course.startRank.toLocaleString('sv-SE')}{course.startRank === 0 ? ' (från början)' : ''}.</div>
                <Link to="/placering" className="btn-ghost">{course.estimatedVocabulary != null ? 'Gör om placeringstestet' : 'Gör placeringstest'}</Link>
                {course.startRank > 0 && <button className="btn-ghost" onClick={() => void resetStartRank()}>Börja från början</button>}
                {rankMsg && <div className="toast" role="status">{rankMsg}</div>}
                {rankErr && <div className="notice" role="alert">{rankErr}</div>}
              </div>
            )}
          </Group>

          <Group title="AI-förklaringar" heading>
            <GroupRow label="Språk för förklaringar" labelId="exl-l" hint="Gäller knappen Förklara efter ett svar. Valet sparas bara på den här enheten.">
              <div className="seg two" role="group" aria-labelledby="exl-l">
                <button aria-pressed={s.explainLanguage === 'sv'} onClick={() => updateSettings({ explainLanguage: 'sv' })}>Svenska</button>
                <button lang="en" aria-pressed={s.explainLanguage === 'en'} onClick={() => updateSettings({ explainLanguage: 'en' })}>English</button>
              </div>
            </GroupRow>
          </Group>

          <div id="dolda"><HiddenList /></div>

          <Group title="Om">
            {auth.me?.role === 'admin' && <ActionRow icon="flag" label="Administrera rapporter" to="/admin/rapporter" testId="admin-link" />}
            {auth.me?.role === 'admin' && <ActionRow icon="chat" label="Läs feedback" to="/admin/feedback" testId="admin-feedback-link" />}
            <ActionRow icon="chat" label="Ge feedback" onClick={() => openFeedback()} testId="settings-feedback" />
            <ActionRow icon="info" label="Om Hueco och källor" to="/om" id="om" />
            <SupportSettingsRow />
            <details className="adv">
              <summary>Avancerat</summary>
              <div className="field">
                <label htmlFor="base">API-adress (tom = samma server)</label>
                <input id="base" value={s.apiBase} placeholder="https://hueco.example.com" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => updateSettings({ apiBase: e.target.value })} />
              </div>
            </details>
          </Group>
        </SettingsSection>
        </div>
        </div>
      </main>
      <Nav railOnly />
    </div>
  );
}
