using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>"Mina ord" (ADR 0014): spara, lista, ta bort, samlingen "mina-ord" och rundor ur den.</summary>
public class MyWordsTests
{
    /// <summary>
    /// Tolv luckor (<c>Seed.Clozes</c>: lemma1..12 med formerna ord1..12), en ordbok för lemma3, lemma5 och lemma7 (ord3 pekar på lemma3),
    /// en kort extra mening för lemma7, och ett lemma (lemma9) vars lucka är ett grammatikspår.
    /// </summary>
    private static void SeedAll(ClozeDb db)
    {
        Seed.Clozes(db, 12);
        foreach (var n in new[] { 3, 5, 7, 9, 11 })
            db.WordGlosses.Add(new WordGloss { Form = $"lemma{n}", Sense = 0, Lemma = $"lemma{n}", PartOfSpeech = "noun", Glosses = [$"gloss {n}"] });
        db.WordGlosses.Add(new WordGloss { Form = "ord3", Sense = 0, Lemma = "lemma3", PartOfSpeech = "noun", Glosses = [] });
        db.WordGlosses.Add(new WordGloss { Form = "ord9", Sense = 0, Lemma = "lemma9", PartOfSpeech = "noun", Glosses = [] });
        db.WordGlosses.Add(new WordGloss { Form = "oväntat", Sense = 0, Lemma = "oväntat", PartOfSpeech = "adj", Glosses = ["unexpected"] });   // ordbok men aldrig en lucka

        db.Sentences.Add(new Sentence { Id = 9007, Text = "Ord7 ya.", Translation = "Word7 already.", TranslationId = 9907, AuthorEs = "a", AuthorEn = "b", QualityScore = 3, AudioUrl = "/audio/9007.mp3", Voice = "v" });
        db.Clozes.Add(new Cloze.Data.Cloze { Id = 907, SentenceId = 9007, WordId = 7, TokenIndex = 0, CharStart = 0, CharLength = 4, Answer = "Ord7", Distractors = ["a", "b", "c"], Collection = "top-5000", Rank = 5000 });
        // Samma mening i en andra frekvenssamling ska inte ge lemmat två kort.
        db.Clozes.Add(new Cloze.Data.Cloze { Id = 908, SentenceId = 9007, WordId = 7, TokenIndex = 0, CharStart = 0, CharLength = 4, Answer = "Ord7", Distractors = ["a", "b", "c"], Collection = "top-10000", Rank = 5001 });
        db.Clozes.Local.First(z => z.Id == 9).GrammarTag = "preteritum";
    }

    private static async Task<(ApiFactory F, TestUser U)> Start()
    {
        var f = new ApiFactory();
        f.Init(SeedAll);
        return (f, await f.RegisterAsync());
    }

    private static Task<HttpResponseMessage> Save(HttpClient h, string word, long? source = null) =>
        h.PutAsync($"/api/v1/me/words/{Uri.EscapeDataString(word)}" + (source is { } id ? $"?clozeId={id}" : ""), null);

    private static async Task<JsonElement> Words(HttpClient h) => await h.GetFromJsonAsync<JsonElement>("/api/v1/me/words");
    private static string[] Lemmas(JsonElement w) => w.GetProperty("words").EnumerateArray().Select(x => x.GetProperty("lemma").GetString()!).ToArray();

    private static async Task<JsonElement[]> Round(HttpClient h, string query = "mode=type&size=10")
    {
        var r = await h.GetAsync("/api/v1/session?" + query + "&collection=mina-ord");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("cards").EnumerateArray().ToArray();
    }

    [Fact]
    public async Task Saving_a_form_stores_the_lemma_with_glosses_and_is_idempotent()
    {
        var (f, u) = await Start();
        using var _ = f;
        Assert.Empty(Lemmas(await Words(u.Http)));

        var r = await Save(u.Http, "ORD3", source: 3);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var dto = await r.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("lemma3", dto.GetProperty("lemma").GetString());
        Assert.Equal("ord3", dto.GetProperty("form").GetString());
        Assert.Equal("noun", dto.GetProperty("partOfSpeech").GetString());
        Assert.Equal(["gloss 3"], dto.GetProperty("glosses").EnumerateArray().Select(x => x.GetString()).ToArray());
        Assert.Equal(1, dto.GetProperty("sentences").GetInt32());
        Assert.Equal(3, dto.GetProperty("sourceClozeId").GetInt64());
        var savedAt = dto.GetProperty("savedAt").GetDateTime();

        // Samma ord igen, som lemma: ingen dubblett, ursprunglig tid och form behålls.
        f.Clock.Advance(TimeSpan.FromHours(1));
        var again = await (await Save(u.Http, "lemma3")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(savedAt, again.GetProperty("savedAt").GetDateTime());
        Assert.Equal("ord3", again.GetProperty("form").GetString());
        var list = await Words(u.Http);
        Assert.Equal(["lemma3"], Lemmas(list));
        Assert.Equal(MyWordsService.MaxWords, list.GetProperty("max").GetInt32());
    }

    [Fact]
    public async Task Unknown_and_invalid_words_are_rejected_and_an_unknown_source_is_ignored()
    {
        var (f, u) = await Start();
        using var _ = f;
        var unknown = await Save(u.Http, "inteettord");
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal("unknown_word", (await unknown.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.DoesNotContain("inteettord", await unknown.Content.ReadAsStringAsync());
        var invalid = await Save(u.Http, new string('a', 65));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal("invalid_word", (await invalid.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Empty(Lemmas(await Words(u.Http)));

        var saved = await (await Save(u.Http, "lemma5", source: 123456)).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(JsonValueKind.Null, saved.GetProperty("sourceClozeId").ValueKind);
        Assert.Equal(HttpStatusCode.OK, (await Save(u.Http, "lemma7")).StatusCode);
    }

    [Fact]
    public async Task There_is_a_cap_of_500_words_and_saving_an_existing_word_still_works_at_the_cap()
    {
        var (f, u) = await Start();
        using var _ = f;
        f.Init(db => db.UserWords.AddRange(Enumerable.Range(0, MyWordsService.MaxWords).Select(i =>
            new UserWord { UserId = u.Id, Lemma = $"fyll{i}", Form = $"fyll{i}", SavedAt = DateTime.UtcNow })));

        var over = await Save(u.Http, "lemma5");
        Assert.Equal(HttpStatusCode.Conflict, over.StatusCode);
        Assert.Equal("words_limit", (await over.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        // Ta bort ett ord så får ett nytt plats; och ett redan sparat ord ger fortfarande 200 vid taket.
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.DeleteAsync("/api/v1/me/words/fyll0")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Save(u.Http, "lemma5")).StatusCode);
        f.Init(db => db.UserWords.Add(new UserWord { UserId = u.Id, Lemma = "fyll0", Form = "x", SavedAt = DateTime.UtcNow }));
        Assert.Equal(HttpStatusCode.OK, (await Save(u.Http, "lemma5")).StatusCode);
    }

    [Fact]
    public async Task Removing_is_idempotent_and_the_collection_disappears_with_the_last_word()
    {
        var (f, u) = await Start();
        using var _ = f;
        Assert.DoesNotContain("mina-ord", await u.Http.GetStringAsync("/api/v1/collections"));
        await Save(u.Http, "lemma3");
        await Save(u.Http, "lemma5");
        Assert.Contains("mina-ord", await u.Http.GetStringAsync("/api/v1/collections"));

        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.DeleteAsync("/api/v1/me/words/lemma3")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.DeleteAsync("/api/v1/me/words/lemma3")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.DeleteAsync("/api/v1/me/words/finnsinte")).StatusCode);
        Assert.Equal(["lemma5"], Lemmas(await Words(u.Http)));
        await u.Http.DeleteAsync("/api/v1/me/words/lemma5");
        Assert.DoesNotContain("mina-ord", await u.Http.GetStringAsync("/api/v1/collections"));
    }

    [Fact]
    public async Task The_collection_counts_each_sentence_once_and_a_round_only_has_saved_words_gaps_shortest_sentences_first()
    {
        var (f, u) = await Start();
        using var _ = f;
        await Save(u.Http, "ord3");
        await Save(u.Http, "lemma7");
        await Save(u.Http, "lemma9");   // bara grammatikluckor: inga meningar i Mina ord

        var cols = await u.Http.GetFromJsonAsync<JsonElement[]>("/api/v1/collections");
        var mine = cols!.Single(c => c.GetProperty("slug").GetString() == "mina-ord");
        Assert.Equal("Mina ord", mine.GetProperty("name").GetString());
        Assert.Equal("personal", mine.GetProperty("kind").GetString());
        Assert.Equal(3, mine.GetProperty("total").GetInt32());      // lemma3, lemma7 och den korta lemma7-meningen (som ligger i två samlingar men räknas en gång)
        Assert.Equal(0, mine.GetProperty("seen").GetInt32());

        var list = await Words(u.Http);
        var counts = list.GetProperty("words").EnumerateArray().ToDictionary(w => w.GetProperty("lemma").GetString()!, w => w.GetProperty("sentences").GetInt32());
        Assert.Equal((1, 2, 0), (counts["lemma3"], counts["lemma7"], counts["lemma9"]));

        var cards = await Round(u.Http);
        // Tre meningar, aldrig samma mening två gånger, och ordet som lucka. Först den korta (lemma7) och sedan en runda över orden.
        Assert.Equal(3, cards.Length);
        Assert.Equal(["lemma7", "lemma3", "lemma7"], cards.Select(c => c.GetProperty("lemma").GetString()).ToArray());
        Assert.Equal(907, cards[0].GetProperty("clozeId").GetInt64());
        Assert.Equal(cards.Length, cards.Select(c => c.GetProperty("sentenceId").GetInt64()).Distinct().Count());
        Assert.All(cards, c => Assert.True(c.GetProperty("isNew").GetBoolean()));
    }

    [Fact]
    public async Task The_start_rank_from_the_placement_test_does_not_hide_saved_words_and_other_collections_stay_unchanged()
    {
        var (f, u) = await Start();
        using var _ = f;
        f.Init(db => db.UserCourses.Where(uc => uc.UserId == u.Id).ExecuteUpdate(s => s.SetProperty(x => x.StartRank, 100_000)));
        await Save(u.Http, "lemma5");
        Assert.Single(await Round(u.Http));

        var normal = await u.Http.GetFromJsonAsync<JsonElement>("/api/v1/session?mode=type&size=10");
        Assert.Empty(normal.GetProperty("cards").EnumerateArray());   // startrangen gäller fortfarande vanliga rundor
    }

    [Fact]
    public async Task Without_matching_sentences_the_round_is_empty_and_the_word_says_zero_sentences()
    {
        var (f, u) = await Start();
        using var _ = f;
        await Save(u.Http, "oväntat");
        Assert.Empty(await Round(u.Http));
        var w = (await Words(u.Http)).GetProperty("words")[0];
        Assert.Equal(0, w.GetProperty("sentences").GetInt32());
        Assert.Equal("unexpected", w.GetProperty("glosses")[0].GetString());
        var mine = (await u.Http.GetFromJsonAsync<JsonElement[]>("/api/v1/collections"))!.Single(c => c.GetProperty("slug").GetString() == "mina-ord");
        Assert.Equal(0, mine.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Words_are_private_per_user_in_the_list_the_collection_and_the_round()
    {
        var (f, a) = await Start();
        using var _ = f;
        var b = await f.RegisterAsync("b@example.se");
        await Save(a.Http, "lemma5");

        Assert.Empty(Lemmas(await Words(b.Http)));
        Assert.DoesNotContain("mina-ord", await b.Http.GetStringAsync("/api/v1/collections"));
        Assert.Empty(await Round(b.Http));
        Assert.Single(await Round(a.Http));
        Assert.Equal(HttpStatusCode.NoContent, (await b.Http.DeleteAsync("/api/v1/me/words/lemma5")).StatusCode);   // rör inte A:s ord
        Assert.Equal(["lemma5"], Lemmas(await Words(a.Http)));
        Assert.Equal(HttpStatusCode.OK, (await Save(b.Http, "lemma5")).StatusCode);   // B kan spara samma ord, egen rad
        Assert.Equal(2, f.Query(db => db.UserWords.IgnoreQueryFilters().Count(w => w.Lemma == "lemma5")));
    }

    [Fact]
    public async Task Reviewing_cards_from_the_collection_counts_as_seen_and_the_anki_export_can_take_the_collection()
    {
        var (f, u) = await Start();
        using var _ = f;
        await Save(u.Http, "lemma3");
        var card = (await Round(u.Http)).Single();
        var id = card.GetProperty("clozeId").GetInt64();
        var rv = await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = "ord3", elapsedMs = 3000, hintUsed = false, clientId = Guid.NewGuid().ToString() });
        Assert.True(rv.IsSuccessStatusCode, await rv.Content.ReadAsStringAsync());
        var mine = (await u.Http.GetFromJsonAsync<JsonElement[]>("/api/v1/collections"))!.Single(c => c.GetProperty("slug").GetString() == "mina-ord");
        Assert.Equal(1, mine.GetProperty("seen").GetInt32());

        var anki = await u.Http.GetAsync("/api/v1/me/export/anki?scope=collection&collection=mina-ord");
        Assert.Equal(HttpStatusCode.OK, anki.StatusCode);
        var text = await anki.Content.ReadAsStringAsync();
        Assert.Contains("{{c1::ord3}}", text);
        Assert.DoesNotContain("ord5", text);
    }

    [Fact]
    public async Task The_data_export_has_the_words_and_deleting_the_account_removes_them()
    {
        var (f, u) = await Start();
        using var _ = f;
        await Save(u.Http, "ord3", source: 3);
        var export = await u.Http.GetFromJsonAsync<JsonElement>("/api/v1/me/export");
        var w = Assert.Single(export.GetProperty("words").EnumerateArray());
        Assert.Equal(("lemma3", "ord3", 3), (w.GetProperty("lemma").GetString(), w.GetProperty("form").GetString(), (int)w.GetProperty("sourceClozeId").GetInt64()));

        Assert.Equal(1, f.Query(db => db.UserWords.IgnoreQueryFilters().Count()));
        var del = await u.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(0, f.Query(db => db.UserWords.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task The_endpoints_need_a_login()
    {
        var (f, _) = await Start();
        using var _f = f;
        using var anon = f.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/v1/me/words")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PutAsync("/api/v1/me/words/casa", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.DeleteAsync("/api/v1/me/words/casa")).StatusCode);
    }
}
