import { useState } from 'react';
import { Icon } from '../ui';

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** `new-password` ger lösenordshanterarens förslag och Safaris regler; `current-password` fyller i det sparade. */
  autoComplete: 'new-password' | 'current-password';
  enterKeyHint?: 'next' | 'go' | 'done';
  hint?: string;
  minLength?: number;
  invalid?: boolean;
  describedBy?: string;
  name?: string;
}

/**
 * Lösenordsfält med Visa/Dölj. Knappen heter bara "Visa" (aria-pressed), inte "Visa lösenord": fältets etikett ska vara den enda
 * som innehåller ordet "lösenord", så att skärmläsare och tester hittar fältet entydigt.
 */
export function PasswordField({ id, label, value, onChange, autoComplete, enterKeyHint, hint, minLength, invalid, describedBy, name }: Props) {
  const [shown, setShown] = useState(false);
  const rules = autoComplete === 'new-password' && minLength ? { passwordrules: `minlength: ${minLength}; allowed: ascii-printable;` } : {};
  const desc = [hint ? `${id}-hint` : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="af">
      <label htmlFor={id}>{label}</label>
      <div className="pw">
        <input id={id} name={name ?? id} type={shown ? 'text' : 'password'} value={value} autoComplete={autoComplete} enterKeyHint={enterKeyHint}
          autoCapitalize="off" autoCorrect="off" spellCheck={false} required aria-invalid={invalid || undefined} aria-describedby={desc}
          onChange={(e) => onChange(e.target.value)} {...rules} />
        <button type="button" className="pw-toggle" aria-pressed={shown} aria-controls={id} onClick={() => setShown((s) => !s)}>
          <Icon name={shown ? 'eye-off' : 'eye'} />{shown ? 'Dölj' : 'Visa'}
        </button>
      </div>
      {hint && <span className="af-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}
