# 0003 – FSRS som motor, "% mastered" som visning

**Status:** beslutad 2026-11-29.

## Sammanhang
Specen valde FSRS. Clozemaster använder i stället fasta intervall per mastery-nivå (0/25/50/75/100 %) och bygger poäng och framsteg på dem. "Exakt som
Clozemaster" och FSRS går inte att få samtidigt.

## Beslut
* **FSRS-5** med standardvikterna är schemaläggaren (`Cloze.Core/Fsrs`). Fast, noggrant testad, utan lärstegar: ett missat kort kommer tillbaka tidigast nästa dag.
* **"% mastered"** är en *härledd visning* ovanpå FSRS-stabiliteten (`Mastery`): 0 % för nytt eller missat första svar, 25 % under 7 dagars stabilitet, 50 % under 21,
  75 % under 60 och 100 % därefter. "Kan redan" ger 100 % direkt.
* **"Inlärd"** betyder 100 % mastered överallt (statistik, samlingar). Tidigare var gränsen 21 dagar.
* **Poäng** följer Clozemasters publicerade formel: (4 för flerval, 8 för skriv och lyssna) × (nivå efter svaret ÷ 25), ledtråd och för tidig repetition halverar.

## Konsekvenser
* Tröskelvärdena är en produktregel, inte vetenskap. De kan justeras utan att röra FSRS.
* Ett nytt kort som besvaras rätt men snabbt (under 4 s i skriv/lyssna) får betyget Easy och hamnar direkt på 50 %, vilket ger 16 poäng i stället för 8.
* FSRS är provad mot den officiella implementationen (py-fsrs 5.1.1, FSRS-5, standardvikter): 150 sekvenser och 1 946 steg ger samma stabilitet, svårighet (1e-9) och intervall (`FsrsReferenceTests`, E5-07). Testet hittade två avvikelser som rättades: forget-stabiliteten kapades med S i stället för S / e^(w17·w18), och stabiliteten hade ett övre tak på 36 500 dagar (referensen kapar bara intervallet).
* Gränser för jämförelsen: referensen räknar förflutna dagar som heltal medan appen räknar bråkdelar av dygn, så fixturen använder gap under ett dygn eller hela dygn. Inlärningssteg och fuzz är avstängda i referensen. FSRS-6 finns (py-fsrs 6.x) och är en möjlig framtida uppgradering.
* Valfria fasta intervall som alternativ motor finns i backloggen (E5-05).

## Valdes bort
Att byta till Clozemasters fasta intervall: sämre minnesmodell och ingen anpassning till individen. Poängsystem utan mastery: skulle ge en annan upplevelse än den som efterfrågas.
