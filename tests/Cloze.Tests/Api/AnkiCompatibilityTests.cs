using System.Diagnostics;
using System.Text.Json;
using Cloze.Data;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Bevisar mot Anki självt (inte bara mot dokumentationen): exportfilen importeras med Ankis eget importbibliotek i en tom samling.
/// Kräver Python med pip-paketet <c>anki</c>; sätt HUECO_ANKI_PYTHON till den (se scripts/anki-import-check.py), annars hoppas testet över.
/// </summary>
public class AnkiCompatibilityTests
{
    private static readonly string? Python = Environment.GetEnvironmentVariable("HUECO_ANKI_PYTHON");

    private static string Repo()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "scripts", "anki-import-check.py"))) dir = dir.Parent;
        return dir?.FullName ?? throw new InvalidOperationException("hittar inte repots rot");
    }

    private static JsonElement RunAnki(string file, bool twice)
    {
        var psi = new ProcessStartInfo(Python!) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false };
        psi.ArgumentList.Add("-I");
        psi.ArgumentList.Add(Path.Combine(Repo(), "scripts", "anki-import-check.py"));
        psi.ArgumentList.Add(file);
        if (twice) psi.ArgumentList.Add("--twice");
        using var p = Process.Start(psi)!;
        var stdout = p.StandardOutput.ReadToEndAsync();
        var stderr = p.StandardError.ReadToEndAsync();
        Assert.True(p.WaitForExit(120_000), "Anki-importen tog för lång tid");
        Assert.True(p.ExitCode == 0, $"Anki avvisade filen:\n{stderr.GetAwaiter().GetResult()}");
        return JsonDocument.Parse(stdout.GetAwaiter().GetResult()).RootElement;
    }

    private static void Add(ClozeDb db, int n, string text, string answer, int occurrence = 0, string translation = "tr", string collection = "top-1000", string pos = "NOUN")
    {
        var at = -1;
        for (var i = 0; i <= occurrence; i++) at = text.IndexOf(answer, at + 1, StringComparison.Ordinal);
        db.Sentences.Add(new Sentence { Id = 1000 + n, Text = text, Translation = translation, TranslationId = 5000 + n, AuthorEs = $"Författare {n}", AuthorEn = "Ana Ñandú", QualityScore = 3 });
        db.Words.Add(new Word { Id = n, Lemma = $"lemma{n}", Form = answer.ToLowerInvariant(), FrequencyRank = n, PartOfSpeech = pos });
        db.Clozes.Add(new Cloze.Data.Cloze { Id = n, SentenceId = 1000 + n, WordId = n, CharStart = at, CharLength = answer.Length, Answer = answer, Collection = collection, Rank = n });
    }

    [SkippableFact]
    public async Task Anki_itself_imports_the_export_as_cloze_notes_with_fields_tags_deck_and_dedupes_on_reimport()
    {
        Skip.If(string.IsNullOrEmpty(Python), "HUECO_ANKI_PYTHON är inte satt");
        using var f = new ApiFactory();
        f.EnsureDatabase();
        var u = await f.RegisterAsync();
        var texts = new Dictionary<int, string>
        {
            [1] = "Yo quiero café.",
            [2] = "Si no vienes, no voy.",                              // flera förekomster
            [3] = "\"¿Dónde está el niño?\", dijo señor Ñandú.",          // citattecken, Unicode
            [4] = "Escribe {{c2::esto}} y {{nada}} aquí: quiero.",         // falska luckor
            [5] = "A\tB\r\nC <b>fet</b> & mer quiero.",                  // tabb, radbrytning, HTML
        };
        f.Init(db =>
        {
            Add(db, 1, texts[1], "quiero");
            Add(db, 2, texts[2], "no", occurrence: 1, translation: "If you don't come, I won't go.");
            Add(db, 3, texts[3], "niño", translation: "\"Where is the boy?\", said Mr. Ñandú.", collection: "cefr-a1");
            Add(db, 4, texts[4], "quiero", translation: "Type {{c1::this}}");
            Add(db, 5, texts[5], "quiero", translation: "tab\there\nnewline");
            foreach (var id in texts.Keys)
                db.Cards.Add(new Cloze.Data.Card { UserId = u.Id, ClozeId = id, State = Cloze.Core.Fsrs.CardState.Review, Stability = 90, Difficulty = 5, Due = f.Clock.Now.UtcDateTime, Reps = 3, Version = 1 });
        });

        var file = Path.Combine(Path.GetTempPath(), $"hueco-anki-{Guid.NewGuid():N}.txt");
        try
        {
            var r = await u.Http.GetAsync("/api/v1/me/export/anki?scope=seen&tags=true");
            r.EnsureSuccessStatusCode();
            await File.WriteAllBytesAsync(file, await r.Content.ReadAsByteArrayAsync());

            var res = RunAnki(file, twice: true);
            Assert.Equal(5, res.GetProperty("first").GetProperty("new").GetInt32());
            Assert.Equal(0, res.GetProperty("second").GetProperty("new").GetInt32());                 // samma GUID: ingen dubblett
            Assert.Equal(5, res.GetProperty("note_count").GetInt32());
            Assert.Equal(5, res.GetProperty("card_count").GetInt32());                                // ett kort per cloze c1

            var notes = res.GetProperty("notes").EnumerateArray().ToList();
            JsonElement Note(int i) => notes.Single(n => n.GetProperty("guid").GetString() == $"hueco:{i}");
            string Text(int i) => Note(i).GetProperty("fields").GetProperty("Text").GetString()!;
            Assert.All(notes, n =>
            {
                Assert.Equal("Cloze", n.GetProperty("notetype").GetString());
                Assert.Equal(["Hueco"], n.GetProperty("decks").EnumerateArray().Select(d => d.GetString()));
                var back = n.GetProperty("fields").GetProperty("Back Extra").GetString()!;
                Assert.Contains("Tatoeba", back);
                Assert.Contains("https://creativecommons.org/licenses/by/2.0/fr/", back);
                Assert.Contains("CC BY 2.0 FR", back);
                Assert.Contains("mastery::100", n.GetProperty("tags").EnumerateArray().Select(t => t.GetString()));
            });

            Assert.Equal("Yo {{c1::quiero}} café.", Text(1));
            Assert.Equal("Si no vienes, {{c1::no}} voy.", Text(2));
            Assert.Equal("\"¿Dónde está el {{c1::niño}}?\", dijo señor Ñandú.", Text(3));              // citattecken passerade orörda
            Assert.Single(System.Text.RegularExpressions.Regex.Matches(Text(4), @"\{\{c\d+::"));        // bara den riktiga luckan
            Assert.Equal("A B C &lt;b&gt;fet&lt;/b&gt; &amp; mer {{c1::quiero}}.", Text(5));
            Assert.Equal(["hueco::cefr-a1", "mastery::100", "pos::noun"], Note(3).GetProperty("tags").EnumerateArray().Select(t => t.GetString()!).Order(StringComparer.Ordinal));
            Assert.Contains("Where is the boy?", Note(3).GetProperty("fields").GetProperty("Back Extra").GetString()!);
        }
        finally { File.Delete(file); }
    }
}
