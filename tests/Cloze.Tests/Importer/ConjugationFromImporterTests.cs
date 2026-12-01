using System.Text.Json;
using Cloze.Core.Conjugation;
using Cloze.Importer;
using Xunit;
using Xunit.Abstractions;

namespace Cloze.Tests.Importer;

/// <summary>
/// "Böj verbet" (ADR 0017) mot riktiga spaCy-tokens: verbtabellen byggs av det importen skriver (<c>GrammarTagger.Analyze</c> ger lemma och Morph),
/// så att tabellen hänger ihop med taggaren och inte bara med påhittade Morph-strängar. Fixturen är 24 Tatoeba-meningar (inklusive spaCys misstag).
/// </summary>
public class ConjugationFromImporterTests(ITestOutputHelper output)
{
    private static List<ObservedForm> Observed()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "fixtures", "grammar", "sentences.jsonl");
        var list = new List<ObservedForm>();
        foreach (var line in File.ReadLines(path))
        {
            var doc = JsonDocument.Parse(line).RootElement;
            var tokens = JsonSerializer.Deserialize<List<TokenRecord>>(doc.GetProperty("tokens").GetRawText(), Jsonl.Options)!;
            var id = doc.GetProperty("id").GetInt64();
            for (var i = 0; i < tokens.Count; i++)
                if (GrammarTagger.Analyze(tokens, i) is { Morph.Length: > 0 } info)
                    list.Add(new ObservedForm(info.Lemma, info.Morph, tokens[i].Text, id, 100));
        }
        return list;
    }

    [Fact]
    public void The_bank_built_from_real_tokens_has_the_forms_the_tagger_confirmed_and_nothing_else()
    {
        var bank = FormBank.Build(Observed());
        foreach (var f in bank) output.WriteLine($"{f.Id} -> {f.Form} ({f.Sentences})");

        Assert.NotEmpty(bank);
        var byId = bank.ToDictionary(f => f.Id, f => f.Form);
        Assert.Equal("entró", byId["entrar|preteritum|3s"]);
        Assert.Equal("hablaba", byId["hablar|imperfekt|1s"]);
        Assert.Equal("hablaba", byId["hablar|imperfekt|3s"]);      // samma form för jag och han/hon
        Assert.Equal("hablaré", byId["hablar|futurum|1s"]);
        Assert.Equal("comido", byId["comer|participio|-"]);
        Assert.Equal("comiendo", byId["comer|gerundio|-"]);

        // Allt i tabellen är en infinitiv med en ensam bokstavsform, och ingen imperativ eller infinitiv har smugit sig in som tempus.
        Assert.All(bank, f =>
        {
            Assert.True(FormBank.IsInfinitive(f.Lemma), f.Id);
            Assert.All(f.Form, c => Assert.True(char.IsLetter(c), f.Id));
            Assert.Contains(f.Tense, Tenses.Order);
        });
        // Presens kräver två meningar: fixturens enstaka presensformer ska inte vara med.
        Assert.DoesNotContain(bank, f => f.Tense == Tenses.Presens && f.Sentences < FormBank.MinSentencesPresens);
    }
}
