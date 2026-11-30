using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>"Dina vanligaste fel" (ADR 0015): felklassen loggas vid svar, /stats/errors härleder ur den, och /session?errorKind= tränar klassen.</summary>
public class ErrorStatsApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string? answer, string mode = "type", string? clientId = null) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode, answer, elapsedMs = 6_000, hintUsed = false, clientId });

    private static async Task<JsonElement> Errors(HttpClient h, string query = "") => J(await h.GetAsync("/api/v1/stats/errors" + query));

    private const string Past3 = "Mood=Ind|Tense=Past|Person=3|Number=Sing";
    private const string Imp3 = "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing";

    private static void Add(ClozeDb db, long id, string answer, string lemma, string? tag = null, string? morph = null, string collection = "top-1000")
    {
        db.Sentences.Add(new Sentence { Id = 8000 + id, Text = "Ella " + answer + " rápido.", Translation = "She did it.", TranslationId = 9500 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
        db.Words.Add(new Word { Id = (int)id, Lemma = lemma, Form = answer, FrequencyRank = (int)id, PartOfSpeech = tag == "por-para" ? "ADP" : "NOUN" });
        db.Clozes.Add(new Cloze.Data.Cloze
        {
            Id = id, SentenceId = 8000 + id, WordId = (int)id, TokenIndex = 1, CharStart = 5, CharLength = answer.Length, Answer = answer,
            Distractors = ["uno", "dos", "tres"], Collection = collection, Rank = (int)id, GrammarTag = tag, Morph = morph,
        });
    }

    /// <summary>1–6: ord med accent. 7–12: vanliga ord. 13/14: habló/hablaba (samma verb). 15/16: es/está (ser/estar). 17: para.</summary>
    private static void Seed(ClozeDb db)
    {
        string[] accent = ["canción", "camión", "avión", "árbol", "película", "lección"];
        for (var i = 0; i < accent.Length; i++) Add(db, 1 + i, accent[i], accent[i]);
        string[] plain = ["perro", "gato", "mesa", "libro", "coche", "playa"];
        for (var i = 0; i < plain.Length; i++) Add(db, 7 + i, plain[i], plain[i]);
        Add(db, 13, "habló", "hablar", "preteritum", Past3, "gram-preteritum");
        Add(db, 14, "hablaba", "hablar", "imperfekt", Imp3, "gram-imperfekt");
        Add(db, 15, "es", "ser", "ser-estar", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", "gram-ser-estar");
        Add(db, 16, "está", "estar", "ser-estar", "Mood=Ind|Tense=Pres|Person=3|Number=Sing", "gram-ser-estar");
        Add(db, 17, "para", "para", "por-para", null, "gram-por-para");
        foreach (var w in new[] { "gato", "perra", "pero" }) db.KnownForms.Add(new KnownForm { Form = w });
    }

    /// <summary>Tio fel: sex saknade accenter, två stavfel, ett annat ord, ett helt fel.</summary>
    private static async Task Ten(HttpClient h, string prefix = "a")
    {
        foreach (var (id, answer) in new (long, string)[] { (1, "cancion"), (2, "camion"), (3, "avion"), (4, "arbol"), (5, "pelicula"), (6, "leccion"),
                                                           (7, "pperro"), (9, "mesaa"), (8, "perra"), (10, "xyzzy") })
            (await Answer(h, id, answer, clientId: $"{prefix}{id}")).EnsureSuccessStatusCode();
    }

    private static string? LoggedKind(ApiFactory f, long clozeId) =>
        f.Query(db => db.ReviewLogs.IgnoreQueryFilters().AsNoTracking().Where(l => l.ClozeId == clozeId).OrderBy(l => l.Id).Select(l => l.ErrorKind).Last());

    [Fact]
    public async Task The_error_class_is_logged_at_answer_time_and_never_changes_verdict_rating_or_points()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;

        // accent (förlåtande): Good, full poäng som före felanalysen; felklassen är ändå accent.
        var accent = J(await Answer(http, 1, "cancion", clientId: "e1"));
        Assert.Equal("accent", accent.GetProperty("verdict").GetString());
        Assert.Equal("good", accent.GetProperty("rating").GetString());
        Assert.True(accent.GetProperty("points").GetInt32() > 0);
        Assert.Equal("accent", LoggedKind(f, 1));

        var typo = J(await Answer(http, 7, "pperro", clientId: "e2"));
        Assert.Equal(("almost", "hard", 0), (typo.GetProperty("verdict").GetString(), typo.GetProperty("rating").GetString(), typo.GetProperty("points").GetInt32()));
        Assert.Equal("typo", LoggedKind(f, 7));

        var other = J(await Answer(http, 7, "perra", clientId: "e3"));          // perra: känt ord
        Assert.Equal(("wrong", "again"), (other.GetProperty("verdict").GetString(), other.GetProperty("rating").GetString()));
        Assert.Equal("other-word", LoggedKind(f, 7));

        Assert.Equal("wrong", J(await Answer(http, 8, "xyzzy", clientId: "e4")).GetProperty("verdict").GetString());
        Assert.Equal("wrong", LoggedKind(f, 8));

        // Rätt svar, "visa svaret" och Översätt/Diktamen får ingen klass.
        Assert.Equal("correct", J(await Answer(http, 9, "mesa", clientId: "e5")).GetProperty("verdict").GetString());
        Assert.Null(LoggedKind(f, 9));
        await Answer(http, 10, "", clientId: "e6");
        Assert.Null(LoggedKind(f, 10));
        await Answer(http, 11, "completamente distinto", "translate", "e7");
        Assert.Null(LoggedKind(f, 11));
        await Answer(http, 12, "Ella fatal rápido.", "dictate", "e8");
        Assert.Null(LoggedKind(f, 12));

        // Flerval: ett felval är ett annat riktigt ord.
        Assert.Equal("wrong", J(await Answer(http, 2, "uno", "choice", "e9")).GetProperty("verdict").GetString());
        Assert.Equal("other-word", LoggedKind(f, 2));
    }

    [Fact]
    public async Task Same_verb_in_another_tense_and_ser_for_estar_and_por_for_para_are_classified_from_the_word_table_and_the_morphology()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;

        await Answer(http, 13, "hablaba", clientId: "g1");     // imperfekt i stället för pretérito: ordtabellen har hablaba (lemma hablar, Imp)
        Assert.Equal("tense", LoggedKind(f, 13));
        await Answer(http, 13, "hablaron", clientId: "g1b");   // ingen sådan form i tabellen (inte importerad): ett okänt ord → helt fel, inget gissas
        Assert.Equal("wrong", LoggedKind(f, 13));
        await Answer(http, 15, "está", clientId: "g2");        // ser/estar: estar finns i tabellen
        Assert.Equal("ser-estar", LoggedKind(f, 15));
        await Answer(http, 17, "por", "choice", "g3");
        Assert.Equal("por-para", LoggedKind(f, 17));
        await Answer(http, 17, "POR", clientId: "g4");         // grammatikluckor förlåter ingen accent; "por" är fel preposition
        Assert.Equal("por-para", LoggedKind(f, 17));
    }

    [Fact]
    public async Task Under_ten_errors_nothing_is_shown_and_the_empty_state_says_how_many_are_needed()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;

        var empty = await Errors(http);
        Assert.Equal((30, 0, 10, false), (empty.GetProperty("days").GetInt32(), empty.GetProperty("total").GetInt32(), empty.GetProperty("minErrors").GetInt32(), empty.GetProperty("enough").GetBoolean()));
        Assert.Empty(empty.GetProperty("kinds").EnumerateArray());

        foreach (var (id, a) in new (long, string)[] { (1, "cancion"), (2, "camion"), (3, "avion"), (4, "arbol"), (5, "pelicula"), (6, "leccion"), (7, "pperro"), (9, "mesaa"), (10, "xyzzy") })
            await Answer(http, id, a, clientId: $"x{id}");
        var nine = await Errors(http);
        Assert.Equal((9, false), (nine.GetProperty("total").GetInt32(), nine.GetProperty("enough").GetBoolean()));
        Assert.Empty(nine.GetProperty("kinds").EnumerateArray());                 // exakt gränsen: 9 visar inget, inte ens antalet per klass

        await Answer(http, 8, "perra", clientId: "x8");
        var ten = await Errors(http);
        Assert.Equal((10, true), (ten.GetProperty("total").GetInt32(), ten.GetProperty("enough").GetBoolean()));
        Assert.NotEmpty(ten.GetProperty("kinds").EnumerateArray());
    }

    [Fact]
    public async Task Errors_are_ranked_with_counts_shares_and_two_or_three_distinct_examples_per_class()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        await Ten(http);
        await Answer(http, 1, "cancion", clientId: "again");     // samma lucka igen: räknas men ger inget andra exempel

        var r = await Errors(http);
        Assert.Equal(11, r.GetProperty("total").GetInt32());
        var kinds = r.GetProperty("kinds").EnumerateArray().ToList();
        Assert.Equal(["accent", "typo", "other-word", "wrong"], kinds.Select(k => k.GetProperty("kind").GetString()).ToArray());
        Assert.Equal([7, 2, 1, 1], kinds.Select(k => k.GetProperty("count").GetInt32()).ToArray());
        Assert.Equal([64, 18, 9, 9], kinds.Select(k => k.GetProperty("sharePct").GetInt32()).ToArray());
        Assert.Equal("Accent", kinds[0].GetProperty("name").GetString());
        Assert.False(string.IsNullOrWhiteSpace(kinds[0].GetProperty("description").GetString()));

        var ex = kinds[0].GetProperty("examples").EnumerateArray().ToList();
        Assert.Equal(3, ex.Count);                                                   // högst tre
        Assert.Equal(3, ex.Select(e => e.GetProperty("expected").GetString()).Distinct().Count());   // en per lucka
        Assert.Equal("cancion", ex[0].GetProperty("given").GetString());              // det senaste först
        Assert.Equal(("Ella ", "canción", " rápido."), (ex[0].GetProperty("before").GetString(), ex[0].GetProperty("expected").GetString(), ex[0].GetProperty("after").GetString()));
        Assert.Single(kinds[3].GetProperty("examples").EnumerateArray());
    }

    [Fact]
    public async Task Only_the_five_most_common_classes_are_listed_but_the_share_is_of_all_errors()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        // accent ×6, typo ×2, other-word ×1, wrong ×1 (Ten), plus tense, ser-estar och por-para: åtta klasser.
        await Ten(http);
        await Answer(http, 13, "hablaba", clientId: "t1");
        await Answer(http, 15, "está", clientId: "t2");
        await Answer(http, 17, "por", clientId: "t3");

        var r = await Errors(http);
        Assert.Equal(13, r.GetProperty("total").GetInt32());
        var kinds = r.GetProperty("kinds").EnumerateArray().ToList();
        Assert.Equal(5, kinds.Count);
        Assert.Equal("accent", kinds[0].GetProperty("kind").GetString());
        Assert.Equal(["accent", "typo", "tense", "ser-estar", "por-para"], kinds.Select(k => k.GetProperty("kind").GetString()).ToArray());   // lika antal: fasta ordningen
        Assert.Equal(46, kinds[0].GetProperty("sharePct").GetInt32());                  // 6 av 13, inte 6 av summan av de fem
    }

    [Fact]
    public async Task Window_is_30_days_by_default_and_90_on_request_and_old_rows_without_a_class_are_not_counted()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        await Ten(http, "old");
        // En loggrad från före felanalysen: ett fel utan klass.
        f.Init(db =>
        {
            var user = db.Users.IgnoreQueryFilters().Single(u => u.Email == "user@example.se");
            db.ReviewLogs.Add(new ReviewLog { UserId = user.Id, ClozeId = 11, Mode = "type", Rating = 1, Verdict = "wrong", Answer = "nada", ReviewedAt = f.Clock.Now.UtcDateTime, ClientId = "legacy" });
        });
        f.Clock.Advance(TimeSpan.FromDays(40));
        await Answer(http, 1, "cancion", clientId: "new1");

        var d30 = await Errors(http);
        Assert.Equal(1, d30.GetProperty("total").GetInt32());
        Assert.False(d30.GetProperty("enough").GetBoolean());

        var d90 = await Errors(http, "?days=90");
        Assert.Equal((90, 11, true), (d90.GetProperty("days").GetInt32(), d90.GetProperty("total").GetInt32(), d90.GetProperty("enough").GetBoolean()));   // den klasslösa raden räknas inte

        f.Clock.Advance(TimeSpan.FromDays(55));                                         // dag 95: de tio gamla är äldre än 90 dagar, det nya 55
        Assert.Equal(1, (await Errors(http, "?days=90")).GetProperty("total").GetInt32());
        f.Clock.Advance(TimeSpan.FromDays(40));                                         // dag 135: allt är äldre än 90 dagar
        Assert.Equal(0, (await Errors(http, "?days=90")).GetProperty("total").GetInt32());
    }

    [Theory]
    [InlineData("?days=7")]
    [InlineData("?days=0")]
    [InlineData("?days=-30")]
    [InlineData("?days=3650")]
    public async Task Only_30_and_90_days_are_valid(string query)
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/v1/stats/errors" + query)).StatusCode);
    }

    [Fact]
    public async Task Unknown_course_is_404_and_login_is_required()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/v1/stats/errors?course=999")).StatusCode);
        using var anon = f.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/v1/stats/errors")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/v1/session?errorKind=accent")).StatusCode);
    }

    [Fact]
    public async Task Tenancy_another_user_sees_neither_my_errors_nor_my_answers_and_cannot_train_on_them()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var a = (await f.RegisterAsync("a@example.se")).Http;
        var b = (await f.RegisterAsync("b@example.se")).Http;
        await Ten(a);

        Assert.True((await Errors(a)).GetProperty("enough").GetBoolean());
        var other = await Errors(b);
        Assert.Equal((0, false), (other.GetProperty("total").GetInt32(), other.GetProperty("enough").GetBoolean()));
        Assert.Empty(other.GetProperty("kinds").EnumerateArray());
        Assert.Empty(J(await b.GetAsync("/api/v1/session?mode=type&errorKind=accent")).GetProperty("cards").EnumerateArray());

        // B:s egna fel räknas bara för B, och A:s svar (cancion …) syns aldrig i B:s exempel.
        await Ten(b, "b");
        var mine = await Errors(b);
        Assert.Equal(10, mine.GetProperty("total").GetInt32());
        Assert.Equal(10, (await Errors(a)).GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Train_this_serves_only_the_clozes_with_that_error_most_errors_first_and_leaves_other_filters_alone()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        await Ten(http);
        await Answer(http, 2, "camion", clientId: "r2");   // lucka 2 felad två gånger: kommer först
        await Answer(http, 7, "pperro", clientId: "r7");   // typo två gånger

        var accent = J(await http.GetAsync("/api/v1/session?mode=type&errorKind=accent&size=10")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64()).ToList();
        Assert.Equal([2L, 1, 3, 4, 5, 6], accent);   // lucka 2 (två fel) först; resten har ett fel var och samma tidpunkt: lucka-id stigande
        Assert.DoesNotContain(7L, accent);

        var typo = J(await http.GetAsync("/api/v1/session?mode=choice&errorKind=typo&size=5")).GetProperty("cards").EnumerateArray().ToList();
        Assert.Equal([7L, 9L], typo.Select(c => c.GetProperty("clozeId").GetInt64()).ToArray());
        Assert.All(typo, c => Assert.Equal(4, c.GetProperty("options").GetArrayLength()));   // som en vanlig runda: svarsalternativ i Flerval

        Assert.Equal(2, J(await http.GetAsync("/api/v1/session?mode=type&errorKind=accent&size=2")).GetProperty("cards").GetArrayLength());   // size respekteras
        Assert.Empty(J(await http.GetAsync("/api/v1/session?mode=type&errorKind=tense")).GetProperty("cards").EnumerateArray());            // klass utan fel: tom runda
    }

    [Fact]
    public async Task Train_this_skips_disabled_and_hidden_clozes_and_clozes_whose_errors_are_older_than_90_days()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        await Ten(http);
        f.Init(db => db.Clozes.Single(z => z.Id == 1).Disabled = true);
        (await http.PostAsync("/api/v1/cards/2/hide", null)).EnsureSuccessStatusCode();

        var ids = J(await http.GetAsync("/api/v1/session?mode=type&errorKind=accent&size=10")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64()).OrderBy(x => x).ToList();
        Assert.Equal([3L, 4, 5, 6], ids);

        f.Clock.Advance(TimeSpan.FromDays(91));
        Assert.Empty(J(await http.GetAsync("/api/v1/session?mode=type&errorKind=accent")).GetProperty("cards").EnumerateArray());
    }

    [Fact]
    public async Task Train_this_validates_its_own_field_and_does_not_combine_with_collection_or_focus()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/v1/session?errorKind=nonsense")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/v1/session?errorKind=ACCENT")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/v1/session?errorKind=accent&collection=top-1000")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/v1/session?errorKind=accent&focus=hard")).StatusCode);
        // Utan errorKind (eller tomt) är sessionen oförändrad.
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/v1/session?errorKind=")).StatusCode);
        Assert.True(J(await http.GetAsync("/api/v1/session?mode=choice&size=3")).GetProperty("cards").GetArrayLength() > 0);
    }

    [Fact]
    public async Task A_resent_answer_with_the_same_client_id_is_not_counted_twice()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        await Ten(http);
        await Answer(http, 1, "cancion", clientId: "a1");   // offline-kön skickade om
        Assert.Equal(10, (await Errors(http)).GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Undo_removes_the_error_from_the_statistics()
    {
        using var f = new ApiFactory();
        f.Init(Seed);
        var http = (await f.RegisterAsync()).Http;
        await Ten(http);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsync("/api/v1/reviews/a10/undo", null)).StatusCode);
        Assert.Equal(9, (await Errors(http)).GetProperty("total").GetInt32());
    }
}
