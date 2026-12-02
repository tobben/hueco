import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { roundQuery, setActiveCollection } from '../lib/activeCollection';
import { accuracyText, splitName } from '../lib/grammar';
import { useSettings } from '../lib/settings';
import { Icon, ProgressRing } from '../ui';
import type { WeakPoint } from '../lib/types';

/** Så många svaga punkter visas direkt; resten fälls ut med "Visa alla". Håller kortet kort. */
const SHOWN = 3;

const NameParts = ({ name }: { name: string }) => <>{splitName(name).map((p, i) => <span key={i} lang={p.es ? 'es' : 'sv'}>{p.text}</span>)}</>;

/**
 * "Dina svagaste grammatikpunkter" som kompakta kort (varv 2B): träffsäkerheten som ring (värdet står också som text), namnet och en tydlig "Träna".
 * Träffsäkerheten räknas enligt ADR 0020 (samma som veckorapporten och Dina vanligaste fel).
 */
export function WeakPoints({ weak }: { weak: WeakPoint[] }) {
  const [all, setAll] = useState(false);
  const nav = useNavigate();
  const { mode } = useSettings();
  const shown = all ? weak : weak.slice(0, SHOWN);
  return (
    <section className="card st-section" data-testid="weak-points" aria-labelledby="weak-h">
      <h2 className="sec-title" id="weak-h">Dina svagaste grammatikpunkter</h2>
      {weak.length === 0 ? (
        <div className="st-empty" data-testid="weak-empty">
          <span className="st-empty-ico" aria-hidden="true"><Icon name="target" width={22} height={22} /></span>
          <div>
            <p className="st-empty-title">Här dyker dina svaga punkter upp</p>
            <p className="muted st-empty-text">Här visas de grammatikspår du missar mest, när du har minst 10 svar i ett spår de senaste 30 dagarna. <Link to="/samlingar" className="btn-text">Välj ett grammatikspår</Link></p>
          </div>
        </div>
      ) : (
        <>
          <ul className="weak-list st-weak">
            {shown.map((w) => (
              <li key={w.tag} data-testid={`weak-${w.tag}`}>
                <ProgressRing value={w.accuracyPct} size={56} stroke={6} label={`Träffsäkerhet ${w.name}`} valueText={`${w.accuracyPct} %`}>
                  <span className="st-ring-num">{w.accuracyPct}<small>%</small></span>
                </ProgressRing>
                <div className="st-weak-main">
                  <h3><NameParts name={w.name} /></h3>
                  <div className="muted" lang="sv" data-testid="weak-acc">{accuracyText(w.correct, w.answers, w.nearly)}</div>
                </div>
                <button type="button" className="btn-ghost st-train" data-testid={`train-${w.tag}`} aria-label={`Träna ${w.name}`}
                  onClick={() => { setActiveCollection(w.collection); nav(`/runda/${mode}${roundQuery(w.collection)}`); }}>Träna</button>
              </li>
            ))}
          </ul>
          {weak.length > SHOWN && (
            <button type="button" className="btn-text st-more-btn" data-testid="weak-toggle" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'Visa färre' : `Visa alla ${weak.length}`}</button>
          )}
        </>
      )}
    </section>
  );
}
