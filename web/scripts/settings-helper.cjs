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

module.exports = { openSections };
