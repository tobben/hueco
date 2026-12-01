// Mock av GET /conjugation (Böj verbet, ADR 0017): samma urval som servern (ConjugationRound) i JS, ur en liten fast verbtabell.
// Tabellen motsvarar "bekräftade former" ur datat: en kombination som saknas här frågas aldrig (1:a person plural i pretéritum saknas med flit, som i riktig data).
// MOCK_NO_CONJ=1 ger en tom tabell (tomt läge). Ingen slump: samma indata ger samma runda, så att e2e-skripten kan läsa uppgiften ur sidan.

export const TENSES = [
  ['presens', 'Presente', 'Det som sker nu och det man brukar göra: hablo, comes, vive.'],
  ['preteritum', 'Pretérito indefinido', 'Avslutade händelser i det förflutna: hablé, comió, fueron.'],
  ['imperfekt', 'Pretérito imperfecto', 'Vanor och beskrivande tillstånd i det förflutna: hablaba, era, tenía.'],
  ['futurum', 'Futuro simple', 'Det som kommer att hända: hablaré, vendrá.'],
  ['konditionalis', 'Condicional', 'Det som skulle hända, och artiga önskemål: hablaría, me gustaría.'],
  ['presens-konjunktiv', 'Presente de subjuntivo', 'Önskan, tvivel och känslor, ofta efter que: quiero que vengas.'],
  ['participio', 'Participio', 'Perfektparticip, det som används efter haber: hablado, comido, hecho.'],
  ['gerundio', 'Gerundio', 'Något som pågår, ofta efter estar: hablando, comiendo.'],
];
const PERSONS = ['1s', '2s', '3s', '1p', '2p', '3p'];
export const MIN_SIZE = 5, MAX_SIZE = 20, DEFAULT_SIZE = 10, MAX_SKIP = 150, MAX_RETRY = 10, MAX_ID = 48, MAX_OTHER = 30;
const WEAK_BELOW = 80;

// [lemma, rank, engelsk betydelse, { tempus: { person: form } }]
const VERBS = [
  ['ser', 4, 'to be', {
    presens: { '1s': 'soy', '2s': 'eres', '3s': 'es', '1p': 'somos', '3p': 'son' },
    preteritum: { '1s': 'fui', '2s': 'fuiste', '3s': 'fue', '3p': 'fueron' },
    imperfekt: { '1s': 'era', '2s': 'eras', '3s': 'era', '3p': 'eran' },
    futurum: { '1s': 'seré', '3s': 'será' },
    participio: { '-': 'sido' }, gerundio: { '-': 'siendo' },
  }],
  ['ir', 12, 'to go', {
    presens: { '1s': 'voy', '2s': 'vas', '3s': 'va', '1p': 'vamos', '3p': 'van' },
    preteritum: { '1s': 'fui', '3s': 'fue', '3p': 'fueron' },
    imperfekt: { '1s': 'iba', '3s': 'iba', '3p': 'iban' },
    futurum: { '1s': 'iré', '3s': 'irá' },
    participio: { '-': 'ido' }, gerundio: { '-': 'yendo' },
  }],
  ['hablar', 100, 'to speak, to talk', {
    presens: { '1s': 'hablo', '2s': 'hablas', '3s': 'habla', '1p': 'hablamos', '3p': 'hablan' },
    preteritum: { '1s': 'hablé', '2s': 'hablaste', '3s': 'habló', '3p': 'hablaron' },
    imperfekt: { '1s': 'hablaba', '3s': 'hablaba', '2s': 'hablabas' },
    futurum: { '1s': 'hablaré', '3s': 'hablará' },
    konditionalis: { '1s': 'hablaría', '3s': 'hablaría' },
    'presens-konjunktiv': { '2s': 'hables', '3s': 'hable' },
    participio: { '-': 'hablado' }, gerundio: { '-': 'hablando' },
  }],
  ['comer', 120, 'to eat', {
    presens: { '1s': 'como', '2s': 'comes', '3s': 'come', '3p': 'comen' },
    preteritum: { '1s': 'comí', '2s': 'comiste', '3s': 'comió', '3p': 'comieron' },
    imperfekt: { '1s': 'comía', '3s': 'comía' },
    futurum: { '1s': 'comeré' },
    participio: { '-': 'comido' }, gerundio: { '-': 'comiendo' },
  }],
  ['vivir', 190, 'to live', {
    presens: { '1s': 'vivo', '2s': 'vives', '3s': 'vive' },
    preteritum: { '1s': 'viví', '3s': 'vivió' },
    imperfekt: { '1s': 'vivía', '3s': 'vivía' },
    participio: { '-': 'vivido' },
  }],
  ['tener', 24, 'to have', {
    presens: { '1s': 'tengo', '2s': 'tienes', '3s': 'tiene', '1p': 'tenemos' },
    preteritum: { '1s': 'tuve', '3s': 'tuvo' },
    futurum: { '1s': 'tendré', '3s': 'tendrá' },
    participio: { '-': 'tenido' },
  }],
];

/** Alla bekräftade kombinationer, vanligaste verb först, sedan tempus och person. */
export function bank() {
  if (process.env.MOCK_NO_CONJ === '1') return [];
  const out = [];
  for (const [lemma, rank, gloss, byTense] of VERBS) {
    for (const [tense] of TENSES) {
      for (const person of PERSONS.concat('-')) {
        const form = byTense[tense]?.[person];
        if (form) out.push({ lemma, rank, gloss, tense, person: person === '-' ? null : person, form, id: `${lemma}|${tense}|${person}` });
      }
    }
  }
  return out.sort((a, b) => a.rank - b.rank || (a.lemma < b.lemma ? -1 : a.lemma > b.lemma ? 1 : 0));
}

/** Id:n ur en kommaseparerad lista, eller null om listan är för lång eller ett id för långt (som ConjugationRound.ParseIds). */
export function parseIds(raw, max) {
  if (!raw || !raw.trim()) return [];
  const parts = [...new Set(raw.split(',').map((x) => x.trim()).filter(Boolean))];
  return parts.length > max || parts.some((p) => p.length > MAX_ID) ? null : parts;
}

export function compose(all, size, tense, weak, skip, retry) {
  const pool = tense ? all.filter((f) => f.tense === tense) : all;
  const byId = new Map(pool.map((f) => [f.id, f]));
  const taken = [], takenIds = new Set(), lemmas = new Set();
  const take = (f) => { taken.push(f); takenIds.add(f.id); lemmas.add(f.lemma); };
  for (const id of retry) {
    if (taken.length >= Math.max(1, Math.floor(size / 2))) break;
    const f = byId.get(id);
    if (f && !takenIds.has(id) && !lemmas.has(f.lemma)) take(f);
  }
  let cycle;
  if (tense) cycle = [tense];
  else {
    const present = TENSES.map((t) => t[0]).filter((t) => pool.some((f) => f.tense === t));
    const w = [...new Set(weak)].filter((t) => present.includes(t));
    cycle = [...w, ...w, ...present.filter((t) => !w.includes(t))];
  }
  for (const [allowSkipped, distinct] of [[false, true], [false, false], [true, true], [true, false]]) {
    let progress;
    do {
      progress = false;
      for (const t of cycle) {
        if (taken.length >= size) break;
        const next = pool.find((f) => f.tense === t && !takenIds.has(f.id) && (allowSkipped || !skip.has(f.id)) && (!distinct || !lemmas.has(f.lemma)));
        if (next) { take(next); progress = true; }
      }
    } while (progress && taken.length < size);
    if (taken.length >= size) break;
  }
  return taken;
}

/** Svaret på GET /conjugation som [status, body]. `weakPoints` är svaret från /stats/grammar (svagaste först). */
export function conjugationSet(params, weakPoints) {
  const tense = params.get('tense') || null;
  if (tense && !TENSES.some((t) => t[0] === tense)) return [400, { error: 'tense är okänt.', code: 'invalid_tense' }];
  const skip = parseIds(params.get('skip'), MAX_SKIP), retry = parseIds(params.get('retry'), MAX_RETRY);
  if (skip === null || retry === null) return [400, { error: 'skip och retry är kommaseparerade id:n, högst 150 respektive 10.', code: 'invalid_list' }];
  const size = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Number(params.get('size') ?? DEFAULT_SIZE) || DEFAULT_SIZE));
  const all = bank();
  const weak = weakPoints.filter((w) => w.accuracyPct < WEAK_BELOW && TENSES.some((t) => t[0] === w.tag)).map((w) => w.tag);
  const chosen = compose(all, size, tense, weak, new Set(skip), retry);
  const items = chosen.map((f) => ({
    id: f.id, lemma: f.lemma, gloss: f.gloss, tense: f.tense, tenseName: TENSES.find((t) => t[0] === f.tense)[1], person: f.person, answer: f.form,
    otherForms: all.filter((o) => o.lemma === f.lemma && o.id !== f.id && o.form !== f.form).slice(0, MAX_OTHER).map((o) => ({ form: o.form, tense: o.tense, person: o.person })),
  }));
  const tenses = TENSES.map(([slug, name, description]) => {
    const forms = all.filter((f) => f.tense === slug);
    return { tense: slug, name, description, forms: forms.length, verbs: new Set(forms.map((f) => f.lemma)).size, weak: weak.includes(slug) };
  });
  return [200, { items, tenses }];
}
