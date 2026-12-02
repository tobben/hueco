import type { ElementType, HTMLAttributes, ReactNode } from 'react';

interface CardProps extends Omit<HTMLAttributes<HTMLElement>, 'className'> {
  /** default = upphöjd yta; hero = accenttonad (en per skärm, skärmens huvuduppgift); flat = utan skugga (kort i kort, listor). */
  tone?: 'default' | 'hero' | 'flat';
  as?: ElementType;
  className?: string;
  children: ReactNode;
}

/** Kortet: yta, 28 px radie, elevation `--e2`. Innehållet staplas med 16 px avstånd. */
export function Card({ tone = 'default', as: Tag = 'div', className, children, ...rest }: CardProps) {
  const cls = ['card', tone === 'hero' ? 'hero' : tone === 'flat' ? 'flat' : '', className ?? ''].filter(Boolean).join(' ');
  return <Tag className={cls} {...rest}>{children}</Tag>;
}
