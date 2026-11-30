/** Felmeddelande när en skärm inte kunde hämta sin data: begriplig svenska och en tydlig väg framåt, aldrig råa statuskoder. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="notice load-error" role="alert" data-testid="load-error">
      <div>{message}</div>
      <button className="btn-ghost" style={{ minHeight: 44, marginTop: 10, color: 'var(--text)' }} onClick={onRetry}>Försök igen</button>
    </div>
  );
}
