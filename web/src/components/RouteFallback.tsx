import { Skeleton } from '../ui';
import { Nav } from './Nav';

/**
 * Visas medan en skärms chunk hämtas (React.lazy). Samma yttre mått som en vanlig skärm (rubrikrad, två kort, menyn nedtill),
 * så att sidan inte hoppar när skärmen kommer. Skelettet är dekorativt; skärmläsaren får "Laddar…".
 * `nav={false}` för skärmar utan bottenmeny (inloggningens bisidor).
 */
export function RouteFallback({ nav = true }: { nav?: boolean }) {
  return (
    <div className={nav ? 'app has-nav' : 'app'} data-testid="route-fallback">
      <main className="page tall wide" aria-busy="true">
        <p className="sr-only" role="status">Laddar…</p>
        <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <span className="gap-loader" style={{ margin: "11px 0" }} />
          <Skeleton h={132} r={20} />
          <Skeleton h={132} r={20} />
        </div>
      </main>
      {nav ? <Nav /> : null}
    </div>
  );
}
