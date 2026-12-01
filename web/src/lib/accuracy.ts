/** Texter om hur träffsäkerhet räknas (ADR 0020). Samma regler gäller Veckorapporten, Svaga punkter och Dina vanligaste fel. */

export const HOW_WE_COUNT_TITLE = 'Så räknar vi';

/** Raderna under "Så räknar vi": rubrik och förklaring, i den ordning de visas. */
export const HOW_WE_COUNT_ROWS: ReadonlyArray<{ label: string; text: string }> = [
  { label: 'Rätt', text: 'Du skrev rätt ord, ett annat ord som passar i luckan, eller rätt ord utan accent i en vanlig lucka.' },
  { label: 'Nästan', text: 'Du kunde ordet men skrev det inte helt rätt: ett litet stavfel, eller saknad accent i en grammatiklucka, där accenten avgör formen (entro eller entró).' },
  { label: 'Fel', text: 'Fel ord, eller att du tryckte Visa svaret.' },
];

export const HOW_WE_COUNT_FOOT =
  'Procenten är antalet rätt delat med alla dina svar under perioden. Nästan räknas inte som rätt men visas bredvid. '
  + 'Det är samma regler i Veckorapporten, Svaga punkter och Dina vanligaste fel. Dina poäng och repetitioner påverkas inte av hur vi räknar procenten.';

/** Extra rad i "Dina vanligaste fel", där en saknad accent räknas som fel att träna fast du fick poäng. */
export const HOW_WE_COUNT_ERRORS_NOTE = 'Under Dina vanligaste fel finns även en saknad accent med, eftersom den är värd att träna, fast du fick poäng för svaret.';

/** "3 av svaren var nästan rätt" (tomt när inget var nästan). */
export function nearlyText(nearly: number): string {
  if (nearly <= 0) return '';
  return nearly === 1 ? '1 svar var nästan rätt' : `${nearly} svar var nästan rätt`;
}

/** Träffsäkerhet i Dina vanligaste fel: "72 % rätt av 180 svar, 12 nästan rätt". */
export function periodAccuracyText(accuracyPct: number | null, answers: number, nearly: number): string | null {
  if (accuracyPct === null) return null;
  return `${accuracyPct} % rätt av ${answers} svar${nearly > 0 ? `, ${nearly} nästan rätt` : ''}`;
}
