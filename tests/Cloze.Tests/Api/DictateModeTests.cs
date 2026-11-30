using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>E14-05: läget Diktamen (<c>mode=dictate</c>) genom session, repetition, ångra och isolering mellan användare.</summary>
public class DictateModeTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string? answer, string? clientId = null, long elapsedMs = 5_000, bool hint = false) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "dictate", answer, elapsedMs, hintUsed = hint, clientId });

    /// <summary>Seedens mening n är "Yo quiero ord{n}, por favor." (5 ord, målordet är ord{n}).</summary>
    private static string Sentence(JsonElement card) => card.GetProperty("before").GetString() + card.GetProperty("answer").GetString() + card.GetProperty("after").GetString();

    /// <summary>En mening med accenter: "¿Dónde está la casa?" där målordet är "está" (7 ord).</summary>
    private static void SeedAccented(ClozeDb db, int n, string collection = "accent")
    {
        const string text = "¿Dónde está la casa de tu abuela?";
        db.Sentences.Add(new Sentence { Id = 9000 + n, Text = text, Translation = "Where is your grandmother's house?", TranslationId = 9500 + n, AuthorEs = "a", AuthorEn = "b", QualityScore = 3, AudioUrl = null, Voice = "es-ES-ElviraNeural" });
        db.Words.Add(new Word { Id = 900 + n, Lemma = $"estar{n}", Form = "está", FrequencyRank = 900 + n, PartOfSpeech = "VERB" });
        db.Clozes.Add(new Cloze.Data.Cloze { Id = 900 + n, SentenceId = 9000 + n, WordId = 900 + n, TokenIndex = 1, CharStart = text.IndexOf("está", StringComparison.Ordinal), CharLength = 4, Answer = "está", Distractors = ["a", "b", "c"], Collection = collection, Rank = 900 + n });
    }

    [Fact]
    public async Task Session_serves_dictate_cards_with_client_speech_without_requiring_audio_and_hides_options()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 4, collection: "silent", withAudio: false));
        var http = (await f.RegisterAsync()).Http;

        var cards = J(await http.GetAsync("/api/v1/session?mode=dictate&size=3&collection=silent&tts=true")).GetProperty("cards");
        Assert.Equal(3, cards.GetArrayLength());
        Assert.All(cards.EnumerateArray(), c =>
        {
            Assert.Equal("dictate", c.GetProperty("mode").GetString());
            Assert.Equal(JsonValueKind.Null, c.GetProperty("options").ValueKind);
            Assert.Equal(JsonValueKind.Null, c.GetProperty("audioUrl").ValueKind);
        });
        Assert.StartsWith("Yo quiero ord", Sentence(cards[0]));   // klienten får meningen (för talsyntesen) och döljer den själv
    }

    [Fact]
    public async Task Without_the_tts_flag_dictation_needs_an_audio_file_like_listen_does()
    {
        using var f = new ApiFactory();
        f.Init(db => { Seed.Clozes(db, 3, collection: "silent", withAudio: false); Seed.Clozes(db, 2, collection: "spoken", withAudio: true, firstId: 50); });
        var http = (await f.RegisterAsync()).Http;

        Assert.Equal(0, J(await http.GetAsync("/api/v1/session?mode=dictate&size=50&collection=silent")).GetProperty("cards").GetArrayLength());
        Assert.Equal(0, J(await http.GetAsync("/api/v1/session?mode=dictate&size=50&collection=silent&tts=false")).GetProperty("cards").GetArrayLength());
        var withAudio = J(await http.GetAsync("/api/v1/session?mode=dictate&size=50&collection=spoken")).GetProperty("cards");
        Assert.Equal(2, withAudio.GetArrayLength());
        Assert.All(withAudio.EnumerateArray(), c => Assert.StartsWith("/audio/", c.GetProperty("audioUrl").GetString()));
        // med tts=true får man båda sorterna
        Assert.Equal(3, J(await http.GetAsync("/api/v1/session?mode=dictate&size=50&collection=silent&tts=true")).GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task Hard_practice_and_collections_work_with_dictate()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3, collection: "silent2", withAudio: false, firstId: 800));
        var http = (await f.RegisterAsync()).Http;
        foreach (var c in J(await http.GetAsync("/api/v1/session?mode=type&size=3&collection=silent2")).GetProperty("cards").EnumerateArray().ToList())
            for (var i = 0; i < 2; i++)
                await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = c.GetProperty("clozeId").GetInt64(), mode = "type", answer = "fel", elapsedMs = 1000, clientId = Guid.NewGuid().ToString() });

        Assert.Equal(0, J(await http.GetAsync("/api/v1/session?mode=dictate&focus=hard&collection=silent2")).GetProperty("cards").GetArrayLength());
        Assert.Equal(3, J(await http.GetAsync("/api/v1/session?mode=dictate&focus=hard&collection=silent2&tts=true")).GetProperty("cards").GetArrayLength());
        Assert.Equal(0, J(await http.GetAsync("/api/v1/session?mode=dictate&collection=finns-inte&tts=true")).GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task Writing_the_whole_sentence_is_correct_scores_and_is_logged_as_dictate()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=dictate&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();

        var r = J(await Answer(http, id, "yo QUIERO " + c.GetProperty("answer").GetString() + " por favor", "d1", elapsedMs: 10_000));
        Assert.Equal("correct", r.GetProperty("verdict").GetString());
        Assert.Equal("good", r.GetProperty("rating").GetString());      // 5 ord: easy först under 10 s
        Assert.Equal(8, r.GetProperty("points").GetInt32());            // nytt kort = 25 % = 8 × 1
        Assert.Equal(c.GetProperty("answer").GetString(), r.GetProperty("correctAnswer").GetString());

        var log = f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Single());
        Assert.Equal("dictate", log.Mode);
        Assert.Equal("correct", log.Verdict);
        Assert.Equal(8, log.Points);
    }

    [Fact]
    public async Task Time_limits_scale_with_the_sentence_and_a_hint_halves_the_points()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 4));
        var http = (await f.RegisterAsync()).Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=dictate&size=4")).GetProperty("cards");
        string Full(int i) => "Yo quiero " + cards[i].GetProperty("answer").GetString() + ", por favor.";
        long Id(int i) => cards[i].GetProperty("clozeId").GetInt64();

        // 5 ord: easy under 4 000 + 4 × 1 500 = 10 000 ms, hard över 15 000 + 4 × 4 000 = 31 000 ms.
        Assert.Equal("good", J(await Answer(http, Id(0), Full(0), elapsedMs: 10_000)).GetProperty("rating").GetString());
        Assert.Equal("hard", J(await Answer(http, Id(1), Full(1), elapsedMs: 31_001)).GetProperty("rating").GetString());
        Assert.Equal("easy", J(await Answer(http, Id(3), Full(3), elapsedMs: 9_999)).GetProperty("rating").GetString());
        var hinted = J(await Answer(http, Id(2), Full(2), elapsedMs: 5_000, hint: true));
        Assert.Equal("hard", hinted.GetProperty("rating").GetString());
        Assert.Equal(4, hinted.GetProperty("points").GetInt32());
    }

    [Fact]
    public async Task Accents_one_wrong_word_a_wrong_sentence_and_shown_give_the_right_verdicts_ratings_and_points()
    {
        using var f = new ApiFactory();
        f.Init(db => { SeedAccented(db, 1); SeedAccented(db, 2); SeedAccented(db, 3); SeedAccented(db, 4); SeedAccented(db, 5); });
        var http = (await f.RegisterAsync()).Http;
        var cards = J(await http.GetAsync("/api/v1/session?mode=dictate&size=5&collection=accent&tts=true")).GetProperty("cards");
        long Id(int i) => cards[i].GetProperty("clozeId").GetInt64();

        var accent = J(await Answer(http, Id(0), "donde esta la casa de tu abuela"));
        Assert.Equal("accent", accent.GetProperty("verdict").GetString());
        Assert.Equal("hard", accent.GetProperty("rating").GetString());
        Assert.True(accent.GetProperty("points").GetInt32() > 0);

        // Målordet "está" är fel (felstavat) men resten rätt: almost, högst hard, ingen poäng.
        var targetWrong = J(await Answer(http, Id(1), "¿Dónde estaa la casa de tu abuela?", elapsedMs: 1_000));
        Assert.Equal("almost", targetWrong.GetProperty("verdict").GetString());
        Assert.Equal("hard", targetWrong.GetProperty("rating").GetString());
        Assert.Equal(0, targetWrong.GetProperty("points").GetInt32());

        // Målordet rätt men resten är fel: hela meningen är fel och betyget är again.
        var sentenceWrong = J(await Answer(http, Id(2), "esta", elapsedMs: 1_000));
        Assert.Equal("wrong", sentenceWrong.GetProperty("verdict").GetString());
        Assert.Equal("again", sentenceWrong.GetProperty("rating").GetString());
        Assert.Equal(0, sentenceWrong.GetProperty("points").GetInt32());

        var shown = J(await Answer(http, Id(3), null));
        Assert.Equal("shown", shown.GetProperty("verdict").GetString());
        Assert.Equal("again", shown.GetProperty("rating").GetString());
        Assert.Equal("shown", J(await Answer(http, Id(4), "   ")).GetProperty("verdict").GetString());
    }

    [Fact]
    public async Task Too_long_text_is_rejected_by_the_existing_limit_and_unknown_modes_name_dictate()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 2));
        var http = (await f.RegisterAsync()).Http;
        var id = J(await http.GetAsync("/api/v1/session?mode=dictate&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64();
        Assert.Equal(HttpStatusCode.BadRequest, (await Answer(http, id, new string('a', 201))).StatusCode);

        var r = await http.GetAsync("/api/v1/session?mode=diktamen");
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Contains("dictate", await r.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "diktamen", answer = "x", elapsedMs = 1, hintUsed = false })).StatusCode);
    }

    [Fact]
    public async Task Undo_restores_the_card_after_a_dictate_answer_and_a_resumed_session_is_served_again()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=dictate&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();

        Assert.Equal(HttpStatusCode.OK, (await Answer(http, id, Sentence(c), "du1")).StatusCode);
        Assert.Equal(1, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));

        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsync("/api/v1/reviews/du1/undo", null)).StatusCode);
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        Assert.Equal(id, J(await http.GetAsync("/api/v1/session?mode=dictate&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64());
        // samma clientId igen är idempotent: ett nytt svar efter ångra skrivs som vanligt
        Assert.Equal(HttpStatusCode.OK, (await Answer(http, id, Sentence(c), "du1")).StatusCode);
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task Dictation_answers_and_cards_are_private_to_each_user()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 5));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        var c = J(await a.Http.GetAsync("/api/v1/session?mode=dictate&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();

        Assert.Equal("correct", J(await Answer(a.Http, id, Sentence(c), "samma")).GetProperty("verdict").GetString());
        // B kan inte ångra A:s svar, och B:s eget svar på samma kort ger ett eget kort och en egen logg.
        Assert.Equal(HttpStatusCode.NotFound, (await b.Http.PostAsync("/api/v1/reviews/samma/undo", null)).StatusCode);
        Assert.Equal("wrong", J(await Answer(b.Http, id, "otra cosa", "samma")).GetProperty("verdict").GetString());
        var cards = f.Query(db => db.Cards.IgnoreQueryFilters().Where(x => x.ClozeId == id).ToList());
        Assert.Equal(2, cards.Select(x => x.UserId).Distinct().Count());
        Assert.NotEqual(cards[0].Stability, cards[1].Stability);
        // A:s kort syns inte som repetition hos B.
        f.Clock.Advance(TimeSpan.FromDays(40));
        var sb = J(await b.Http.GetAsync("/api/v1/session?mode=dictate&size=10&tts=true"));
        Assert.True(sb.GetProperty("cards").EnumerateArray().Count(x => !x.GetProperty("isNew").GetBoolean()) <= 1);   // bara B:s eget (felaktiga) kort
        Assert.Equal(2, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task Existing_modes_are_unaffected()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        foreach (var mode in new[] { "choice", "type", "listen", "translate" })
            Assert.Equal(mode, J(await http.GetAsync($"/api/v1/session?mode={mode}&size=1")).GetProperty("cards")[0].GetProperty("mode").GetString());
    }
}
