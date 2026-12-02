import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { haptics } from '../platform';

export type ButtonVariant = 'primary' | 'secondary' | 'chip' | 'text' | 'danger';
const CLASS: Record<ButtonVariant, string> = { primary: 'btn-primary', secondary: 'btn-ghost', chip: 'btn-chip', text: 'btn-text', danger: 'btn-danger' };

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  /** primary = en per skärm (≥ 56 px), secondary = ramad, chip = växlare (aria-pressed), text = understruken länkknapp, danger = oåterkalleligt. */
  variant?: ButtonVariant;
  /** `sm` ger en kompakt primärknapp (44 px). Aldrig lägre: tryckytor är minst 44 px. */
  size?: 'md' | 'sm';
  /** Fyller hela bredden (primary gör det alltid). */
  full?: boolean;
  /** Haptisk återkoppling vid tryck (no-op på iOS-webben, se platform/haptics). */
  haptic?: 'light' | 'medium' | 'selection';
  /** Ikon (ReactNode, normalt `<Icon/>`) före eller efter texten. */
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
  /** Ger en länk (react-router) med samma utseende i stället för en knapp. */
  to?: string;
  className?: string;
}

/**
 * Knappen. Pressed-läge (`:active`) i stället för hover, fokusring via `:focus-visible`, avstängd = 50 % opacitet.
 * Använd `variant="primary"` högst en gång per skärm; resten secondary/text.
 */
export function Button({ variant = 'primary', size = 'md', full, haptic, iconLeft, iconRight, to, className, children, onClick, type = 'button', ...rest }: Props) {
  const cls = [CLASS[variant], size === 'sm' ? 'sm' : '', full && variant !== 'primary' ? 'w-full' : '', className ?? ''].filter(Boolean).join(' ');
  const inner = <>{iconLeft}{children}{iconRight}</>;
  const fire = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (haptic === 'selection') haptics.selection(); else if (haptic) haptics.impact(haptic);
    onClick?.(e);
  };
  if (to) return <Link to={to} className={cls}>{inner}</Link>;
  return <button type={type} className={cls} onClick={fire} {...rest}>{inner}</button>;
}
