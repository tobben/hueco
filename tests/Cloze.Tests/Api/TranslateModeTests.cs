using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>E14-06: läget Översätt (<c>mode=translate</c>) genom session, repetition och ångra.</summary>
public class TranslateModeTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string? answer, string? clientId = null, long elapsedMs = 20_000, bool hint = false) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "translate", answer, elapsedMs, hintUsed = hint, clientId });

    [Fact]
    public async Task Session_serves_translate_cards_like_type_without_options_and_without_requiring_audio()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 4, collection: "silent", withAudio: false));
        var http = (await f.RegisterAsync()).Http;

        var cards = J(await http.GetAsync("/api/v1/session?mode=translate&size=3&collection=silent")).GetProperty("cards");
        Assert.Equal(3, cards.GetArrayLength());
        Assert.Equal("translate", cards[0].GetProperty("mode").GetString());
        Assert.Equal(JsonValueKind.Null, cards[0].GetProperty("options").ValueKind);
        Assert.Equal(JsonValueKind.Null, cards[0].GetProperty("audioUrl").ValueKind);
        Assert.StartsWith("I want word", cards[0].GetProperty("translation").GetString());
    }

    [Fact]
    public async Task Hard_practice_and_collections_work_with_translate()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=translate&size=2&collection=top-1000")).GetProperty("cards");
        Assert.Equal(2, cards.GetArrayLength());
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/v1/session?mode=translate&focus=hard")).StatusCode);
        Assert.Equal(0, J(await http.GetAsync("/api/v1/session?mode=translate&collection=finns-inte")).GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task Writing_the_target_word_in_a_sentence_is_correct_scores_and_is_logged_as_translate()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=translate&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();
        var answer = c.GetProperty("answer").GetString()!;

        // Helt egen formulering med ¿ och versaler: bara målordet räknas.
        var r = J(await Answer(http, id, $"¿Quiero {answer.ToUpperInvariant()}, por favor?", "t1", elapsedMs: 10_000));
        Assert.Equal("correct", r.GetProperty("verdict").GetString());
        Assert.Equal("good", r.GetProperty("rating").GetString());   // 4 ord: easy kräver under 8,5 s, svårt över 27 s
        Assert.Equal(answer, r.GetProperty("correctAnswer").GetString());
        Assert.Equal(8, r.GetProperty("points").GetInt32());          // nytt kort = 25 % = 8 × 1

        var log = f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Single());
        Assert.Equal("translate", log.Mode);
        Assert.Equal("correct", log.Verdict);
        Assert.Equal(8, log.Points);
    }

    [Fact]
    public async Task A_fast_five_word_sentence_is_easy_and_a_hint_halves_the_points()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=translate&size=2")).GetProperty("cards");
        var a = cards[0]; var b = cards[1];

        var fast = J(await Answer(http, a.GetProperty("clozeId").GetInt64(), $"Yo quiero {a.GetProperty("answer").GetString()}, por favor.", elapsedMs: 9_000));   // 5 ord: easy under 10 s
        Assert.Equal("easy", fast.GetProperty("rating").GetString());

        var hinted = J(await Answer(http, b.GetProperty("clozeId").GetInt64(), $"Yo quiero {b.GetProperty("answer").GetString()}, por favor.", elapsedMs: 9_000, hint: true));
        Assert.Equal("hard", hinted.GetProperty("rating").GetString());
        Assert.Equal(4, hinted.GetProperty("points").GetInt32());
    }

    [Fact]
    public async Task Wrong_accent_missing_word_and_shown_give_the_right_verdicts_and_no_points()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 4));
        var http = (await f.RegisterAsync()).Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=translate&size=4")).GetProperty("cards");
        string Id(int i) => cards[i].GetProperty("answer").GetString()!;
        long Cid(int i) => cards[i].GetProperty("clozeId").GetInt64();

        var wrong = J(await Answer(http, Cid(0), "Yo quiero otra cosa, por favor."));
        Assert.Equal("wrong", wrong.GetProperty("verdict").GetString());
        Assert.Equal("again", wrong.GetProperty("rating").GetString());
        Assert.Equal(0, wrong.GetProperty("points").GetInt32());

        // Målordet inuti ett längre ord ("ord2" i "ord2x") är aldrig en träff.
        var inside = J(await Answer(http, Cid(1), $"Yo quiero {Id(1)}x, por favor."));
        Assert.NotEqual("correct", inside.GetProperty("verdict").GetString());
        Assert.Equal(0, inside.GetProperty("points").GetInt32());

        var shown = J(await Answer(http, Cid(2), null));
        Assert.Equal("shown", shown.GetProperty("verdict").GetString());
        var empty = J(await Answer(http, Cid(3), "   "));
        Assert.Equal("shown", empty.GetProperty("verdict").GetString());
    }

    [Fact]
    public async Task Writing_only_the_target_word_is_almost_with_no_points_but_a_sentence_is_correct()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=translate&size=2")).GetProperty("cards");   // "Yo quiero ordN, por favor." = 5 ord, krav 3

        var bare = J(await Answer(http, cards[0].GetProperty("clozeId").GetInt64(), cards[0].GetProperty("answer").GetString(), elapsedMs: 1_000));
        Assert.Equal("almost", bare.GetProperty("verdict").GetString());
        Assert.Equal("hard", bare.GetProperty("rating").GetString());
        Assert.Equal(0, bare.GetProperty("points").GetInt32());

        var id = cards[1].GetProperty("clozeId").GetInt64();
        var word = cards[1].GetProperty("answer").GetString();
        Assert.Equal("almost", J(await Answer(http, id, $"quiero {word}")).GetProperty("verdict").GetString());   // 2 ord: en för lite
        var three = J(await Answer(http, id, $"yo quiero {word}"));                                              // 3 ord: gränsen
        Assert.Equal("correct", three.GetProperty("verdict").GetString());
        Assert.True(three.GetProperty("points").GetInt32() > 0);
    }

    [Fact]
    public async Task Too_long_text_is_rejected_by_the_existing_limit()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 2));
        var http = (await f.RegisterAsync()).Http;
        var id = J(await http.GetAsync("/api/v1/session?mode=translate&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64();

        Assert.Equal(HttpStatusCode.BadRequest, (await Answer(http, id, new string('a', 201))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Answer(http, id, string.Join(' ', Enumerable.Repeat("aaaa", 40)))).StatusCode);   // 199 tecken, gränsen är 200
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task Unknown_modes_are_still_rejected_and_the_message_names_translate()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 2));
        var http = (await f.RegisterAsync()).Http;
        var r = await http.GetAsync("/api/v1/session?mode=oversatt");
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Contains("translate", await r.Content.ReadAsStringAsync());
        var bad = await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "oversatt", answer = "x", elapsedMs = 1, hintUsed = false });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }

    [Fact]
    public async Task Undo_restores_the_card_after_a_translate_answer()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=translate&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();

        Assert.Equal(HttpStatusCode.OK, (await Answer(http, id, $"Quiero {c.GetProperty("answer").GetString()}", "tu1")).StatusCode);
        Assert.Equal(1, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));

        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsync("/api/v1/reviews/tu1/undo", null)).StatusCode);
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        Assert.Equal(id, J(await http.GetAsync("/api/v1/session?mode=translate&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64());
    }

    [Fact]
    public async Task Existing_clients_with_choice_type_and_listen_are_unaffected()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        foreach (var mode in new[] { "choice", "type", "listen" })
            Assert.Equal(mode, J(await http.GetAsync($"/api/v1/session?mode={mode}&size=1")).GetProperty("cards")[0].GetProperty("mode").GetString());
    }
}
