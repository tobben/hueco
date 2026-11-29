import type { ReactNode } from 'react';
import { Nav } from './Nav';

export function Shell({ children, tall }: { children: ReactNode; tall?: boolean }) {
  return (
    <div className="app">
      <main className={`page${tall ? ' tall' : ''}`}>{children}</main>
      <Nav />
    </div>
  );
}
