using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>E6: streakskydd, nivåer, prestationer och veckomål mot API:t. Klockan står på söndag 29 november 2026 20:00 UTC (21:00 i Stockholm).</summary>
public class GameApiTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }
    private static JsonElement Stats(HttpClient h) => J(h.GetAsync("/api/v1/stats").GetAwaiter().GetResult());
    private static JsonElement Ach(HttpClient h) => J(h.GetAsync("/api/v1/me/achievements").GetAwaiter().GetResult());

    private static readonly DateTime Noon = new(2026, 11, 29, 12, 0, 0, DateTimeKind.Utc);

    private sealed record Row(int DaysAgo, int Points = 4, string Mode = "type", int Hour = 12, int Minute = 0);

    /// <summary>Lägger loggrader direkt (ett svar per rad). Poäng 0 = fel svar.</summary>
    private static void Log(ApiFactory f, Guid userId, IEnumerable<Row> rows) =>
        f.Query(db =>
        {
            foreach (var r in rows)
                db.ReviewLogs.Add(new ReviewLog
                {
                    UserId = userId, CourseId = Course.SpanishFromEnglishId, ClozeId = 1, Mode = r.Mode, Rating = r.Points > 0 ? 3 : 1,
                    Verdict = r.Points > 0 ? "correct" : "wrong", ReviewedAt = Noon.Date.AddDays(-r.DaysAgo).AddHours(r.Hour).AddMinutes(r.Minute), Points = r.Points,
                });
            db.SaveChanges();
            return 0;
        });

    private static IEnumerable<Row> Days(params int[] daysAgo) => daysAgo.Select(d => new Row(d));
    private static IEnumerable<int> Span(int from, int to) => Enumerable.Range(to, from - to + 1);

    private static async Task<(ApiFactory F, TestUser U)> Setup(int clozes = 3)
    {
        var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, clozes));
        return (f, await f.RegisterAsync());
    }

    private static async Task SetSettings(HttpClient h, object body) => (await h.PutAsJsonAsync("/api/v1/settings", body)).EnsureSuccessStatusCode();

    private static JsonElement Item(JsonElement ach, string id) => ach.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("id").GetString() == id);

    // ---------------------------------------------------------------- streak och streakskydd

    [Fact]
    public async Task A_missed_day_is_saved_by_a_shield_earned_on_day_seven_and_reported_in_stats()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(Span(8, 2).Append(0).ToArray()));        // sju dagar, i går missad, idag spelad
        var s = Stats(u.Http);
        Assert.Equal(8, s.GetProperty("streak").GetInt32());
        var sh = s.GetProperty("shields");
        Assert.Equal(0, sh.GetProperty("count").GetInt32());
        Assert.Equal(2, sh.GetProperty("max").GetInt32());
        Assert.Equal(["2026-11-28"], sh.GetProperty("savedDays").EnumerateArray().Select(d => d.GetString()).ToArray());
        Assert.Equal(6, sh.GetProperty("daysToNext").GetInt32());   // 8 spelade dagar: sex till nästa
    }

    [Fact]
    public async Task Without_a_shield_the_same_missed_day_breaks_the_streak()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(Span(7, 2).Append(0).ToArray()));        // sex dagar, i går missad, idag spelad
        var s = Stats(u.Http);
        Assert.Equal(1, s.GetProperty("streak").GetInt32());
        Assert.Equal(0, s.GetProperty("shields").GetProperty("savedDays").GetArrayLength());
    }

    [Fact]
    public async Task Seven_days_earn_one_shield_and_fourteen_two_and_never_more()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(Span(6, 0).ToArray()));
        Assert.Equal(1, Stats(u.Http).GetProperty("shields").GetProperty("count").GetInt32());
        Log(f, u.Id, Days(Span(30, 7).ToArray()));                  // totalt 31 dagar i rad
        var s = Stats(u.Http);
        Assert.Equal(31, s.GetProperty("streak").GetInt32());
        Assert.Equal(2, s.GetProperty("shields").GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task Today_played_but_not_over_and_today_unplayed_both_leave_the_streak_intact()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(Span(3, 1).ToArray()));                   // 3 dagar fram till i går
        Assert.Equal(3, Stats(u.Http).GetProperty("streak").GetInt32());
        Log(f, u.Id, Days(0));
        Assert.Equal(4, Stats(u.Http).GetProperty("streak").GetInt32());
    }

    [Fact]
    public async Task Days_are_cut_in_the_users_time_zone_across_the_autumn_clock_change()
    {
        var (f, u) = await Setup();
        using var _ = f;
        // Sommartiden slutar natten mot söndag 25 oktober 2026 (01:00 UTC): den dagen är 25 timmar lång i Stockholm.
        f.Clock.Now = new DateTimeOffset(2026, 10, 26, 12, 0, 0, TimeSpan.Zero);
        f.Query(db =>
        {
            foreach (var at in new[] { new DateTime(2026, 10, 24, 22, 30, 0, DateTimeKind.Utc),    // 00:30 lokalt 25 okt (CEST)
                                       new DateTime(2026, 10, 25, 22, 30, 0, DateTimeKind.Utc),    // 23:30 lokalt 25 okt (CET)
                                       new DateTime(2026, 10, 25, 23, 30, 0, DateTimeKind.Utc) })  // 00:30 lokalt 26 okt
                db.ReviewLogs.Add(new ReviewLog { UserId = u.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = at, Points = 4 });
            db.SaveChanges();
            return 0;
        });
        var perDay = Stats(u.Http).GetProperty("perDay");
        int Count(string date) => perDay.EnumerateArray().Single(d => d.GetProperty("date").GetString() == date).GetProperty("count").GetInt32();
        Assert.Equal(0, Count("2026-10-24"));
        Assert.Equal(2, Count("2026-10-25"));
        Assert.Equal(1, Count("2026-10-26"));
        Assert.Equal(2, Stats(u.Http).GetProperty("streak").GetInt32());
    }

    [Fact]
    public async Task Days_are_cut_in_the_users_time_zone_across_the_spring_clock_change_and_for_a_half_hour_zone()
    {
        var (f, u) = await Setup();
        using var _ = f;
        // Sommartiden börjar 29 mars 2026 klockan 01:00 UTC. 23:30 UTC den 28:e är 00:30 lokalt den 29:e (CET), 22:30 UTC den 29:e är 00:30 den 30:e (CEST).
        f.Clock.Now = new DateTimeOffset(2026, 3, 30, 12, 0, 0, TimeSpan.Zero);
        f.Query(db =>
        {
            foreach (var at in new[] { new DateTime(2026, 3, 28, 22, 59, 0, DateTimeKind.Utc),     // 23:59 lokalt 28 mars
                                       new DateTime(2026, 3, 28, 23, 0, 0, DateTimeKind.Utc),      // 00:00 lokalt 29 mars
                                       new DateTime(2026, 3, 29, 21, 59, 0, DateTimeKind.Utc),     // 23:59 lokalt 29 mars (CEST)
                                       new DateTime(2026, 3, 29, 22, 0, 0, DateTimeKind.Utc) })    // 00:00 lokalt 30 mars
                db.ReviewLogs.Add(new ReviewLog { UserId = u.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = at, Points = 4 });
            db.SaveChanges();
            return 0;
        });
        var perDay = Stats(u.Http).GetProperty("perDay");
        int Count(string date) => perDay.EnumerateArray().Single(d => d.GetProperty("date").GetString() == date).GetProperty("count").GetInt32();
        Assert.Equal(1, Count("2026-03-28"));
        Assert.Equal(2, Count("2026-03-29"));
        Assert.Equal(1, Count("2026-03-30"));

        // Indien (UTC+5:30, ingen sommartid): 18:29 UTC är 23:59 den 28:e, 18:30 UTC är 00:00 den 29:e. En timme är för grov bucket, kvartar räcker.
        await SetSettings(u.Http, new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Asia/Kolkata" });
        f.Query(db => { db.ReviewLogs.RemoveRange(db.ReviewLogs.IgnoreQueryFilters().ToList()); db.SaveChanges(); return 0; });
        f.Query(db =>
        {
            foreach (var at in new[] { new DateTime(2026, 3, 28, 18, 29, 0, DateTimeKind.Utc), new DateTime(2026, 3, 28, 18, 30, 0, DateTimeKind.Utc) })
                db.ReviewLogs.Add(new ReviewLog { UserId = u.Id, CourseId = 1, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = at, Points = 4 });
            db.SaveChanges();
            return 0;
        });
        var edge = Stats(u.Http).GetProperty("perDay");
        int ECount(string date) => edge.EnumerateArray().Single(d => d.GetProperty("date").GetString() == date).GetProperty("count").GetInt32();
        Assert.Equal(1, ECount("2026-03-28"));   // 18:29 UTC = 23:59 den 28:e
        Assert.Equal(1, ECount("2026-03-29"));   // 18:30 UTC = 00:00 den 29:e
    }

    [Fact]
    public async Task Undo_that_removes_the_only_log_row_of_a_day_removes_that_day_from_the_streak()
    {
        var (f, u) = await Setup(5);
        using var _ = f;
        Log(f, u.Id, Days(Span(3, 1).ToArray()));                    // tre dagar fram till i går
        var card = J(await u.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        (await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = card.GetProperty("clozeId").GetInt64(), mode = "type", answer = card.GetProperty("answer").GetString(), elapsedMs = 5000, clientId = "g1" })).EnsureSuccessStatusCode();
        Assert.Equal(4, Stats(u.Http).GetProperty("streak").GetInt32());   // dagens enda svar räknas
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PostAsync("/api/v1/reviews/g1/undo", null)).StatusCode);
        Assert.Equal(3, Stats(u.Http).GetProperty("streak").GetInt32());   // dagen är tom igen, men i går håller streaken uppe
    }

    [Fact]
    public async Task History_older_than_the_horizon_is_ignored_and_a_long_streak_still_gets_its_shields()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(Span(5, 0).ToArray()));
        Log(f, u.Id, Days(500, 501, 502, 700));                      // långt före horisonten
        var s = Stats(u.Http);
        Assert.Equal(6, s.GetProperty("streak").GetInt32());
        Assert.Equal(0, s.GetProperty("shields").GetProperty("count").GetInt32());
    }

    // ---------------------------------------------------------------- nivå

    [Theory]
    [InlineData(0, 1, 100)]
    [InlineData(99, 1, 1)]
    [InlineData(100, 2, 185)]
    [InlineData(1119, 5, 1)]
    [InlineData(1120, 6, 350)]
    public async Task Level_is_derived_from_lifetime_points_with_exact_boundaries(int points, int level, int toNext)
    {
        var (f, u) = await Setup();
        using var _ = f;
        if (points > 0) Log(f, u.Id, [new Row(3, points)]);
        var l = Stats(u.Http).GetProperty("level");
        Assert.Equal(level, l.GetProperty("level").GetInt32());
        Assert.Equal(toNext, l.GetProperty("pointsToNext").GetInt32());
        Assert.Equal(points, l.GetProperty("points").GetInt32());
        Assert.Equal(level + 1, l.GetProperty("nextLevel").GetInt32());
    }

    // ---------------------------------------------------------------- veckomål

    [Fact]
    public async Task Weekly_goal_defaults_to_four_is_saved_and_validated()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Assert.Equal(4, J(await u.Http.GetAsync("/api/v1/settings")).GetProperty("weeklyDays").GetInt32());
        var body = (int days) => new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm", weeklyDays = days };
        Assert.Equal(7, J(await u.Http.PutAsJsonAsync("/api/v1/settings", body(7))).GetProperty("weeklyDays").GetInt32());
        Assert.Equal(7, J(await u.Http.GetAsync("/api/v1/settings")).GetProperty("weeklyDays").GetInt32());
        // En äldre klient som PUT:ar utan weeklyDays (och utan accents) återställer inget av dem.
        var old = J(await u.Http.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 25, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = "Europe/Stockholm" }));
        Assert.Equal(7, old.GetProperty("weeklyDays").GetInt32());
        Assert.Equal(25, old.GetProperty("newPerDay").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PutAsJsonAsync("/api/v1/settings", body(0))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PutAsJsonAsync("/api/v1/settings", body(8))).StatusCode);
        Assert.Equal(1, J(await u.Http.PutAsJsonAsync("/api/v1/settings", body(1))).GetProperty("weeklyDays").GetInt32());
    }

    // ---------------------------------------------------------------- prestationer

    [Fact]
    public async Task A_new_user_has_fifteen_locked_achievements_and_the_endpoint_needs_login()
    {
        var (f, u) = await Setup();
        using var _ = f;
        var a = Ach(u.Http);
        Assert.Equal(15, a.GetProperty("total").GetInt32());
        Assert.Equal(0, a.GetProperty("earned").GetInt32());
        Assert.All(a.GetProperty("items").EnumerateArray(), i => { Assert.False(i.GetProperty("earned").GetBoolean()); Assert.Equal(JsonValueKind.Null, i.GetProperty("earnedOn").ValueKind); });
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/v1/me/achievements")).StatusCode);
    }

    [Fact]
    public async Task First_correct_answer_needs_points_and_carries_the_local_date()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, [new Row(5, 0)]);                                // bara ett fel svar
        Assert.False(Item(Ach(u.Http), "first-correct").GetProperty("earned").GetBoolean());
        Log(f, u.Id, [new Row(3, 4, Hour: 22, Minute: 30)]);          // 22:30 UTC = 23:30 lokalt, samma dag
        var i = Item(Ach(u.Http), "first-correct");
        Assert.True(i.GetProperty("earned").GetBoolean());
        Assert.Equal("2026-11-26", i.GetProperty("earnedOn").GetString());
    }

    [Fact]
    public async Task Translate_and_dictate_firsts_count_any_answer_in_that_mode()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, [new Row(2, 0, "translate"), new Row(1, 4, "dictate")]);
        var a = Ach(u.Http);
        Assert.Equal("2026-11-27", Item(a, "first-translate").GetProperty("earnedOn").GetString());
        Assert.Equal("2026-11-28", Item(a, "first-dictate").GetProperty("earnedOn").GetString());
        var (f2, u2) = await Setup();
        using var _2 = f2;
        Log(f2, u2.Id, [new Row(1, 4, "type"), new Row(1, 4, "choice")]);
        var b = Ach(u2.Http);
        Assert.False(Item(b, "first-translate").GetProperty("earned").GetBoolean());
        Assert.False(Item(b, "first-dictate").GetProperty("earned").GetBoolean());
    }

    [Fact]
    public async Task Perfect_run_is_ten_correct_in_a_row_and_a_wrong_answer_resets_it()
    {
        var (f, u) = await Setup();
        using var _ = f;
        // 9 rätt, 1 fel, 9 rätt: ingen följd om tio.
        Log(f, u.Id, Enumerable.Range(0, 9).Select(i => new Row(3, 4, Minute: i))
            .Append(new Row(3, 0, Minute: 9)).Concat(Enumerable.Range(10, 9).Select(i => new Row(3, 4, Minute: i))));
        Assert.False(Item(Ach(u.Http), "perfect-run").GetProperty("earned").GetBoolean());
        // Ett rätt till efter de nio ger tio i följd (efter det felaktiga svaret).
        Log(f, u.Id, [new Row(3, 4, Minute: 19)]);
        Assert.True(Item(Ach(u.Http), "perfect-run").GetProperty("earned").GetBoolean());
    }

    [Fact]
    public async Task Perfect_run_is_found_exactly_at_ten_and_dated_by_the_tenth_answer()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Enumerable.Range(0, 9).Select(i => new Row(4, 4, Minute: i)));
        Assert.False(Item(Ach(u.Http), "perfect-run").GetProperty("earned").GetBoolean());
        Log(f, u.Id, [new Row(4, 4, Minute: 9)]);
        var i = Item(Ach(u.Http), "perfect-run");
        Assert.True(i.GetProperty("earned").GetBoolean());
        Assert.Equal("2026-11-25", i.GetProperty("earnedOn").GetString());
    }

    [Theory]
    [InlineData(999, false)]
    [InlineData(1000, true)]
    public async Task A_thousand_points_in_one_local_day_not_spread_over_two(int points, bool earned)
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, [new Row(2, points - 400, Hour: 9), new Row(2, 400, Hour: 15)]);
        Assert.Equal(earned, Item(Ach(u.Http), "thousand-day").GetProperty("earned").GetBoolean());
    }

    [Fact]
    public async Task Points_spread_over_two_days_do_not_add_up_to_the_daily_achievement()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, [new Row(3, 600), new Row(2, 600)]);
        Assert.False(Item(Ach(u.Http), "thousand-day").GetProperty("earned").GetBoolean());
    }

    [Theory]
    [InlineData(6, false)]    // sex missade dagar
    [InlineData(7, true)]     // sju missade dagar: uppehåll på minst sju
    public async Task Comeback_needs_at_least_seven_days_without_playing_and_is_dated_by_the_return(int missed, bool earned)
    {
        var (f, u) = await Setup();
        using var _ = f;
        var back = 10;
        Log(f, u.Id, Days(back + missed + 1, back));
        var i = Item(Ach(u.Http), "comeback");
        Assert.Equal(earned, i.GetProperty("earned").GetBoolean());
        if (earned) Assert.Equal("2026-11-19", i.GetProperty("earnedOn").GetString());
    }

    [Fact]
    public async Task Shield_achievement_needs_a_shield_that_actually_saved_a_streak()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(Span(8, 2).Append(0).ToArray()));          // sju dagar, missad dag, idag
        var i = Item(Ach(u.Http), "shield-used");
        Assert.True(i.GetProperty("earned").GetBoolean());
        Assert.Equal("2026-11-28", i.GetProperty("earnedOn").GetString());

        var (f2, u2) = await Setup();
        using var _2 = f2;
        Log(f2, u2.Id, Days(Span(7, 0).ToArray()));                  // åtta dagar utan missad dag: skydd tjänade men oanvänt
        Assert.False(Item(Ach(u2.Http), "shield-used").GetProperty("earned").GetBoolean());
    }

    [Theory]
    [InlineData(2, false)]
    [InlineData(3, true)]
    public async Task Streak_achievements_at_the_boundary_with_the_date_the_length_was_reached(int days, bool earned)
    {
        var (f, u) = await Setup();
        using var _ = f;
        Log(f, u.Id, Days(Span(days + 9, 10).ToArray()));            // days dagar i rad, senast för 10 dagar sedan
        var i = Item(Ach(u.Http), "streak-3");
        Assert.Equal(earned, i.GetProperty("earned").GetBoolean());
        if (earned) Assert.Equal("2026-11-19", i.GetProperty("earnedOn").GetString());   // tredje dagen i streaken: 10 dagar sedan
    }

    [Theory]
    [InlineData(59.9, false)]
    [InlineData(60.0, true)]
    public async Task Learned_words_count_only_cards_at_or_above_sixty_days_of_stability(double stability, bool earned)
    {
        var (f, u) = await Setup(10);
        using var _ = f;
        f.Query(db =>
        {
            for (var id = 1; id <= 10; id++)
                db.Cards.Add(new Card { UserId = u.Id, ClozeId = id, State = CardState.Review, Stability = id == 10 ? stability : 100, Due = Noon, LastReview = Noon, Reps = 3 });
            db.SaveChanges();
            return 0;
        });
        var i = Item(Ach(u.Http), "words-10");
        Assert.Equal(earned, i.GetProperty("earned").GetBoolean());
        Assert.Equal(earned ? 10 : 9, i.GetProperty("progress").GetInt32());
        Assert.Equal(10, i.GetProperty("target").GetInt32());
    }

    [Fact]
    public async Task One_users_history_never_earns_another_user_an_achievement()
    {
        var f = new ApiFactory();
        using var _ = f;
        f.Init(db => Seed.Clozes(db, 12));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        // B har allt: ett års streak, tio rätt i följd, översättning, diktamen, tusen poäng en dag, ord inlärda.
        Log(f, b.Id, Enumerable.Range(0, 120).Select(d => new Row(d, 100, d % 3 == 0 ? "translate" : "dictate", Minute: 0)));
        Log(f, b.Id, Enumerable.Range(0, 12).Select(m => new Row(0, 100, Minute: m)));
        f.Query(db =>
        {
            for (var id = 1; id <= 12; id++) db.Cards.Add(new Card { UserId = b.Id, ClozeId = id, State = CardState.Review, Stability = 200, Due = Noon, LastReview = Noon, Reps = 5 });
            db.SaveChanges();
            return 0;
        });
        Assert.True(Ach(b.Http).GetProperty("earned").GetInt32() >= 10);

        var forA = Ach(a.Http);
        Assert.Equal(0, forA.GetProperty("earned").GetInt32());
        Assert.Equal(0, Stats(a.Http).GetProperty("streak").GetInt32());
        Assert.Equal(1, Stats(a.Http).GetProperty("level").GetProperty("level").GetInt32());
        Assert.Equal(0, Stats(a.Http).GetProperty("shields").GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task Achievements_for_a_course_the_user_does_not_have_are_not_found()
    {
        var (f, u) = await Setup();
        using var _ = f;
        Assert.Equal(HttpStatusCode.NotFound, (await u.Http.GetAsync("/api/v1/me/achievements?course=999")).StatusCode);
    }
}
