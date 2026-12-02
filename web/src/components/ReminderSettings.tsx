import { useEffect, useId, useState } from 'react';
import { ActionRow, Group, Row } from './SettingsRows';
import { api } from '../api';
import { notifications } from '../platform';
import { disableReminder, enableReminder, reminderUi, remindersEnabled, type EnableResult } from '../lib/reminders';
import type { Reminder } from '../lib/types';

const MESSAGES: Record<Exclude<EnableResult, 'enabled'>, string> = {
  denied: 'Du tillät inte aviseringar. Ändra det i telefonens inställningar om du vill ha påminnelser.',
  unsupported: 'Den här webbläsaren kan inte ta emot påminnelser.',
  unavailable: 'Påminnelser är inte påslagna på servern än.',
  failed: 'Det gick inte att slå på påminnelsen. Försök igen.'
};

/**
 * Daglig påminnelse (ADR 0013). Bakom funktionsflaggan `push`: visas inte alls när flaggan är av eller servern har push
 * avstängt. På iPhone krävs en app på hemskärmen, och förklaringen visas i stället för knappen.
 */
export function ReminderSettings() {
  const uid = useId();
  const [state, setState] = useState<Reminder | null>(null);
  const [time, setTime] = useState('19:00');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const on = remindersEnabled();

  useEffect(() => {
    if (!on) return;
    let live = true;
    api.reminders().then((r) => { if (live) { setState(r); setTime(r.time); } }).catch(() => undefined);
    return () => { live = false; };
  }, [on]);

  if (!on || !state) return null;
  const ui = reminderUi({
    flag: on, serverAvailable: state.pushAvailable, needsInstall: notifications.needsInstall(), supported: notifications.supported(),
    permission: notifications.permission(), enabled: state.enabled
  });
  if (ui === 'hidden') return null;

  async function turnOn() {
    setBusy(true); setMsg('');
    const r = await enableReminder(time);
    if (r === 'enabled') setState(await api.reminders()); else setMsg(MESSAGES[r]);
    setBusy(false);
  }
  async function turnOff() {
    setBusy(true); setMsg('');
    try { await disableReminder(state!); setState(await api.reminders()); } catch { setMsg(MESSAGES.failed); }
    setBusy(false);
  }
  async function saveTime(next: string) {
    setTime(next);
    try { setState(await api.saveReminder({ enabled: true, time: next, pausedUntil: state!.pausedUntil })); } catch { setMsg(MESSAGES.failed); }
  }

  return (
    <div data-testid="reminder-settings">
      <Group title="Daglig påminnelse" heading id={`${uid}-g`}>
        {ui === 'needs-install' && <p className="sr-note">På iPhone och iPad fungerar påminnelser när Hueco ligger på hemskärmen. Tryck på Dela i Safari, välj Lägg till på hemskärmen och öppna Hueco därifrån.</p>}
        {ui === 'unsupported' && <p className="sr-note">Den här webbläsaren kan inte ta emot påminnelser.</p>}
        {ui === 'blocked' && <p className="sr-note">Aviseringar för Hueco är avstängda i telefonens inställningar. Slå på dem där om du vill ha en daglig påminnelse.</p>}
        {(ui === 'ready' || ui === 'on') && (
          <>
            <Row label="Tid på dagen" htmlFor={`${uid}-t`} hint="Ett meddelande om dagen, aldrig fler. Inget skickas om du redan övat idag.">
              <input id={`${uid}-t`} type="time" value={time} onChange={(e) => (ui === 'on' ? void saveTime(e.target.value) : setTime(e.target.value))} />
            </Row>
            {ui === 'ready'
              ? <ActionRow icon="bell" label="Slå på påminnelse" disabled={busy} onClick={() => void turnOn()} />
              : <ActionRow icon="bell" label="Stäng av påminnelse" disabled={busy} onClick={() => void turnOff()} />}
          </>
        )}
        {msg && <div className="notice" role="alert">{msg}</div>}
      </Group>
    </div>
  );
}
