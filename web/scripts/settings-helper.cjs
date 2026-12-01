// Gemensam hjälpare för e2e-skripten: Inställningar består av hopfällbara avsnitt (ovning, utseende, konto, data, ovrigt).
// Standardläget har bara Övning och Utseende och ljud öppna. Skript som behöver något ur ett hopfällt avsnitt öppnar det här.
// Avsnittets rubrik är en h2 med en knapp (aria-expanded) och avsnittet har id:t ovan.

/** Öppnar avsnitten (om de inte redan är öppna) och väntar tills innehållet syns. */
async function openSections(p, ...ids) {
  for (const id of ids) {
    const btn = p.locator(`#${id} > h2 > button`);
    await btn.waitFor();
    if ((await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
    await p.locator(`#${id} > [role=region]`).waitFor({ state: 'visible' });
  }
}

/**
 * Ett helt nytt konto ser förstagångsläget på Hem ("Börja", ADR 0019) i stället för den vanliga startsidan. Klarar den första rundan om den
 * visas (fem meningar i Flerval) och landar på vanliga Hem; ett konto som redan svarat går rakt igenom.
 */
async function passFirstRound(p) {
  const kind = await Promise.any([
    p.waitForSelector('[data-testid=first-start]', { timeout: 15000 }).then(() => 'first'),
    p.waitForSelector('text=Starta runda', { timeout: 15000 }).then(() => 'normal')
  ]).catch(() => 'none');
  if (kind !== 'first') return kind;
  await p.getByTestId('first-start').click();
  for (let i = 0; i < 5; i++) {
    await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
  }
  await p.getByRole('link', { name: 'Till startsidan' }).click();
  await p.waitForSelector('text=Starta runda', { timeout: 10000 });
  return 'passed';
}

module.exports = { openSections, passFirstRound };
