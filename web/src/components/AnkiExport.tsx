import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { ANKI_SCOPES, ankiErrorMessage, ankiFilename, countAnkiRows, type AnkiScope } from '../lib/ankiExport';
import type { CollectionInfo } from '../lib/types';
import { files } from '../platform';

/**
 * Exportera till Anki (E2-10): användaren väljer omfång och laddar ner en textfil som Anki läser via Arkiv, Importera.
 * Ingen schemaläggning följer med: Anki planerar repetitionerna själv.
 */
export function AnkiExport() {
  const id = useId();
  const [scope, setScope] = useState<AnkiScope>('learned');
  const [collections, setCollections] = useState<CollectionInfo[]>([]);
  const [collection, setCollection] = useState('');
  const [tags, setTags] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api.collections().then((c) => { setCollections(c); setCollection((cur) => cur || c[0]?.slug || ''); }).catch(() => setCollections([]));
  }, []);

  async function download() {
    setMsg(''); setErr(''); setBusy(true);
    try {
      const { blob, disposition } = await api.exportAnki(scope, { collection, tags });
      const name = ankiFilename(disposition);
      const rows = countAnkiRows(await blob.text());
      const saved = await files.save(name, blob);
      if (saved === 'cancelled') setMsg('Exporten avbröts. Tryck på knappen igen när du vill spara filen.');
      else setMsg(`Klart: ${rows} kort ${saved === 'shared' ? 'delade' : 'sparade'} som ${name}. Följ stegen nedan för att importera dem i Anki.`);
    } catch (e) {
      setErr(ankiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const needsCollection = scope === 'collection';
  return (
    <section className="sub-section" aria-labelledby={`${id}-h`} data-testid="anki-export">
      <h3 className="sec-title" id={`${id}-h`}>Exportera till Anki</h3>
      <p style={{ margin: 0 }}>
        Ladda ner dina kort som en fil som Anki läser in direkt. Anki planerar repetitionerna själv; det du lärt dig i Hueco räknas inte över.
      </p>

      <fieldset className="report-fieldset" aria-describedby={`${id}-d`}>
        <legend className="sec-title">Vilka kort?</legend>
        <div id={`${id}-d`} className="muted" style={{ fontSize: '0.7647rem', margin: '4px 0 8px' }}>
          Dolda och avstängda meningar tas aldrig med. Dina egna anteckningar följer med när du exporterar dina egna kort.
        </div>
        {ANKI_SCOPES.map((s) => (
          <label key={s.id} className="radio-row" style={{ alignItems: 'flex-start', paddingTop: 8, paddingBottom: 8 }}>
            <input type="radio" name={`${id}-scope`} value={s.id} checked={scope === s.id} onChange={() => setScope(s.id)} />
            <span>{s.label}<span className="muted" style={{ display: 'block', fontSize: '0.7647rem' }}>{s.hint}</span></span>
          </label>
        ))}
      </fieldset>

      {needsCollection && (
        <div className="field">
          <label htmlFor={`${id}-coll`}>Samling</label>
          <select id={`${id}-coll`} value={collection} onChange={(e) => setCollection(e.target.value)}>
            {collections.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </div>
      )}

      <label className="radio-row">
        <input type="checkbox" checked={tags} onChange={(e) => setTags(e.target.checked)} />
        <span>Lägg till taggar (samling, ordklass och nivå)</span>
      </label>

      <button className="btn-primary" onClick={() => void download()} disabled={busy || (needsCollection && !collection)}>
        {busy ? 'Hämtar…' : 'Ladda ner Anki-fil'}
      </button>
      {err && <div className="notice" role="alert">{err}</div>}
      {msg && <div className="toast" role="status">{msg}</div>}

      <h4 className="sec-title" style={{ marginTop: 4 }}>Så importerar du i Anki</h4>
      <ol style={{ margin: 0, paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <li>Öppna Anki på datorn och välj <b>Arkiv, Importera</b> (File, Import).</li>
        <li>Välj filen du just laddade ner, <b>hueco-anki-…txt</b>.</li>
        <li>Kontrollera att korttypen är <b>Cloze</b> och leken <b>Hueco</b>, och klicka på <b>Importera</b>.</li>
        <li>Importerar du filen igen senare uppdateras korten i stället för att dubbleras.</li>
      </ol>
      <p className="muted" style={{ margin: 0, fontSize: '0.7647rem' }}>
        Varje kort har källa och författare (Tatoeba, CC BY 2.0 FR). Behåll uppgiften om du delar korten vidare.
      </p>
    </section>
  );
}
