import type { ReactNode } from 'react';

/** Tomt läge: en ikon eller illustration, en rubrik, en mening om vad man gör härnäst, och högst en knapp. */
export function EmptyState({ icon, title, children, action, ...rest }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; 'data-testid'?: string }) {
  return (
    <div className="empty" {...rest}>
      {icon && <div className="empty-ico" aria-hidden="true">{icon}</div>}
      <h2 className="empty-title">{title}</h2>
      {children && <p className="muted empty-text">{children}</p>}
      {action}
    </div>
  );
}
