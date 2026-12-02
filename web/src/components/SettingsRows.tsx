import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Chevron } from './Icons';
import { Ico, type Icon2CName } from './Icons2C';
import { haptics } from '../platform';

/** Grupp: en liten rubrik över en rundad lista med rader (som iOS Inställningar). `heading` ger rubriken en riktig h3. */
export function Group({ title, heading, children, id }: { title?: string; heading?: boolean; children: ReactNode; id?: string }) {
  const Tag = heading ? 'h3' : 'div';
  return (
    <div className="sg" id={id}>
      {title && <Tag className="sg-title">{title}</Tag>}
      <div className="sg-list">{children}</div>
    </div>
  );
}

/** Rad med etikett till vänster och en kontroll till höger (`stack`: kontrollen under etiketten, för fält och längre kontroller). */
export function Row({ label, htmlFor, hint, hintId, stack, children }: { label: ReactNode; htmlFor?: string; hint?: ReactNode; hintId?: string; stack?: boolean; children: ReactNode }) {
  return (
    <div className={`sr${stack ? ' stack' : ''}`}>
      <div className="sr-main">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span className="lab">{label}</span>}
        {hint && <span className="hint" id={hintId}>{hint}</span>}
      </div>
      <div className="sr-ctl">{children}</div>
    </div>
  );
}

/** Rad med grupp-etikett (för segment och färgval): etiketten pekas ut av `aria-labelledby` på gruppen i `children`. */
export function GroupRow({ label, labelId, hint, hintId, children }: { label: string; labelId: string; hint?: ReactNode; hintId?: string; children: ReactNode }) {
  return (
    <div className="sr stack">
      <div className="sr-main">
        <span className="lab" id={labelId}>{label}</span>
        {hint && <span className="hint" id={hintId}>{hint}</span>}
      </div>
      <div className="sr-ctl">{children}</div>
    </div>
  );
}

/**
 * Brytare med riktig roll: `role="switch"` + `aria-checked`. Hela raden är tryckytan (≥ 56 px). Läget syns med reglagets läge och en
 * bock eller ett streck i det, inte bara med färg. Etikett och hjälptext kopplas med aria-labelledby/-describedby.
 */
export function SwitchRow({ label, hint, checked, onChange, testId }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) {
  const id = useId();
  return (
    <button type="button" role="switch" aria-checked={checked} className="sr sr-switch" aria-labelledby={`${id}-l`} aria-describedby={hint ? `${id}-h` : undefined}
      onClick={() => { haptics.selection(); onChange(!checked); }} data-testid={testId}>
      <span className="sr-main">
        <span className="lab" id={`${id}-l`}>{label}</span>
        {hint && <span className="hint" id={`${id}-h`}>{hint}</span>}
      </span>
      <span className="sw" aria-hidden="true"><span className="sw-knob" /></span>
    </button>
  );
}

/** Rad som är en handling: knapp (`onClick`) eller länk (`to`), med ikon. `tone="danger"` för det oåterkalleliga. */
export function ActionRow({ icon, label, onClick, to, tone, disabled, id, testId }: { icon?: Icon2CName; label: string; onClick?: () => void; to?: string; tone?: 'danger'; disabled?: boolean; id?: string; testId?: string }) {
  const cls = `sr sr-btn${tone === 'danger' ? ' danger' : ''}`;
  const inner = (
    <>
      {icon && <span className="sr-ico" aria-hidden="true"><Ico name={icon} size={20} /></span>}
      <span className="sr-label">{label}</span>
      <span className="sr-chev" aria-hidden="true"><Chevron /></span>
    </>
  );
  if (to) return <Link to={to} className={cls} id={id} data-testid={testId}>{inner}</Link>;
  return <button type="button" className={cls} onClick={onClick} disabled={disabled} id={id} data-testid={testId}>{inner}</button>;
}
