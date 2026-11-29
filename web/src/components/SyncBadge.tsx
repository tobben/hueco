import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { onQueueChange, queueSize } from '../lib/queue';

export function SyncBadge() {
  const [n, setN] = useState(0);
  const userId = useAuth().user?.id;
  useEffect(() => {
    const upd = () => void queueSize(userId).then(setN);
    upd();
    return onQueueChange(upd);
  }, [userId]);
  if (!n) return null;
  return <div className="sync" role="status">{n} {n === 1 ? 'svar väntar' : 'svar väntar'} på synk</div>;
}
