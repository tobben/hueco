# ADR 0019: Första minuten, från registrering till första rättade svar

Status: beslutad (E11-04 onboarding, E14-01 placeringstest). Berör klientens Hem, Runda (`?first=1`), VerifyGate, Samlingar, `web/dev-mock/server.mjs` (`MOCK_FRESH`) och `web/scripts/e2e-first.cjs`.
Ingen ändring i API:t, ingen migrering, inga säkerhetsregler.

## Sammanhang

En ny användare möttes av hela startsidan: ett primärt nivåtest ("Börja här", 20 frågor), en sekundär "Starta runda", fem lägen, samlingar, e-postbanner och hemskärmstips. Det var inte tydligt vad man skulle trycka på, och
testet kändes som ett hinder. Mätt i Chromium (iPhone 15) var Hem 2 780 px högt på en skärm på 659 px, och "Dagens runda" låg under nivåkortet.

## Beslut

* **Förstagångsläge på Hem.** Ett konto utan ett enda besvarat kort (`points.total`, `streak`, `learnedLemmas` och `today.reviewed` är alla 0, se `isFirstRun`) ser hälsning, en mening om vad appen gör, ett stort
  "Börja" (64 px) och nivåfrågan "Kan du redan lite spanska?" som ett lugnt, valfritt kort. Inget annat: inga lägen, samlingar, bannrar eller hemskärmstips. Tills statistiken har kommit visas bara hälsningen,
  så att den fulla startsidan inte blinkar förbi.
* **Första rundan** är `/runda/choice?first=1`: 5 meningar i Flerval (`size=5`, redan stött av `GET /session`). Den hämtas utan cache eftersom cachenyckeln inte innehåller storleken. Slutet är en glad
  sammanfattning ("x av 5 rätt"), poäng och streak som vanligt, och knappen "Dagens runda" som nästa steg.
* **Nivåtestet är aldrig ett hinder.** Det primära kortet och "Hoppa över för nu" är borttagna (och `placementSkip` med dem): efter första rundan är "Dagens runda" alltid den primära knappen och nivåkortet ett tips längre ner.
* **Bannrar efter första rundan.** E-postpåminnelsen och hemskärmstipset (`InstallHint`) visas först när första rundan är gjord (de ingår inte i förstagångsvyn).
* **E-postbekräftelse.** Bara servern avgör om den krävs (`Auth__RequireVerifiedEmail`); klienten låser ingenting på egen hand. Är spärren på visar `VerifyGate` en kortare, vänligare text ("Ett steg kvar") och kontrollerar
  profilen av sig själv när man kommer tillbaka till appen efter att ha öppnat mejlet (`lifecycle.onResume`), så att man går vidare utan ett tryck. Är spärren av ser en obekräftad användare ingen skärm alls, bara en banner efter första rundan.
* **Text.** Kort svenska utan jargong. "Läge" och "samling" förklaras i en rad under "Välj själv". Tomma lägen (Hem utan kort, Samlingar utan samlingar, Mina ord) säger vad man gör härnäst.

* **Lugn feedback i första rundan.** Efter första svaret visar `FeedbackView` (`simple`, bara i `?first=1`) rätt/fel med rätt svar, meningen med luckan ifylld (luckan understruken i accentfärg), översättningen och en stor Fortsätt, samt en diskret "Mer"
  (en tryckyta, minst 44 px, VoiceOver-etikett "Mer: förklaring, anteckning, ordslagning och fler val"). "Mer" öppnar den fulla feedbacken oförändrad (Förklara, Min anteckning, Kan redan, Slå upp ord, ljud, behärskning, Ångra, fler val);
  nästa kort börjar lugnt igen. Vanliga rundor visar alltid allt. Orden i den lugna meningen är vanlig text, inte knappar, så skärmen har tre synliga knappar: Avsluta rundan, Mer, Fortsätt. Mäts i `e2e-first.cjs` (högst 3, på 390 och 320 px).
  Ingen API-ändring. *Ångra* ligger bakom "Mer" (erbjuds i 10 s); en nybörjare som tryckt fel i Flerval kommer alltså åt den med ett tryck till.

## Mått

Tryck från registrerad (Hem visas) till första rättade svar: **2** (Börja, ett alternativ); före ändringen också 2 men bara för den som hittade den sekundära knappen under nivåkortet. Från "Skapa konto" (flik + knapp) blir det 4.
Mäts i `e2e-first.cjs` med riktiga pekhändelser; målet är högst 4.

## Följder och gränser

* Mockens konton har en veteranhistorik och ser därför aldrig förstagångsvyn. `MOCK_FRESH=1` ger helt nya konton (används bara av `e2e-first.cjs`).
* Ett konto som raderat all sin historik räknas som nytt igen (rimligt).
* Provat i Chromium-emulering, inte på riktig iPhone (se docs/IOS.md).
