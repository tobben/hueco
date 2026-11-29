import { thousands } from '../lib/format';

/**
 * Tvåfärgad förloppsstapel: inlärda (fylld accent) och sedda men inte inlärda (randig). Skiljs åt med mönster och inte bara
 * färg, och har en textsammanfattning för skärmläsare.
 */
export function CollectionProgress({ learned, seen, total }: { learned: number; seen: number; total: number }) {
  const t = Math.max(1, total);
  const learnedPct = Math.min(100, (learned / t) * 100);
  const seenPct = Math.min(100, Math.max(learnedPct, (seen / t) * 100));
  const text = `Inlärda ${thousands(learned)} av ${thousands(total)} meningar, sedda ${thousands(seen)}`;
  return (
    <div className="cprog" role="img" aria-label={text}>
      <div className="seen" style={{ width: `${seenPct}%` }} />
      <div className="learned" style={{ width: `${learnedPct}%` }} />
    </div>
  );
}
