import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Back } from '../components/Icons';
import { IllusWelcome } from '../components/Illustrations';
import { APP_BUILD_TIME, buildId, buildLabel } from '../lib/buildInfo';
import { appUpdate } from '../lib/appUpdate';
import { updates, type CheckResult } from '../platform';
import { Group, Row } from '../components/SettingsRows';
import { SupportCard } from '../components/SupportCard';
import { FeedbackLink } from '../components/FeedbackSheet';
import { supportOf } from '../lib/support';
import type { About } from '../lib/types';
import { Wordmark } from '../ui';
import './settings.css';
import './about.css';

const FALLBACK: About = {
  sources: [{ name: 'Tatoeba', url: 'https://tatoeba.org', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', description: 'Meningar och översättningar. Författare anges på varje kort.' }],
  version: { buildTimeUtc: null, environment: '' },
  content: { ready: true, seeding: false, clozes: 0 },
  supportUrl: null,
  supportLabel: null
};

type CheckState = 'busy' | CheckResult;
const CHECK_TEXT: Record<string, string> = {
  busy: 'Söker…',
  latest: 'Du har senaste versionen.',
  updating: 'Uppdaterar…',
  offline: 'Det gick inte att söka: kolla nätet och försök igen.',
  unsupported: 'Den här webbläsaren kan inte söka efter uppdatering. Ladda om sidan.'
};

export function AboutPage() {
  const [about, setAbout] = useState<About>(FALLBACK);
  useEffect(() => { api.about().then(setAbout).catch(() => undefined); }, []);
  const [check, setCheck] = useState<CheckState | null>(null);
  async function runCheck() {
    setCheck('busy');
    const r = await updates.check();
    setCheck(r);
    // En ny version som hittats tas i bruk här (Om-sidan är en säker plats), annars väntar den på rätt tillfälle.
    if (r === 'updating') appUpdate.tryActivate();
  }
  return (
    <div className="app">
      <main className="page tall">
        <div className="about-top">
          <Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link>
          <h1 className="title">Om Hueco</h1>
        </div>
        <div className="about-hero">
          <IllusWelcome />
          <Wordmark animate />
          <p>Hueco är en personlig app för att träna spanska med luckmeningar. Meningarna kommer från projektet Tatoeba. Ljudet läses upp med enhetens egen röst, eller spelas från en ljudfil när meningen har en.</p>
        </div>
        <h2 className="sec-title">Version</h2>
        <div data-testid="version">
          <Group>
            <Row label="Appen"><span className="sr-val" data-testid="version-app">{buildLabel(APP_BUILD_TIME)}</span></Row>
            <Row label="Servern"><span className="sr-val" data-testid="version-server">{buildLabel(about.version.buildTimeUtc)}{about.version.environment ? `, ${about.version.environment}` : ''}</span></Row>
            <Row label={`Version ${buildId(APP_BUILD_TIME) ?? 'okänd'}`} hint={check ? undefined : 'Appen uppdateras annars av sig själv.'}>
              <button className="btn-text" type="button" data-testid="check-update" disabled={check === 'busy'} onClick={() => void runCheck()}>Sök efter uppdatering</button>
            </Row>
          </Group>
          <p className="sr-val" role="status" data-testid="update-result" style={{ textAlign: 'left', minHeight: '1.4em' }}>{CHECK_TEXT[check ?? ''] ?? ''}</p>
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
        <div className="fb-link-row"><FeedbackLink testId="about-feedback">Ge feedback eller berätta vad som är fel</FeedbackLink></div>
      </main>
    </div>
  );
}
