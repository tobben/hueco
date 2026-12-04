# Arkitekturbeslut (ADR)

Korta beslutsloggar: sammanhang, beslut, konsekvenser och vad som valdes bort. Nya beslut får nästa nummer. Ett beslut som ändras
ersätts av en ny ADR (den gamla markeras *ersatt*), den raderas inte.

| # | Beslut | Status |
|---|---|---|
| [0001](0001-backend-dotnet.md) | Backend förblir ASP.NET Core | Beslutad |
| [0002](0002-mobil-med-capacitor.md) | PWA nu, mobilapp via Capacitor sedan | Beslutad, ej provad på enhet |
| [0003](0003-repetition-fsrs-och-mastery.md) | FSRS som motor, "% mastered" som visning | Beslutad |
| [0004](0004-konton-och-datamodell.md) | Konton, isolering och kontrakt-först | Beslutad |
| [0005](0005-sessioner-och-nycklar.md) | Sessioner, roller, nycklar och hastighetsgränser | Beslutad |
| [0006](0006-kostnadsskydd-och-gränser.md) | Kostnadsskydd och gränser | Beslutad |
| [0007](0007-demokonto.md) | Tillfälligt demokonto (avstängt som standard, ska stängas före lansering) | Beslutad |
| [0008](0008-registrering-och-inbjudningskoder.md) | Registrering: öppen, inbjudningskod eller stängd | Beslutad |
| [0009](0009-forlatande-rattning.md) | Förlåtande rättning: stavfel, accentläge och alternativ | Beslutad |
| [0010](0010-streakskydd.md) | Streakskydd, nivåer och prestationer, härledda ur historiken | Beslutad |
| [0012](0012-ordslagning-och-tackning.md) | Ordslagning (Wiktionary, CC BY-SA 3.0) och ordförrådstäckning (frekvenser ur undertexter) | Beslutad |
| [0013](0013-dagliga-paminnelser-webbpush-och-apns.md) | Dagliga påminnelser: webbpush nu (prenumerationer och val byggda, utskicket inte), APNs/FCM via Capacitor sedan | Beslutad som design |
| [0011](0011-grammatikspar.md) | Grammatikspår: morfologi i datat, egna samlingar, distraktorer av samma verb, svagpunkter | Beslutad |
| [0016](0016-dagens-runda.md) | Dagens runda: en deterministisk blandning (60 % förfallna, 20 % svaga grammatikpunkter, 20 % nya och sparade ord) med ett tryck, `GET /session?smart=true`, skäl per kort | Beslutad |
| [0014](0014-mina-ord.md) | Mina ord: sparade ord ur ordboken som en virtuell samling per användare (lemma, tak 500, export, radering med kontot) | Beslutad |
| [0015](0015-dina-vanligaste-fel.md) | Dina vanligaste fel: deterministisk felklass per svar, lagrad vid rättning, `GET /stats/errors` och `/session?errorKind=` | Beslutad |
| [0017](0017-konjugationstraning.md) | Konjugationsträning ("Böj verbet"): former bekräftade i datat (lemma, tempus, person ur `Cloze.Morph`), deterministiskt urval (vanliga verb, svaga tempus först), rättning i klienten med accent som krav, inga FSRS-kort och ingen `ReviewLog`, `GET /conjugation` | Beslutad |
| [0018](0018-veckorapport.md) | Veckorapport: måndag–söndag i användarens tidszon, `GET /stats/week?offset=`, härledd ur historiken utan ny tabell, ETT deterministiskt förslag; e-post är en uppföljning | Beslutad |
| [0019](0019-forsta-minuten.md) | Första minuten: förstagångsläge på Hem med ett stort "Börja", fem meningar i Flerval, nivåtestet valfritt, bannrar efter första rundan, vänligare e-postspärr, lugn feedback i första rundan (resten bakom "Mer") | Beslutad |
| [0020](0020-enhetlig-traffsakerhet.md) | Enhetlig träffsäkerhet: rätt/nästan/fel i en funktion (`Accuracy`), samma procent i Veckorapporten, Svaga punkter och Dina vanligaste fel; ersätter motsägelserna i 0011, 0015 och 0018 | Beslutad |
| [0021](0021-indragna-luckor.md) | Indragna luckor: `Cloze.RetiredAt` serveras aldrig som ny men rör inte kort, logg, statistik eller export; `load` drar tillbaka och återställer, `retire --blocklist`, skydd mot att dra tillbaka mer än 30 % | Beslutad |
| [0022](0022-automatisk-uppdatering.md) | Automatisk uppdatering: egen registrering (`updateViaCache: none`), kontroll vid start, återupptagning och var 15:e minut, ny version aktiveras av sig själv vid säkert tillfälle (`shouldActivateNow`), versionskoll mot `GET /about`, hård uppdatering och nödutgång | Beslutad |
| [0023](0023-ordslagning-utan-aterv.md) | Ordslagning utan återvändsgränd: deterministisk fallback-kedja (exakt form, accent, sammandragning, tal, namn, pluralis/femininum, enklitiska pronomen, -mente, diminutiv, particip/gerundium, omvänd konjugation), okänt ord = 200 `found:false` med tips och förslag (Damerau-Levenshtein), rapportorsaken `unknown-word`, mätverktyget `scripts/lookup-coverage.sh` | Beslutad |
| [0024](0024-mal-och-plan.md) | Mål och plan: två lätta frågor efter första rundan (mål-tema, tid per dag) som sätter befintliga inställningar och ett tema som milt styr Dagens runda; "Din plan" på Hem | Beslutad |
| [0025](0025-dialekt.md) | Dialekt: välj es-ES, es-MX eller es-AR; styr talsyntesens språk och röst, frågas som tredje valfria steg efter första rundan och finns i Inställningar; innehåll per dialekt är en uppföljning | Beslutad |
| [0028](0028-ljud-neurala-roster.md) | Ljud med neurala röster: förgenererat ljud per (mening, dialekt) med Azure Neural TTS och SpeechSynthesis som fallback, start med 2 000 meningar; jämförelse av molnleverantörer, Piper och enbart webbläsarröster | Föreslagen |
| [0027](0027-framsteg-over-tid.md) | Ordförrådet över tid och produktmått: daglig ögonblicksbild (`ProgressSnapshots`) skriven lätt vid första aktiviteten, definitioner av kända ord, uppskattat ordförråd, täckning, retention och studietid, `GET /stats/progress`; ägarens aggregerade mått `GET /admin/metrics` utan personuppgifter | Beslutad |
| [0026](0026-grammatikspar.md) | Grammatikspår som läroplan: tolv spår i ordning A2 till B2 med nivå (`level` i `/collections`), två nya regelbaserade spår (imperfecto de subjuntivo, pretérito o imperfecto), förklaring som data i `grammarLessons.json` (ark vid första rundan och info-knapp 44 px), progressionskarta, additivt reviderat innehållspaket | Beslutad |
