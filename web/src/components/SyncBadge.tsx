import { useEffect, useState } from 'react';
import { onQueueChange, queueSize } from '../lib/queue';

export function SyncBadge() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const upd = () => void queueSize().then(setN);
    upd();
    return onQueueChange(upd);
  }, []);
  if (!n) return null;
  return <div className="sync" role="status">{n} {n === 1 ? 'svar väntar' : 'svar väntar'} på synk</div>;
}
