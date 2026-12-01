using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>
/// "Böj verbet" (ADR 0017) mot en riktig Postgres: frågorna som bygger verbtabellen (Distinct över en projektion, ordklass, Disabled, Morph),
/// ordboksuppslaget med <c>Contains</c> och svaga tempus ur loggen ska översättas och ge samma resultat som mot SQLite.
/// </summary>
public class ConjugationPostgresTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    [SkippableFact]
    public async Task The_bank_the_gloss_lookup_and_the_weak_tenses_run_on_postgres()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        using var f = new PgApiFactory(pg.ConnectionString);
        var (http, auth) = await f.RegisterAsync("conj@example.se");

        long id = 100;
        void Add(ClozeDb db, string lemma, string form, string morph, string? tag, bool disabled = false, string pos = "VERB")
        {
            id++;
            db.Sentences.Add(new Sentence { Id = 50_000 + id, Text = "Ella " + form + " rápido.", Translation = "She did it.", TranslationId = 60_000 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
            var word = db.Words.Local.FirstOrDefault(w => w.Lemma == lemma && w.Form == form) ?? db.Words.Add(new Word { Id = (int)id, Lemma = lemma, Form = form, FrequencyRank = 10, PartOfSpeech = pos }).Entity;
            db.Clozes.Add(new Cloze.Data.Cloze
            {
                Id = id, SentenceId = 50_000 + id, WordId = word.Id, TokenIndex = 1, CharStart = 5, CharLength = form.Length, Answer = form, Distractors = ["a", "b", "c"],
                Collection = tag is null ? "top-1000" : "gram-" + tag, Rank = 10, GrammarTag = tag, Morph = morph, Disabled = disabled,
            });
        }
        f.Seed(db =>
        {
            Add(db, "hablar", "hablé", "Mood=Ind|Tense=Past|Person=1|Number=Sing", "preteritum");
            Add(db, "hablar", "hablaba", "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing", "imperfekt");
            Add(db, "hablar", "habla", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", null);
            Add(db, "hablar", "habla", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", null);
            Add(db, "comer", "comió", "Mood=Ind|Tense=Past|Person=3|Number=Sing", "preteritum", disabled: true);
            Add(db, "casa", "casa", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", null, pos: "NOUN");
            db.WordGlosses.Add(new WordGloss { Form = "hablar", Sense = 0, Lemma = "hablar", PartOfSpeech = "verb", Glosses = ["to speak", "to talk"] });
            // Tio svar i imperfekt, två rätt: svag punkt.
            for (var i = 0; i < 10; i++)
                db.ReviewLogs.Add(new ReviewLog { UserId = auth.User.Id, ClozeId = 102, Mode = "type", Rating = 1, Verdict = i < 2 ? "correct" : "wrong", ReviewedAt = DateTime.UtcNow.AddDays(-1) });
        });

        var set = J(await http.GetAsync("/api/v1/conjugation?size=20"));
        var ids = set.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetString()!).Order().ToArray();
        Assert.Equal(["hablar|imperfekt|1s", "hablar|imperfekt|3s", "hablar|presens|3s", "hablar|preteritum|1s"], ids);
        var item = set.GetProperty("items").EnumerateArray().First();
        Assert.Equal("to speak, to talk", item.GetProperty("gloss").GetString());
        var imperfekt = set.GetProperty("tenses").EnumerateArray().Single(t => t.GetProperty("tense").GetString() == "imperfekt");
        Assert.True(imperfekt.GetProperty("weak").GetBoolean());
        Assert.Equal(2, imperfekt.GetProperty("forms").GetInt32());
    }
}
