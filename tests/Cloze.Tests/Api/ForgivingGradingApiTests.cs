using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>E15: förlåtande rättning genom API:t: stavfel, andra ord, accentläge, alternativ och "Mitt svar borde ha godkänts".</summary>
public class ForgivingGradingApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string? answer, string? clientId = null, string mode = "type", long elapsedMs = 6_000, bool hint = false) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode, answer, elapsedMs, hintUsed = hint, clientId });

    private static Task<HttpResponseMessage> Report(HttpClient h, long id, string reason, string? comment = null) =>
        h.PostAsJsonAsync($"/api/v1/cards/{id}/report", new { reason, comment });

    /// <summary>En lucka med riktiga spanska ord: "Yo tengo un perro en casa."</summary>
    private static void Cloze(ClozeDb db, long id, string before, string answer, string after, params string[] distractors)
    {
        var text = before + answer + after;
        db.Sentences.Add(new Sentence { Id = 3000 + id, Text = text, Translation = "I have a dog at home.", TranslationId = 6000 + id, AuthorEs = "a", AuthorEn = "b", QualityScore = 3, AudioUrl = $"/audio/{id}.mp3", Voice = "v" });
        db.Words.Add(new Word { Id = (int)id, Lemma = $"l{id}", Form = answer, FrequencyRank = (int)id * 10, PartOfSpeech = "NOUN" });
        db.Clozes.Add(new Cloze.Data.Cloze
        {
            Id = id, SentenceId = 3000 + id, WordId = (int)id, TokenIndex = 3, CharStart = before.Length, CharLength = answer.Length,
            Answer = answer, Distractors = distractors.ToList(), Collection = "top-1000", Rank = (int)id,
        });
    }

    /// <summary>1: perro (lista: pero, perra), 2: está, 3: canción, 4: tengo (alternativ: necesito).</summary>
    private static void SeedWords(ClozeDb db)
    {
        Cloze(db, 1, "Yo tengo un ", "perro", " en casa.", "gato", "caballo", "pájaro");
        Cloze(db, 2, "¿Dónde ", "está", " el libro?", "estaba", "estuvo", "estén");
        Cloze(db, 3, "Me gusta esta ", "canción", " de hoy.", "poesía", "película", "historia");
        Cloze(db, 4, "Yo ", "tengo", " mucho trabajo.", "quiero", "puedo", "debo");
        db.ClozeAlternatives.Add(new ClozeAlternative { ClozeId = 4, Form = "necesito", Source = ClozeAlternative.ImportSource, CreatedAt = DateTime.UtcNow });
        db.ClozeAlternatives.Add(new ClozeAlternative { ClozeId = 4, Form = "poseo", Source = ClozeAlternative.AdminSource, CreatedAt = DateTime.UtcNow });
        foreach (var w in new[] { "pero", "perra", "perros", "tengo", "tiene", "necesito", "quiero", "esta", "está", "canción", "gato" })
            db.KnownForms.Add(new KnownForm { Form = w });
    }

    [Fact]
    public async Task A_typo_is_almost_and_Hard_so_the_card_does_not_lapse()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;

        await Answer(http, 1, "perro", "t0");
        f.Clock.Advance(TimeSpan.FromDays(3));
        var before = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single());

        var r = J(await Answer(http, 1, "pperro", "t1"));      // en tangent för mycket
        Assert.Equal("almost", r.GetProperty("verdict").GetString());
        Assert.Equal("hard", r.GetProperty("rating").GetString());
        Assert.Equal(0, r.GetProperty("points").GetInt32());

        var after = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single());
        Assert.Equal(before.Lapses, after.Lapses);              // ingen lapse för ett tryckfel
        Assert.Equal(CardState.Review, after.State);
        Assert.Equal(2, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task A_transposition_in_a_long_word_counts_as_one_error()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal("almost", J(await Answer(http, 3, "cancoin")).GetProperty("verdict").GetString());   // oi i stället för io: ett byte
        Assert.Equal("wrong", J(await Answer(http, 3, "cnacoin")).GetProperty("verdict").GetString());    // två byten i sju bokstäver är för mycket
    }

    [Fact]
    public async Task Another_real_word_is_wrong_not_a_typo_and_lapses()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;

        var r = J(await Answer(http, 1, "pero", "t1"));         // "pero" (men) är ett riktigt ord i ordlistan
        Assert.Equal("wrong", r.GetProperty("verdict").GetString());
        Assert.Equal("again", r.GetProperty("rating").GetString());
        Assert.Equal("wrong", J(await Answer(http, 1, "perros", "t2")).GetProperty("verdict").GetString());   // plural: också ett annat ord
        Assert.Equal("almost", J(await Answer(http, 1, "perrr", "t3")).GetProperty("verdict").GetString());   // okänt: ett stavfel
    }

    [Fact]
    public async Task Without_a_word_list_a_near_answer_is_always_almost()
    {
        using var f = new ApiFactory();
        f.Init(db => { Cloze(db, 1, "Yo tengo un ", "perro", " en casa.", "gato", "caballo", "pájaro"); });
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal("almost", J(await Answer(http, 1, "pero")).GetProperty("verdict").GetString());
    }

    [Fact]
    public async Task The_accent_setting_is_saved_validated_and_per_user()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        var s = J(await a.Http.GetAsync("/api/v1/settings"));
        Assert.Equal("forgiving", s.GetProperty("accents").GetString());                       // standard
        var put = await a.Http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm", accents = "strict" });
        Assert.Equal("strict", J(put).GetProperty("accents").GetString());
        Assert.Equal("strict", J(await a.Http.GetAsync("/api/v1/settings")).GetProperty("accents").GetString());
        Assert.Equal("forgiving", J(await b.Http.GetAsync("/api/v1/settings")).GetProperty("accents").GetString());   // någon annans val rör inte min

        var bad = await a.Http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm", accents = "kanske" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);

        // En klient som inte känner till fältet (utelämnat) ändrar inte valet.
        var omitted = await a.Http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 25, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm" });
        Assert.Equal("strict", J(omitted).GetProperty("accents").GetString());
        Assert.Equal("strict", J(await a.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("accents").GetString());   // rundan bär läget till klienten
        Assert.Equal("forgiving", J(await b.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("accents").GetString());
    }

    [Fact]
    public async Task Forgiving_mode_counts_a_missing_accent_as_right_and_strict_mode_as_before()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var user = await f.RegisterAsync();
        var http = user.Http;

        var forgiven = J(await Answer(http, 3, "cancion", "a1", elapsedMs: 1_500));
        Assert.Equal("accent", forgiven.GetProperty("verdict").GetString());
        Assert.Equal("good", forgiven.GetProperty("rating").GetString());                 // aldrig Easy, hur snabbt det än gick
        Assert.Equal(8, forgiven.GetProperty("points").GetInt32());                        // full poäng

        await http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm", accents = "strict" });
        f.Clock.Advance(TimeSpan.FromDays(10));
        var strict = J(await Answer(http, 3, "cancion", "a2", elapsedMs: 1_500));
        Assert.Equal("accent", strict.GetProperty("verdict").GetString());
        Assert.Equal("hard", strict.GetProperty("rating").GetString());
        Assert.True(strict.GetProperty("points").GetInt32() > 0);                          // som före: en saknad accent ger poäng men betyget Hard
    }

    [Fact]
    public async Task A_missing_accent_that_changes_the_meaning_is_Hard_even_when_forgiving()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;

        var r = J(await Answer(http, 2, "esta", "m1", elapsedMs: 1_000));                 // esta (denna) för está (är)
        Assert.Equal("accent", r.GetProperty("verdict").GetString());
        Assert.Equal("hard", r.GetProperty("rating").GetString());
        Assert.Equal("correct", J(await Answer(http, 2, "está", "m2")).GetProperty("verdict").GetString());
    }

    [Fact]
    public async Task Dictation_follows_the_accent_mode_too()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;
        var r = J(await Answer(http, 3, "me gusta esta cancion de hoy", "d1", mode: "dictate", elapsedMs: 20_000));
        Assert.Equal("accent", r.GetProperty("verdict").GetString());
        Assert.Equal("good", r.GetProperty("rating").GetString());
        var meaning = J(await Answer(http, 2, "donde esta el libro", "d2", mode: "dictate", elapsedMs: 20_000));
        Assert.Equal("accent", meaning.GetProperty("verdict").GetString());
        Assert.Equal("hard", meaning.GetProperty("rating").GetString());
    }

    // ---------- alternativ ----------

    [Theory]
    [InlineData("type")]
    [InlineData("listen")]
    public async Task An_accepted_alternative_is_right_Good_full_points_and_logged_as_alternative(string mode)
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;

        var r = J(await Answer(http, 4, "Necesito", "alt1", mode: mode, elapsedMs: 1_000));   // snabbt: ändå aldrig Easy
        Assert.Equal("alternative", r.GetProperty("verdict").GetString());
        Assert.Equal("good", r.GetProperty("rating").GetString());
        Assert.Equal(8, r.GetProperty("points").GetInt32());
        Assert.Equal("necesito", r.GetProperty("alternative").GetString());
        Assert.Equal("tengo", r.GetProperty("correctAnswer").GetString());                    // målordet berättas fortfarande
        Assert.Equal("alternative", f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Single()).Verdict);

        // Det administratören godkänt gäller på samma sätt som det importen hittade.
        f.Clock.Advance(TimeSpan.FromDays(4));
        Assert.Equal("alternative", J(await Answer(http, 4, "poseo", "alt2")).GetProperty("verdict").GetString());
    }

    [Fact]
    public async Task Alternatives_are_ignored_in_multiple_choice_and_a_non_alternative_is_still_wrong()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal("wrong", J(await Answer(http, 4, "necesito", "c1", mode: "choice")).GetProperty("verdict").GetString());
        Assert.Equal("wrong", J(await Answer(http, 4, "quiero", "c2")).GetProperty("verdict").GetString());
    }

    [Fact]
    public async Task Alternatives_never_leak_to_the_client_in_any_mode_and_never_appear_as_choices()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            SeedWords(db);
            // Ett alternativ som (felaktigt) också ligger bland distraktorerna: sista spärren i servern ska hålla det borta från Flerval.
            db.Clozes.Local.Single(c => c.Id == 4).Distractors = ["quiero", "puedo", "necesito"];
        });
        var http = (await f.RegisterAsync()).Http;

        foreach (var mode in new[] { "choice", "type", "listen", "translate", "dictate" })
        {
            var body = await (await http.GetAsync($"/api/v1/session?mode={mode}&size=10")).Content.ReadAsStringAsync();
            Assert.DoesNotContain("necesito", body);
            Assert.DoesNotContain("poseo", body);
            Assert.DoesNotContain("alternative", body, StringComparison.OrdinalIgnoreCase);
        }
        var choice = J(await http.GetAsync("/api/v1/session?mode=choice&size=10")).GetProperty("cards").EnumerateArray().Single(c => c.GetProperty("clozeId").GetInt64() == 4);
        var options = choice.GetProperty("options").EnumerateArray().Select(o => o.GetString()).ToList();
        Assert.Contains("tengo", options);
        Assert.Equal(3, options.Count);                       // målordet + de två kvarvarande distraktorerna
        Assert.DoesNotContain("necesito", options);
    }

    [Fact]
    public async Task Cards_carry_lookalike_words_so_the_client_can_grade_offline_but_never_the_alternatives()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;

        JsonElement Card(string mode, long id) => J(await_(http.GetAsync($"/api/v1/session?mode={mode}&size=10"))).GetProperty("cards").EnumerateArray().Single(c => c.GetProperty("clozeId").GetInt64() == id);
        var perro = Card("type", 1).GetProperty("confusable").EnumerateArray().Select(x => x.GetString()).ToList();
        Assert.Contains("pero", perro);
        Assert.Contains("perros", perro);
        Assert.DoesNotContain("perro", perro);
        // tengo ligger nära tiene (ordlistan) men aldrig i närheten av alternativen: "necesito" är för långt bort, och skulle ändå aldrig skickas.
        var tengo = Card("type", 4).GetProperty("confusable").EnumerateArray().Select(x => x.GetString()).ToList();
        Assert.DoesNotContain("necesito", tengo);
        // Diktamen rättar inte stavfel: ingen lista.
        Assert.Equal(JsonValueKind.Null, Card("dictate", 1).GetProperty("confusable").ValueKind);
        // Ett kort för flerval har listan (man kan byta till Skriv på kortet).
        Assert.Contains("pero", Card("choice", 1).GetProperty("confusable").EnumerateArray().Select(x => x.GetString()));
    }

    private static T await_<T>(Task<T> t) => t.GetAwaiter().GetResult();

    // ---------- "Mitt svar borde ha godkänts" ----------

    [Fact]
    public async Task Reporting_an_answer_does_not_hide_the_sentence_and_is_one_per_user_cloze_and_answer()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        Assert.Equal(HttpStatusCode.NoContent, (await Report(a.Http, 1, "alternative-answer", "Mastín")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Report(a.Http, 1, "alternative-answer", "mastín")).StatusCode);   // samma svar igen: tyst OK, ingen ny rad
        Assert.Equal(1, f.Query(db => db.SentenceReports.IgnoreQueryFilters().Count()));
        Assert.Equal("mastín", f.Query(db => db.SentenceReports.IgnoreQueryFilters().Single()).Comment);   // normaliserat

        Assert.Empty(J(await a.Http.GetAsync("/api/v1/cards/hidden")).EnumerateArray());   // meningen är inte dold
        Assert.Contains(1L, J(await a.Http.GetAsync("/api/v1/session?mode=type&size=10")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64()));

        // En annan användare kan föreslå samma ord, och det blir en egen rapport.
        Assert.Equal(HttpStatusCode.NoContent, (await Report(b.Http, 1, "alternative-answer", "mastín")).StatusCode);
        Assert.Equal(2, f.Query(db => db.SentenceReports.IgnoreQueryFilters().Count()));
        // ... och tenancy: A:s rapport syns inte i B:s data.
        Assert.Single(J(await b.Http.GetAsync("/api/v1/me/export")).GetProperty("reports").EnumerateArray());
    }

    [Fact]
    public async Task Invalid_answer_reports_are_rejected()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(HttpStatusCode.BadRequest, (await Report(http, 1, "alternative-answer")).StatusCode);                 // svaret saknas
        Assert.Equal(HttpStatusCode.BadRequest, (await Report(http, 1, "alternative-answer", "dos palabras")).StatusCode);  // ett enda ord
        Assert.Equal(HttpStatusCode.BadRequest, (await Report(http, 1, "alternative-answer", "perro")).StatusCode);        // målordet
        Assert.Equal(HttpStatusCode.BadRequest, (await Report(http, 3, "alternative-answer", "cancion")).StatusCode);      // målordet utan accent
        Assert.Equal(HttpStatusCode.BadRequest, (await Report(http, 1, "alternative-answer", new string('a', 70))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Report(http, 99, "alternative-answer", "mastín")).StatusCode);
        Assert.Equal(0, f.Query(db => db.SentenceReports.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task Answer_reports_count_towards_the_daily_report_limit()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;
        for (var i = 0; i < CardMetaService.MaxReportsPerDay; i++)
            Assert.Equal(HttpStatusCode.NoContent, (await Report(http, 1, "alternative-answer", $"palabra{(char)('a' + i)}")).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Report(http, 1, "alternative-answer", "otra")).StatusCode);
    }

    [Fact]
    public async Task The_admin_can_approve_a_suggestion_and_then_the_answer_is_accepted_but_normal_users_get_403()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        f.Init(SeedWords);
        var admin = await f.RegisterAsync("admin@example.se");
        await f.VerifyEmailAsync("admin@example.se");
        var user = await f.RegisterAsync("user@example.se");

        await Report(user.Http, 1, "alternative-answer", "Mastín");
        await Report(admin.Http, 1, "alternative-answer", "mastin");   // annan stavning: egen förslagsrad (mastín är inte lika med mastin)

        // Vanlig användare: 403 på alla tre adminvägar. Inget ändras.
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.PostAsJsonAsync("/api/v1/admin/clozes/1/alternatives", new { answer = "mastín" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.DeleteAsync("/api/v1/admin/clozes/1/alternatives/mastín")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.GetAsync("/api/v1/admin/reports")).StatusCode);
        Assert.Equal(0, f.Query(db => db.ClozeAlternatives.Count(a => a.ClozeId == 1)));

        // Före godkännandet är svaret fel.
        Assert.Equal("wrong", J(await Answer(user.Http, 1, "mastín", "p1")).GetProperty("verdict").GetString());

        var item = J(await admin.Http.GetAsync("/api/v1/admin/reports")).EnumerateArray().Single(r => r.GetProperty("clozeId").GetInt64() == 1);
        var suggestions = item.GetProperty("suggestions").EnumerateArray().Select(s => (s.GetProperty("answer").GetString(), s.GetProperty("reports").GetInt32())).ToList();
        Assert.Contains(("mastín", 1), suggestions);
        Assert.Contains(("mastin", 1), suggestions);
        Assert.Empty(item.GetProperty("comments").EnumerateArray());      // förslagen är inte kommentarer

        // Valideringen är samma som för rapporten.
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.Http.PostAsJsonAsync("/api/v1/admin/clozes/1/alternatives", new { answer = "perro" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.Http.PostAsJsonAsync("/api/v1/admin/clozes/1/alternatives", new { answer = "dos palabras" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.Http.PostAsJsonAsync("/api/v1/admin/clozes/99/alternatives", new { answer = "mastín" })).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.PostAsJsonAsync("/api/v1/admin/clozes/1/alternatives", new { answer = "Mastín" })).StatusCode);
        Assert.Equal("admin", f.Query(db => db.ClozeAlternatives.Single(a => a.ClozeId == 1)).Source);
        Assert.Equal("mastín", f.Query(db => db.ClozeAlternatives.Single(a => a.ClozeId == 1)).Form);

        // Det godkända förslaget är hanterat, det andra väntar kvar.
        var left = J(await admin.Http.GetAsync("/api/v1/admin/reports")).EnumerateArray().Single(r => r.GetProperty("clozeId").GetInt64() == 1);
        Assert.Equal(["mastin"], left.GetProperty("suggestions").EnumerateArray().Select(s => s.GetProperty("answer").GetString()!).ToList());
        Assert.Equal(["mastín"], left.GetProperty("alternatives").EnumerateArray().Select(s => s.GetString()!).ToList());

        // Nu godtas svaret, för alla.
        f.Clock.Advance(TimeSpan.FromDays(1));
        var accepted = J(await Answer(user.Http, 1, "mastín", "p2"));
        Assert.Equal("alternative", accepted.GetProperty("verdict").GetString());
        Assert.Equal("good", accepted.GetProperty("rating").GetString());

        // Ta bort igen: tillbaka till fel.
        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.DeleteAsync("/api/v1/admin/clozes/1/alternatives/mastín")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.Http.DeleteAsync("/api/v1/admin/clozes/1/alternatives/mastín")).StatusCode);
        f.Clock.Advance(TimeSpan.FromDays(10));
        Assert.Equal("wrong", J(await Answer(user.Http, 1, "mastín", "p3")).GetProperty("verdict").GetString());
    }

    [Fact]
    public async Task Approving_a_distractor_as_an_alternative_removes_it_from_the_choices()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        f.Init(SeedWords);
        var admin = await f.RegisterAsync("admin@example.se");
        await f.VerifyEmailAsync("admin@example.se");

        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.PostAsJsonAsync("/api/v1/admin/clozes/1/alternatives", new { answer = "Gato" })).StatusCode);
        Assert.Equal(["caballo", "pájaro"], f.Query(db => db.Clozes.Single(c => c.Id == 1)).Distractors);   // gato var en distraktor
        Assert.Equal("alternative", J(await Answer(admin.Http, 1, "gato")).GetProperty("verdict").GetString());
    }

    // ---------- ångra och återuppta ----------

    [Fact]
    public async Task Undo_works_for_the_new_verdicts_and_restores_the_schedule()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;

        // Nytt kort besvarat med ett alternativ: ångra tar bort kortet.
        Assert.Equal("alternative", J(await Answer(http, 4, "necesito", "u1")).GetProperty("verdict").GetString());
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsync("/api/v1/reviews/u1/undo", null)).StatusCode);
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));

        // Upprepning: förlåten accent och stavfel ångras till exakt föregående tillstånd.
        await Answer(http, 3, "canción", "u2");
        f.Clock.Advance(TimeSpan.FromDays(3));
        var before = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single());
        foreach (var (answer, verdict) in new[] { ("cancion", "accent"), ("canicón", "almost") })
        {
            Assert.Equal(verdict, J(await Answer(http, 3, answer, "u3")).GetProperty("verdict").GetString());
            Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsync("/api/v1/reviews/u3/undo", null)).StatusCode);
            var after = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single());
            Assert.Equal(before.Stability, after.Stability);
            Assert.Equal(before.Due, after.Due);
            Assert.Equal(before.Reps, after.Reps);
            Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        }
    }

    [Fact]
    public async Task A_resent_answer_with_an_alternative_is_idempotent()
    {
        using var f = new ApiFactory();
        f.Init(SeedWords);
        var http = (await f.RegisterAsync()).Http;
        var first = J(await Answer(http, 4, "necesito", "same"));
        var again = J(await Answer(http, 4, "necesito", "same"));        // offline-kön skickade om
        Assert.Equal("alternative", again.GetProperty("verdict").GetString());
        Assert.Equal(first.GetProperty("points").GetInt32(), again.GetProperty("points").GetInt32());
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task The_word_list_is_cached_and_follows_a_new_import_after_invalidation()
    {
        using var f = new ApiFactory();
        f.Init(db => { Cloze(db, 1, "Yo tengo un ", "perro", " en casa.", "gato", "caballo", "pájaro"); });
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal("almost", J(await Answer(http, 1, "pero", "w1")).GetProperty("verdict").GetString());

        f.Init(db => db.KnownForms.Add(new KnownForm { Form = "pero" }));
        f.Services.GetRequiredService<WordLists>().Invalidate();
        Assert.Equal("wrong", J(await Answer(http, 1, "pero", "w2")).GetProperty("verdict").GetString());
    }
}
