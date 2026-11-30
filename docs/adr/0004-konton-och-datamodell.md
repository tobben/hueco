# 0004 – Konton, isolering och kontrakt-först

**Status:** beslutad 2026-11-29.

## Sammanhang
Produktmålet ändrades från en användare till en seriös app för flera. Det är dyrt att lägga till användare efter att riktig data finns, så det gjordes först.

## Beslut
* **Användarmodell tidigt.** `UserId` på `Card`, `ReviewLog`, inställningar och övrig användardata. Innehåll (`Sentence`, `Word`, `Cloze`) är globalt och delas.
* **Isolering i databaslagret:** ett globalt query-filter i `ClozeDb` filtrerar användardata på den inloggade användaren, så en glömd `Where` inte kan läcka. Testas per endpoint.
* **Egen inloggning med JWT** (60 min) och **roterande refresh-token** med upptäckt av återanvändning (och 10 s marginal för flera flikar). Hanterad OIDC-leverantör är kvar som
  alternativ (backlog E11-12). Samma flöde för PWA och native.
* **Äldre data** från tiden före konton migreras till en oövertagen "legacy"-användare som den första registreringen övertar, atomärt.
* **Språkneutral modell:** `Course` (målspråk + stödspråk) per användare, med språk per mening, ord och samling. Idag bara `es←en`.
* **Kontrakt-först:** `docs/openapi.json` genereras ur servern och klientens typer genereras ur den. CI jämför. Backenden går att byta utan att röra klienten.
* **Optimistisk samtidighet** på kort (versionskolumn) och omförsök med jitter, eftersom offline-kön och flera enheter ger samtidiga skrivningar. Utan den förlorade 16 samtidiga
  repetitioner 12 uppdateringar tyst.
* **Kostnadsbärande funktioner** (AI-förklaringar) cachas delat per mening, har dagsgräns per användare och loggas per användare. Inget om användaren skickas till modellen.
* **Dataskydd:** export (`GET /me/export`) omfattar allt användaren skapat, och radering av kontot tar bort det via cascade i databasen. Kontohantering fungerar även med obekräftad e-post.

## Konsekvenser
* Alla tester av användardata måste använda `IgnoreQueryFilters()` när de läser databasen direkt. Importern har ingen användare och kringgår filtret medvetet.
* ~~Roll (`admin`) ligger i access-token och gäller först efter förnyelse.~~ Ersatt av [0005](0005-sessioner-och-nycklar.md): rollen räknas ut vid varje anrop och kräver verifierad e-post.
* **Registreringen ska inte öppnas för andra** förrän e-postleverans är provad mot en riktig SMTP-server och `Auth:RequireVerifiedEmail` är på.
