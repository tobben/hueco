// Gemensamma hjälpare för rundans feedback (varv 2A): all sekundär feedback ligger i "Mer"-arket.
// `openMore` väntar in arket; `closeMore` väntar tills det är borta (annars täcker bakgrunden "Fortsätt" och sidan är inert).
async function openMore(p) {
  await p.getByTestId('more-open').click();
  await p.getByTestId('more-sheet').waitFor();
}
async function closeMore(p) {
  if (await p.getByTestId('more-sheet').count() === 0) return;
  await p.keyboard.press('Escape');
  await p.getByTestId('more-sheet').waitFor({ state: 'detached' });
  // Fokus återställs till Mer-knappen (rätt för tangentbordsanvändare). Skripten som går vidare med Enter släpper den först.
  await p.waitForTimeout(80);   // Sheet återställer fokus med setTimeout(0): vänta in det innan fokus släpps
  await p.evaluate(() => document.activeElement?.blur());
}
module.exports = { openMore, closeMore };
