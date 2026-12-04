# ADR 0026: Grammatikspår som läroplan

Status: beslutad (E14-07 Grammatikspår, bygger på E2-03 och ADR 0011). Berör `GrammarTagger`, `GrammarStep`, `GrammarTracks`, `GET /collections` (fältet `level`), innehållspaketet och klientens Samlingar och Runda. Ingen migrering.

## Sammanhang

ADR 0011 gav tio grammatikspår i fast ordning, utan förklaring före övningarna och utan någon synlig ordning mellan dem. Svenska nybörjare fastnar på just subjuntivo och på valet mellan pretérito och imperfecto, och det var de två sakerna som saknade eget spår.

## Beslut

* **Tolv spår i läroplansordning, A2 till B2.** `GrammarTracks.All` är ordningen och varje spår har en nivå (`Level`, ny nullbar sträng i `CollectionDto`, `null` för frekvens- och egna samlingar). Nivåerna är en riktlinje (Plan curricular del Instituto Cervantes som förebild), inget prov och inget lås: alla spår kan öppnas direkt.

  | Steg | Spår | Nivå |
  |---|---|---|
  | 1-6 | Ser eller estar, Gerundio, Pretérito perfecto, Pretérito indefinido, Pretérito imperfecto, Imperativo | A2 |
  | 7-11 | Futuro simple, Condicional, Por eller para, Pretérito o imperfecto (nytt), Presente de subjuntivo | B1 |
  | 12 | Imperfecto de subjuntivo (nytt) | B2 |

  Subjuntivo ligger efter de tempus det bygger på, och imperfecto de subjuntivo efter presens. Ordningen testas (`GrammarCurriculumTests`).
* **Två nya spår, regelbaserade och utan LLM.**
  * `imperfekt-konjunktiv` (gram-imperfekt-konjunktiv): `GrammarTagger.SubjunctiveImperfectShape` kräver att formen är stammen i 3:e person plural pretéritum plus *-ra*/*-se*-ändelserna (oregelbundna stammar, *-ducir*, *-ir*-verb med vokalbyte och *ye*/*ie* kontrolleras). *-ra* och *-se* är varandras `Alternatives` och aldrig distraktorer. *fuera* som adverb ("está fuera") sorteras bort (`IsVerbalFuera`), och *hubiera* som hjälpverb räknas inte.
  * `preteritum-imperfekt` (gram-preteritum-imperfekt): meningar med exakt två förflutna tempus, ett pretérito och ett imperfecto, och en tidsmarkör (*cuando*, *mientras* och liknande, `ContentRules.HasAspectCue`). Kortet gäller det sällsynta verbet och distraktorn är samma verb i det andra tempuset. Meningen ligger kvar i de vanliga spåren.
* **Gräns:** ett spår kräver minst 150 taggade meningar. Båda nya spåren klarar det (se mätningen).
* **Förklaring som data.** `web/src/data/grammarLessons.json` har en lektion per spår: 4-6 korta svenska rader, tre exempel med översättning och en rad "Vanligt misstag". Spanska ord skrivs `*så*` och visas `lang="es"`. Inget står i komponenterna. Texterna är läsbara som data och testas (`grammarLessons.test.ts`: 3 exempel, 3-6 rader, spanska markerade, alla spår har en lektion).
  * *Presente de subjuntivo* förklarar för svenskar: utlösare enligt WEIRDO (Wishes, Emotions, Recommendations, Impersonal, Doubt, Ojalá), *ojalá*, *para que*, framåtblickande *cuando* ("cuando llegues"), och jämförelsen med svenska *att*-satser där svenskan inte byter form.
  * *Imperfecto de subjuntivo* förklarar *si* + *-ra* ("si yo fuera") och att *-ra* och *-se* betyder samma sak.
* **Visning.** Överst i spårets första runda öppnas "Förklaring" som ett ark (`Sheet`: modalt, Escape och bakgrund stänger, fokus tillbaka) en gång per användare och spår (`hueco.gramLesson:<userId>:<spår>` i kv, per enhet). Knappen heter då "Börja öva". Aldrig i Dagens runda eller ordförråd. I rundans övre rad finns en info-knapp (44 x 44 px, `aria-label` "Förklaring: <spår>") som öppnar samma ark med knappen "Stäng", och varje grammatikkort i Samlingar har en länk "Förklaring".
* **Progressionskarta.** Överst i grammatikavsnittet i Samlingar: en nummerrad per nivå med tolv steg (44 px höga). Ett steg viker ut listan och rullar till kortet. Varje kort visar "B1 · steg 11 av 12".

## Mätning

Importerns kandidatrader per spår i det reviderade paketet: preteritum 26 925, imperfekt 10 377, presens-konjunktiv 4 434, futurum 3 604, konditionalis 3 359, imperativ 364, participio 6 618, gerundio 5 809, ser-estar 11 695, por-para 9 508 och de nya imperfekt-konjunktiv 2 302 och preteritum-imperfekt 304 (de två nya: +2 606 kandidater, +772 luckor i urvalet).

Precision mättes på 50 slumpade meningar per nytt spår (slumpfrö 7, min egen bedömning, inte oberoende):

* `imperfekt-konjunktiv`: 1 fel av 50 (2 %): "case" i "case sensitive" taggades som verb. Regeln lät 5 *quisiera* av artighet passera; de är formellt imperfecto de subjuntivo och räknas som rätt.
* `preteritum-imperfekt`: 0 klara fel av 50. Några meningar tillåter två rimliga svar (t.ex. *estaba* mot *estuvo* efter *cuando*), vilket jag räknar till ungefär 10 av 50 (**ungefär en femtedel**, jag har inte räknat om det exakt). Det är därför spåret kräver en tidsmarkör, och distraktorn är bara det andra tempuset.

Båda ligger under gränsen på 10 % klara fel. Felet *case* (engelskt ord i meningen) är kvar i paketet.

## Innehållspaketet

`content/hueco-content-v1.tar.gz` är **reviderat, additivt**: de tio gamla spårens rader är oförändrade, de två nya spåren är tillagda. Ny kontrollsumma (sha256) `ad03fa85ee569286cd6e6799b54ef314e0b34971f9e1e64375f6acb2a226004c` (förut `0d49261d...`). En befintlig server laddar inte om av sig själv: sätt `Content__ForceSeed=true` en gång (laddningen är idempotent). Se `docs/CONTENT.md`.

## Konsekvenser och det som inte är verifierat

* Lektionstexterna och det spanska i dem är skrivna av mig och **inte granskade av en lärare i spanska**. De är försiktigt formulerade men bör läsas av någon som kan språket före bred användning.
* Inget är provat på riktig enhet; e2e kör i Chromium vid 320 px (`web/scripts/e2e-grammarlessons.cjs`).
* Nivåindelningen är en bedömning. Spåren är fortfarande inte låsta: ingen mastery-spärr mellan stegen.
* WEIRDO och *cuando*-regeln är förenklingar; undantag (t.ex. *quizás* med indikativ) nämns inte.
* Distraktorer för `preteritum-imperfekt` är oprövade mot riktiga användare.
