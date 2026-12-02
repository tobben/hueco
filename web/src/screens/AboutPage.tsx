import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Back } from '../components/Icons';
import { IllusWelcome } from '../components/Illustrations';
import { APP_BUILD_TIME, buildLabel } from '../lib/buildInfo';
import { Group, Row } from '../components/SettingsRows';
import { SupportCard } from '../components/SupportCard';
import { supportOf } from '../lib/support';
import type { About } from '../lib/types';
import './settings.css';
import './about.css';

const FALLBACK: About = {
  sources: [{ name: 'Tatoeba', url: 'https://tatoeba.org', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', description: 'Meningar och översättningar. Författare anges på varje kort.' }],
  version: { buildTimeUtc: null, environment: '' },
  supportUrl: null,
  supportLabel: null
};

export function AboutPage() {
  const [about, setAbout] = useState<About>(FALLBACK);
  useEffect(() => { api.about().then(setAbout).catch(() => undefined); }, []);
  return (
    <div className="app">
      <main className="page tall">
        <div className="about-top">
          <Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link>
          <h1 className="title">Om Hueco</h1>
        </div>
        <div className="about-hero">
          <IllusWelcome />
          <div className="logo" style={{ textAlign: 'center' }}>hueco<span>_</span></div>
          <p>Hueco är en personlig app för att träna spanska med luckmeningar. Meningarna kommer från projektet Tatoeba. Ljudet läses upp med enhetens egen röst, eller spelas från en ljudfil när meningen har en.</p>
        </div>
        <h2 className="sec-title">Version</h2>
        <div data-testid="version">
          <Group>
            <Row label="Appen"><span className="sr-val" data-testid="version-app">{buildLabel(APP_BUILD_TIME)}</span></Row>
            <Row label="Servern"><span className="sr-val" data-testid="version-server">{buildLabel(about.version.buildTimeUtc)}{about.version.environment ? `, ${about.version.environment}` : ''}</span></Row>
          </Group>
        </div>
        <h2 className="sec-title">Källor och licenser</h2>
        {about.sources.map((s) => (
          <div className="card flat about-src word-card" key={s.name}>
            <div className="name">{s.name}</div>
            <div className="desc">
              {s.description} <a className="ext-link" href={s.url} target="_blank" rel="noreferrer">{s.url.replace(/^https?:\/\//, '')}</a>, licens{' '}
              <a className="ext-link" href={s.licenseUrl} target="_blank" rel="noreferrer">{s.license}</a>.
            </div>
          </div>
        ))}
        <SupportCard support={supportOf(about)} />
      </main>
    </div>
  );
}
