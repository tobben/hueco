using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>"Böj verbet" (E15-06, ADR 0017): <c>GET /conjugation</c>, verbtabellen ur Morph, urval, tomt läge och tenancy.</summary>
public class ConjugationApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static JsonElement[] Items(JsonElement set) => set.GetProperty("items").EnumerateArray().ToArray();
    private static string[] Ids(JsonElement set) => Items(set).Select(i => i.GetProperty("id").GetString()!).ToArray();
    private static JsonElement Tense(JsonElement set, string tense) => set.GetProperty("tenses").EnumerateArray().Single(t => t.GetProperty("tense").GetString() == tense);

    private const string Past1 = "Mood=Ind|Tense=Past|Person=1|Number=Sing";
    private const string Past3 = "Mood=Ind|Tense=Past|Person=3|Number=Sing";
    private const string Imp13 = "Mood=Ind|Tense=Imp|Person=1/3|Number=Sing";
    private const string Pres3 = "Mood=Ind|Tense=Pres|Person=3|Number=Sing";
    private const string Fut1 = "Mood=Ind|Tense=Fut|Person=1|Number=Sing";

    private static int _next = 1;

    /// <summary>En lucka där <paramref name="form"/> är ordet i luckan, i en egen mening. <paramref name="tag"/> sätter grammatikspåret (och samlingen).</summary>
    private static long Add(ClozeDb db, string lemma, string form, string? morph, int rank = 10, string? tag = null, string? pos = "VERB", bool disabled = false, int courseId = 1)
    {
        var id = _next++;
        db.Sentences.Add(new Sentence { Id = 70_000 + id, CourseId = courseId, Text = "Ella " + form + " rápido.", Translation = "She did it.", TranslationId = 90_000 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
        // (kurs, lemma, form) är unikt: flera meningar delar ordet.
        var word = db.Words.Local.FirstOrDefault(w => w.CourseId == courseId && w.Lemma == lemma && w.Form == form);
        if (word is null) db.Words.Add(word = new Word { Id = id, CourseId = courseId, Lemma = lemma, Form = form, FrequencyRank = rank, PartOfSpeech = pos ?? "VERB" });
        db.Clozes.Add(new Cloze.Data.Cloze
        {
            Id = id, SentenceId = 70_000 + id, WordId = word.Id, TokenIndex = 1, CharStart = 5, CharLength = form.Length, Answer = form,
            Distractors = ["uno", "dos", "tres"], Collection = tag is null ? "top-1000" : "gram-" + tag, Rank = rank, GrammarTag = tag, Morph = morph, Disabled = disabled,
        });
        return id;
    }

    [Fact]
    public async Task Confirmed_forms_come_with_meaning_and_the_other_forms_of_the_verb_and_only_those_in_the_data_are_asked()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, "hablar", "hablé", Past1, 20, "preteritum");
            Add(db, "hablar", "habló", Past3, 20, "preteritum");
            Add(db, "hablar", "hablaba", Imp13, 20, "imperfekt");
            Add(db, "hablar", "hablado", "VerbForm=Part|Tense=Past", 20, "participio");
            db.WordGlosses.Add(new WordGloss { Form = "hablar", Sense = 0, Lemma = "hablar", PartOfSpeech = "verb", Glosses = ["to speak", "to talk", "to say"] });
        });
        var http = (await f.RegisterAsync()).Http;

        var set = J(await http.GetAsync("/api/v1/conjugation?tense=preteritum&size=5"));
        Assert.Equal(["hablar|preteritum|1s", "hablar|preteritum|3s"], Ids(set).Order().ToArray());   // bara de två personer som finns i datat, inte 2:a eller plural
        var first = Items(set).Single(i => i.GetProperty("id").GetString() == "hablar|preteritum|1s");
        Assert.Equal("hablé", first.GetProperty("answer").GetString());
        Assert.Equal("hablar", first.GetProperty("lemma").GetString());
        Assert.Equal("to speak, to talk", first.GetProperty("gloss").GetString());   // högst två översättningar
        Assert.Equal("Pretérito indefinido", first.GetProperty("tenseName").GetString());
        Assert.Equal("1s", first.GetProperty("person").GetString());

        // De övriga formerna av verbet (utan den egna och utan samma form): 3:e person pretéritum, imperfekt (1:a och 3:e är samma form: en gång per person) och participio.
        var others = first.GetProperty("otherForms").EnumerateArray().Select(o => $"{o.GetProperty("form").GetString()}:{o.GetProperty("tense").GetString()}:{o.GetProperty("person").GetString()}").ToArray();
        Assert.Equal(["habló:preteritum:3s", "hablaba:imperfekt:1s", "hablaba:imperfekt:3s", "hablado:participio:"], others);
    }

    [Fact]
    public async Task The_tense_overview_counts_forms_and_verbs_even_for_a_filtered_round()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, "hablar", "hablé", Past1, 20, "preteritum");
            Add(db, "comer", "comí", Past1, 30, "preteritum");
            Add(db, "comer", "comió", Past3, 30, "preteritum");
            Add(db, "hablar", "hablaré", Fut1, 20, "futurum");
        });
        var http = (await f.RegisterAsync()).Http;

        var set = J(await http.GetAsync("/api/v1/conjugation?tense=futurum"));
        Assert.Equal(["hablar|futurum|1s"], Ids(set));
        Assert.Equal(8, set.GetProperty("tenses").GetArrayLength());
        Assert.Equal((3, 2), (Tense(set, "preteritum").GetProperty("forms").GetInt32(), Tense(set, "preteritum").GetProperty("verbs").GetInt32()));
        Assert.Equal((1, 1), (Tense(set, "futurum").GetProperty("forms").GetInt32(), Tense(set, "futurum").GetProperty("verbs").GetInt32()));
        Assert.Equal(0, Tense(set, "imperfekt").GetProperty("forms").GetInt32());
        Assert.False(Tense(set, "preteritum").GetProperty("weak").GetBoolean());
    }

    [Fact]
    public async Task Frequency_clozes_with_a_morph_count_too_and_presens_needs_two_sentences()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, "comer", "come", Pres3, 30);                // en mening: för lite för presens
            Add(db, "vivir", "vive", Pres3, 40);
            Add(db, "vivir", "vive", Pres3, 40);                // två meningar
        });
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(["vivir|presens|3s"], Ids(J(await http.GetAsync("/api/v1/conjugation?tense=presens"))));
    }

    [Fact]
    public async Task Forms_the_data_does_not_confirm_are_left_out()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Add(db, "dame", "dame", Past3, 5);                                   // lemmat är ingen infinitiv
            Add(db, "ser", "es", Pres3, 5, pos: "AUX");                          // ordklassen får vara AUX
            Add(db, "ser", "es", Pres3, 5, pos: "AUX");
            Add(db, "casa", "casa", Pres3, 5, pos: "NOUN");                      // inget verb
            Add(db, "casa", "casa", Pres3, 5, pos: "NOUN");
            Add(db, "hablar", "habla", "Mood=Imp", 5);                           // imperativ ingår inte
            Add(db, "hablar", "hablar", "VerbForm=Inf", 5);
            Add(db, "tener", "tuvo", Past3, 5, disabled: true);                  // avstängd lucka
            Add(db, "cantar", "cantó", null, 5);                                 // ingen böjning
            Add(db, "hablar", "hablas", "Mood=Ind|Tense=Pres|Person=2|Number=Sing", 5);    // två meningar som är oeniga om 2:a person presens
            Add(db, "hablar", "hablás", "Mood=Ind|Tense=Pres|Person=2|Number=Sing", 5);
        });
        var http = (await f.RegisterAsync()).Http;
        var set = J(await http.GetAsync("/api/v1/conjugation"));
        Assert.Equal(["ser|presens|3s"], Ids(set));
        Assert.Equal(1, Tense(set, "presens").GetProperty("forms").GetInt32());
    }

    [Fact]
    public async Task Common_verbs_come_first_and_a_verb_appears_once_per_round()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            for (var i = 0; i < 12; i++) Add(db, $"v{(char)('a' + i)}ar", $"f{(char)('a' + i)}é", Past1, 100 - i * 5, "preteritum");   // v-a är sällsyntast
            Add(db, "vzar", "fzé", Past1, 1, "preteritum");                                                                          // vanligast
            Add(db, "vzar", "fzó", Past3, 1, "preteritum");
        });
        var http = (await f.RegisterAsync()).Http;
        var ids = Ids(J(await http.GetAsync("/api/v1/conjugation?tense=preteritum&size=5")));
        Assert.Equal(5, ids.Length);
        Assert.Equal(5, ids.Select(i => i.Split('|')[0]).Distinct().Count());   // ett verb en gång
        Assert.Contains(ids, i => i.StartsWith("vzar|"));                        // det vanligaste verbet är med
        Assert.DoesNotContain("vaar|preteritum|1s", ids);                        // det sällsyntaste är det inte
    }

    [Fact]
    public async Task Skipped_items_come_last_and_retries_come_first_and_neither_empties_the_round()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            for (var i = 0; i < 8; i++) Add(db, $"v{(char)('a' + i)}ar", $"f{(char)('a' + i)}é", Past1, 10 + i, "preteritum");
        });
        var http = (await f.RegisterAsync()).Http;

        var withSkip = Ids(J(await http.GetAsync("/api/v1/conjugation?tense=preteritum&size=5&skip=vaar%7Cpreteritum%7C1s,vbar%7Cpreteritum%7C1s")));
        Assert.DoesNotContain("vaar|preteritum|1s", withSkip);
        Assert.DoesNotContain("vbar|preteritum|1s", withSkip);

        var withRetry = Ids(J(await http.GetAsync("/api/v1/conjugation?tense=preteritum&size=6&retry=vhar%7Cpreteritum%7C1s,okänt%7Cpreteritum%7C1s")));
        Assert.Contains("vhar|preteritum|1s", withRetry);

        // Allt nyligen rätt: rundan fylls ändå (8 kombinationer finns).
        var all = string.Join(',', Enumerable.Range(0, 8).Select(i => Uri.EscapeDataString($"v{(char)('a' + i)}ar|preteritum|1s")));
        Assert.Equal(8, Ids(J(await http.GetAsync($"/api/v1/conjugation?tense=preteritum&size=20&skip={all}"))).Length);
    }

    [Fact]
    public async Task Weak_grammar_tracks_come_first_and_count_double_in_the_adapted_round_and_are_marked_in_the_overview()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        long weakCloze = 0;
        f.Init(db =>
        {
            for (var i = 0; i < 6; i++)
            {
                Add(db, $"v{(char)('a' + i)}ar", $"f{(char)('a' + i)}é", Past1, 10 + i, "preteritum");
                Add(db, $"v{(char)('a' + i)}ar", $"f{(char)('a' + i)}ré", Fut1, 10 + i, "futurum");
            }
            weakCloze = Add(db, "vzar", "fzaré", Fut1, 99, "futurum");
            // 10 svar i futurum, 2 rätt: 20 %. Svaren är den här användarens.
            for (var i = 0; i < 10; i++)
                db.ReviewLogs.Add(new ReviewLog { UserId = u.Id, ClozeId = weakCloze, Mode = "type", Rating = 1, Verdict = i < 2 ? "correct" : "wrong", ReviewedAt = now.AddDays(-1) });
        });

        var set = J(await u.Http.GetAsync("/api/v1/conjugation?size=6"));
        var tenses = Items(set).Select(i => i.GetProperty("tense").GetString()).ToArray();
        Assert.Equal(4, tenses.Count(t => t == "futurum"));       // svag punkt: dubbelt
        Assert.Equal(2, tenses.Count(t => t == "preteritum"));
        Assert.True(Tense(set, "futurum").GetProperty("weak").GetBoolean());
        Assert.False(Tense(set, "preteritum").GetProperty("weak").GetBoolean());

        // Ett valt tempus gäller ändå.
        Assert.All(Items(J(await u.Http.GetAsync("/api/v1/conjugation?tense=preteritum&size=6"))), i => Assert.Equal("preteritum", i.GetProperty("tense").GetString()));
    }

    [Fact]
    public async Task Another_users_answers_do_not_change_my_round_or_my_weak_points()
    {
        using var f = new ApiFactory();
        var me = await f.RegisterAsync("me@example.se");
        var other = await f.RegisterAsync("other@example.se");
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (var i = 0; i < 6; i++)
            {
                Add(db, $"v{(char)('a' + i)}ar", $"f{(char)('a' + i)}é", Past1, 10 + i, "preteritum");
                Add(db, $"v{(char)('a' + i)}ar", $"f{(char)('a' + i)}ré", Fut1, 10 + i, "futurum");
            }
            var cloze = Add(db, "vzar", "fzaré", Fut1, 99, "futurum");
            for (var i = 0; i < 12; i++)
                db.ReviewLogs.Add(new ReviewLog { UserId = other.Id, ClozeId = cloze, Mode = "type", Rating = 1, Verdict = "wrong", ReviewedAt = now.AddDays(-1) });
        });

        var mine = J(await me.Http.GetAsync("/api/v1/conjugation?size=6"));
        Assert.False(Tense(mine, "futurum").GetProperty("weak").GetBoolean());
        var tenses = Items(mine).Select(i => i.GetProperty("tense").GetString()).ToArray();
        Assert.Equal(3, tenses.Count(t => t == "futurum"));       // jämnt: ingen annans svaga punkt
        Assert.Equal(3, tenses.Count(t => t == "preteritum"));
        Assert.True(Tense(J(await other.Http.GetAsync("/api/v1/conjugation?size=6")), "futurum").GetProperty("weak").GetBoolean());
    }

    [Fact]
    public async Task Forms_belong_to_a_course_and_a_user_not_enrolled_in_it_gets_404()
    {
        using var f = new ApiFactory();
        var a = await f.RegisterAsync();
        f.Init(db =>
        {
            db.Courses.Add(new Course { Id = 2, Name = "Franska från engelska", TargetLanguage = "fr", SupportLanguage = "en" });
            Add(db, "hablar", "hablé", Past1, 5, "preteritum");
            Add(db, "parler", "parlé", Past1, 5, courseId: 2);   // en annan kurs, inte ens ett -ar/-er/-ir-verb här
            Add(db, "chanter", "chantai", Past1, 5, courseId: 2);
        });
        Assert.Equal(["hablar|preteritum|1s"], Ids(J(await a.Http.GetAsync("/api/v1/conjugation"))));
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/v1/conjugation?course=2")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/v1/conjugation?course=999")).StatusCode);
    }

    [Fact]
    public async Task An_empty_database_gives_an_empty_round_and_all_tenses_with_no_forms()
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        var set = J(await http.GetAsync("/api/v1/conjugation"));
        Assert.Empty(Items(set));
        Assert.Equal(8, set.GetProperty("tenses").GetArrayLength());
        Assert.All(set.GetProperty("tenses").EnumerateArray(), t => Assert.Equal(0, t.GetProperty("forms").GetInt32()));
    }

    [Theory]
    [InlineData("tense=pluskvamperfekt")]
    [InlineData("tense=imperativ")]
    public async Task An_unknown_tense_is_a_400_with_a_code(string query)
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        var r = await http.GetAsync("/api/v1/conjugation?" + query);
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Equal("invalid_tense", Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Too_long_skip_and_retry_lists_are_a_400()
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        var tooManySkips = string.Join(',', Enumerable.Range(0, 151).Select(i => "a%7Cb%7C" + i));
        var tooManyRetries = string.Join(',', Enumerable.Range(0, 11).Select(i => "a%7Cb%7C" + i));
        foreach (var q in new[] { "skip=" + tooManySkips, "retry=" + tooManyRetries, "skip=" + new string('x', 49) })
        {
            var r = await http.GetAsync("/api/v1/conjugation?" + q);
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
            Assert.Equal("invalid_list", Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        }
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/v1/conjugation?skip=" + string.Join(',', Enumerable.Range(0, 150).Select(i => "a%7Cb%7C" + i)))).StatusCode);   // 150 är gränsen
    }

    [Fact]
    public async Task The_size_is_clamped_and_the_endpoint_needs_a_login()
    {
        using var f = new ApiFactory();
        f.Init(db => { for (var i = 0; i < 30; i++) Add(db, $"v{(char)('a' + i % 26)}{(char)('a' + i / 26)}ar", $"f{(char)('a' + i % 26)}{(char)('a' + i / 26)}é", Past1, 10 + i, "preteritum"); });
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(5, Items(J(await http.GetAsync("/api/v1/conjugation?size=1"))).Length);
        Assert.Equal(20, Items(J(await http.GetAsync("/api/v1/conjugation?size=500"))).Length);
        Assert.Equal(10, Items(J(await http.GetAsync("/api/v1/conjugation"))).Length);

        using var anon = f.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/v1/conjugation")).StatusCode);
    }

    [Fact]
    public async Task A_conjugation_round_writes_nothing()
    {
        using var f = new ApiFactory();
        f.Init(db => Add(db, "hablar", "hablé", Past1, 5, "preteritum"));
        var http = (await f.RegisterAsync()).Http;
        J(await http.GetAsync("/api/v1/conjugation"));
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }
}
