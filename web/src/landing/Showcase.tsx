import { type ReactNode } from 'react';
import { Icon, ProgressBar, ProgressRing, Wordmark } from '../ui';
import { WeekDots } from '../components/WeekDots';
import { RoundDemo, Phone } from './Demo';
import { CoverageCurve, WEEK } from './Screens';

/** "Så ser det ut": appens egna skärmar i en dator-, en surfplatte- och en telefonram i ren CSS. Allt i `em` (ramens bredd styr teckenstorleken), så kompositionen skalar som en bild. Dekorativ; rubriken bredvid bär budskapet. */

function Rail({ compact, active }: { compact?: boolean; active: 'home' | 'stats' }) {
  return (
    <div className={`lp-rail${compact ? ' compact' : ''}`}>
      {!compact && <Wordmark className="lp-rail-logo" />}
      <ul className="lp-rail-nav">
        <li className={active === 'home' ? 'on' : ''}><Icon name="home" width={18} height={18} /><span>Hem</span></li>
        <li><Icon name="collections" width={18} height={18} /><span>Samlingar</span></li>
        <li className={active === 'stats' ? 'on' : ''}><Icon name="chart" width={18} height={18} /><span>Statistik</span></li>
      </ul>
      <div className="lp-rail-foot">
        {compact ? (
          <span className="lp-rail-streak"><Icon name="flame-fill" width={14} height={14} /><b>12</b></span>
        ) : (
          <div className="lp-rail-sum">
            <span className="lp-rail-streak"><Icon name="flame-fill" width={14} height={14} /><b>12</b> dagar</span>
            <span className="lp-rail-lvl">Nivå 14</span>
            <ProgressBar value={72} thin label="Nivå, exempel" />
          </div>
        )}
        <div className="lp-rail-set"><Icon name="gear" width={18} height={18} /><span>Inställningar</span></div>
      </div>
    </div>
  );
}

export function HomeWide() {
  return (
    <div className="lp-wide">
      <Rail active="home" />
      <div className="lp-wide-main">
        <div className="lp-wide-head"><span className="lp-wide-date">Onsdag kväll</span><span className="lp-wide-h">Buenas tardes.</span></div>
        <div className="lp-wide-cols">
          <div className="lp-wide-col">
            <div className="lp-w-card lp-w-today">
              <div className="lp-w-eyebrow">Idag</div>
              <div className="lp-w-nums"><div><b>6</b><small>att repetera</small></div><div><b>4</b><small>nya meningar</small></div></div>
              <div className="lp-w-btn">Dagens runda · 10 kort<Icon name="arrow" width={16} height={16} /></div>
              <div className="lp-w-lvl">
                <div className="lp-w-lvl-r"><span>Nivå 14</span><span className="lp-d-streak"><Icon name="flame-fill" width={12} height={12} />12 dagar</span></div>
                <ProgressBar value={72} thin label="Nivå, exempel" />
                <WeekDots hidden days={WEEK} />
              </div>
            </div>
            <div className="lp-w-card lp-w-pick">
              <div className="lp-w-pick-h"><span>Välj själv</span><span className="lp-w-modes"><Icon name="choice" width={14} height={14} /><Icon name="pencil" width={14} height={14} /><Icon name="headphones" width={14} height={14} /><Icon name="waveform" width={14} height={14} /><Icon name="language" width={14} height={14} /></span></div>
              <div className="lp-w-line"><Icon name="play" width={14} height={14} /><span>Starta runda · 10 kort</span><Icon name="chevron" width={14} height={14} /></div>
              <div className="lp-w-line"><Icon name="collections" width={14} height={14} /><span><b>Fler val</b><small>Övar: Alla samlingar</small></span><Icon name="chevron" width={14} height={14} /></div>
            </div>
          </div>
          <div className="lp-wide-col">
            <div className="lp-w-card lp-w-goal">
              <ProgressRing value={60} size={52} stroke={6}><span className="lp-s-ringnum">60<small>%</small></span></ProgressRing>
              <div><b>Dagens mål</b><small>60 av 100 poäng</small></div>
            </div>
            <div className="lp-w-card lp-w-find"><span className="lp-w-find-ico"><Icon name="target" width={16} height={16} /></span><span><b>Hitta din nivå</b><small>Ett kort test, under 5 minuter.</small></span></div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StatsTablet() {
  return (
    <div className="lp-wide lp-tab">
      <Rail compact active="stats" />
      <div className="lp-wide-main">
        <div className="lp-wide-head"><span className="lp-wide-h">Statistik</span></div>
        <div className="lp-w-card lp-w-cover">
          <ProgressRing value={62} size={64} stroke={7}><span className="lp-s-ringnum">62<small>%</small></span></ProgressRing>
          <div><div className="lp-w-eyebrow">Du förstår ca</div><div className="lp-w-big">62 % <span>av vanlig spanska</span></div></div>
        </div>
        <div className="lp-w-card lp-w-curve"><CoverageCurve /></div>
        <div className="lp-w-card lp-w-words">
          <div className="lp-w-row"><span>Inlärda ord</span><small>mot 1 500</small></div>
          <div className="lp-w-big">1 258 <span>+18 denna vecka</span></div>
          <ProgressBar value={84} thin label="Inlärda ord, exempel" />
        </div>
      </div>
    </div>
  );
}

function Laptop({ children }: { children: ReactNode }) {
  return (
    <div className="lp-laptop" aria-hidden="true">
      <div className="lp-laptop-lid"><div className="lp-laptop-cam" /><div className="lp-laptop-screen">{children}</div></div>
      <div className="lp-laptop-base"><i /></div>
    </div>
  );
}
function Tablet({ children }: { children: ReactNode }) {
  return (
    <div className="lp-tablet" aria-hidden="true"><div className="lp-tablet-screen">{children}</div></div>
  );
}

export function Showcase() {
  return (
    <div className="lp-show" role="img" aria-label="Hueco på dator, surfplatta och telefon: Hem med sidomeny, Statistik och en runda. Skärmbilderna visar exempeldata.">
      <div className="lp-show-stage">
        <div className="lp-show-laptop"><Laptop><HomeWide /></Laptop></div>
        <div className="lp-show-tablet"><Tablet><StatsTablet /></Tablet></div>
        <div className="lp-show-phone"><Phone><RoundDemo still /></Phone></div>
      </div>
    </div>
  );
}
