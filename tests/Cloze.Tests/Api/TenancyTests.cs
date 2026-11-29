using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Isolering mellan användare. Det här är de viktigaste testerna i en app med flera användare:
/// ett läckage av någon annans data är det värsta felet vi kan ha.
/// </summary>
public class TenancyTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    private static async Task PlayAsync(HttpClient http, int n, string mode = "type", bool correct = true, string? clientId = null)
    {
        var cards = J(await http.GetAsync($"/api/v1/session?mode={mode}&size={n}")).GetProperty("cards");
        var i = 0;
        foreach (var c in cards.EnumerateArray())
        {
            (await http.PostAsJsonAsync("/api/v1/reviews", new
            {
                clozeId = c.GetProperty("clozeId").GetInt64(), mode,
                answer = correct ? c.GetProperty("answer").GetString() : "fel",
                elapsedMs = 5000, hintUsed = false,
                clientId = clientId is null ? null : $"{clientId}-{i++}",
            })).EnsureSuccessStatusCode();
        }
    }

    private static async Task<(ApiFactory F, TestUser A, TestUser B)> Setup()
    {
        var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 30));
        return (f, await f.RegisterAsync("a@example.se"), await f.RegisterAsync("b@example.se"));
    }

    [Fact]
    public async Task One_users_reviews_never_show_up_in_another_users_stats_session_or_collections()
    {
        var (f, a, b) = await Setup();
        using var _ = f;
        await PlayAsync(a.Http, 6);
        f.Clock.Advance(TimeSpan.FromDays(40));      // A:s kort är nu förfallna

        var sa = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=10"));
        var sb = J(await b.Http.GetAsync("/api/v1/session?mode=type&size=10"));
        Assert.Equal(6, sa.GetProperty("cards").EnumerateArray().Count(c => !c.GetProperty("isNew").GetBoolean()));
        Assert.Equal(0, sb.GetProperty("cards").EnumerateArray().Count(c => !c.GetProperty("isNew").GetBoolean()));   // B har inga förfallna kort
        Assert.Equal(0, sb.GetProperty("today").GetProperty("dueRemaining").GetInt32());

        var statsB = J(await b.Http.GetAsync("/api/v1/stats"));
        Assert.Equal(0, statsB.GetProperty("streak").GetInt32());
        Assert.All(statsB.GetProperty("perDay").EnumerateArray(), d => Assert.Equal(0, d.GetProperty("count").GetInt32()));
        Assert.Equal(0, statsB.GetProperty("tomorrow").GetProperty("due").GetInt32());
        Assert.Equal(0, statsB.GetProperty("learnedThisWeek").GetInt32());

        var colsB = J(await b.Http.GetAsync("/api/v1/collections"));
        Assert.Equal(0, colsB[0].GetProperty("seen").GetInt32());
        var colsA = J(await a.Http.GetAsync("/api/v1/collections"));
        Assert.Equal(6, colsA[0].GetProperty("seen").GetInt32());
    }

    [Fact]
    public async Task Both_users_can_review_the_same_cloze_and_get_separate_cards()
    {
        var (f, a, b) = await Setup();
        using var _ = f;
        // A svarar fel, B svarar rätt på exakt samma kort.
        var card = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = card.GetProperty("clozeId").GetInt64();
        var ra = J(await a.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = "fel", elapsedMs = 2000 }));
        var rb = J(await b.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = card.GetProperty("answer").GetString(), elapsedMs = 2000 }));

        Assert.Equal("again", ra.GetProperty("rating").GetString());
        Assert.Equal("easy", rb.GetProperty("rating").GetString());
        var cards = f.Query(db => db.Cards.IgnoreQueryFilters().Where(c => c.ClozeId == id).ToList());
        Assert.Equal(2, cards.Count);
        Assert.Equal(2, cards.Select(c => c.UserId).Distinct().Count());
        Assert.NotEqual(cards[0].Stability, cards[1].Stability);
    }

    [Fact]
    public async Task The_same_client_id_from_two_users_is_not_treated_as_a_duplicate()
    {
        var (f, a, b) = await Setup();
        using var _ = f;
        var id = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64();
        var body = new { clozeId = id, mode = "type", answer = "x", elapsedMs = 1000, clientId = "samma-id" };

        Assert.Equal(HttpStatusCode.OK, (await a.Http.PostAsJsonAsync("/api/v1/reviews", body)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await b.Http.PostAsJsonAsync("/api/v1/reviews", body)).StatusCode);

        Assert.Equal(2, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.ClientId == "samma-id")));
        // ...men om A skickar om sitt eget anrop dubbleras det inte.
        await a.Http.PostAsJsonAsync("/api/v1/reviews", body);
        Assert.Equal(2, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.ClientId == "samma-id")));
    }

    [Fact]
    public async Task Settings_are_per_user()
    {
        var (f, a, b) = await Setup();
        using var _ = f;
        (await a.Http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 3, maxReviewsPerDay = 10, targetRetention = 0.85, preferredVoice = "es-MX-DaliaNeural", timeZone = "Europe/Stockholm" })).EnsureSuccessStatusCode();

        var sa = J(await a.Http.GetAsync("/api/v1/settings"));
        var sb = J(await b.Http.GetAsync("/api/v1/settings"));
        Assert.Equal(3, sa.GetProperty("newPerDay").GetInt32());
        Assert.Equal(20, sb.GetProperty("newPerDay").GetInt32());
        Assert.Equal("es-ES-ElviraNeural", sb.GetProperty("preferredVoice").GetString());

        // A:s gräns på 3 nya gäller inte B.
        Assert.Equal(3, J(await a.Http.GetAsync("/api/v1/session?mode=type&size=10")).GetProperty("cards").GetArrayLength());
        Assert.Equal(10, J(await b.Http.GetAsync("/api/v1/session?mode=type&size=10")).GetProperty("cards").GetArrayLength());
    }

    [Fact]
    public async Task Mark_as_known_only_affects_the_caller()
    {
        var (f, a, b) = await Setup();
        using var _ = f;
        var id = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64();
        (await a.Http.PostAsync($"/api/v1/cards/{id}/known", null)).EnsureSuccessStatusCode();

        var forA = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=30")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64());
        var forB = J(await b.Http.GetAsync("/api/v1/session?mode=type&size=30")).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64());
        Assert.DoesNotContain(id, forA);   // A har "kan redan": kortet väntar i två månader
        Assert.Contains(id, forB);          // B ser det som vanligt
    }

    [Fact]
    public async Task Export_contains_only_the_callers_own_data()
    {
        var (f, a, b) = await Setup();
        using var _ = f;
        await PlayAsync(a.Http, 4);
        await PlayAsync(b.Http, 2);

        var ea = J(await a.Http.GetAsync("/api/v1/me/export"));
        var eb = J(await b.Http.GetAsync("/api/v1/me/export"));
        Assert.Equal(4, ea.GetProperty("cards").GetArrayLength());
        Assert.Equal(4, ea.GetProperty("reviews").GetArrayLength());
        Assert.Equal(2, eb.GetProperty("cards").GetArrayLength());
        Assert.Equal("a@example.se", ea.GetProperty("profile").GetProperty("email").GetString());
        Assert.DoesNotContain("passwordHash", ea.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("b@example.se", ea.GetRawText());
    }

    [Fact]
    public async Task The_query_filter_hides_user_data_when_there_is_no_current_user()
    {
        var (f, a, _) = await Setup();
        using var _f = f;
        await PlayAsync(a.Http, 3);

        // En DbContext utan inloggad användare (som importen) ser ingen användardata alls...
        Assert.Equal(0, f.Query(db => db.Cards.Count()));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.Count()));
        Assert.Equal(0, f.Query(db => db.Settings.Count()));
        // ...medan den finns när filtret medvetet kringgås.
        Assert.Equal(3, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task A_user_cannot_review_a_cloze_that_belongs_to_a_course_they_are_not_enrolled_in()
    {
        var (f, a, _) = await Setup();
        using var _f = f;
        f.Init(db =>
        {
            db.Courses.Add(new Course { Id = 2, Name = "Franska från engelska", TargetLanguage = "fr", SupportLanguage = "en" });
            db.Sentences.Add(new Sentence { Id = 9100, CourseId = 2, Text = "Je veux du pain.", Translation = "I want bread.", AuthorEs = "x", AuthorEn = "y" });
            db.Words.Add(new Word { Id = 9100, CourseId = 2, Lemma = "pain", Form = "pain", FrequencyRank = 5, PartOfSpeech = "NOUN" });
            db.Clozes.Add(new Cloze.Data.Cloze { Id = 9100, SentenceId = 9100, WordId = 9100, CharStart = 11, CharLength = 4, Answer = "pain", Collection = "top-1000", Rank = 1, Distractors = ["lait", "eau", "vin"] });
        });

        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 9100, mode = "type", answer = "pain", elapsedMs = 1000 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.PostAsync("/api/v1/cards/9100/known", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/v1/session?course=2")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/v1/stats?course=2")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/v1/collections?course=999")).StatusCode);
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.ClozeId == 9100)));
    }

    [Fact]
    public async Task Content_is_kept_apart_per_course_for_an_enrolled_user()
    {
        var (f, a, _) = await Setup();
        using var _f = f;
        f.Init(db =>
        {
            db.Courses.Add(new Course { Id = 2, Name = "Franska från engelska", TargetLanguage = "fr", SupportLanguage = "en" });
            db.UserCourses.Add(new UserCourse { UserId = a.Id, CourseId = 2, EnrolledAt = DateTime.UtcNow });
            db.Sentences.Add(new Sentence { Id = 9100, CourseId = 2, Text = "Je veux du pain.", Translation = "I want bread.", AuthorEs = "x", AuthorEn = "y" });
            db.Words.Add(new Word { Id = 9100, CourseId = 2, Lemma = "pain", Form = "pain", FrequencyRank = 5, PartOfSpeech = "NOUN" });
            db.Clozes.Add(new Cloze.Data.Cloze { Id = 9100, SentenceId = 9100, WordId = 9100, CharStart = 11, CharLength = 4, Answer = "pain", Collection = "top-1000", Rank = 1, Distractors = ["lait", "eau", "vin"] });
        });

        var defaultCourse = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=50")).GetProperty("cards");
        var french = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=50&course=2")).GetProperty("cards");
        Assert.Equal(20, defaultCourse.GetArrayLength());                 // standardkurs 1: spanska, gräns 20 nya
        Assert.DoesNotContain(defaultCourse.EnumerateArray(), c => c.GetProperty("clozeId").GetInt64() == 9100);
        Assert.Single(french.EnumerateArray());
        Assert.Equal(9100, french[0].GetProperty("clozeId").GetInt64());

        // En repetition i kurs 2 räknas inte i kurs 1:s statistik.
        (await a.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 9100, mode = "type", answer = "pain", elapsedMs = 1000 })).EnsureSuccessStatusCode();
        var s1 = J(await a.Http.GetAsync("/api/v1/stats?course=1"));
        var s2 = J(await a.Http.GetAsync("/api/v1/stats?course=2"));
        Assert.Equal(0, s1.GetProperty("today").GetProperty("reviewed").GetInt32());
        Assert.Equal(1, s2.GetProperty("today").GetProperty("reviewed").GetInt32());
        Assert.Equal(1, J(await a.Http.GetAsync("/api/v1/collections?course=2")).GetArrayLength());
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.CourseId == 2)));
    }
}

public class AccountTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    [Fact]
    public async Task Me_can_be_updated_and_validates_the_name()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var me = J(await u.Http.PutAsJsonAsync("/api/v1/me", new { displayName = "  Tobias  " }));
        Assert.Equal("Tobias", me.GetProperty("displayName").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PutAsJsonAsync("/api/v1/me", new { displayName = new string('x', 81) })).StatusCode);
    }

    [Fact]
    public async Task Delete_account_requires_the_password_and_removes_everything_for_that_user_only()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 10));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        foreach (var u in new[] { a, b })
        {
            var cards = J(await u.Http.GetAsync("/api/v1/session?mode=type&size=3")).GetProperty("cards");
            foreach (var c in cards.EnumerateArray())
                (await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = c.GetProperty("clozeId").GetInt64(), mode = "type", answer = "x", elapsedMs = 1000 })).EnsureSuccessStatusCode();
            await u.Http.GetAsync("/api/v1/settings");
        }

        // Fel lösenord: 403 (inte 401, som betyder ogiltig token) och inget raderas.
        var wrong = await DeleteMe(a.Http, "fel-losenord-123");
        Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
        Assert.Equal(1, f.Query(db => db.Users.Count(u => u.Id == a.Id)));

        Assert.Equal(HttpStatusCode.NoContent, (await DeleteMe(a.Http, ApiFactory.DefaultPassword)).StatusCode);

        // A:s allt är borta...
        Assert.Equal(0, f.Query(db => db.Users.Count(u => u.Id == a.Id)));
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == a.Id)));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == a.Id)));
        Assert.Equal(0, f.Query(db => db.Settings.IgnoreQueryFilters().Count(s => s.UserId == a.Id)));
        Assert.Equal(0, f.Query(db => db.UserCourses.Count(c => c.UserId == a.Id)));
        Assert.Equal(0, f.Query(db => db.RefreshTokens.Count(t => t.UserId == a.Id)));
        // ...B:s är orört, och det delade innehållet finns kvar.
        Assert.Equal(3, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == b.Id)));
        Assert.Equal(3, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == b.Id)));
        Assert.Equal(10, f.Query(db => db.Clozes.Count()));

        // Den gamla access-token slutar gälla direkt, och man kan inte logga in längre.
        Assert.Equal(HttpStatusCode.Unauthorized, (await a.Http.GetAsync("/api/v1/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { email = "a@example.se", password = ApiFactory.DefaultPassword })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await b.Http.GetAsync("/api/v1/me")).StatusCode);
    }

    private static Task<HttpResponseMessage> DeleteMe(HttpClient http, string password) =>
        http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password }) });

    [Fact]
    public async Task The_email_of_a_deleted_account_can_be_registered_again_with_a_clean_slate()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var first = await f.RegisterAsync("igen@example.se");
        (await DeleteMe(first.Http, ApiFactory.DefaultPassword)).EnsureSuccessStatusCode();

        var again = await f.RegisterAsync("igen@example.se");
        Assert.NotEqual(first.Id, again.Id);
        Assert.Equal(0, J(await again.Http.GetAsync("/api/v1/me/export")).GetProperty("cards").GetArrayLength());
    }
}
