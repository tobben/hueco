using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>E14-03: inlärda ord och poäng per vecka (12 veckor) i /stats, och rekonstruktionen i <see cref="LearnedHistory"/>.</summary>
public class ProgressTests
{
    private static JsonElement Stats(HttpClient h) =>
        h.GetAsync("/api/v1/stats?progress=true").GetAwaiter().GetResult().Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult();

    private static List<(string Start, int Learned, int Points)> Weeks(JsonElement s) =>
        s.GetProperty("perWeek").EnumerateArray()
            .Select(w => (w.GetProperty("weekStart").GetString()!, w.GetProperty("learnedLemmas").GetInt32(), w.GetProperty("points").GetInt32())).ToList();

    private static async Task SetZone(HttpClient h, string zone) =>
        (await h.PutAsJsonAsync("/api/v1/settings", new { newPerDay = 20, maxReviewsPerDay = 200, targetRetention = 0.9, preferredVoice = "es-ES-ElviraNeural", timeZone = zone })).EnsureSuccessStatusCode();

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string clientId) =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode = "type", answer = $"ord{id}", elapsedMs = 6000, clientId });

    /// <summary>Besvarar kortet rätt varje gång det förfaller tills stabiliteten når 60 dagar. Ger tidpunkten för det avgörande svaret.</summary>
    private static async Task<DateTime> LearnAsync(ApiFactory f, HttpClient h, long id, string prefix = "l")
    {
        for (var i = 0; i < 20; i++)
        {
            (await Answer(h, id, $"{prefix}{id}-{i}")).EnsureSuccessStatusCode();
            var c = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single(x => x.ClozeId == id));
            if (c.Stability >= Mastery.LearnedStabilityDays) return c.LastReview!.Value;
            f.Clock.Now = new DateTimeOffset(c.Due, TimeSpan.Zero);
        }
        throw new Xunit.Sdk.XunitException("kortet blev aldrig inlärt");
    }

    private static DateOnly LocalMonday(DateTime utc, string zone)
    {
        var d = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), TimeZoneInfo.FindSystemTimeZoneById(zone)));
        return d.AddDays(-(((int)d.DayOfWeek + 6) % 7));
    }

    [Fact]
    public async Task Without_progress_true_the_weekly_series_are_left_out_and_the_rest_is_unchanged()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        (await Answer(u.Http, 1, "p1")).EnsureSuccessStatusCode();
        var plain = (await u.Http.GetAsync("/api/v1/stats")).Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult();
        Assert.Equal(0, plain.GetProperty("perWeek").GetArrayLength());
        Assert.Equal(1, plain.GetProperty("today").GetProperty("reviewed").GetInt32());
        var full = Stats(u.Http);
        Assert.Equal(12, full.GetProperty("perWeek").GetArrayLength());
        Assert.Equal(plain.GetProperty("points").GetProperty("total").GetInt32(), full.GetProperty("points").GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Empty_history_gives_twelve_zero_weeks_ending_on_this_weeks_monday()
    {
        using var f = new ApiFactory();
        var u = await f.RegisterAsync();
        var weeks = Weeks(Stats(u.Http));
        Assert.Equal(12, weeks.Count);
        Assert.All(weeks, w => { Assert.Equal(0, w.Learned); Assert.Equal(0, w.Points); });
        Assert.Equal("2026-11-23", weeks[^1].Start);            // klockan är söndag 29 nov 2026
        Assert.Equal("2026-09-07", weeks[0].Start);
        for (var i = 1; i < 12; i++)
            Assert.Equal(DateOnly.Parse(weeks[i - 1].Start).AddDays(7), DateOnly.Parse(weeks[i].Start));
    }

    [Fact]
    public async Task A_lemma_that_becomes_learned_shows_from_that_week_and_the_last_week_equals_the_total()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        f.Clock.Now = new DateTimeOffset(2026, 3, 2, 10, 0, 0, TimeSpan.Zero);
        var learnedAt = await LearnAsync(f, u.Http, 1);
        f.Clock.Now = new DateTimeOffset(learnedAt.AddDays(24), TimeSpan.Zero);     // tre och en halv vecka senare, utan nya svar

        var s = Stats(u.Http);
        var weeks = Weeks(s);
        var learnedMonday = LocalMonday(learnedAt, "Europe/Stockholm");
        foreach (var w in weeks)
            Assert.Equal(DateOnly.Parse(w.Start) >= learnedMonday ? 1 : 0, w.Learned);
        Assert.Equal(1, weeks[^1].Learned);
        Assert.Equal(s.GetProperty("learnedLemmas").GetInt32(), weeks[^1].Learned);   // diagram och total säger aldrig emot varandra
        Assert.Contains(weeks, w => w.Learned == 0);                                   // och veckorna före är 0 (bevisar att veckan valdes rätt)
    }

    [Fact]
    public async Task Two_cards_of_the_same_lemma_count_once()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Seed.Clozes(db, 2);
            db.Clozes.Find(2L)!.WordId = 1;   // båda luckorna hör till lemma1
        });
        var u = await f.RegisterAsync();
        f.Clock.Now = new DateTimeOffset(2026, 3, 2, 10, 0, 0, TimeSpan.Zero);
        await LearnAsync(f, u.Http, 1);
        await LearnAsync(f, u.Http, 2, "m");
        var s = Stats(u.Http);
        Assert.Equal(1, s.GetProperty("learnedLemmas").GetInt32());
        Assert.Equal(1, Weeks(s)[^1].Learned);
    }

    [Fact]
    public async Task Repeating_a_card_several_times_the_same_day_does_not_change_the_learned_count_and_points_add_up_in_one_week()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        for (var i = 0; i < 4; i++) (await Answer(u.Http, 1, $"r{i}")).EnsureSuccessStatusCode();   // samma kort fyra gånger
        var s = Stats(u.Http);
        var weeks = Weeks(s);
        Assert.Equal(0, weeks[^1].Learned);
        Assert.Equal(s.GetProperty("points").GetProperty("total").GetInt32(), weeks[^1].Points);
        Assert.True(weeks[^1].Points > 0);
        Assert.All(weeks.Take(11), w => Assert.Equal(0, w.Points));
    }

    [Fact]
    public async Task Undoing_the_answer_that_made_a_card_learned_removes_it_from_the_chart()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        f.Clock.Now = new DateTimeOffset(2026, 11, 1, 10, 0, 0, TimeSpan.Zero);
        await LearnAsync(f, u.Http, 1);
        Assert.Equal(1, Weeks(Stats(u.Http))[^1].Learned);

        // Det avgörande svaret ångras inom ångerfönstret: kortet är inte längre inlärt, och inte heller veckans poäng.
        var pointsBefore = Weeks(Stats(u.Http))[^1].Points;
        var last = f.Query(db => db.ReviewLogs.IgnoreQueryFilters().OrderByDescending(l => l.Id).First());
        (await u.Http.PostAsync($"/api/v1/reviews/{last.ClientId}/undo", null)).EnsureSuccessStatusCode();
        var s = Stats(u.Http);
        var weeks = Weeks(s);
        Assert.Equal(0, s.GetProperty("learnedLemmas").GetInt32());
        Assert.All(weeks, w => Assert.Equal(0, w.Learned));
        Assert.Equal(pointsBefore - last.Points, weeks[^1].Points);
    }

    [Fact]
    public async Task Marking_a_new_card_as_known_counts_from_the_week_it_was_marked_even_without_a_log_row()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        f.Clock.Now = new DateTimeOffset(2026, 11, 10, 10, 0, 0, TimeSpan.Zero);   // tisdag, veckan efter 2 nov
        (await u.Http.PostAsync("/api/v1/cards/1/known", null)).EnsureSuccessStatusCode();
        f.Clock.Now = new DateTimeOffset(2026, 11, 29, 20, 0, 0, TimeSpan.Zero);

        var s = Stats(u.Http);
        var weeks = Weeks(s);
        Assert.Equal(1, s.GetProperty("learnedLemmas").GetInt32());
        Assert.Equal(1, weeks[^1].Learned);
        Assert.Equal(1, weeks.Single(w => w.Start == "2026-11-09").Learned);
        Assert.Equal(0, weeks.Single(w => w.Start == "2026-11-02").Learned);
    }

    [Theory]
    [InlineData("Europe/Stockholm", "2026-11-16")]   // söndag 23:30 UTC är måndag 00:30 lokalt, alltså veckan efter
    [InlineData("UTC", "2026-11-09")]
    public async Task The_week_boundary_follows_the_users_time_zone(string zone, string expectedWeek)
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        await SetZone(u.Http, zone);
        f.Clock.Now = new DateTimeOffset(2026, 11, 29, 20, 0, 0, TimeSpan.Zero);
        f.Init(db => db.ReviewLogs.Add(new ReviewLog
        {
            UserId = u.Id, CourseId = Course.SpanishFromEnglishId, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", Points = 7,
            ReviewedAt = new DateTime(2026, 11, 15, 23, 30, 0, DateTimeKind.Utc),
        }));
        var weeks = Weeks(Stats(u.Http));
        Assert.Equal(expectedWeek, weeks.Single(w => w.Points == 7).Start);
    }

    [Fact]
    public async Task Activity_older_than_twelve_weeks_is_left_out_but_a_card_learned_back_then_is_still_counted()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();
        f.Init(db =>
        {
            var now = f.Clock.Now.UtcDateTime;
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 1, State = CardState.Review, Stability = 120, Difficulty = 4, Due = now.AddDays(60), LastReview = now.AddDays(-200), Reps = 8 });
            db.ReviewLogs.Add(new ReviewLog { UserId = u.Id, CourseId = Course.SpanishFromEnglishId, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", Points = 9, ReviewedAt = now.AddDays(-200) });
        });
        var weeks = Weeks(Stats(u.Http));
        Assert.All(weeks, w => { Assert.Equal(1, w.Learned); Assert.Equal(0, w.Points); });
    }
}

public class LearnedHistoryTests
{
    private static readonly DateTime T0 = new(2026, 1, 5, 12, 0, 0, DateTimeKind.Utc);   // en måndag
    private static int Week(DateTime t) => Math.Clamp((int)Math.Floor((t - T0).TotalDays / 7), 0, 11);
    private static readonly FsrsScheduler Sched = new();

    private static CardMemory Learned(DateTime last) => new(CardState.Review, 90, 4, last, 6, 0);

    private static int[] Count(IEnumerable<LearnedCard> cards, IEnumerable<LearnedLog> logs, params string[] baseline) =>
        LearnedHistory.CountPerWeek(12, Week, baseline.ToHashSet(), cards.ToList(), logs, Sched);

    [Fact]
    public void No_cards_and_no_logs_gives_zeros_and_untouched_learned_lemmas_count_every_week()
    {
        Assert.All(Count([], []), n => Assert.Equal(0, n));
        Assert.All(Count([], [], "a", "b"), n => Assert.Equal(2, n));
    }

    [Fact]
    public void A_lapse_after_being_learned_makes_the_lemma_unlearned_from_that_week()
    {
        var learnedLast = T0.AddDays(-30);
        var lapseAt = T0.AddDays(15);   // vecka 2
        var logs = new[] { new LearnedLog(1, 1, lapseAt, Rating.Again, false, Learned(learnedLast)) };
        var card = new LearnedCard(1, "a", CardState.Relearning, 5, lapseAt);
        var counts = Count([card], logs);
        Assert.Equal([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], counts);
    }

    [Fact]
    public void Known_between_two_answers_is_picked_up_from_the_next_answers_saved_state()
    {
        // Svar 1 (vecka 0, nytt kort, Good), sedan "kan redan" (ingen loggrad), svar 2 i vecka 2 med sparat tillstånd 60 dagar,
        // och ett missat svar 3 i vecka 6. Utan det sparade tillståndet skulle kortet aldrig se inlärt ut.
        var a1 = T0.AddDays(1);
        var a2 = T0.AddDays(15);
        var a3 = T0.AddDays(43);
        var known = new CardMemory(CardState.Review, 60, 3, a1, 2, 0);
        var afterA2 = Sched.Review(known, Rating.Good, a2).Memory;
        var afterA3 = Sched.Review(afterA2, Rating.Again, a3).Memory;
        var logs = new[]
        {
            new LearnedLog(1, 1, a1, Rating.Good, true, null),
            new LearnedLog(2, 1, a2, Rating.Good, false, known),
            new LearnedLog(3, 1, a3, Rating.Again, false, afterA2),
        };
        var counts = Count([new LearnedCard(1, "a", afterA3.State, afterA3.Stability, a3)], logs);
        Assert.Equal([0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0], counts);
    }

    [Fact]
    public void Known_after_the_last_answer_is_picked_up_at_the_cards_last_review()
    {
        var a1 = T0.AddDays(1);
        var knownAt = T0.AddDays(36);   // vecka 5
        var logs = new[] { new LearnedLog(1, 1, a1, Rating.Good, true, null) };
        var counts = Count([new LearnedCard(1, "a", CardState.Review, 60, knownAt)], logs);
        Assert.Equal([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1], counts);
    }

    [Fact]
    public void Old_log_rows_without_saved_state_cannot_be_replayed_and_switch_at_the_last_review()
    {
        var at = T0.AddDays(8);
        var logs = new[] { new LearnedLog(1, 1, at.AddDays(-1), Rating.Good, false, null), new LearnedLog(2, 1, at, Rating.Good, false, null) };
        var counts = Count([new LearnedCard(1, "a", CardState.Review, 100, at)], logs);
        Assert.Equal([0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], counts);
    }

    [Fact]
    public void Two_cards_of_one_lemma_count_once_and_a_baseline_lemma_is_not_counted_twice()
    {
        var at = T0.AddDays(2);
        var cards = new[]
        {
            new LearnedCard(1, "a", CardState.Review, 100, at),
            new LearnedCard(2, "a", CardState.Review, 100, at),
            new LearnedCard(3, "b", CardState.Review, 100, at),
        };
        var counts = Count(cards, [], "b");
        Assert.Equal(2, counts[0]);   // "b" (grundnivå) + "a" (från veckan 0)
        Assert.Equal(2, counts[11]);
    }
}
