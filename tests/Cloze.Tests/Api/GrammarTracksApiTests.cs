using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Grammatikspåren (ADR 0011): samlingar, rundor, strikt accent i rättningen och svagpunkter härledda ur loggen.</summary>
public class GrammarTracksApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string? answer, string mode = "type", string? clientId = null) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode, answer, elapsedMs = 6_000, hintUsed = false, clientId });

    /// <summary>En lucka. <paramref name="tag"/> null = vanlig frekvenslucka i <paramref name="collection"/>.</summary>
    private static void Add(ClozeDb db, long id, string collection, string answer, string lemma, int rank, string? tag = null, string? morph = null, string after = " rápido.", int? wordId = null)
    {
        db.Sentences.Add(new Sentence { Id = 7000 + id, Text = "Ella " + answer + after, Translation = "She did it.", TranslationId = 9000 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
        // Ett ord (lemma, form) finns en gång; flera luckor kan dela det (wordId).
        if (wordId is null) db.Words.Add(new Word { Id = (int)id, Lemma = lemma, Form = answer, FrequencyRank = rank, PartOfSpeech = tag is "por-para" ? "ADP" : "VERB" });
        db.Clozes.Add(new Cloze.Data.Cloze
        {
            Id = id, SentenceId = 7000 + id, WordId = wordId ?? (int)id, TokenIndex = 1, CharStart = 5, CharLength = answer.Length, Answer = answer,
            Distractors = ["uno", "dos", "tres"], Collection = collection, Rank = rank, GrammarTag = tag, Morph = morph,
        });
    }

    private const string Past3 = "Mood=Ind|Tense=Past|Person=3|Number=Sing";

    [Fact]
    public async Task Collections_list_grammar_tracks_after_the_frequency_ones_with_swedish_names_and_progress()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, 1, "top-1000", "comer", "comer", 5);
            Add(db, 2, "gram-preteritum", "entró", "entrar", 40, "preteritum", Past3);
            Add(db, 3, "gram-ser-estar", "es", "ser", 4, "ser-estar", "Mood=Ind|Tense=Pres|Person=3|Number=Sing");
            Add(db, 4, "gram-por-para", "por", "por", 3, "por-para");
        });
        var http = (await f.RegisterAsync()).Http;

        // Lär in ett grammatikkort så att Seen räknas.
        await Answer(http, 2, "entró", "choice");

        var list = J(await http.GetAsync("/api/v1/collections")).EnumerateArray().ToList();
        Assert.Equal(["top-1000", "gram-ser-estar", "gram-preteritum", "gram-por-para"], list.Select(c => c.GetProperty("slug").GetString()).ToArray());   // frekvens först, spåren i läroplansordning (ADR 0026)
        Assert.Equal(["A2", "A2", "B1"], list.Skip(1).Select(c => c.GetProperty("level").GetString()).ToArray());
        Assert.Equal(JsonValueKind.Null, list[0].GetProperty("level").ValueKind);

        Assert.Equal("frequency", list[0].GetProperty("kind").GetString());
        Assert.Equal(JsonValueKind.Null, list[0].GetProperty("description").ValueKind);

        var pret = list[2];
        Assert.Equal("grammar", pret.GetProperty("kind").GetString());
        Assert.Equal("Pretérito indefinido", pret.GetProperty("name").GetString());
        Assert.Contains("förflutna", pret.GetProperty("description").GetString());
        Assert.Equal((1, 1), (pret.GetProperty("total").GetInt32(), pret.GetProperty("seen").GetInt32()));
        Assert.Equal("Ser eller estar", list[1].GetProperty("name").GetString());
    }

    [Fact]
    public async Task A_grammar_round_carries_the_tag_and_morph_and_practises_only_that_collection()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, 1, "top-1000", "comer", "comer", 5);
            Add(db, 2, "gram-preteritum", "entró", "entrar", 40, "preteritum", Past3);
            Add(db, 3, "gram-imperfekt", "entraba", "entrar", 41, "imperfekt", "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing");
        });
        var http = (await f.RegisterAsync()).Http;

        var cards = J(await http.GetAsync("/api/v1/session?mode=choice&collection=gram-preteritum")).GetProperty("cards").EnumerateArray().ToList();
        var card = Assert.Single(cards);
        Assert.Equal("preteritum", card.GetProperty("grammarTag").GetString());
        Assert.Equal(Past3, card.GetProperty("morph").GetString());
        Assert.Equal("gram-preteritum", card.GetProperty("collection").GetString());

        // Frekvenskort har ingen tagg.
        var plain = J(await http.GetAsync("/api/v1/session?mode=choice&collection=top-1000")).GetProperty("cards")[0];
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("grammarTag").ValueKind);
    }

    [Fact]
    public async Task The_default_round_and_the_new_card_counts_stay_with_frequency_cards_and_the_start_rank_does_not_hide_grammar()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            for (var i = 1; i <= 3; i++) Add(db, i, "top-1000", "palabra" + i, "palabra" + i, 100 + i);
            for (var i = 1; i <= 3; i++) Add(db, 10 + i, "gram-preteritum", "entró" + i, "entrar" + i, 5 + i, "preteritum", Past3);   // lågt rang: under startrangen
        });
        var u = await f.RegisterAsync();
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PutAsJsonAsync("/api/v1/courses/1/start-rank", new { startRank = 50 })).StatusCode);

        var normal = J(await u.Http.GetAsync("/api/v1/session?mode=choice&size=20")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("collection").GetString()).ToList();
        Assert.Equal(3, normal.Count);
        Assert.All(normal, c => Assert.Equal("top-1000", c));                         // inga nya grammatikkort i den vanliga rundan

        var stats = J(await u.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(3, stats.GetProperty("today").GetProperty("newRemaining").GetInt32());   // grammatiken räknas inte in i Hem

        var track = J(await u.Http.GetAsync("/api/v1/session?mode=choice&size=20&collection=gram-preteritum")).GetProperty("cards");
        Assert.Equal(3, track.GetArrayLength());                                       // startrangen gäller inte grammatik
    }

    [Fact]
    public async Task Word_choice_tracks_may_repeat_the_same_lemma_in_a_round()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, 1, "gram-ser-estar", "está", "estar", 4, "ser-estar", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", after: " x1.");
            Add(db, 2, "gram-ser-estar", "es", "ser", 4, "ser-estar", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", after: " x2.");
            Add(db, 3, "gram-ser-estar", "está", "estar", 4, "ser-estar", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", after: " x3.", wordId: 1);
            Add(db, 4, "gram-ser-estar", "es", "ser", 4, "ser-estar", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", after: " x4.", wordId: 2);
            for (var i = 5; i <= 7; i++) Add(db, i, "gram-preteritum", "entró" + i, "entrar", 40 + i, "preteritum", Past3);
            Add(db, 8, "gram-preteritum", "salió", "salir", 60, "preteritum", Past3);
        });
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(4, J(await http.GetAsync("/api/v1/session?mode=choice&size=10&collection=gram-ser-estar")).GetProperty("cards").GetArrayLength());

        // Ett verbspår ger helst olika verb: först ett kort per lemma ...
        var verbs = J(await http.GetAsync("/api/v1/session?mode=choice&size=2&collection=gram-preteritum")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("lemma").GetString()).ToList();
        Assert.Equal(["entrar", "salir"], verbs.OrderBy(x => x).ToArray());
        // ... men ett litet spår ger hellre en full runda med upprepade verb än en kort runda.
        Assert.Equal(4, J(await http.GetAsync("/api/v1/session?mode=choice&size=4&collection=gram-preteritum")).GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task A_missing_accent_is_never_forgiven_in_a_grammar_cloze_but_still_is_in_a_vocabulary_cloze()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, 1, "gram-preteritum", "entró", "entrar", 40, "preteritum", Past3);
            Add(db, 2, "top-1000", "canción", "canción", 50);
        });
        var http = (await f.RegisterAsync()).Http;

        var grammar = J(await Answer(http, 1, "entro", "type", "g1"));
        Assert.Equal("accent", grammar.GetProperty("verdict").GetString());
        Assert.Equal("hard", grammar.GetProperty("rating").GetString());      // förlåts inte: entro (jag) är en annan form än entró (hon)

        var vocabulary = J(await Answer(http, 2, "cancion", "type", "v1"));
        Assert.Equal("accent", vocabulary.GetProperty("verdict").GetString());
        Assert.Equal("good", vocabulary.GetProperty("rating").GetString());   // oförändrat för vanliga luckor
    }

    // ---------- svagpunkter ----------

    private static void Tracks(ClozeDb db)
    {
        // Tio kort i preteritum och tio i imperfekt, tre i futurum, en vanlig lucka.
        for (var i = 1; i <= 10; i++) Add(db, i, "gram-preteritum", "pret" + i, "v" + i, 100 + i, "preteritum", Past3);
        for (var i = 1; i <= 10; i++) Add(db, 20 + i, "gram-imperfekt", "imp" + i, "w" + i, 200 + i, "imperfekt", "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing");
        for (var i = 1; i <= 3; i++) Add(db, 40 + i, "gram-futurum", "fut" + i, "x" + i, 300 + i, "futurum", "Mood=Ind|Tense=Fut|Person=3|Number=Sing");
        Add(db, 50, "top-1000", "casa", "casa", 7);
    }

    [Fact]
    public async Task Weak_points_are_sorted_weakest_first_and_need_ten_answers()
    {
        using var f = new ApiFactory();
        f.Init(Tracks);
        var http = (await f.RegisterAsync()).Http;

        // Preteritum: 10 svar, 9 rätt. Imperfekt: 10 svar, 4 rätt. Futurum: bara 3 svar (för få). Vanlig lucka räknas inte.
        for (var i = 1; i <= 10; i++) await Answer(http, i, i == 1 ? "fel" : "pret" + i);
        for (var i = 1; i <= 10; i++) await Answer(http, 20 + i, i <= 4 ? "imp" + i : "fel");
        for (var i = 1; i <= 3; i++) await Answer(http, 40 + i, "fut" + i);
        await Answer(http, 50, "casa");

        var weak = J(await http.GetAsync("/api/v1/stats/grammar")).EnumerateArray().ToList();
        Assert.Equal(["imperfekt", "preteritum"], weak.Select(w => w.GetProperty("tag").GetString()).ToArray());
        Assert.Equal((10, 4, 40), (weak[0].GetProperty("answers").GetInt32(), weak[0].GetProperty("correct").GetInt32(), weak[0].GetProperty("accuracyPct").GetInt32()));
        Assert.Equal("gram-imperfekt", weak[0].GetProperty("collection").GetString());
        Assert.Equal("Pretérito imperfecto", weak[0].GetProperty("name").GetString());
        Assert.Equal(90, weak[1].GetProperty("accuracyPct").GetInt32());
    }

    [Fact]
    public async Task Weak_points_only_count_the_last_30_days_and_the_boundary_is_ten_answers()
    {
        using var f = new ApiFactory();
        f.Init(Tracks);
        var http = (await f.RegisterAsync()).Http;

        // Nio svar i dag: för få. Det tionde ger exakt tio.
        for (var i = 1; i <= 9; i++) await Answer(http, i, "pret" + i);
        Assert.Empty(J(await http.GetAsync("/api/v1/stats/grammar")).EnumerateArray());
        await Answer(http, 10, "pret10");
        Assert.Single(J(await http.GetAsync("/api/v1/stats/grammar")).EnumerateArray());

        // 31 dagar senare har allt hamnat utanför fönstret.
        f.Clock.Advance(TimeSpan.FromDays(31));
        Assert.Empty(J(await http.GetAsync("/api/v1/stats/grammar")).EnumerateArray());
    }

    [Fact]
    public async Task A_missing_accent_and_a_typo_are_both_nearly_not_right_in_weak_points()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, 1, "gram-preteritum", "entró", "entrar", 100, "preteritum", Past3);
            for (var i = 2; i <= 10; i++) Add(db, i, "gram-preteritum", "pret" + i, "v" + i, 100 + i, "preteritum", Past3);
        });
        var http = (await f.RegisterAsync()).Http;
        await Answer(http, 1, "entro");                                        // saknad accent: nästan (ADR 0020), inte rätt
        await Answer(http, 2, "pret22");                                       // ett extra tecken (almost): nästan, inte rätt
        for (var i = 3; i <= 10; i++) await Answer(http, i, "pret" + i);
        var w = J(await http.GetAsync("/api/v1/stats/grammar")).EnumerateArray().Single();
        Assert.Equal((10, 8, 2, 80), (w.GetProperty("answers").GetInt32(), w.GetProperty("correct").GetInt32(), w.GetProperty("nearly").GetInt32(), w.GetProperty("accuracyPct").GetInt32()));
    }

    [Fact]
    public async Task Weak_points_never_show_another_users_answers()
    {
        using var f = new ApiFactory();
        f.Init(Tracks);
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        for (var i = 1; i <= 10; i++) await Answer(a.Http, i, "fel");

        Assert.Single(J(await a.Http.GetAsync("/api/v1/stats/grammar")).EnumerateArray());
        Assert.Empty(J(await b.Http.GetAsync("/api/v1/stats/grammar")).EnumerateArray());
    }

    [Fact]
    public async Task Old_clozes_without_a_tag_keep_working_and_stats_stays_light()
    {
        using var f = new ApiFactory();
        f.Init(db => Add(db, 1, "top-1000", "casa", "casa", 7));
        var http = (await f.RegisterAsync()).Http;
        var card = J(await http.GetAsync("/api/v1/session?mode=type")).GetProperty("cards")[0];
        Assert.Equal(JsonValueKind.Null, card.GetProperty("grammarTag").ValueKind);
        Assert.Equal(JsonValueKind.Null, card.GetProperty("morph").ValueKind);
        Assert.Empty(J(await http.GetAsync("/api/v1/stats/grammar")).EnumerateArray());
        Assert.False(J(await http.GetAsync("/api/v1/stats")).TryGetProperty("grammar", out _));   // /stats bär inte svagpunkterna
    }
}
