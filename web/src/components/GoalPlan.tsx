import { useRef, useState } from 'react';
import { ToggleChip } from '../ui';
import { PLAN_FOR_MINUTES, THEMES, TIMES, planLine, saveAnswers, saveLocal, type DailyMinutes, type GoalTheme } from '../lib/goalPlan';
import { DIALECTS, dialectLabel, saveDialect, type Dialect } from '../lib/dialect';
import type { ServerSettings } from '../lib/types';
import './goalplan.css';

/**
 * "Mål och plan" (ADR 0024): två lätta frågor, en i taget, efter första rundan, och som tredje steg "Vilken spanska?" (dialekt, ADR 0025). Båda går att hoppa över med ett tryck ("Senare") och blockerar aldrig:
 * rundans knappar ligger kvar under kortet. Ett val går direkt vidare (inga bekräftelseknappar); efter den andra frågan visas planen som en rad.
 * `onClose` anropas när man hoppar över eller är klar (Hem använder det för att stänga arket).
 */
export function GoalPlanCard({ onSaved, onClose }: { onSaved?: (s: ServerSettings | null) => void; onClose?: () => void }) {
  const [step, setStep] = useState<'theme' | 'time' | 'dialect' | 'done'>('theme');
  const [theme, setTheme] = useState<GoalTheme | undefined>();
  const [saved, setSaved] = useState<string | null>(null);
  const [dialect, setDialect] = useState<Dialect | null>(null);
  /** Sparandet av planen; dialekten väntar in det så att de två inte skriver över varandra. */
  const planSaved = useRef<Promise<unknown>>(Promise.resolve());

  const skip = () => {
    if (step === 'dialect') { setStep('done'); return; }   // planen är redan sparad och visas; dialekten hoppades över
    // Överhoppat är klart: frågan kommer inte tillbaka. Har man redan valt mål sparas det.
    if (theme) void saveAnswers({ theme }).then((s) => onSaved?.(s)); else saveLocal({ asked: true });
    setSaved(null); setStep('done'); onClose?.();
  };
  const pickTheme = (t: GoalTheme) => { setTheme(t); setStep('time'); };
  const pickTime = (m: DailyMinutes) => {
    const p = PLAN_FOR_MINUTES[m];
    setSaved(planLine({ dailyMinutes: m, weeklyDays: p.weeklyDays, dailyGoalPoints: p.dailyGoalPoints, goalTheme: theme ?? null }));
    setStep('dialect');
    planSaved.current = saveAnswers({ theme, minutes: m }).then((s) => { onSaved?.(s); });
  };
  const pickDialect = (d: Dialect) => {
    setDialect(d); setStep('done');
    void planSaved.current.then(() => saveDialect(d)).then((s) => onSaved?.(s));
  };

  if (step === 'done') {
    if (saved === null) return null;   // överhoppad
    return (
      <section className="goal-ask card flat" data-testid="goal-ask-done" aria-live="polite">
        <h2 className="sec-title" id="goal-ask-h">Klart, din plan är sparad</h2>
        <p className="muted goal-ask-line" data-testid="goal-ask-plan">{saved}{dialect ? ` · spanska: ${dialectLabel(dialect)}.` : ''} Du ändrar den när du vill i Inställningar.</p>
        {onClose && <button type="button" className="btn-text goal-later" onClick={onClose}>Stäng</button>}
      </section>
    );
  }

  return (
    <section className="goal-ask card flat" data-testid="goal-ask" aria-labelledby="goal-ask-h">
      {step === 'theme' ? (
        <>
          <h2 className="sec-title" id="goal-ask-h">Vad vill du med spanskan?</h2>
          <div className="goal-chips" role="group" aria-labelledby="goal-ask-h">
            {THEMES.map((t) => <ToggleChip key={t.id} pressed={theme === t.id} onToggle={() => pickTheme(t.id)} data-testid={`goal-theme-${t.id}`}>{t.label}</ToggleChip>)}
          </div>
        </>
      ) : step === 'dialect' ? (
        <>
          <h2 className="sec-title" id="goal-ask-h">Vilken spanska?</h2>
          <div className="goal-chips" role="group" aria-labelledby="goal-ask-h">
            {DIALECTS.map((d) => <ToggleChip key={d.id} pressed={dialect === d.id} onToggle={() => pickDialect(d.id)} data-testid={`goal-dialect-${d.id}`}>{d.label}</ToggleChip>)}
          </div>
        </>
      ) : (
        <>
          <h2 className="sec-title" id="goal-ask-h">Hur mycket tid har du per dag?</h2>
          <div className="goal-chips goal-times" role="group" aria-labelledby="goal-ask-h">
            {TIMES.map((t) => <ToggleChip key={t.id} pressed={false} onToggle={() => pickTime(t.id)} data-testid={`goal-time-${t.id}`}>{t.label}</ToggleChip>)}
          </div>
        </>
      )}
      <button type="button" className="btn-text goal-later" data-testid="goal-later" onClick={skip}>Senare</button>
    </section>
  );
}
