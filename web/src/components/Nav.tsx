import { NavLink } from 'react-router-dom';
import { Chart, Collections, Home } from './Icons';

export function Nav() {
  return (
    <nav className="nav" aria-label="Huvudmeny">
      <NavLink to="/" end><Home />Hem</NavLink>
      <NavLink to="/samlingar"><Collections />Samlingar</NavLink>
      <NavLink to="/statistik"><Chart />Statistik</NavLink>
    </nav>
  );
}
