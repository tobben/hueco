using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;
using Cloze.Api.Push;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Cloze.Tests.Api;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Cloze.Tests.Push;

/// <summary>Reglerna för vem som får en påminnelse när (ren funktion: tidszon, sommartid, paus, redan hanterad).</summary>
public class ReminderRulesTests
{
    private static DateTime Utc(int y, int mo, int d, int h, int mi) => new(y, mo, d, h, mi, 0, DateTimeKind.Utc);
    private const int Seven = 19 * 60;

    private static ReminderDecision Eval(DateTime utc, string zone, int minute = Seven, DateOnly? paused = null, DateOnly? last = null) =>
        ReminderRules.Evaluate(utc, zone, minute, paused, last, out _);

    [Fact]
    public void Time_is_compared_in_the_users_zone_not_in_UTC()
    {
        var instant = Utc(2026, 11, 30, 18, 0);   // 19:00 i Stockholm (vintertid), 03:00 nästa dag i Tokyo, 10:00 i Los Angeles
        Assert.Equal(ReminderDecision.Send, Eval(instant, "Europe/Stockholm"));
        Assert.Equal(ReminderDecision.NotYet, Eval(instant, "America/Los_Angeles"));
        Assert.Equal(ReminderDecision.NotYet, Eval(instant, "Asia/Tokyo"));   // 03:00 < 19:00
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 11, 30, 10, 0), "Asia/Tokyo"));   // 19:00 i Tokyo
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 12, 1, 3, 0), "America/Los_Angeles"));   // 19:00 PST
    }

    [Fact]
    public void Sends_from_the_chosen_minute_until_the_catch_up_window_closes()
    {
        Assert.Equal(ReminderDecision.NotYet, Eval(Utc(2026, 11, 30, 17, 59), "Europe/Stockholm"));
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 11, 30, 18, 0), "Europe/Stockholm"));
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 11, 30, 20, 59), "Europe/Stockholm"));   // 21:59: tre timmar minus en minut
        Assert.Equal(ReminderDecision.TooLate, Eval(Utc(2026, 11, 30, 21, 0), "Europe/Stockholm"));   // servern låg nere: hellre ingen än en sen påminnelse
    }

    [Fact]
    public void Paused_until_is_inclusive_and_a_passed_date_means_no_pause()
    {
        var now = Utc(2026, 11, 30, 18, 30);   // 30 nov lokalt
        Assert.Equal(ReminderDecision.Paused, Eval(now, "Europe/Stockholm", paused: new DateOnly(2026, 11, 30)));
        Assert.Equal(ReminderDecision.Paused, Eval(now, "Europe/Stockholm", paused: new DateOnly(2026, 12, 5)));
        Assert.Equal(ReminderDecision.Send, Eval(now, "Europe/Stockholm", paused: new DateOnly(2026, 11, 29)));
    }

    [Fact]
    public void A_reminder_already_handled_today_is_not_sent_again_but_yesterdays_does_not_block()
    {
        var now = Utc(2026, 11, 30, 18, 30);
        Assert.Equal(ReminderDecision.AlreadyHandledToday, Eval(now, "Europe/Stockholm", last: new DateOnly(2026, 11, 30)));
        Assert.Equal(ReminderDecision.Send, Eval(now, "Europe/Stockholm", last: new DateOnly(2026, 11, 29)));
        // Lokalt datum, inte UTC-datum: i Tokyo är det redan 1 dec klockan 19:00 lokal tid när det är 10:00 UTC den 30:e... och tvärtom i Los Angeles.
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 12, 1, 3, 30), "America/Los_Angeles", last: new DateOnly(2026, 11, 29)));   // 30 nov 19:30 PST, skickat 29:e
        Assert.Equal(ReminderDecision.AlreadyHandledToday, Eval(Utc(2026, 12, 1, 3, 30), "America/Los_Angeles", last: new DateOnly(2026, 11, 30)));
    }

    [Fact]
    public void Local_date_decides_the_day_around_UTC_midnight()
    {
        // 23:30 UTC den 30 nov är 00:30 den 1 dec i Stockholm: dagens datum är 1 dec och en påminnelse klockan 00:10 kan gå då.
        ReminderRules.Evaluate(Utc(2026, 11, 30, 23, 30), "Europe/Stockholm", 10, null, new DateOnly(2026, 11, 30), out var today);
        Assert.Equal(new DateOnly(2026, 12, 1), today);
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 11, 30, 23, 30), "Europe/Stockholm", minute: 10, last: new DateOnly(2026, 11, 30)));
    }

    [Fact]
    public void Spring_forward_skips_the_missing_hour_and_sends_at_the_first_minute_after_it()
    {
        // 28 mars 2027: kl. 02:00 CET blir 03:00 CEST (01:00 UTC). 02:30 finns inte den dagen.
        const int half2 = 2 * 60 + 30;
        Assert.Equal(ReminderDecision.NotYet, Eval(Utc(2027, 3, 28, 0, 59), "Europe/Stockholm", half2));   // 01:59 lokalt
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2027, 3, 28, 1, 0), "Europe/Stockholm", half2));      // 03:00 lokalt: första möjliga minut
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2027, 3, 28, 1, 1), "Europe/Stockholm", half2, last: new DateOnly(2027, 3, 27)));
        Assert.Equal(ReminderDecision.AlreadyHandledToday, Eval(Utc(2027, 3, 28, 1, 1), "Europe/Stockholm", half2, last: new DateOnly(2027, 3, 28)));
    }

    [Fact]
    public void Fall_back_repeats_a_local_time_but_LastSentOn_keeps_it_to_one_message()
    {
        // 25 okt 2026: 03:00 CEST blir 02:00 CET. 02:30 inträffar två gånger (00:30 UTC och 01:30 UTC).
        const int half2 = 2 * 60 + 30;
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 10, 25, 0, 30), "Europe/Stockholm", half2));
        Assert.Equal(ReminderDecision.AlreadyHandledToday, Eval(Utc(2026, 10, 25, 1, 30), "Europe/Stockholm", half2, last: new DateOnly(2026, 10, 25)));
        // Utan LastSentOn är den andra förekomsten också i fönstret, så skyddet är datumet och inget annat.
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 10, 25, 1, 30), "Europe/Stockholm", half2));
    }

    [Fact]
    public void Unknown_zone_falls_back_to_UTC_rather_than_crashing()
    {
        Assert.Equal(ReminderDecision.Send, Eval(Utc(2026, 11, 30, 19, 5), "Mars/Olympus_Mons"));
    }

    [Fact]
    public void The_message_is_short_swedish_and_names_the_due_count_only_when_there_is_one()
    {
        var today = new DateOnly(2026, 11, 30);
        Assert.Contains("1 kort", ReminderMessage.Body(1, today));
        for (var i = 0; i < 6; i++)
        {
            var d = today.AddDays(i);
            Assert.Contains("12 kort", ReminderMessage.Body(12, d));
            Assert.DoesNotContain("kort väntar", ReminderMessage.Body(0, d));
            Assert.DoesNotMatch(@"\d", ReminderMessage.Body(0, d));
            Assert.True(ReminderMessage.Body(12, d).Length < 80);
        }
        var json = JsonDocument.Parse(ReminderMessage.Payload(3, today)).RootElement;
        Assert.Equal("/", json.GetProperty("url").GetString());
        Assert.Equal(3, json.EnumerateObject().Count());   // title, body, url: inget annat
    }
}

internal sealed class FakeSender : IPushSender
{
    public Func<PushSubscription, PushResult> Respond { get; set; } = _ => new PushResult(PushOutcome.Delivered, null, 201);
    public ConcurrentQueue<(string Endpoint, string Json)> Sent { get; } = new();
    public TimeSpan Delay { get; set; }
    public int MaxInflight => _max;
    private int _inflight, _max;
    public bool Ready { get; set; } = true;
    public bool Supports(string kind) => kind == PushSubscription.WebPush;

    public async Task<PushResult> SendAsync(PushSubscription sub, byte[] payload, CancellationToken ct)
    {
        var n = Interlocked.Increment(ref _inflight);
        int seen; while ((seen = _max) < n && Interlocked.CompareExchange(ref _max, n, seen) != seen) { }
        try
        {
            if (Delay > TimeSpan.Zero) await Task.Delay(Delay, ct);
            Sent.Enqueue((sub.Endpoint, Encoding.UTF8.GetString(payload)));
            return Respond(sub);
        }
        finally { Interlocked.Decrement(ref _inflight); }
    }

    public List<string> Endpoints => [.. Sent.Select(s => s.Endpoint)];
}

/// <summary>Utskicket mot en riktig databas (SQLite) och en falsk push-sändare: urval, en per dag, städning och omförsök.</summary>
public class ReminderDispatchTests
{
    private static ApiFactory Factory(bool parallel = true) => new() { ParallelDatabase = parallel, ExtraSettings = { ["Push:RunScheduler"] = "false" } };

    private static ReminderDispatcher Dispatcher(ApiFactory f, IPushSender sender, int concurrency = 4) =>
        new(f.Services.GetRequiredService<IServiceScopeFactory>(), sender, f.Clock, Options.Create(new PushOptions { Enabled = true, MaxConcurrency = concurrency }), NullLogger<ReminderDispatcher>.Instance);

    private static void SetNow(ApiFactory f, int y, int mo, int d, int h, int mi) => f.Clock.Now = new DateTimeOffset(y, mo, d, h, mi, 0, TimeSpan.Zero);

    /// <summary>Verifierad användare med påminnelse kl. 19:00 och <paramref name="devices"/> enheter. Klockan: 30 nov 2026 kl. 17:00 UTC = 18:00 i Stockholm.</summary>
    private static async Task<TestUser> UserAsync(ApiFactory f, string email = "anna@example.se", int devices = 1, int minute = 19 * 60)
    {
        SetNow(f, 2026, 11, 30, 17, 0);
        var u = await f.RegisterVerifiedAsync(email);
        f.Init(db =>
        {
            db.ReminderPreferences.Add(new ReminderPreference { UserId = u.Id, Enabled = true, LocalMinute = minute, UpdatedAt = f.Clock.Now.UtcDateTime });
            for (var i = 1; i <= devices; i++) db.PushSubscriptions.Add(Sub(f, u.Id, $"https://push.example/{email}/{i}"));
        });
        return u;
    }

    private static PushSubscription Sub(ApiFactory f, Guid userId, string endpoint) => new()
    {
        Id = Guid.NewGuid(), UserId = userId, Kind = PushSubscription.WebPush, Endpoint = endpoint, P256dh = "x", Auth = "y",
        CreatedAt = f.Clock.Now.UtcDateTime, LastSeenAt = f.Clock.Now.UtcDateTime,
    };

    private static ReminderPreference Pref(ApiFactory f, Guid id) => f.Query(db => db.ReminderPreferences.IgnoreQueryFilters().Single(p => p.UserId == id));
    private static int SubCount(ApiFactory f, Guid id) => f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Count(s => s.UserId == id));

    [Fact]
    public async Task Nothing_is_sent_before_the_chosen_time_and_one_message_goes_out_when_it_passes()
    {
        using var f = Factory();
        var u = await UserAsync(f);
        var sender = new FakeSender();
        var d = Dispatcher(f, sender);

        await d.RunOnceAsync(default);   // 18:00 lokalt
        Assert.Empty(sender.Sent);
        Assert.Null(Pref(f, u.Id).LastSentOn);

        SetNow(f, 2026, 11, 30, 18, 0);   // 19:00
        var stats = await d.RunOnceAsync(default);
        Assert.Single(sender.Sent);
        Assert.Equal(1, stats.Delivered);
        Assert.Equal(new DateOnly(2026, 11, 30), Pref(f, u.Id).LastSentOn);
    }

    [Fact]
    public async Task At_most_one_message_per_day_across_ticks_and_dispatcher_restarts_and_the_next_day_sends_again()
    {
        using var f = Factory();
        await UserAsync(f);
        var sender = new FakeSender();
        SetNow(f, 2026, 11, 30, 18, 0);
        await Dispatcher(f, sender).RunOnceAsync(default);
        SetNow(f, 2026, 11, 30, 18, 1);
        await Dispatcher(f, sender).RunOnceAsync(default);   // ny instans = omstart
        SetNow(f, 2026, 11, 30, 19, 30);
        await Dispatcher(f, sender).RunOnceAsync(default);
        Assert.Single(sender.Sent);

        SetNow(f, 2026, 12, 1, 18, 0);
        await Dispatcher(f, sender).RunOnceAsync(default);
        Assert.Equal(2, sender.Sent.Count);
    }

    [Fact]
    public async Task Two_servers_at_once_still_send_once()
    {
        using var f = Factory(parallel: true);
        for (var i = 0; i < 6; i++) await UserAsync(f, $"u{i}@example.se");
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender { Delay = TimeSpan.FromMilliseconds(30) };
        await Task.WhenAll(Dispatcher(f, sender).RunOnceAsync(default), Dispatcher(f, sender).RunOnceAsync(default), Dispatcher(f, sender).RunOnceAsync(default));
        Assert.Equal(6, sender.Sent.Count);
        Assert.Equal(6, sender.Endpoints.Distinct().Count());
    }

    [Fact]
    public async Task Every_device_of_the_user_gets_the_message_and_other_users_devices_do_not()
    {
        using var f = Factory();
        var anna = await UserAsync(f, "anna@example.se", devices: 3);
        var bo = await UserAsync(f, "bo@example.se", devices: 1, minute: 22 * 60);   // vill ha sin påminnelse senare
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender();
        await Dispatcher(f, sender).RunOnceAsync(default);

        Assert.Equal(3, sender.Sent.Count);
        Assert.All(sender.Endpoints, e => Assert.Contains("anna@example.se", e));
        Assert.Null(Pref(f, bo.Id).LastSentOn);
        Assert.Equal(1, SubCount(f, bo.Id));
    }

    [Fact]
    public async Task The_zone_in_settings_decides_when_the_time_has_passed()
    {
        using var f = Factory();
        var u = await UserAsync(f);
        f.Init(db =>
        {
            var row = db.Settings.IgnoreQueryFilters().FirstOrDefault(x => x.UserId == u.Id);
            if (row is null) db.Settings.Add(new AppSettings { UserId = u.Id, TimeZone = "America/Los_Angeles" }); else row.TimeZone = "America/Los_Angeles";
        });
        var sender = new FakeSender();
        SetNow(f, 2026, 11, 30, 18, 0);   // 19:00 i Stockholm men 10:00 i Los Angeles
        await Dispatcher(f, sender).RunOnceAsync(default);
        Assert.Empty(sender.Sent);
        SetNow(f, 2026, 12, 1, 3, 0);     // 19:00 i Los Angeles
        await Dispatcher(f, sender).RunOnceAsync(default);
        Assert.Single(sender.Sent);
        Assert.Equal(new DateOnly(2026, 11, 30), Pref(f, u.Id).LastSentOn);   // lokalt datum, inte UTC-datum
    }

    [Fact]
    public async Task Someone_who_already_practised_today_gets_nothing_but_yesterdays_practice_does_not_count()
    {
        using var f = Factory();
        var done = await UserAsync(f, "klar@example.se");
        var idle = await UserAsync(f, "sen@example.se");
        f.Init(db =>
        {
            Seed.Clozes(db, 2);
            // 08:00 lokalt den 30:e (07:00 UTC) för "klar", 23:00 lokalt den 29:e (22:00 UTC) för "sen".
            db.ReviewLogs.Add(new ReviewLog { UserId = done.Id, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = new DateTime(2026, 11, 30, 7, 0, 0, DateTimeKind.Utc) });
            db.ReviewLogs.Add(new ReviewLog { UserId = idle.Id, ClozeId = 1, Mode = "type", Rating = 3, Verdict = "correct", ReviewedAt = new DateTime(2026, 11, 29, 22, 0, 0, DateTimeKind.Utc) });
        });
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender();
        var stats = await Dispatcher(f, sender).RunOnceAsync(default);

        Assert.Equal(["https://push.example/sen@example.se/1"], sender.Endpoints);
        Assert.Equal(1, stats.Skipped);
        Assert.Equal(new DateOnly(2026, 11, 30), Pref(f, done.Id).LastSentOn);   // dagen är avgjord: ingen ny fråga varje minut
        await Dispatcher(f, sender).RunOnceAsync(default);
        Assert.Single(sender.Sent);
    }

    [Fact]
    public async Task Paused_disabled_unverified_and_deviceless_users_are_left_alone()
    {
        using var f = Factory();
        var paused = await UserAsync(f, "paus@example.se");
        var off = await UserAsync(f, "av@example.se");
        var unverified = await UserAsync(f, "oklar@example.se");
        var none = await UserAsync(f, "ingen@example.se", devices: 0);
        var ok = await UserAsync(f, "ok@example.se");
        f.Init(db =>
        {
            db.ReminderPreferences.IgnoreQueryFilters().Single(p => p.UserId == paused.Id).PausedUntil = new DateOnly(2026, 12, 2);
            db.ReminderPreferences.IgnoreQueryFilters().Single(p => p.UserId == off.Id).Enabled = false;
            db.Users.IgnoreQueryFilters().Single(x => x.Id == unverified.Id).EmailVerifiedAt = null;
        });
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender();
        await Dispatcher(f, sender).RunOnceAsync(default);

        Assert.Equal(["https://push.example/ok@example.se/1"], sender.Endpoints);
        foreach (var id in new[] { paused.Id, off.Id, unverified.Id, none.Id }) Assert.Null(Pref(f, id).LastSentOn);
        // Paus som löper ut: tredje dagen går det igen.
        SetNow(f, 2026, 12, 3, 18, 0);
        await Dispatcher(f, sender).RunOnceAsync(default);
        Assert.Contains("https://push.example/paus@example.se/1", sender.Endpoints);
        _ = ok;
    }

    [Fact]
    public async Task The_message_names_the_due_cards_of_the_active_course_and_nothing_personal()
    {
        using var f = Factory();
        var u = await UserAsync(f, "anna.svensson@example.se");
        f.Init(db =>
        {
            Seed.Clozes(db, 6);
            var now = f.Clock.Now.UtcDateTime;
            for (var i = 1; i <= 4; i++) db.Cards.Add(new Card { UserId = u.Id, ClozeId = i, State = CardState.Review, Stability = 5, Difficulty = 5, Due = now.AddHours(-i), LastReview = now.AddDays(-3), Reps = 2, Version = 1 });
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 5, State = CardState.Review, Stability = 5, Difficulty = 5, Due = now.AddDays(2), LastReview = now.AddDays(-1), Reps = 2, Version = 1 });   // inte förfallet
            db.HiddenClozes.Add(new HiddenCloze { UserId = u.Id, ClozeId = 4, HiddenAt = now });   // dolt kort räknas inte
        });
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender();
        await Dispatcher(f, sender).RunOnceAsync(default);

        var json = sender.Sent.Single().Json;
        var body = JsonDocument.Parse(json).RootElement.GetProperty("body").GetString()!;
        Assert.Contains("3 kort", body);
        Assert.DoesNotContain("anna", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("example.se", json);
    }

    [Fact]
    public async Task A_message_without_due_cards_is_still_friendly_and_has_no_number()
    {
        using var f = Factory();
        await UserAsync(f);
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender();
        await Dispatcher(f, sender).RunOnceAsync(default);
        var body = JsonDocument.Parse(sender.Sent.Single().Json).RootElement.GetProperty("body").GetString()!;
        Assert.DoesNotMatch(@"\d", body);
        Assert.Contains("spanska", body, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData(404)]
    [InlineData(410)]
    public async Task A_subscription_the_push_service_no_longer_knows_is_removed_and_the_other_device_still_gets_its_message(int status)
    {
        using var f = Factory();
        var u = await UserAsync(f, devices: 2);
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender { Respond = s => s.Endpoint.EndsWith("/1") ? new PushResult(PushOutcome.Gone, null, status) : new PushResult(PushOutcome.Delivered, null, 201) };
        var stats = await Dispatcher(f, sender).RunOnceAsync(default);

        Assert.Equal(2, sender.Sent.Count);
        Assert.Equal(1, stats.Removed);
        Assert.Equal(["https://push.example/anna@example.se/2"], f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Select(s => s.Endpoint).ToList()));
        Assert.Equal(0, Dispatcher(f, sender).PendingRetries);
    }

    [Fact]
    public async Task Temporary_failures_back_off_keep_todays_attempt_and_never_count_against_the_subscription()
    {
        using var f = Factory();
        var u = await UserAsync(f);
        var fail = true;
        var sender = new FakeSender { Respond = _ => fail ? new PushResult(PushOutcome.Transient, null, 503) : new PushResult(PushOutcome.Delivered, null, 201) };
        var d = Dispatcher(f, sender);

        SetNow(f, 2026, 11, 30, 18, 0);
        var s1 = await d.RunOnceAsync(default);
        Assert.Single(sender.Sent);
        Assert.Equal(1, s1.Transient);
        Assert.Equal(1, d.PendingRetries);
        Assert.Equal(new DateOnly(2026, 11, 30), Pref(f, u.Id).LastSentOn);   // dagens försök är taget: ingen ny påminnelse skapas
        Assert.Equal(0, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single().FailureCount));

        // Väntetiden 1, 2, 4 minuter: ingenting skickas före den.
        SetNow(f, 2026, 11, 30, 18, 0); f.Clock.Advance(TimeSpan.FromSeconds(30));
        await d.RunOnceAsync(default);
        Assert.Single(sender.Sent);
        f.Clock.Advance(TimeSpan.FromSeconds(31));   // 1 min 1 s efter första försöket
        await d.RunOnceAsync(default);
        Assert.Equal(2, sender.Sent.Count);
        f.Clock.Advance(TimeSpan.FromMinutes(1));    // andra väntan är 2 min
        await d.RunOnceAsync(default);
        Assert.Equal(2, sender.Sent.Count);
        f.Clock.Advance(TimeSpan.FromMinutes(1.1));
        fail = false;
        var s2 = await d.RunOnceAsync(default);
        Assert.Equal(3, sender.Sent.Count);
        Assert.Equal(1, s2.Delivered);
        Assert.Equal(0, d.PendingRetries);
        Assert.Equal(1, SubCount(f, u.Id));
        await d.RunOnceAsync(default);   // klart för dagen
        Assert.Equal(3, sender.Sent.Count);
    }

    [Fact]
    public async Task Retry_After_from_the_push_service_is_respected()
    {
        using var f = Factory();
        await UserAsync(f);
        var first = true;
        var sender = new FakeSender { Respond = _ => first ? new PushResult(PushOutcome.Transient, TimeSpan.FromMinutes(10), 429) : new PushResult(PushOutcome.Delivered, null, 201) };
        var d = Dispatcher(f, sender);
        SetNow(f, 2026, 11, 30, 18, 0);
        await d.RunOnceAsync(default);
        first = false;
        f.Clock.Advance(TimeSpan.FromMinutes(9));
        await d.RunOnceAsync(default);
        Assert.Single(sender.Sent);
        f.Clock.Advance(TimeSpan.FromMinutes(1.1));
        await d.RunOnceAsync(default);
        Assert.Equal(2, sender.Sent.Count);
    }

    [Fact]
    public async Task A_retry_is_dropped_when_the_user_turns_the_reminder_off_or_the_device_is_removed()
    {
        using var f = Factory();
        var u = await UserAsync(f, devices: 2);
        var sender = new FakeSender { Respond = _ => new PushResult(PushOutcome.Transient, null, 500) };
        var d = Dispatcher(f, sender);
        SetNow(f, 2026, 11, 30, 18, 0);
        await d.RunOnceAsync(default);
        Assert.Equal(2, d.PendingRetries);

        f.Init(db =>
        {
            db.ReminderPreferences.IgnoreQueryFilters().Single(p => p.UserId == u.Id).Enabled = false;
        });
        f.Clock.Advance(TimeSpan.FromMinutes(2));
        await d.RunOnceAsync(default);
        Assert.Equal(2, sender.Sent.Count);   // inga fler försök
        Assert.Equal(0, d.PendingRetries);
        Assert.Equal(2, SubCount(f, u.Id));   // prenumerationerna ligger kvar
    }

    [Fact]
    public async Task Giving_up_after_the_last_retry_counts_as_one_failure_on_the_subscription()
    {
        using var f = Factory();
        var u = await UserAsync(f);
        var sender = new FakeSender { Respond = _ => new PushResult(PushOutcome.Transient, null, 502) };
        var d = Dispatcher(f, sender);
        SetNow(f, 2026, 11, 30, 18, 0);
        for (var i = 0; i < 40 && (i == 0 || d.PendingRetries > 0); i++)
        {
            await d.RunOnceAsync(default);
            f.Clock.Advance(TimeSpan.FromMinutes(5));
        }
        Assert.Equal(0, d.PendingRetries);
        Assert.Equal(ReminderDispatcher.MaxAttempts, sender.Sent.Count);
        Assert.Equal(1, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single().FailureCount));
        Assert.Equal(new DateOnly(2026, 11, 30), Pref(f, u.Id).LastSentOn);
    }

    [Fact]
    public async Task Rejected_sends_count_up_and_the_fifth_in_a_row_removes_the_subscription_while_success_resets_the_count()
    {
        using var f = Factory();
        var u = await UserAsync(f);
        var sender = new FakeSender { Respond = _ => new PushResult(PushOutcome.Rejected, null, 403) };
        var d = Dispatcher(f, sender);
        for (var day = 0; day < 4; day++)
        {
            SetNow(f, 2026, 11, 30 - 0, 18, 0); f.Clock.Advance(TimeSpan.FromDays(day));
            await d.RunOnceAsync(default);
        }
        Assert.Equal(4, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single().FailureCount));

        sender.Respond = _ => new PushResult(PushOutcome.Delivered, null, 201);   // en lyckad dag nollställer
        SetNow(f, 2026, 12, 4, 18, 0);
        await d.RunOnceAsync(default);
        Assert.Equal(0, f.Query(db => db.PushSubscriptions.IgnoreQueryFilters().Single().FailureCount));

        sender.Respond = _ => new PushResult(PushOutcome.Rejected, null, 403);
        for (var day = 5; day < 10; day++)
        {
            SetNow(f, 2026, 12, day, 18, 0);
            await d.RunOnceAsync(default);
        }
        Assert.Equal(0, SubCount(f, u.Id));
    }

    [Fact]
    public async Task Subscriptions_not_renewed_for_90_days_are_cleaned_up_hourly()
    {
        using var f = Factory();
        var u = await UserAsync(f, devices: 2);
        f.Init(db => db.PushSubscriptions.IgnoreQueryFilters().First(s => s.UserId == u.Id).LastSeenAt = new DateTime(2026, 8, 1, 0, 0, 0, DateTimeKind.Utc));   // 121 dagar
        var d = Dispatcher(f, new FakeSender());
        var stats = await d.RunOnceAsync(default);
        Assert.Equal(1, stats.Removed);
        Assert.Equal(1, SubCount(f, u.Id));
    }

    [Fact]
    public async Task Concurrency_is_limited_by_the_setting()
    {
        using var f = Factory(parallel: true);
        for (var i = 0; i < 12; i++) await UserAsync(f, $"k{i}@example.se", devices: 2);
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender { Delay = TimeSpan.FromMilliseconds(40) };
        await Dispatcher(f, sender, concurrency: 3).RunOnceAsync(default);
        Assert.Equal(24, sender.Sent.Count);
        Assert.InRange(sender.MaxInflight, 1, 3);
    }

    [Fact]
    public async Task A_dispatcher_without_keys_does_nothing()
    {
        using var f = Factory();
        await UserAsync(f);
        SetNow(f, 2026, 11, 30, 18, 0);
        var sender = new FakeSender { Ready = false };
        var d = Dispatcher(f, sender);
        Assert.False(d.CanSend);
        await d.RunOnceAsync(default);
        Assert.Empty(sender.Sent);
    }
}
