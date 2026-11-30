import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Back } from '../components/Icons';
import type { About } from '../lib/types';

const FALLBACK: About = {
  sources: [{ name: 'Tatoeba', url: 'https://tatoeba.org', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', description: 'Meningar och översättningar. Författare anges på varje kort.' }]
};

export function AboutPage() {
  const [about, setAbout] = useState<About>(FALLBACK);
  useEffect(() => { api.about().then(setAbout).catch(() => undefined); }, []);
  return (
    <div className="app">
      <main className="page tall">
        <div className="row" style={{ gap: 8 }}>
          <Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link>
          <h1 className="title">Om Hueco</h1>
        </div>
        <p style={{ lineHeight: 1.5 }}>Hueco är en personlig cloze-app för att träna spanska. Meningarna kommer från projektet Tatoeba, och ljudet är genererat med syntetiska röster.</p>
        <h2 className="sec-title">Källor och licenser</h2>
        {about.sources.map((s) => (
          <div className="word-card" key={s.name}>
            <div className="serif" style={{ fontSize: 20, fontWeight: 600 }}>{s.name}</div>
            <div style={{ fontSize: 14, lineHeight: 1.5 }}>
              {s.description} <a className="ext-link" href={s.url} target="_blank" rel="noreferrer">{s.url.replace(/^https?:\/\//, '')}</a>, licens{' '}
              <a className="ext-link" href={s.licenseUrl} target="_blank" rel="noreferrer">{s.license}</a>.
            </div>
          </div>
        ))}
      </main>
    </div>
  );
}
