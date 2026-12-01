import { useEffect, useState } from 'react';
import { api } from '../api';
import { myWordsErrorMessage } from '../lib/myWords';
import { isWordSaved } from '../lib/savedWords';

type Saved = 'unknown' | 'no' | 'yes';

/**
 * "Spara ord" (ADR 0014): sparar grundformen i Mina ord. Tryckytan är minst 44 px och texten säger vad som händer (ingen ikon som enda budskap).
 * Om ordet redan är sparat blir knappen "Sparat. Tryck för att ta bort" och tar bort det. Kräver nät; fel visas som text och knappen går att trycka igen.
 */
export function SaveWord({ lemma, word, clozeId }: { lemma: string; word: string; clozeId?: number }) {
  const [saved, setSaved] = useState<Saved>('unknown');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    setSaved('unknown'); setMsg(''); setErr('');
    isWordSaved(lemma, () => api.myWords()).then((yes) => live && setSaved(yes ? 'yes' : 'no')).catch(() => live && setSaved('no'));
    return () => { live = false; };
  }, [lemma]);

  async function toggle() {
    setBusy(true); setErr(''); setMsg('');
    try {
      if (saved === 'yes') {
        await api.removeWord(lemma);
        setSaved('no'); setMsg(`${lemma} är borttaget ur Mina ord.`);
      } else {
        await api.saveWord(word, clozeId);
        setSaved('yes'); setMsg(`${lemma} är sparat i Mina ord.`);
      }
    } catch (e) {
      setErr(myWordsErrorMessage(e, saved === 'yes' ? 'remove' : 'save'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="save-word" data-testid="save-word">
      <button type="button" className={saved === 'yes' ? 'btn-ghost' : 'btn-primary'} onClick={() => void toggle()} disabled={busy || saved === 'unknown'} data-testid="save-word-btn" data-saved={saved === 'yes'}>
        {busy ? 'Ett ögonblick…' : saved === 'yes' ? 'Sparat. Tryck för att ta bort' : 'Spara ord'}
      </button>
      <div role="status" aria-live="polite" className="save-word-msg" data-testid="save-word-msg">{msg}</div>
      {err && <p role="alert" className="sheet-error" data-testid="save-word-error">{err}</p>}
    </div>
  );
}
