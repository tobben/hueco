import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Chevron } from '../components/Icons';

interface Props {
  /** Ikon i en rund platta till vänster (valfri). */
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Höger sida: värde, badge eller egen kontroll. Raden med `to`/`onClick` visar en pil om `trailing` saknas. */
  trailing?: ReactNode;
  to?: string;
  onClick?: () => void;
  'aria-label'?: string;
  'data-testid'?: string;
}

/** Listrad, minst 56 px hög. Länk (`to`), knapp (`onClick`) eller statisk. Hela raden är tryckytan. */
export function ListRow({ icon, title, subtitle, trailing, to, onClick, ...rest }: Props) {
  const body = (
    <>
      {icon && <span className="lrow-ico" aria-hidden="true">{icon}</span>}
      <span className="lrow-main"><span className="lrow-title">{title}</span>{subtitle && <span className="lrow-sub">{subtitle}</span>}</span>
      {trailing ?? ((to || onClick) && <span className="lrow-chev" aria-hidden="true"><Chevron /></span>)}
    </>
  );
  if (to) return <Link to={to} className="lrow" {...rest}>{body}</Link>;
  if (onClick) return <button type="button" className="lrow" onClick={onClick} {...rest}>{body}</button>;
  return <div className="lrow" {...rest}>{body}</div>;
}
