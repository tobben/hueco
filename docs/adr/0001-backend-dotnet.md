# 0001 – Backend förblir ASP.NET Core

**Status:** beslutad 2026-11-29. **Ersätter:** –

## Sammanhang
Användaren föreslog att byta bort .NET om något snabbare finns, med känslan att plattformen var föråldrad och buggig.

## Mätning (delad 4-kärnig sandlåda, 10 000 luckor i Postgres)
* Ramverkets egen kostnad per anrop: ~3 ms av ~25 ms. Resten är databasfrågor och egen kod (cirka tolv frågor per `/session`).
* Efter att ha begränsat räkningar till dagens gräns: `/session` 81 till 137–210 anrop/s, `/stats` 94 till 276 anrop/s, minne i vila 827 till 142 MB
  (felstavad GC-inställning).
* En runda är 10–20 anrop. Tusen dagliga användare är ~0,35 anrop/s i snitt. Mobilnätets latens (50–200 ms) är större än serverns.

## Beslut
Behåll .NET. De buggar som hittades var egna fel (kapplöpningar, EF-översättning, konfigurationsläsning), inte plattformens, och fångades av tester
och belastningstest. Hastighet är inte flaskhalsen. Teamet kan .NET, vilket avgör underhållbarheten.

## Konsekvenser
* Projektet står på .NET 8 eftersom det var den SDK som gick att installera där appen byggdes. Uppgradering till senaste LTS är mekanisk (backlog E10-10).
* Backenden är **utbytbar**: appen pratar bara med kontraktet i `docs/openapi.json` (se ADR 0004), så ett byte senare kräver ingen ändring i klienten.

## Valdes bort
Go, Rust, Node/Bun. Inte mätta. Kan vara snabbare på tomma anrop, men det är inte där tiden går, och en omskrivning kastar 300+ tester, importern och
migreringarna.
