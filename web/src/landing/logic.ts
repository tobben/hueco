/**
 * Landningssidans logik (ren, testbar utan DOM). All text och alla siffror på sidan som är fakta kommer härifrån eller ur docs/ (ADR 0012, ADR 0016).
 */

/** Vad `/` ska visa. Inloggad: Hem. Installerad app (standalone) utan inloggning: direkt till inloggningen. Annars: landningssidan. */
export type RootView = 'home' | 'login' | 'landing';
export function rootView(loggedIn: boolean, standalone: boolean): RootView {
  if (loggedIn) return 'home';
  return standalone ? 'login' : 'landing';
}

/** Körs som installerad app (iOS `navigator.standalone`, övriga `display-mode: standalone`). Utan fönster (tester): falskt. */
export function isStandalone(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
    return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

/* ---------------- Glömskekurvan (FSRS) ---------------- */

/** FSRS-5: R(t, S) = (1 + 19/81 · t/S)^-0,5. Vid t = S är minnet exakt 90 %, vilket är hela poängen med "stabilitet". Samma formel som `FsrsScheduler.Retrievability`. */
export function retrievability(days: number, stability: number): number {
  return Math.pow(1 + (19 / 81) * (days / stability), -0.5);
}

/** Schematiska repetitionstillfällen: varje repetition sker när minnet sjunkit till ca 90 % (t = S) och gör stabiliteten `growth` gånger större. Illustration, inte dina data. */
export const FIRST_STABILITY = 2;
export function reviewSchedule(count: number, firstStability = FIRST_STABILITY, growth = 2.2): Array<{ day: number; stability: number }> {
  const out: Array<{ day: number; stability: number }> = [];
  let day = 0;
  let s = firstStability;
  for (let i = 0; i < count; i++) {
    out.push({ day, stability: s });
    day += s;
    s *= growth;
  }
  return out;
}

export interface ChartGeometry { w: number; h: number; padL: number; padR: number; padT: number; padB: number; days: number }
export const CHART: ChartGeometry = { w: 640, h: 300, padL: 44, padR: 16, padT: 20, padB: 36, days: 45 };
/** Smal variant (under 640 px): samma höjd men smalare, så att etiketterna inte krockar. */
export const CHART_COMPACT: ChartGeometry = { ...CHART, w: 360, padR: 12 };

const x = (d: number, g: ChartGeometry) => g.padL + (d / g.days) * (g.w - g.padL - g.padR);
/** Lodräta axeln visar 30–100 %: kurvorna under 30 % säger ingenting nytt, och 90–100 % behöver luft. */
export const Y_MIN = 0.3;
const y = (r: number, g: ChartGeometry) => g.padT + ((1 - r) / (1 - Y_MIN)) * (g.h - g.padT - g.padB);
const f = (n: number) => String(Math.round(n * 10) / 10);

/** Utan repetition: en enda kurva från dag 0. */
export function decayPath(g: ChartGeometry = CHART, stability = FIRST_STABILITY): string {
  const pts: string[] = [];
  for (let d = 0; d <= g.days; d += 0.5) pts.push(`${pts.length ? 'L' : 'M'}${f(x(d, g))} ${f(y(retrievability(d, stability), g))}`);
  return pts.join('');
}

/** Med repetition i rätt ögonblick: sågtand där varje kurva är flackare än den förra. */
export function sawtoothPath(g: ChartGeometry = CHART, reviews = 5): { path: string; marks: Array<{ x: number; y: number }> } {
  const sched = reviewSchedule(reviews);
  const pts: string[] = [];
  const marks: Array<{ x: number; y: number }> = [];
  sched.forEach((r, i) => {
    const end = Math.min(g.days, i + 1 < sched.length ? sched[i + 1].day : g.days);
    marks.push({ x: x(r.day, g), y: y(1, g) });
    for (let d = r.day; d <= end + 1e-9; d += 0.25) {
      const px = x(d, g), py = y(retrievability(d - r.day, r.stability), g);
      pts.push(`${pts.length ? 'L' : 'M'}${f(px)} ${f(py)}`);
    }
    // Hoppet tillbaka till 100 % vid nästa repetition ritas som en lodrät linje.
    if (i + 1 < sched.length && end < g.days) pts.push(`L${f(x(end, g))} ${f(y(1, g))}`);
  });
  return { path: pts.join(''), marks };
}
export const yFor = (r: number, g: ChartGeometry = CHART) => y(r, g);
export const xFor = (d: number, g: ChartGeometry = CHART) => x(d, g);

/* ---------------- Din väg: täckningströsklarna (ADR 0012, mätt på riktig data) ---------------- */

export interface Rung { words: number; pct: number; title: string; text: string }
/** 50 → 56,2 %, och 525 / 2 008 / 4 772 grundformer för 80 / 90 / 95 %: siffror ur ADR 0012 ("Täckningen på riktig data"). */
export const LADDER: Rung[] = [
  { words: 50, pct: 56.2, title: 'Grunden', text: 'De 50 vanligaste orden står för drygt hälften av alla ord i vanlig talad spanska.' },
  { words: 525, pct: 80, title: 'Vardagen', text: 'Cirka 525 grundformer täcker fyra av fem ord. Du känner igen det mesta i enkla samtal.' },
  { words: 2008, pct: 90, title: 'Det mesta', text: 'Runt 2 000 grundformer: nio av tio ord känner du igen. Nu hänger du med i det mesta.' },
  { words: 4772, pct: 95, title: 'Nästan hela vägen', text: 'Omkring 4 800 grundformer täcker 95 %. Resten är den långa svansen av ovanliga ord.' }
];

/** Stegets höjd i stapeldiagrammet (0–1), på en rotskala så att de små stegen syns. */
export function rungHeight(r: Rung): number { return Math.sqrt(r.words / LADDER[LADDER.length - 1].words); }

export const sv = (n: number): string => n.toLocaleString('sv-SE').replace(/ /g, ' ');

/* ---------------- Demon i hero: en autospelande mini-runda ---------------- */

export interface DemoCard {
  /** Meningen delad vid luckan. */
  before: string; answer: string; after: string;
  translation: string;
  options: string[];
  track: string;
  /** Behärskning före och efter (steg à 25 %). */
  from: number; to: number;
}
/** Två egna exempelmeningar (inte hämtade ur Tatoeba, och sidan säger "Exempel"). Båda svaren är riktig spanska. */
export const DEMO_CARDS: DemoCard[] = [
  { before: 'Ayer', answer: 'vimos', after: 'una película muy buena.', translation: 'Yesterday we watched a really good movie.', options: ['vemos', 'vimos', 'veremos', 'veíamos'], track: 'Pretérito indefinido', from: 1, to: 2 },
  { before: 'Mi hermana', answer: 'está', after: 'muy cansada hoy.', translation: 'My sister is very tired today.', options: ['es', 'eres', 'está', 'están'], track: 'ser och estar', from: 2, to: 3 }
];

export type DemoPhase = 'ask' | 'pick' | 'right' | 'learn' | 'out';
/** Tidpunkter (ms) för faserna i ett kort. */
export const DEMO_TIMELINE: Array<{ phase: DemoPhase; at: number }> = [
  { phase: 'ask', at: 0 }, { phase: 'pick', at: 2100 }, { phase: 'right', at: 2700 }, { phase: 'learn', at: 3900 }, { phase: 'out', at: 7900 }
];
export const DEMO_LOOP_MS = 8400;

/** Fasen vid tidpunkt `t` (ms) i ett kort. */
export function phaseAt(t: number): DemoPhase {
  let p: DemoPhase = 'ask';
  for (const s of DEMO_TIMELINE) if (t >= s.at) p = s.phase;
  return p;
}
/** Vilket kort och vilken fas som visas efter `elapsed` ms sedan start. */
export function demoAt(elapsed: number, cards = DEMO_CARDS.length): { card: number; phase: DemoPhase } {
  const e = Math.max(0, elapsed);
  return { card: Math.floor(e / DEMO_LOOP_MS) % cards, phase: phaseAt(e % DEMO_LOOP_MS) };
}
export const DEMO_POINTS = 12;

/* ---------------- Fakta på sidan ---------------- */

export const MODES = [
  { icon: 'choice', name: 'Flerval', text: 'Välj ordet som passar. Bra för att komma igång.' },
  { icon: 'pencil', name: 'Skriv', text: 'Skriv ordet själv. Stavfel förlåts, accenter styr du.' },
  { icon: 'headphones', name: 'Lyssna', text: 'Hör meningen och skriv ordet som saknas.' },
  { icon: 'waveform', name: 'Diktamen', text: 'Hör hela meningen och skriv ner den.' },
  { icon: 'language', name: 'Översätt', text: 'Läs på engelska och skriv meningen på spanska.' }
] as const;

export const FAQ: Array<{ q: string; a: string }> = [
  { q: 'Kostar Hueco något?', a: 'Det finns ingen betalmodell i dag och ingen reklam i appen. Hueco är i tidig tillgång, så vi lovar inte hur det ser ut längre fram.' },
  { q: 'Vilken nivå behöver jag?', a: 'Ingen särskild. Du kan börja från noll, eller göra ett kort nivåtest på under fem minuter som placerar dig bland de vanligaste orden.' },
  { q: 'Behöver jag kunna engelska?', a: 'Ja, lite. Appen är på svenska, men meningarnas översättningar och ordboken är på engelska just nu.' },
  { q: 'Fungerar det utan nät?', a: 'En förhämtad runda går att spela offline, och dina svar sparas på enheten och skickas när nätet är tillbaka. Ordslagning och nya rundor kräver nät.' },
  { q: 'Vad händer med mina data?', a: 'De är dina. Du kan hämta all din data, exportera dina kort till Anki och radera kontot för gott, allt i inställningarna.' },
  { q: 'Är meningarna kontrollerade?', a: 'De kommer från Tatoeba, ett öppet projekt där frivilliga skriver och översätter. Kvaliteten är oftast god men inte garanterad. Du kan dölja eller rapportera en mening direkt i appen.' }
];
