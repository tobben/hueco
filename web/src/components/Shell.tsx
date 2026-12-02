import type { ReactNode } from 'react';
import { Nav } from './Nav';

/** `wide`: skärmen är en översikt som får en bredare kolumn på stor skärm (se src/wide.css); annars en smal läskolumn. */
export function Shell({ children, tall, wide, className }: { children: ReactNode; tall?: boolean; wide?: boolean; className?: string }) {
  return (
    <div className="app has-nav">
      <main className={`page${tall ? ' tall' : ''}${wide ? ' wide' : ''}${className ? ` ${className}` : ''}`}>{children}</main>
      <Nav />
    </div>
  );
}
