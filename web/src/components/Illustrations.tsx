import type { ReactNode } from 'react';

/**
 * Hueco-illustrationerna (varv 2D): inline SVG, inga externa bilder. Språket är "papel y azafrán": ett papper (ytan), bläck (linjer),
 * saffran (det enda som är levande) och luckan (en tonad plats med understrykning). Färgerna kommer från CSS (onboarding.css, `.il-*`),
 * så de följer tema och accentfärg. Alla är dekorativa (`aria-hidden`); rubriken bredvid bär budskapet.
 */
const Svg = ({ children, label }: { children: ReactNode; label?: string }) => (
  <svg className="il" viewBox="0 0 160 120" fill="none" aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>{children}</svg>
);

/** Ett brev med en lucka i raden som tittar upp ur kuvertet, och en saffransbock: "mejlet är på väg". */
export function IllusMail() {
  return (
    <Svg>
      <ellipse className="il-shadow" cx="80" cy="110" rx="50" ry="5" />
      <g transform="rotate(-4 78 30)">
        <rect className="il-paper2" x="48" y="12" width="64" height="48" rx="8" />
        <rect className="il-bar" x="58" y="24" width="30" height="6" rx="3" />
        <rect className="il-gap" x="92" y="21" width="12" height="12" rx="3" />
        <path className="il-gapline" d="M92 33h12" />
        <rect className="il-bar" x="58" y="40" width="42" height="6" rx="3" />
      </g>
      <rect className="il-paper" x="24" y="38" width="112" height="68" rx="14" />
      <path className="il-fold" d="M28 46l50 36a4 4 0 0 0 4.6 0L132 46" />
      <circle className="il-gold" cx="122" cy="94" r="17" />
      <path className="il-oncolor" d="M114 94l6 6 11-12" />
    </Svg>
  );
}

/** En sida med en lucka i meningen och ett frågetecken: "den här sidan finns inte". */
export function IllusLost() {
  return (
    <Svg>
      <ellipse className="il-shadow" cx="80" cy="111" rx="52" ry="5" />
      <rect className="il-paper" x="20" y="18" width="112" height="86" rx="14" />
      <rect className="il-bar" x="36" y="36" width="44" height="8" rx="4" />
      <rect className="il-gap" x="88" y="31" width="32" height="18" rx="5" />
      <path className="il-gapline" d="M88 49h32" />
      <rect className="il-bar" x="36" y="60" width="72" height="8" rx="4" />
      <rect className="il-bar" x="36" y="76" width="46" height="8" rx="4" />
      <circle className="il-gold" cx="128" cy="26" r="16" />
      <path className="il-oncolor" d="M122.5 22.5a5.5 5.5 0 1 1 7.6 5.1c-1.5.7-2.1 1.6-2.1 3M128 36v.01" />
    </Svg>
  );
}

/** Ett moln med ett streck över: "ingen kontakt just nu". */
export function IllusOffline() {
  return (
    <Svg>
      <ellipse className="il-shadow" cx="80" cy="111" rx="46" ry="5" />
      <path className="il-paper" d="M44 94h66a22 22 0 0 0 3.5-43.7A30 30 0 0 0 56 44a24 24 0 0 0-12 50z" />
      <rect className="il-bar" x="52" y="66" width="30" height="7" rx="3.5" />
      <rect className="il-gap" x="88" y="62" width="22" height="14" rx="4" />
      <path className="il-gapline" d="M88 76h22" />
      <path className="il-slash" d="M40 22l82 84" />
    </Svg>
  );
}

/** Trappsteg där ett är saffran: "här är du". Till nivåtestet. */
export function IllusStairs() {
  return (
    <Svg>
      <ellipse className="il-shadow" cx="80" cy="110" rx="58" ry="5" />
      <rect className="il-paper" x="16" y="82" width="24" height="24" rx="6" />
      <rect className="il-paper" x="44" y="66" width="24" height="40" rx="6" />
      <rect className="il-gold" x="72" y="48" width="24" height="58" rx="6" />
      <rect className="il-paper" x="100" y="30" width="24" height="76" rx="6" />
      <rect className="il-paper" x="128" y="14" width="24" height="92" rx="6" />
      <path className="il-pin" d="M84 38V24" />
      <circle className="il-pin-dot" cx="84" cy="21" r="5" />
    </Svg>
  );
}

/** En ensam rad med en lucka som väntar: tomt läge som säger "här fattas något, och du fyller det". */
export function IllusGapEmpty() {
  return (
    <Svg>
      <ellipse className="il-shadow" cx="80" cy="108" rx="48" ry="5" />
      <rect className="il-paper" x="18" y="30" width="124" height="66" rx="14" />
      <rect className="il-bar" x="34" y="52" width="38" height="8" rx="4" />
      <rect className="il-gap" x="80" y="45" width="34" height="22" rx="6" />
      <path className="il-gapline" d="M80 67h34" />
      <rect className="il-bar" x="34" y="76" width="64" height="8" rx="4" />
      <path className="il-spark" d="M128 20l2.4 6.6 6.6 2.4-6.6 2.4L128 38l-2.4-6.6-6.6-2.4 6.6-2.4z" />
    </Svg>
  );
}

/** Hälsningen med en tonad lucka där ett ord landar: en liten, återhållen scen till Om-sidan och onboarding. */
export function IllusWelcome() {
  return (
    <Svg>
      <ellipse className="il-shadow" cx="80" cy="110" rx="52" ry="5" />
      <rect className="il-paper" x="18" y="26" width="124" height="74" rx="16" />
      <rect className="il-bar" x="34" y="46" width="30" height="8" rx="4" />
      <rect className="il-gap on" x="72" y="40" width="40" height="20" rx="6" />
      <path className="il-gapline" d="M72 60h40" />
      <path className="il-oncolor-ink" d="M82 50l5 5 11-11" />
      <rect className="il-bar" x="34" y="72" width="70" height="8" rx="4" />
      <path className="il-spark" d="M128 14l2.4 6.6 6.6 2.4-6.6 2.4L128 32l-2.4-6.6-6.6-2.4 6.6-2.4z" />
    </Svg>
  );
}

export interface GapSentenceProps {
  before: string;
  word: string;
  after: string;
  /** Svensk översättning under meningen. */
  translation?: string;
  /** Svarsalternativ som visas under meningen; `word` markeras som valt. Visas bara när skärmen är hög nog (CSS). */
  options?: string[];
  /** `lg` = hjälten på inloggningen och första skärmen; `sm` = kompakt. */
  size?: 'lg' | 'sm';
}

/**
 * Gap-demon: "Yo ___ español." där luckan fylls av ordet. Dekorativ (`aria-hidden`), spelas en gång med fjäder och är statiskt ifylld
 * vid reducerad rörelse (animationen ligger bara i `no-preference`). Samma form som luckan i Rundan: tonad plats med understrykning.
 */
export function GapSentence({ before, word, after, translation, options, size = 'lg' }: GapSentenceProps) {
  return (
    <div className={`gs gs-${size}`} aria-hidden="true">
      <p className="gs-s serif" lang="es">{before}<span className="gs-gap"><span className="gs-word">{word}</span></span>{after}</p>
      {translation && <p className="gs-t" lang="sv">{translation}</p>}
      {options && (
        <div className="gs-o">
          {options.map((o) => <span key={o} lang="es" className={o === word ? 'on' : undefined}>{o}</span>)}
        </div>
      )}
    </div>
  );
}
