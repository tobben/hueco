using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Veckogränserna (måndag–söndag i användarens tidszon) och sommartid/årsskifte, utan databas.</summary>
public class WeekWindowTests
{
    private static WeekWindow Week(string zone, DateTime nowUtc, int offset = 0) => WeekWindow.For(DayWindow.For(zone, nowUtc), offset);
    private static DateTime Utc(int y, int m, int d, int h = 0, int min = 0) => new(y, m, d, h, min, 0, DateTimeKind.Utc);

    [Fact]
    public void The_week_runs_monday_to_sunday_and_offsets_go_back_whole_weeks()
    {
        var now = Utc(2026, 11, 29, 20);                 // söndag kväll i Stockholm
        var w0 = Week("Europe/Stockholm", now);
        Assert.Equal((new DateOnly(2026, 11, 23), new DateOnly(2026, 11, 29)), (w0.Monday, w0.Sunday));
        Assert.Equal(DayOfWeek.Monday, w0.Monday.DayOfWeek);
        var w1 = Week("Europe/Stockholm", now, -1);
        var w2 = Week("Europe/Stockholm", now, -2);
        Assert.Equal(new DateOnly(2026, 11, 16), w1.Monday);
        Assert.Equal(new DateOnly(2026, 11, 9), w2.Monday);
        Assert.Equal(w1.EndUtc, w0.StartUtc);            // veckorna ligger kant i kant, utan glapp och överlapp
        Assert.Equal(w2.EndUtc, w1.StartUtc);
        Assert.Equal(w1.StartUtc, w0.PrevStartUtc);
    }

    [Fact]
    public void Monday_00_00_local_belongs_to_the_new_week_and_Sunday_23_59_to_the_old_one()
    {
        // Stockholm i november är UTC+1: måndag 23 nov 00:00 lokalt = söndag 22 nov 23:00 UTC.
        var w = Week("Europe/Stockholm", Utc(2026, 11, 25, 12));
        Assert.Equal(Utc(2026, 11, 22, 23), w.StartUtc);
        Assert.Equal(Utc(2026, 11, 29, 23), w.EndUtc);
        Assert.True(Utc(2026, 11, 22, 22, 59) < w.StartUtc);   // söndag 23:59 lokalt är förra veckan
    }

    [Fact]
    public void A_week_with_the_spring_clock_change_is_167_hours_and_the_autumn_one_169()
    {
        // Sommartiden börjar söndag 29 mars 2026 och slutar söndag 25 oktober 2026.
        var spring = Week("Europe/Stockholm", Utc(2026, 3, 26, 12));
        Assert.Equal(new DateOnly(2026, 3, 23), spring.Monday);
        Assert.Equal(TimeSpan.FromHours(167), spring.EndUtc - spring.StartUtc);
        Assert.Equal(Utc(2026, 3, 22, 23), spring.StartUtc);              // måndagen före bytet: UTC+1
        Assert.Equal(Utc(2026, 3, 29, 22), spring.EndUtc);                // måndagen efter: UTC+2

        var autumn = Week("Europe/Stockholm", Utc(2026, 10, 22, 12));
        Assert.Equal(new DateOnly(2026, 10, 19), autumn.Monday);
        Assert.Equal(TimeSpan.FromHours(169), autumn.EndUtc - autumn.StartUtc);

        // Veckan efter är en vanlig vecka igen och börjar exakt där den förra slutade.
        var after = Week("Europe/Stockholm", Utc(2026, 10, 29, 12));
        Assert.Equal(autumn.EndUtc, after.StartUtc);
        Assert.Equal(TimeSpan.FromHours(168), after.EndUtc - after.StartUtc);
    }

    [Fact]
    public void Offsets_cross_the_clock_change_and_the_new_year_without_gaps()
    {
        // Fredag 1 januari 2027: veckan började måndag 28 december 2026.
        var now = Utc(2027, 1, 1, 10);
        var w0 = Week("Europe/Stockholm", now);
        Assert.Equal(new DateOnly(2026, 12, 28), w0.Monday);
        Assert.Equal(new DateOnly(2027, 1, 3), w0.Sunday);
        var w1 = Week("Europe/Stockholm", now, -1);
        var w2 = Week("Europe/Stockholm", now, -2);
        Assert.Equal((new DateOnly(2026, 12, 21), new DateOnly(2026, 12, 14)), (w1.Monday, w2.Monday));
        Assert.Equal(w1.EndUtc, w0.StartUtc);
        // Förra veckan från den 1 april går över sommartidsbytet.
        var april = Week("Europe/Stockholm", Utc(2026, 4, 1, 10), -1);
        Assert.Equal(new DateOnly(2026, 3, 23), april.Monday);
        Assert.Equal(TimeSpan.FromHours(167), april.EndUtc - april.StartUtc);
    }

    [Fact]
    public void Zones_with_half_hour_offsets_and_the_far_side_of_the_date_line_get_their_own_week()
    {
        // Kolkata är UTC+5:30: måndag 00:00 lokalt = söndag 18:30 UTC.
        var kolkata = Week("Asia/Kolkata", Utc(2026, 11, 25, 12));
        Assert.Equal(Utc(2026, 11, 22, 18, 30), kolkata.StartUtc);
        // Söndag 29 nov 20:00 UTC är redan måndag 30 nov (09:00) i Auckland (UTC+13) men fortfarande söndag i Stockholm.
        var now = Utc(2026, 11, 29, 20);
        Assert.Equal(new DateOnly(2026, 11, 30), Week("Pacific/Auckland", now).Monday);
        Assert.Equal(new DateOnly(2026, 11, 23), Week("Europe/Stockholm", now).Monday);
        // Okänd zon faller tillbaka på UTC, som resten av appen.
        Assert.Equal(new DateOnly(2026, 11, 23), Week("Mars/Olympus", now).Monday);
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(-1, true)]
    [InlineData(-2, true)]
    [InlineData(1, false)]
    [InlineData(-3, false)]
    public void Only_the_current_and_the_two_previous_weeks_are_valid(int offset, bool valid) => Assert.Equal(valid, WeekWindow.IsValidOffset(offset));
}

/// <summary>Förslaget: deterministiskt, ett i taget, regelmässighet först.</summary>
public class WeekSuggestionTests
{
    private static readonly DateOnly Monday = new(2026, 11, 23);
    private static WeakPointDto Grammar(int acc) => new("preteritum", "gram-preteritum", "Pretérito indefinido", 20, 20 * acc / 100, acc);
    private static WeekErrorDto Error(int share) => new("accent", "Saknad accent", 12, share, 40);

    [Fact]
    public void A_goal_that_can_still_be_reached_says_how_many_days_are_left_to_play()
    {
        var s = WeekReportService.Suggest(Monday.AddDays(2), playedToday: false, playedDays: 1, goal: 4, null, null);   // onsdag, 1 av 4: 5 dagar kvar
        Assert.Equal(("finish-week", 3), (s.Kind, s.Days));
        Assert.Equal("Öva 3 dagar till i veckan så når du veckomålet.", s.Text);
        var one = WeekReportService.Suggest(Monday.AddDays(5), playedToday: false, playedDays: 3, goal: 4, null, null);  // lördag, 3 av 4
        Assert.Equal("Öva 1 dag till i veckan så når du veckomålet.", one.Text);
    }

    [Fact]
    public void Playing_today_does_not_count_twice_and_a_goal_out_of_reach_gets_a_small_step()
    {
        // Söndag, 2 av 4, idag spelad: ingen dag kvar att spela, målet nås inte.
        var s = WeekReportService.Suggest(Monday.AddDays(6), playedToday: true, playedDays: 2, goal: 4, Grammar(40), Error(50));
        Assert.Equal(("days", 3), (s.Kind, s.Days));   // konsistensen går före grammatik och fel
        Assert.Equal("Nästa vecka: öva 3 dagar. Ett litet steg framåt räcker.", s.Text);
        // Söndag kväll, inte spelad idag och 3 av 4: en dag kvar och den räcker.
        Assert.Equal("finish-week", WeekReportService.Suggest(Monday.AddDays(6), false, 3, 4, null, null).Kind);
        // Ingenting alls och ingen tid kvar: börja med en dag, aldrig mer än målet.
        Assert.Equal(("days", 1), (WeekReportService.Suggest(Monday.AddDays(6), true, 0, 4, null, null).Kind, WeekReportService.Suggest(Monday.AddDays(6), true, 0, 4, null, null).Days));
        Assert.Equal(1, WeekReportService.Suggest(Monday.AddDays(6), true, 0, 1, null, null).Days);
    }

    [Fact]
    public void A_reached_goal_leads_to_the_weakest_grammar_then_the_most_common_error_then_one_more_day_then_keep()
    {
        var day = Monday.AddDays(6);
        var g = WeekReportService.Suggest(day, true, 4, 4, Grammar(60), Error(60));
        Assert.Equal(("grammar", "gram-preteritum", null), (g.Kind, g.Collection, g.ErrorKind));
        Assert.Contains("Pretérito indefinido", g.Text);
        Assert.Contains("60 %", g.Text);

        var strongGrammar = WeekReportService.Suggest(day, true, 4, 4, Grammar(WeekReportService.WeakGrammarBelowPct), Error(30));
        Assert.Equal(("errors", "accent"), (strongGrammar.Kind, strongGrammar.ErrorKind));   // exakt gränsen: 75 % är inte svagt, 30 % är vanligt
        Assert.Contains("saknad accent", strongGrammar.Text);

        var more = WeekReportService.Suggest(day, true, 4, 4, Grammar(90), Error(29));
        Assert.Equal(("days", 5), (more.Kind, more.Days));
        Assert.Equal("Nästa vecka: prova 5 dagar. Du nådde målet på 4 dagar den här veckan.", more.Text);

        var keep = WeekReportService.Suggest(day, true, 7, 7, null, null);
        Assert.Equal(("keep", 7), (keep.Kind, keep.Days));
    }

    private sealed record SharedGrammar(string Name, string Collection, int AccuracyPct);
    private sealed record SharedError(string Kind, string Name, int SharePct);
    private sealed record SharedCase(string Name, int DayIndex, bool PlayedToday, int PlayedDays, int Goal, SharedGrammar? Grammar, SharedError? Error, string Kind, int? Days, string? Collection, string? ErrorKind, string Text);

    /// <summary>De delade fallen (tests/shared/week-suggestions.json) körs också mot mockens förslag (web/src/mock-week.test.ts).</summary>
    [Fact]
    public void The_shared_cases_give_the_same_suggestion_as_the_mock()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "tests", "shared", "week-suggestions.json"))) dir = dir.Parent;
        var cases = JsonSerializer.Deserialize<List<SharedCase>>(File.ReadAllText(Path.Combine(dir!.FullName, "tests", "shared", "week-suggestions.json")), new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
        Assert.True(cases.Count >= 10);
        foreach (var c in cases)
        {
            var grammar = c.Grammar is null ? null : new WeakPointDto("x", c.Grammar.Collection, c.Grammar.Name, 20, 10, c.Grammar.AccuracyPct);
            var error = c.Error is null ? null : new WeekErrorDto(c.Error.Kind, c.Error.Name, 5, c.Error.SharePct, 20);
            var s = WeekReportService.Suggest(Monday.AddDays(c.DayIndex), c.PlayedToday, c.PlayedDays, c.Goal, grammar, error);
            Assert.True((c.Kind, c.Days, c.Collection, c.ErrorKind, c.Text) == (s.Kind, s.Days, s.Collection, s.ErrorKind, s.Text), c.Name);
        }
    }

    [Fact]
    public void The_same_data_always_gives_the_same_suggestion()
    {
        var a = WeekReportService.Suggest(Monday.AddDays(3), true, 2, 4, Grammar(50), Error(40));
        var b = WeekReportService.Suggest(Monday.AddDays(3), true, 2, 4, Grammar(50), Error(40));
        Assert.Equal(a, b);
    }
}

/// <summary>GET /stats/week mot API:t. Klockan står på söndag 29 november 2026 20:00 UTC (21:00 i Stockholm); veckan är 23–29 november.</summary>
public class WeekReportTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static JsonElement Week(HttpClient h, int offset = 0) => J(Blocking.Run(() => h.GetAsync($"/api/v1/stats/week?offset={offset}")));

    private static readonly DateTime Noon = new(2026, 11, 29, 12, 0, 0, DateTimeKind.Utc);

    private sealed record Row(int DaysAgo, string Verdict = "correct", int Hour = 12, int Minute = 0, long ClozeId = 1, string? ErrorKind = null);

    /// <summary>Lägger loggrader direkt. DaysAgo 0 är söndag 29 november, 6 är måndag 23 november, 7 är söndagen före.</summary>
    private static void Log(ApiFactory f, Guid userId, IEnumerable<Row> rows) =>
        f.Query(db =>
        {
            foreach (var r in rows)
            {
                var ok = r.Verdict is "correct" or "alternative" or "accent";
                db.ReviewLogs.Add(new ReviewLog
                {
                    UserId = userId, CourseId = Course.SpanishFromEnglishId, ClozeId = r.ClozeId, Mode = "type", Rating = ok ? 3 : 1, Verdict = r.Verdict,
                    ErrorKind = r.ErrorKind, Answer = r.ErrorKind is null ? null : "fel", ReviewedAt = Noon.Date.AddDays(-r.DaysAgo).AddHours(r.Hour).AddMinutes(r.Minute), Points = ok ? 4 : 0,
                });
            }
            db.SaveChanges();
            return 0;
        });

    private static IEnumerable<Row> Many(int daysAgo, int n, string verdict = "correct") => Enumerable.Range(0, n).Select(i => new Row(daysAgo, verdict, 8, i));

    private static async Task<(ApiFactory F, TestUser U)> Setup(Action<ClozeDb>? extra = null)
    {
        var f = new ApiFactory();
        f.Init(db => { Seed.Clozes(db, 12); extra?.Invoke(db); });
        return (f, await f.RegisterAsync());
    }

    private static async Task SetSettings(HttpClient h, object body) => (await h.PutAsJsonAsync("/api/v1/settings", body)).EnsureSuccessStatusCode();

    [Fact]
    public async Task Offsets_are_validated_and_default_to_the_current_week()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var plain = J(await u.Http.GetAsync("/api/v1/stats/week"));
        Assert.Equal(("2026-11-23", "2026-11-29", 0, true), (plain.GetProperty("weekStart").GetString(), plain.GetProperty("weekEnd").GetString(), plain.GetProperty("offset").GetInt32(), plain.GetProperty("inProgress").GetBoolean()));
        var last = Week(u.Http, -1);
        Assert.Equal(("2026-11-16", "2026-11-22", false), (last.GetProperty("weekStart").GetString(), last.GetProperty("weekEnd").GetString(), last.GetProperty("inProgress").GetBoolean()));
        Assert.Equal("2026-11-09", Week(u.Http, -2).GetProperty("weekStart").GetString());
        foreach (var bad in new[] { "1", "-3", "-100", "abc" })
            Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.GetAsync($"/api/v1/stats/week?offset={bad}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await u.Http.GetAsync("/api/v1/stats/week?course=999")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/v1/stats/week")).StatusCode);
    }

    [Fact]
    public async Task A_week_without_answers_is_an_empty_state_with_seven_days_and_still_a_suggestion()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var w = Week(u.Http);
        Assert.False(w.GetProperty("hasData").GetBoolean());
        Assert.Equal((0, 0, 0, 4), (w.GetProperty("answers").GetInt32(), w.GetProperty("prevAnswers").GetInt32(), w.GetProperty("playedDays").GetInt32(), w.GetProperty("goalDays").GetInt32()));
        Assert.Equal(JsonValueKind.Null, w.GetProperty("accuracyPct").ValueKind);
        Assert.Equal(JsonValueKind.Null, w.GetProperty("prevAccuracyPct").ValueKind);
        Assert.Equal(0, w.GetProperty("newWords").GetInt32());
        Assert.Empty(w.GetProperty("newWordSamples").EnumerateArray());
        Assert.Empty(w.GetProperty("achievements").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, w.GetProperty("weakGrammar").ValueKind);
        Assert.Equal(JsonValueKind.Null, w.GetProperty("weakError").ValueKind);
        var days = w.GetProperty("days").EnumerateArray().ToList();
        Assert.Equal(7, days.Count);
        Assert.Equal("2026-11-23", days[0].GetProperty("date").GetString());
        Assert.Equal("2026-11-29", days[6].GetProperty("date").GetString());
        Assert.All(days, d => Assert.False(d.GetProperty("played").GetBoolean()));
        Assert.Equal("days", w.GetProperty("suggestion").GetProperty("kind").GetString());   // söndag kväll, 0 av 4, ingen tid kvar: börja med en dag
        Assert.Equal(1, w.GetProperty("suggestion").GetProperty("days").GetInt32());
        // Förra veckan är lika tom och har inget förslag (det gäller bara pågående vecka).
        var old = Week(u.Http, -1);
        Assert.False(old.GetProperty("hasData").GetBoolean());
        Assert.Equal(JsonValueKind.Null, old.GetProperty("suggestion").ValueKind);
    }

    [Fact]
    public async Task Answers_days_and_accuracy_are_compared_with_the_week_before()
    {
        var (f, u) = await Setup();
        using var _ = f;
        // Den här veckan: tisdag (5 dagar sedan) 6 rätt + 2 fel, torsdag (3) 2 rätt: två dagar, 10 svar, 8 rätt = 80 %.
        // Förra veckan: måndag (13) 3 rätt + 3 fel + 1 stavfel + 1 visat = 8 svar, 3 rätt = 38 % (37,5 avrundas uppåt).
        Log(f, u.Id, Many(5, 6).Concat(Many(5, 2, "wrong")).Concat(Many(3, 2)).Concat(Many(13, 3)).Concat(Many(13, 3, "wrong")).Concat(Many(13, 1, "almost")).Concat(Many(13, 1, "shown")));
        var w = Week(u.Http);
        Assert.True(w.GetProperty("hasData").GetBoolean());
        Assert.Equal((10, 8, 2, 4), (w.GetProperty("answers").GetInt32(), w.GetProperty("prevAnswers").GetInt32(), w.GetProperty("playedDays").GetInt32(), w.GetProperty("goalDays").GetInt32()));
        Assert.Equal((80, 38), (w.GetProperty("accuracyPct").GetInt32(), w.GetProperty("prevAccuracyPct").GetInt32()));
        var days = w.GetProperty("days").EnumerateArray().Select(d => d.GetProperty("played").GetBoolean()).ToArray();
        Assert.Equal([false, true, false, true, false, false, false], days);    // tisdag och torsdag
        Assert.All(w.GetProperty("days").EnumerateArray(), d => Assert.False(d.GetProperty("future").GetBoolean()));   // söndag kväll: ingen dag kvar att komma

        // Förra veckan som egen rapport: samma åtta svar, och veckan före den är tom.
        var last = Week(u.Http, -1);
        Assert.Equal((8, 0, 1), (last.GetProperty("answers").GetInt32(), last.GetProperty("prevAnswers").GetInt32(), last.GetProperty("playedDays").GetInt32()));
        Assert.Equal(38, last.GetProperty("accuracyPct").GetInt32());
        Assert.Equal(JsonValueKind.Null, last.GetProperty("prevAccuracyPct").ValueKind);
    }

    [Fact]
    public async Task Accuracy_needs_five_answers_and_an_accent_or_alternative_counts_as_right_but_a_typo_does_not()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Many(2, 4));                          // fyra rätta: för få för en träffsäkerhet
        Assert.Equal(JsonValueKind.Null, Week(u.Http).GetProperty("accuracyPct").ValueKind);
        Log(f, u.Id, [new Row(2, "accent", 9), new Row(2, "alternative", 9, 1), new Row(2, "almost", 9, 2), new Row(2, "wrong", 9, 3)]);
        var w = Week(u.Http);
        Assert.Equal(8, w.GetProperty("answers").GetInt32());
        Assert.Equal(75, w.GetProperty("accuracyPct").GetInt32());   // 6 av 8: fyra rätt, accent och alternativ; stavfel och fel räknas inte
    }

    [Fact]
    public async Task A_late_Sunday_answer_belongs_to_the_old_week_and_one_after_local_midnight_to_the_new_week()
    {
        var (f, u) = await Setup();
        using var _ = f;
        // Söndag 22 nov 22:59 UTC = 23:59 i Stockholm (förra veckan). 23:00 UTC = måndag 23 nov 00:00 (den här veckan).
        Log(f, u.Id, [new Row(7, Hour: 22, Minute: 59), new Row(7, Hour: 23, Minute: 0)]);
        Assert.Equal(1, Week(u.Http, -1).GetProperty("answers").GetInt32());
        var now = Week(u.Http);
        Assert.Equal((1, 1), (now.GetProperty("answers").GetInt32(), now.GetProperty("playedDays").GetInt32()));
        Assert.True(now.GetProperty("days")[0].GetProperty("played").GetBoolean());                 // måndagen, inte söndagen före
        Assert.Equal(1, now.GetProperty("prevAnswers").GetInt32());
    }

    [Fact]
    public async Task The_users_own_time_zone_decides_which_week_an_answer_belongs_to()
    {
        var (f, u) = await Setup();
        using var _ = f;
        // Söndag 22 nov 23:30 UTC: måndag 00:30 i Stockholm men måndag 12:30 i Auckland.
        Log(f, u.Id, [new Row(7, Hour: 23, Minute: 30)]);
        Assert.Equal(1, Week(u.Http).GetProperty("answers").GetInt32());                            // Stockholm: veckan 23–29 nov
        await SetSettings(u.Http, new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Pacific/Auckland" });
        var nz = Week(u.Http);                                                                       // klockan är måndag 30 nov 09:00 i Auckland
        Assert.Equal("2026-11-30", nz.GetProperty("weekStart").GetString());
        Assert.Equal(0, nz.GetProperty("answers").GetInt32());
        var nzLast = Week(u.Http, -1);
        Assert.Equal(("2026-11-23", 1), (nzLast.GetProperty("weekStart").GetString(), nzLast.GetProperty("answers").GetInt32()));
    }

    [Fact]
    public async Task The_weekly_goal_and_days_saved_by_a_shield_show_in_the_week()
    {
        var (f, u) = await Setup();
        using var _ = f;
        await SetSettings(u.Http, new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm", weeklyDays = 6 });
        // Sju spelade dagar i rad (20–26 nov) ger ett skydd; 27 nov (fredag) missas och räddas; 28 nov och 29 nov spelas.
        Log(f, u.Id, new[] { 9, 8, 7, 6, 5, 4, 3, 1, 0 }.Select(d => new Row(d)));
        var w = Week(u.Http);
        Assert.Equal(6, w.GetProperty("goalDays").GetInt32());
        var days = w.GetProperty("days").EnumerateArray().ToList();
        Assert.Equal([true, true, true, true, false, true, true], days.Select(d => d.GetProperty("played").GetBoolean()));
        Assert.True(days[4].GetProperty("saved").GetBoolean());                  // fredagen (2 dagar sedan) räddades
        Assert.False(days[3].GetProperty("saved").GetBoolean());
        Assert.Equal(6, w.GetProperty("playedDays").GetInt32());                  // räddad dag räknas inte som spelad
        Assert.Equal(9, w.GetProperty("streakEnd").GetInt32());                   // ... men streaken lever: sju + två spelade dagar, fredagen räddad
    }

    [Fact]
    public async Task The_longest_streak_is_reported_and_marked_as_a_record_only_when_it_was_reached_this_week()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Enumerable.Range(0, 5).Select(d => new Row(d)));             // 25–29 nov: fem dagar i rad, rekord
        var w = Week(u.Http);
        Assert.Equal((5, 5, true), (w.GetProperty("streakEnd").GetInt32(), w.GetProperty("bestStreak").GetInt32(), w.GetProperty("newRecord").GetBoolean()));

        // Förra veckan hade inte rekordet än: streaken 25–29 nov hör till den här veckan.
        var last = Week(u.Http, -1);
        Assert.Equal((0, 5, false), (last.GetProperty("streakEnd").GetInt32(), last.GetProperty("bestStreak").GetInt32(), last.GetProperty("newRecord").GetBoolean()));

        // En tvådagarsstreak är inget rekord att nämna.
        var (f2, u2) = await Setup();
        using var _2 = f2;
        Log(f2, u2.Id, Days(0, 1));
        var small = Week(u2.Http);
        Assert.Equal((2, 2, false), (small.GetProperty("streakEnd").GetInt32(), small.GetProperty("bestStreak").GetInt32(), small.GetProperty("newRecord").GetBoolean()));
    }

    private static IEnumerable<Row> Days(params int[] daysAgo) => daysAgo.Select(d => new Row(d));

    [Fact]
    public async Task Lemmas_that_became_learned_this_week_are_the_new_words_and_the_report_for_last_week_keeps_them()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            // ord 1–3: inlärda i veckan (senaste svar tisdag); ord 4: inlärt före veckan; ord 5: rört i veckan men inte inlärt än.
            foreach (var (id, last, stab) in new (long, DateTime, double)[] { (3, now.AddDays(-4), 90), (1, now.AddDays(-5), 90), (2, now.AddDays(-4), 70), (4, now.AddDays(-20), 90), (5, now.AddDays(-2), 10) })
                db.Cards.Add(new Card { UserId = u.Id, ClozeId = id, State = CardState.Review, Stability = stab, Difficulty = 4, Due = now.AddDays(30), LastReview = last, Reps = 5 });
        });
        var w = Week(u.Http);
        Assert.Equal(3, w.GetProperty("newWords").GetInt32());
        Assert.Equal(["lemma1", "lemma2", "lemma3"], w.GetProperty("newWordSamples").EnumerateArray().Select(x => x.GetString()).ToArray());   // alfabetiskt

        f.Clock.Advance(TimeSpan.FromDays(7));                                                          // nästa söndag
        Assert.Equal(0, Week(u.Http).GetProperty("newWords").GetInt32());
        var last = Week(u.Http, -1);
        Assert.Equal(3, last.GetProperty("newWords").GetInt32());
        Assert.Equal(0, Week(u.Http, -2).GetProperty("newWords").GetInt32());
    }

    [Fact]
    public async Task Word_thresholds_are_awarded_in_the_week_the_count_passes_them_and_dated_ones_by_their_date()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (long id = 1; id <= 12; id++)   // tio inlärda före veckan och två i veckan: tröskeln 10 passerades före veckan
                db.Cards.Add(new Card { UserId = u.Id, ClozeId = id, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = id <= 10 ? now.AddDays(-20) : now.AddDays(-3), Reps = 5 });
        });
        Log(f, u.Id, [new Row(3, ClozeId: 11)]);        // första rätta svaret den här veckan (torsdag)
        var w = Week(u.Http);
        var ids = w.GetProperty("achievements").EnumerateArray().Select(a => a.GetProperty("id").GetString()).ToList();
        Assert.Contains("first-correct", ids);                          // daterad: torsdag 26 nov
        Assert.DoesNotContain("words-10", ids);                          // tio ord fanns redan före veckan
        Assert.Equal("2026-11-26", w.GetProperty("achievements").EnumerateArray().Single(a => a.GetProperty("id").GetString() == "first-correct").GetProperty("earnedOn").GetString());
        Assert.Equal(2, w.GetProperty("newWords").GetInt32());
        Assert.Empty(Week(u.Http, -1).GetProperty("achievements").EnumerateArray());
    }

    [Fact]
    public async Task The_tenth_learned_word_this_week_earns_the_word_threshold_without_a_date()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            for (long id = 1; id <= 10; id++)
                db.Cards.Add(new Card { UserId = u.Id, ClozeId = id, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = id <= 8 ? now.AddDays(-20) : now.AddDays(-2), Reps = 5 });
        });
        var a = Week(u.Http).GetProperty("achievements").EnumerateArray().Single(x => x.GetProperty("id").GetString() == "words-10");
        Assert.Equal(JsonValueKind.Null, a.GetProperty("earnedOn").ValueKind);
        Assert.Equal("Ordsamlare", a.GetProperty("name").GetString());
        f.Clock.Advance(TimeSpan.FromDays(7));
        Assert.DoesNotContain(Week(u.Http).GetProperty("achievements").EnumerateArray(), x => x.GetProperty("id").GetString() == "words-10");
        Assert.Contains(Week(u.Http, -1).GetProperty("achievements").EnumerateArray(), x => x.GetProperty("id").GetString() == "words-10");
    }

    [Fact]
    public async Task Coverage_change_is_the_share_of_running_text_the_new_words_add()
    {
        var counts = new long[] { 1000, 500, 250, 125, 60, 30, 15, 10, 5, 5 };   // summa 2 000
        var (f, u) = await Setup(db =>
        {
            foreach (var w in db.Words.Local.Where(w => w.Id <= 10)) { w.FrequencyRank = w.Id; w.FrequencyCount = counts[w.Id - 1]; }
            for (var i = 1; i <= 10; i++) db.LemmaFrequencies.Add(new LemmaFrequency { Lemma = $"lemma{i}", Rank = i, Count = counts[i - 1] });
        });
        using var _ = f;
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 1, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-30), Reps = 5 });   // gammalt
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 2, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-3), Reps = 5 });    // nytt: 500 av 2 000
        });
        var w = Week(u.Http);
        Assert.Equal(25.0, w.GetProperty("coverageChangePp").GetDouble());            // lemma2 = 25 % av texten
        Assert.Equal(75.0, w.GetProperty("coveragePct").GetDouble());                 // lemma1 + lemma2 = 1 500 av 2 000 (som /stats)
        var stats = J(await u.Http.GetAsync("/api/v1/stats?progress=true"));
        Assert.Equal(w.GetProperty("coveragePct").GetDouble(), stats.GetProperty("coverage").GetProperty("pct").GetDouble());
        var last = Week(u.Http, -1);
        Assert.Equal(0.0, last.GetProperty("coverageChangePp").GetDouble());
        Assert.Equal(JsonValueKind.Null, last.GetProperty("coveragePct").ValueKind);   // ingen täckningshistorik: bara nuläget visas
    }

    [Fact]
    public async Task Without_frequency_data_the_coverage_fields_are_null()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var w = Week(u.Http);
        Assert.Equal(JsonValueKind.Null, w.GetProperty("coverageChangePp").ValueKind);
        Assert.Equal(JsonValueKind.Null, w.GetProperty("coveragePct").ValueKind);
    }

    [Fact]
    public async Task Weakest_points_are_a_snapshot_for_the_current_week_only_and_need_enough_data()
    {
        var (f, u) = await Setup(db =>
        {
            db.Clozes.Local.Single(c => c.Id == 12).GrammarTag = "preteritum";
            db.Clozes.Local.Single(c => c.Id == 12).Collection = "gram-preteritum";
        });
        using var _ = f;
        Log(f, u.Id, Many(3, 3, "wrong").Select(r => r with { ClozeId = 12, ErrorKind = "accent" }));
        var few = Week(u.Http);
        Assert.Equal(JsonValueKind.Null, few.GetProperty("weakGrammar").ValueKind);   // för få svar i spåret (minst tio)
        Assert.Equal(JsonValueKind.Null, few.GetProperty("weakError").ValueKind);     // för få fel (minst tio)

        Log(f, u.Id, Many(2, 4, "correct").Select(r => r with { ClozeId = 12 }).Concat(Many(2, 6, "wrong").Select(r => r with { ClozeId = 12, ErrorKind = "accent" })));
        Log(f, u.Id, Many(4, 2, "wrong").Select(r => r with { ClozeId = 12, ErrorKind = "typo" }));
        var w = Week(u.Http);
        var g = w.GetProperty("weakGrammar");
        Assert.Equal(("preteritum", "gram-preteritum", 15, 4, 27), (g.GetProperty("tag").GetString(), g.GetProperty("collection").GetString(), g.GetProperty("answers").GetInt32(), g.GetProperty("correct").GetInt32(), g.GetProperty("accuracyPct").GetInt32()));
        var e = w.GetProperty("weakError");
        Assert.Equal(("accent", 9, 11), (e.GetProperty("kind").GetString(), e.GetProperty("count").GetInt32(), e.GetProperty("total").GetInt32()));
        Assert.Equal(82, e.GetProperty("sharePct").GetInt32());
        // Samma siffror som egna endpoints (en rad ur varje).
        var grammar = J(await u.Http.GetAsync("/api/v1/stats/grammar"))[0];
        Assert.Equal(grammar.GetProperty("accuracyPct").GetInt32(), g.GetProperty("accuracyPct").GetInt32());
        var errors = J(await u.Http.GetAsync("/api/v1/stats/errors"));
        Assert.Equal(errors.GetProperty("kinds")[0].GetProperty("count").GetInt32(), e.GetProperty("count").GetInt32());

        var old = Week(u.Http, -1);
        Assert.Equal(JsonValueKind.Null, old.GetProperty("weakGrammar").ValueKind);
        Assert.Equal(JsonValueKind.Null, old.GetProperty("weakError").ValueKind);
    }

    [Fact]
    public async Task The_suggestion_follows_the_goal_in_the_current_week()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(0, 1, 2, 3));                 // fyra dagar i rad: veckomålet 4 är nått
        var w = Week(u.Http);
        Assert.Equal(4, w.GetProperty("playedDays").GetInt32());
        var s = w.GetProperty("suggestion");
        Assert.Equal(("days", 5), (s.GetProperty("kind").GetString(), s.GetProperty("days").GetInt32()));
        Assert.Equal("Nästa vecka: prova 5 dagar. Du nådde målet på 4 dagar den här veckan.", s.GetProperty("text").GetString());
        Assert.Equal(JsonValueKind.Null, s.GetProperty("collection").ValueKind);
    }

    [Fact]
    public async Task One_users_week_never_contains_another_users_data()
    {
        var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 12));
        using var _ = f;
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        var now = f.Clock.Now.UtcDateTime;
        Log(f, a.Id, Days(0, 1, 2, 3, 7, 8).Concat(Many(2, 12, "wrong").Select(r => r with { ErrorKind = "accent" })));
        f.Init(db => db.Cards.Add(new Card { UserId = a.Id, ClozeId = 3, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-3), Reps = 5 }));

        var wa = Week(a.Http);
        Assert.True(wa.GetProperty("hasData").GetBoolean());
        Assert.Equal(1, wa.GetProperty("newWords").GetInt32());
        Assert.NotEqual(JsonValueKind.Null, wa.GetProperty("weakError").ValueKind);

        var wb = Week(b.Http);
        Assert.False(wb.GetProperty("hasData").GetBoolean());
        Assert.Equal((0, 0, 0, 0, 0), (wb.GetProperty("answers").GetInt32(), wb.GetProperty("prevAnswers").GetInt32(), wb.GetProperty("playedDays").GetInt32(), wb.GetProperty("newWords").GetInt32(), wb.GetProperty("bestStreak").GetInt32()));
        Assert.Empty(wb.GetProperty("achievements").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, wb.GetProperty("weakError").ValueKind);
        Assert.All(wb.GetProperty("days").EnumerateArray(), d => Assert.False(d.GetProperty("played").GetBoolean()));
        Assert.Equal(0, Week(b.Http, -1).GetProperty("answers").GetInt32());
    }
}

/// <summary>Veckorapportens mängder och Statistiks antal kommer ur samma rekonstruktion.</summary>
public class LearnedSetsTests
{
    [Fact]
    public void The_sets_per_week_have_the_same_sizes_as_the_counts_per_week()
    {
        var t0 = new DateTime(2026, 11, 1, 12, 0, 0, DateTimeKind.Utc);
        int Bucket(DateTime d) => Math.Clamp((int)((d - t0).TotalDays / 7), 0, 3);
        var touched = new[]
        {
            new LearnedCard(1, "a", CardState.Review, 90, t0.AddDays(2)),    // inlärt vecka 0
            new LearnedCard(2, "b", CardState.Review, 90, t0.AddDays(9)),    // vecka 1
            new LearnedCard(3, "b", CardState.Review, 10, t0.AddDays(10)),   // samma lemma, ej inlärt: lemmat räknas ändå en gång
            new LearnedCard(4, "c", CardState.Review, 90, t0.AddDays(23)),   // sista veckan (nu)
            new LearnedCard(5, "d", CardState.Learning, 3, t0.AddDays(5)),   // aldrig inlärt
        };
        var baseline = new HashSet<string> { "z" };
        var counts = LearnedHistory.CountPerWeek(4, Bucket, baseline, touched, [], new FsrsScheduler());
        var sets = LearnedHistory.LemmasPerWeek(4, Bucket, baseline, touched, [], new FsrsScheduler());
        Assert.Equal(counts, sets.Select(s => s.Count).ToArray());
        Assert.Equal([2, 3, 3, 4], counts);
        Assert.Equal(["a", "z"], sets[0].Order().ToArray());
        Assert.Equal(["a", "b", "c", "z"], sets[3].Order().ToArray());
    }
}
