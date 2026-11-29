# Demo-innehåll

74 meningar med luckor, distraktorer och betyg, färdiga att läsa in utan spaCy, LLM eller nätverk:

```bash
dotnet run --project src/Cloze.Importer -- load --work seed/demo \
  --connection "Host=localhost;Database=cloze;Username=cloze;Password=cloze"
```

* Meningarna är **egenskrivna för fixturen** (`tests/fixtures/make_tatoeba_fixture.py`), **inte** från Tatoeba, och författaren är "fixture".
  Appen visar ändå en Tatoeba-attribution på feedbackkortet. Det är fel för just den här datan och försvinner när du importerar riktig data.
* Luckor och distraktorer är skapade av den riktiga importkedjan (spaCy `es_core_news_md` och den riktiga frekvenslistan).
  Betyget är `--no-llm`, alltså **ogranskat**.
* Ingen har ljud. Det räcker för Flerval och Skriv.
* Det är cirka sju rundor. Det är för att prova appen, inte för att lära sig något. Kör den riktiga importen för det (se README).
