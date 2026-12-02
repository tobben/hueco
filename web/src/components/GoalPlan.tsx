import { useState } from 'react';
import { ToggleChip } from '../ui';
import { PLAN_FOR_MINUTES, THEMES, TIMES, planLine, saveAnswers, saveLocal, type DailyMinutes, type GoalTheme } from '../lib/goalPlan';
import type { ServerSettings } from '../lib/types';
import './goalplan.css';

/**
 * "Mål och plan" (ADR 0024): två lätta frågor, en i taget, efter första rundan. Båda går att hoppa över med ett tryck ("Senare") och blockerar aldrig:
 * rundans knappar ligger kvar under kortet. Ett val går direkt vidare (inga bekräftelseknappar); efter den andra frågan visas planen som en rad.
 * `onClose` anropas när man hoppar över eller är klar (Hem använder det för att stänga arket).
 */
export function GoalPlanCard({ onSaved, onClose }: { onSaved?: (s: ServerSettings | null) => void; onClose?: () => void }) {
  const [step, setStep] = useState<'theme' | 'time' | 'done'>('theme');
  const [theme, setTheme] = useState<GoalTheme | undefined>();
  const [saved, setSaved] = useState<string | null>(null);

  const skip = () => {
    // Överhoppat är klart: frågan kommer inte tillbaka. Har man redan valt mål sparas det.
    if (theme) void saveAnswers({ theme }).then((s) => onSaved?.(s)); else saveLocal({ asked: true });
    setSaved(null); setStep('done'); onClose?.();
  };
  const pickTheme = (t: GoalTheme) => { setTheme(t); setStep('time'); };
  const pickTime = (m: DailyMinutes) => {
    const p = PLAN_FOR_MINUTES[m];
    setSaved(planLine({ dailyMinutes: m, weeklyDays: p.weeklyDays, dailyGoalPoints: p.dailyGoalPoints, goalTheme: theme ?? null }));
    setStep('done');
    void saveAnswers({ theme, minutes: m }).then((s) => onSaved?.(s));
  };

  if (step === 'done') {
    if (saved === null) return null;   // överhoppad
    return (
      <section className="goal-ask card flat" data-testid="goal-ask-done" aria-live="polite">
        <h2 className="sec-title" id="goal-ask-h">Klart, din plan är sparad</h2>
        <p className="muted goal-ask-line" data-testid="goal-ask-plan">{saved} Du ändrar den när du vill i Inställningar.</p>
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
