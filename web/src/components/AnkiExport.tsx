import { useEffect, useId, useState } from 'react';
import { ActionRow, Group, Row } from './SettingsRows';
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
    <div data-testid="anki-export">
      <Group title="Exportera till Anki" heading id={`${id}-g`}>
        <p className="sr-note">Ladda ner dina kort som en fil som Anki läser in direkt. Anki planerar repetitionerna själv; det du lärt dig i Hueco räknas inte över.</p>
        <fieldset className="sr-fieldset" aria-describedby={`${id}-d`}>
          <legend className="sr-legend">Vilka kort?</legend>
          <div id={`${id}-d`} className="hint">Dolda och avstängda meningar tas aldrig med. Dina egna anteckningar följer med när du exporterar dina egna kort.</div>
          {ANKI_SCOPES.map((s) => (
            <label key={s.id} className="sr sr-choice">
              <input type="radio" name={`${id}-scope`} value={s.id} checked={scope === s.id} onChange={() => setScope(s.id)} />
              <span className="sr-main"><span className="lab">{s.label}</span><span className="hint">{s.hint}</span></span>
            </label>
          ))}
        </fieldset>
        {needsCollection && (
          <Row label="Samling" htmlFor={`${id}-coll`}>
            <select id={`${id}-coll`} className="sr-select" value={collection} onChange={(e) => setCollection(e.target.value)}>
              {collections.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </Row>
        )}
        <label className="sr sr-choice">
          <input type="checkbox" checked={tags} onChange={(e) => setTags(e.target.checked)} />
          <span className="sr-main"><span className="lab">Lägg till taggar (samling, ordklass och nivå)</span></span>
        </label>
        <ActionRow icon="download" label={busy ? 'Hämtar…' : 'Ladda ner Anki-fil'} onClick={() => void download()} disabled={busy || (needsCollection && !collection)} />
        {err && <div className="notice" role="alert">{err}</div>}
        {msg && <div className="toast" role="status">{msg}</div>}
      </Group>
      <Group title="Så importerar du i Anki" heading>
        <ol className="sr-steps">
          <li>Öppna Anki på datorn och välj <b>Arkiv, Importera</b> (File, Import).</li>
          <li>Välj filen du just laddade ner, <b>hueco-anki-…txt</b>.</li>
          <li>Kontrollera att korttypen är <b>Cloze</b> och leken <b>Hueco</b>, och klicka på <b>Importera</b>.</li>
          <li>Importerar du filen igen senare uppdateras korten i stället för att dubbleras.</li>
        </ol>
        <p className="sr-note">Varje kort har källa och författare (Tatoeba, CC BY 2.0 FR). Behåll uppgiften om du delar korten vidare.</p>
      </Group>
    </div>
  );
}
