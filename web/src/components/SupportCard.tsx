import { useId, useState, type ReactNode, type SVGProps } from 'react';
import { Card } from '../ui';
import { Heart } from './IconsOnboarding';
import { Close } from './Icons';
import { haptics } from '../platform';
import { dismissSupport, shouldShowSupportNudge, isSupportDismissed, supportNudgeEnabled, useSupport, type Support } from '../lib/support';
import type { Stats } from '../lib/types';
import './support.css';

/**
 * Stötta Hueco (S2): frivilliga donationer som en vanlig extern länk. Allt i den här filen är dolt när servern inte har någon adress
 * (`Support__Url` tom, se docs/DEPLOY.md). Ingen spårning, ingen inbäddning, inga tredjepartsskript: länken är en <a target="_blank"
 * rel="noopener noreferrer">. Använd `<SupportCard />` var som helst (den hämtar adressen själv) och se docs/DESIGN.md, "Stötta Hueco (S2)".
 */

/** Ikon för "öppnas i ny flik": ruta med pil ut. 24-rutnät, streck 1,8, currentColor, dekorativ. */
export const ExternalIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
  </svg>
);

export const SUPPORT_TEXT = 'Hueco är gratis och utan reklam. Om du vill hjälpa mig att hålla det igång och bygga vidare kan du bjuda på en kaffe.';
export const SUPPORT_FINE = 'Allt i appen fungerar lika bra utan. Länken öppnar en extern sida i en ny flik.';

interface LinkProps extends Support {
  /** `button`: ramad knapp (standard). `row`: listrad i Inställningar (Group). `text`: understruken textlänk, till exempel i en sidfot. */
  variant?: 'button' | 'row' | 'text';
  /** Raden: undertext under etiketten. */
  hint?: string;
  testId?: string;
  onOpen?: () => void;
}

/**
 * Själva länken. Namnet säger att den öppnas i en ny flik (`aria-label` börjar med den synliga texten). Tryckytan är minst 44 px
 * (knapp 52, rad 56, textlänk 44).
 */
export function SupportAnchor({ url, label, variant = 'button', hint, testId = 'support-link', onOpen }: LinkProps) {
  const name = `${label}, öppnas i ny flik`;
  const common = { href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': name, 'data-testid': testId, onClick: onOpen } as const;
  if (variant === 'row') {
    return (
      <a className="sr sr-btn support-row" {...common}>
        <span className="sr-ico" aria-hidden="true"><Heart width={20} height={20} /></span>
        <span className="sr-label">{label}{hint && <span className="support-row-hint">{hint}</span>}</span>
        <span className="sr-chev" aria-hidden="true"><ExternalIcon /></span>
      </a>
    );
  }
  if (variant === 'text') return <a className="support-text" {...common}>{label}<ExternalIcon width={16} height={16} /></a>;
  return <a className="btn-ghost support-btn" {...common}>{label}<ExternalIcon /></a>;
}

interface CardProps {
  /** Utan `support` hämtar kortet adressen själv (GET /about) och visas inte alls när den saknas. */
  support?: Support | null;
  /** Rubrikens nivå, så att dokumentstrukturen stämmer där kortet sitter (standard 2). */
  headingLevel?: 2 | 3;
  /** `flat`: utan skugga (till exempel i en sidfot eller inuti en annan yta). */
  tone?: 'default' | 'flat';
  className?: string;
  testId?: string;
  children?: ReactNode;
}

/** Ett lugnt kort med en kort, ärlig text och en knapp. Återanvänds på Om-sidan och i landningssidans sidfot. Renderar null när funktionen är av. */
export function SupportCard({ support, headingLevel = 2, tone = 'default', className, testId = 'support-card' }: CardProps) {
  const fetched = useSupport();
  const hid = useId();
  const s = support === undefined ? fetched : support;
  if (!s) return null;
  const H = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <Card tone={tone} as="section" className={`support-card${className ? ` ${className}` : ''}`} data-testid={testId} aria-labelledby={hid}>
      <div className="support-head">
        <span className="support-ico" aria-hidden="true"><Heart width={22} height={22} /></span>
        <H className="sec-title support-h" id={hid}>{s.label}</H>
      </div>
      <p className="support-text-p">{SUPPORT_TEXT}</p>
      <SupportAnchor {...s} />
      <p className="support-fine">{SUPPORT_FINE}</p>
    </Card>
  );
}

/** Raden i Inställningar (Övrigt, Om): en listrad som övriga, utan egen rubrik. Renderar null när funktionen är av. */
export function SupportSettingsRow() {
  const s = useSupport();
  if (!s) return null;
  return <SupportAnchor {...s} variant="row" hint="Hueco är gratis. Frivilligt." testId="support-settings-link" />;
}

/**
 * Den diskreta, avfärdbara raden på Hem. Visas bara när servern har en adress, flaggan är på, första rundan är gjord, kontot är minst
 * 14 dagar gammalt och användaren övat minst 10 dagar (`shouldShowSupportNudge`), och aldrig efter att den avfärdats på den här enheten.
 * Ligger sist på sidan så att den inte kan flytta något ovanför (CLS 0).
 */
export function SupportNudge({ stats, createdAt }: { stats: Stats | null; createdAt: string | null | undefined }) {
  const support = useSupport();
  const [gone, setGone] = useState(false);
  if (gone || !supportNudgeEnabled()) return null;
  if (!shouldShowSupportNudge({ support: support ?? null, createdAt, stats, dismissed: isSupportDismissed() })) return null;
  const s = support!;
  const dismiss = () => {
    haptics.selection();
    dismissSupport();
    setGone(true);
    // Knappen som hade fokus försvinner: flytta fokus till sidans rubrik så att skärmläsare och tangentbord inte tappar sin plats.
    const h = document.querySelector<HTMLElement>('h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  };
  return (
    <div className="support-nudge" data-testid="support-nudge">
      <a className="lrow support-nudge-link" href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`${s.label}, öppnas i ny flik`} data-testid="support-nudge-link">
        <span className="lrow-ico" aria-hidden="true"><Heart width={20} height={20} /></span>
        <span className="lrow-main">
          <span className="lrow-title">Gillar du Hueco?</span>
          <span className="lrow-sub">Det är gratis och utan reklam. Du kan bjuda på en kaffe.</span>
        </span>
        <span className="lrow-chev" aria-hidden="true"><ExternalIcon /></span>
      </a>
      <button type="button" className="icon-btn plain support-nudge-x" aria-label="Dölj den här raden för alltid" data-testid="support-nudge-dismiss" onClick={dismiss}><Close /></button>
    </div>
  );
}

