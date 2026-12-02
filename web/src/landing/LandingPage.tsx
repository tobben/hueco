import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../ui';
import { ArtGap, ArtSpaced, ArtUnderstand, ForgettingChart } from './Art';
import { Phone, RoundDemo } from './Demo';
import { useReveal, useScrollFx } from './hooks';
import { FAQ, LADDER, MODES, rungHeight, sv } from './logic';
import { ScreenConjugate, ScreenGrammar, ScreenLookup, ScreenStats, ScreenToday, ScreenWeek, StreakVisual } from './Screens';
import './landing.css';

const idx = (i: number): CSSProperties => ({ ['--i' as string]: i });

/** Primärknappen på hela sidan: leder till Skapa konto i inloggningsvyn (som själv hanterar öppen, inbjudan eller stängd registrering). */
function Cta({ children = 'Kom igång', className = '' }: { children?: ReactNode; className?: string }) {
  return <Link to="/logga-in?skapa=1" className={`btn-primary lp-cta ${className}`} data-testid="lp-cta">{children}<Icon name="arrow" width={18} height={18} /></Link>;
}

function Head({ kicker, title, id, children }: { kicker: string; title: ReactNode; id: string; children?: ReactNode }) {
  return (
    <header className="lp-sec-head" data-reveal>
      <p className="lp-kicker">{kicker}</p>
      <h2 id={id}>{title}</h2>
      {children && <p className="lp-sec-lead">{children}</p>}
    </header>
  );
}

export default function LandingPage() {
  const root = useRef<HTMLDivElement | null>(null);
  const hero = useRef<HTMLElement | null>(null);
  const header = useRef<HTMLElement | null>(null);
  useReveal(root);
  useScrollFx(hero, header);
  useEffect(() => {
    const prev = document.title;
    document.title = 'Hueco: lär dig spanska en lucka i taget';
    return () => { document.title = prev; };
  }, []);

  return (
    <div className="lp" ref={root} data-testid="landing">
      <a className="lp-skip" href="#lp-main">Hoppa till innehållet</a>
      <header className="lp-header" ref={header} data-scrolled="0">
        <div className="lp-wrap lp-header-in">
          <Link to="/" className="lp-logo" aria-label="Hueco, startsidan">hueco<span>_</span></Link>
          <nav className="lp-nav" aria-label="Konto">
            <Link to="/logga-in" className="lp-nav-link" data-testid="lp-login-top">Logga in</Link>
            <Link to="/logga-in?skapa=1" className="lp-nav-cta">Kom igång</Link>
          </nav>
        </div>
      </header>

      <main id="lp-main">
        {/* ------------------------------------------------ Hero */}
        <section className="lp-hero" ref={hero} aria-labelledby="lp-h1">
          <div className="lp-glow" aria-hidden="true"><i /><i /><i /></div>
          <div className="lp-wrap lp-hero-grid">
            <div className="lp-hero-copy">
              <p className="lp-eyebrow"><span className="lp-pill"><Icon name="sparkle" width={14} height={14} />Tidig tillgång</span><span>Spanska med luckmeningar</span></p>
              <h1 id="lp-h1">Lär dig spanska <span className="lp-h1-gap">en lucka</span> i taget.</h1>
              <p className="lp-lead">Riktiga meningar med ett ord som saknas. Du fyller i, och Hueco ser till att du möter ordet igen precis innan du glömmer det.</p>
              <div className="lp-actions">
                <Cta />
                <Link to="/logga-in" className="btn-ghost lp-cta2" data-testid="lp-login">Logga in</Link>
              </div>
              <ul className="lp-facts" aria-label="Kort om Hueco">
                <li><Icon name="shield" width={16} height={16} />Ingen reklam</li>
                <li><Icon name="clock" width={16} height={16} />Fungerar offline</li>
                <li><Icon name="add-square" width={16} height={16} />Installeras på hemskärmen</li>
              </ul>
            </div>
            <div className="lp-hero-visual">
              <div className="lp-stage">
                <div className="lp-back"><Phone><ScreenStats /></Phone></div>
                <figure className="lp-front" role="img" aria-label="Exempel på en runda: en spansk mening med en lucka, fyra alternativ, ett rätt svar, poäng och stigande behärskning.">
                  <Phone><RoundDemo /></Phone>
                </figure>
              </div>
              <p className="lp-caption">Exempelrunda, spelas av sig själv</p>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ Så fungerar det */}
        <section className="lp-sec" id="sa-fungerar-det" aria-labelledby="lp-steps-h">
          <div className="lp-wrap">
            <Head kicker="Så fungerar det" title="Tre steg, och sedan om och om igen." id="lp-steps-h">Du behöver inte planera något. Hueco håller reda på vad du kan och vad som är på väg att glömmas.</Head>
            <ol className="lp-steps">
              {[
                { art: <ArtGap />, t: 'Fyll luckan', p: 'Du får en riktig mening där ett ord saknas, med översättning. Välj ordet, skriv det eller lyssna dig fram till det.' },
                { art: <ArtSpaced />, t: 'Repetition i rätt ögonblick', p: 'Det du kan visas sällan, det du famlar efter oftare. Ordet kommer tillbaka precis när du är på väg att glömma det.' },
                { art: <ArtUnderstand />, t: 'Du förstår mer', p: 'Orden du kan blir fler, och Statistik visar hur stor del av vanlig spanska du redan känner igen.' }
              ].map((s, i) => (
                <li className="lp-step" key={s.t} data-reveal style={idx(i)}>
                  <div className="lp-step-art">{s.art}</div>
                  <span className="lp-step-n" aria-hidden="true">{i + 1}</span>
                  <h3>{s.t}</h3>
                  <p>{s.p}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ------------------------------------------------ Vetenskapen */}
        <section className="lp-sec lp-science" aria-labelledby="lp-sci-h">
          <div className="lp-wrap lp-sci-grid">
            <div>
              <Head kicker="Vetenskapen, kort" title="Ingen hokus pokus. Tre idéer som håller." id="lp-sci-h" />
              <ol className="lp-ideas">
                <li data-reveal style={idx(0)}>
                  <h3>Repetera när du håller på att glömma</h3>
                  <p>Hueco schemalägger varje kort med FSRS-5, en modern minnesmodell som uppskattar när sannolikheten att du minns ordet har sjunkit till omkring 90 procent. Då är repetitionen som mest värd. Vår version är kontrollerad mot referensimplementationen.</p>
                </li>
                <li data-reveal style={idx(1)}>
                  <h3>Riktiga meningar slår ordlistor</h3>
                  <p>Ett ord du mött i en mening kommer med sitt sammanhang: hur det böjs, vad det står bredvid och hur det används. Alla meningar är riktiga, skrivna av människor, med källa och upphovsperson på varje kort.</p>
                </li>
                <li data-reveal style={idx(2)}>
                  <h3>Plocka fram, inte bara känn igen</h3>
                  <p>Att själv hämta ordet ur minnet stärker det mer än att läsa om det. Därför skriver, lyssnar och översätter du, och rättningen förlåter stavfel i stället för att straffa dig.</p>
                </li>
              </ol>
            </div>
            <figure className="lp-chart-card" data-reveal>
              <ForgettingChart />
              <ul className="lp-legend" aria-label="Förklaring">
                <li><i className="a" />Utan repetition</li>
                <li><i className="b" />Repetition när minnet är på väg att tappas</li>
              </ul>
              <figcaption>Schematisk bild med FSRS-5-formeln, inte dina data. Varje repetition gör nästa glömska långsammare.</figcaption>
            </figure>
          </div>
        </section>

        {/* ------------------------------------------------ Funktioner */}
        <section className="lp-sec" id="funktioner" aria-labelledby="lp-feat-h">
          <div className="lp-wrap">
            <Head kicker="I appen" title="Mycket under huven. Lugnt på ytan." id="lp-feat-h">Appen byggd för att träna, inte för att hålla kvar dig. Skärmbilderna visar exempeldata.</Head>
            <div className="lp-bento">
              <article className="lp-card c-today" data-reveal>
                <div className="lp-card-t"><h3>Dagens runda</h3><p>Ett tryck, rätt blandning: ungefär 60 % repetition, 20 % svaga punkter och 20 % nya ord. Varje kort säger varför det kom.</p></div>
                <div className="lp-card-v"><Phone crop><ScreenToday /></Phone></div>
              </article>
              <article className="lp-card c-stats" data-reveal style={idx(1)}>
                <div className="lp-card-t"><h3>Hur mycket spanska förstår du?</h3><p>Hur stor del av orden i vanlig talad spanska hör till dina inlärda ord? En ärlig uppskattning ur ordfrekvens, med mål vid 80, 90 och 95 procent. Inte ett test, och appen säger det.</p></div>
                <div className="lp-card-v"><Phone crop><ScreenStats /></Phone></div>
              </article>
              <article className="lp-card c-gram" data-reveal style={idx(2)}>
                <div className="lp-card-t"><h3>Tio grammatikspår</h3><p>Pretérito indefinido, imperfecto, subjuntivo, ser och estar med flera. Alternativen är andra former av samma verb.</p></div>
                <div className="lp-card-v"><Phone crop><ScreenGrammar /></Phone></div>
              </article>
              <article className="lp-card c-conj" data-reveal style={idx(3)}>
                <div className="lp-card-t"><h3>Böj verbet</h3><p>Träna formerna rakt av: tengo, tienes, tiene. Skriv rätt form för varje person.</p></div>
                <div className="lp-card-v"><Phone crop><ScreenConjugate /></Phone></div>
              </article>
              <article className="lp-card c-week" data-reveal>
                <div className="lp-card-t"><h3>Så gick din vecka</h3><p>Dagarna du övat, nya ord och ett litet förslag inför nästa vecka.</p></div>
                <div className="lp-card-v"><Phone crop><ScreenWeek /></Phone></div>
              </article>
              <article className="lp-card c-dict" data-reveal style={idx(1)}>
                <div className="lp-card-t"><h3>Ordbok vid tryck</h3><p>Efter svaret kan varje ord slås upp: grundform, ordklass och översättningar. Böjda former pekar på sitt grundord.</p></div>
                <div className="lp-card-v"><Phone crop><ScreenLookup /></Phone></div>
              </article>
              <article className="lp-card c-streak" data-reveal style={idx(2)}>
                <div className="lp-card-t"><h3>Streak som förlåter</h3><p>Varje sjunde dag du övar ger ett streakskydd (högst två). En missad dag raderar inte veckor av arbete.</p></div>
                <div className="lp-card-v lp-streak-v" aria-hidden="true"><StreakVisual /></div>
              </article>
              <article className="lp-card c-modes" data-reveal>
                <div className="lp-card-t"><h3>Fem sätt att öva</h3><p>Samma meningar, olika muskler. Byt läge när du vill.</p></div>
                <ul className="lp-modes">
                  {MODES.map((m, i) => (
                    <li key={m.name} style={idx(i)}>
                      <span className="lp-mode-ico"><Icon name={m.icon as IconName} width={22} height={22} /></span>
                      <b>{m.name}</b><span>{m.text}</span>
                    </li>
                  ))}
                </ul>
              </article>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ Din väg */}
        <section className="lp-sec lp-path" aria-labelledby="lp-path-h">
          <div className="lp-wrap">
            <Head kicker="Din väg" title="Några hundra ord räcker längre än du tror." id="lp-path-h">Spanska följer en skev fördelning: ett fåtal ord står för det mesta av vad som sägs. Så här många av de vanligaste grundformerna som behövs för att känna igen en viss andel av orden.</Head>
            <ol className="lp-ladder">
              {LADDER.map((r, i) => (
                <li key={r.words} className="lp-rung" data-reveal style={{ ...idx(i), ['--h' as string]: rungHeight(r).toFixed(3) }}>
                  <div className="lp-rung-bar" aria-hidden="true"><span /></div>
                  <div className="lp-rung-pct"><b>{String(r.pct).replace('.', ',')}</b><small>%</small></div>
                  <div className="lp-rung-words">{i === 0 ? '50 vanligaste' : `ca ${sv(r.words < 1000 ? r.words : Math.round(r.words / 100) * 100)}`} ord</div>
                  <h3>{r.title}</h3>
                  <p>{r.text}</p>
                </li>
              ))}
            </ol>
            <p className="lp-fine" data-reveal>Stapelns höjd visar antal ord (på rotskala), siffran över texten hur stor del av orden de täcker. Siffrorna är mätta på vår egen frekvenslista över talad spanska (undertexter), grupperade per grundform. De är en uppskattning, inte ett test, och vi lovar ingen tidsram: hur snabbt du tar dig uppåt beror på hur ofta du övar.</p>
          </div>
        </section>

        {/* ------------------------------------------------ Förtroende */}
        <section className="lp-sec" id="trygghet" aria-labelledby="lp-trust-h">
          <div className="lp-wrap">
            <Head kicker="Trygghet" title="Öppna källor. Dina data. Ingen reklam." id="lp-trust-h" />
            <div className="lp-trust">
              {[
                { i: 'language', t: 'Öppna källor', p: <>Meningarna och översättningarna kommer från <a href="https://tatoeba.org" target="_blank" rel="noreferrer">Tatoeba</a> (CC BY 2.0 FR), med upphovsperson på varje kort. Ordboken bygger på Wiktionary via doozan/spanish_data (CC BY-SA 3.0).</> },
                { i: 'lock', t: 'Dina data är dina', p: <>Hämta all din data, exportera dina kort till Anki eller radera kontot permanent. Det finns i inställningarna, inte bakom en supportkö.</> },
                { i: 'heart', t: 'Ingen reklam', p: <>Inga annonser och inga topplistor att jämföra sig mot. Streaken är förlåtande, och appen finns till för att du ska träna, inte för att du ska stanna kvar.</> },
                { i: 'add-square', t: 'Byggd för iPhone', p: <>Läggs på hemskärmen och startar som en app. En förhämtad runda fungerar offline. Tangentbords- och skärmläsarstöd, och kontrastkontrollerade färger i både mörkt och ljust läge.</> }
              ].map((t, i) => (
                <article className="lp-tcard" key={t.t} data-reveal style={idx(i)}>
                  <span className="lp-tico"><Icon name={t.i as IconName} width={22} height={22} /></span>
                  <h3>{t.t}</h3>
                  <p>{t.p}</p>
                </article>
              ))}
            </div>
            <div className="lp-about" data-reveal>
              <div>
                <h3>Om projektet</h3>
                <p>Hueco är ett litet, självständigt projekt i tidig tillgång. Det som står här finns i appen i dag. Vissa saker saknas ännu, till exempel läsläge med hela stycken och talträning, och innehållet växer. <Link to="/om">Läs om källor och licenser</Link>.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ FAQ */}
        <section className="lp-sec lp-faq-sec" id="fragor" aria-labelledby="lp-faq-h">
          <div className="lp-wrap lp-faq-grid">
            <Head kicker="Frågor" title="Det du kanske undrar." id="lp-faq-h" />
            <div className="lp-faq" data-reveal>
              {FAQ.map((f) => (
                <details key={f.q} className="lp-q">
                  <summary><span>{f.q}</span><i aria-hidden="true" /></summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ Slutlig CTA */}
        <section className="lp-final" aria-labelledby="lp-final-h">
          <div className="lp-wrap">
            <div className="lp-final-card" data-reveal>
              <div className="lp-final-glow" aria-hidden="true" />
              <p className="lp-gapline" aria-hidden="true" lang="es">Yo <span className="lp-gap filled"><span className="lp-gap-word">hablo</span></span> español.</p>
              <h2 id="lp-final-h">Fyll din första lucka i dag.</h2>
              <p>Skapa ett konto, välj om du vill göra ett kort nivåtest eller börja från noll, och spela din första runda.</p>
              <div className="lp-actions center">
                <Cta />
                <Link to="/logga-in" className="btn-ghost lp-cta2">Logga in</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-in">
          <div className="lp-footer-brand">
            <span className="lp-logo">hueco<span>_</span></span>
            <p>Spanska med luckmeningar. Tidig tillgång.</p>
          </div>
          <nav aria-label="Sidfot">
            <ul>
              <li><Link to="/om">Om Hueco och källor</Link></li>
              <li><Link to="/logga-in">Logga in</Link></li>
              <li><Link to="/logga-in?skapa=1">Skapa konto</Link></li>
            </ul>
          </nav>
          <p className="lp-attrib">Meningar: <a href="https://tatoeba.org" target="_blank" rel="noreferrer">Tatoeba</a>, CC BY 2.0 FR. Ordbok: Wiktionary via doozan/spanish_data, CC BY-SA 3.0.</p>
        </div>
      </footer>
    </div>
  );
}
