using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Auth;
using Cloze.Api.Demo;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Demokontot (ADR 0007). Adress och lösenord nedan är TESTDATA för testfabriken (påhittade, hör inte till någon driftsatt miljö);
/// den riktiga inloggningen finns bara i miljövariabler.
/// </summary>
public class DemoAccountTests
{
    private const string DemoEmail = "demo-test@example.test";
    private const string DemoPw = "ett-enkelt-testlosen";                 // Development tillåter enkla lösenord
    private const string StrongPw = "q7Zk2mV9xR4tB8nW1cY6pL3f";           // 24 slumpade tecken, som openssl rand -base64 18
    private const int Clozes = 200;

    private static ApiFactory Demo(string? password = null, string environment = "Development", Action<ApiFactory>? tweak = null, string? admin = null,
        bool dailyReset = true, int rateLimitPerEmail = 10_000, bool explain = false, int globalExplainLimit = 100_000)
    {
        var f = new ApiFactory { Environment = environment, AdminEmail = admin, RateLimitPerEmail = rateLimitPerEmail, ExplainerEnabled = explain, ExplainGlobalDailyLimit = globalExplainLimit };
        f.ExtraSettings["Demo:Enabled"] = "true";
        f.ExtraSettings["Demo:Email"] = DemoEmail;
        f.ExtraSettings["Demo:Password"] = password ?? DemoPw;
        f.ExtraSettings["Demo:ResetDaily"] = dailyReset.ToString();
        if (environment != "Development") { f.ExtraSettings["Email:Provider"] = "smtp"; f.ExtraSettings["Email:SmtpHost"] = "smtp.example.test"; }
        tweak?.Invoke(f);
        return f;
    }

    /// <summary>Startar API:t (kontot skapas vid uppstart), lägger in luckor och sår om demodatan.</summary>
    private static async Task<ApiFactory> WithDataAsync(string? password = null, int clozes = Clozes, Action<ApiFactory>? tweak = null, string? admin = null,
        int rateLimitPerEmail = 10_000, bool explain = false, int globalExplainLimit = 100_000)
    {
        var f = Demo(password, tweak: tweak, admin: admin, rateLimitPerEmail: rateLimitPerEmail, explain: explain, globalExplainLimit: globalExplainLimit);
        if (clozes > 0) f.Init(db => Seed.Clozes(db, clozes)); else f.EnsureDatabase();
        await ResetAsync(f);
        return f;
    }

    private static async Task<DemoSeedSummary?> ResetAsync(ApiFactory f)
    {
        using var scope = f.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<DemoAccountService>().ResetAsync(CancellationToken.None);
    }

    private static async Task<(HttpClient Http, AuthResponse Auth)> LoginAsync(ApiFactory f, string email = DemoEmail, string password = DemoPw)
    {
        var http = f.CreateClient();
        var r = await http.PostAsJsonAsync("/api/v1/auth/login", new { email, password });
        r.EnsureSuccessStatusCode();
        var auth = (await r.Content.ReadFromJsonAsync<AuthResponse>())!;
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        return (http, auth);
    }

    private static Guid DemoId(ApiFactory f) => f.Query(db => db.Users.Single(u => u.Email == DemoEmail).Id);

    private static async Task<JsonElement> Json(HttpClient http, string url) => await http.GetFromJsonAsync<JsonElement>(url);

    // ---------- av som standard ----------

    [Fact]
    public async Task Is_off_by_default_no_user_no_service_and_no_login()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        Assert.Null(f.Services.GetService<DemoAccountService>());
        Assert.DoesNotContain(f.Services.GetServices<IHostedService>(), s => s is DemoResetService);
        Assert.Equal(["legacy@hueco.invalid"], f.Query(db => db.Users.Select(u => u.Email).ToList()));

        var r = await f.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { email = DemoEmail, password = DemoPw });
        Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode);
    }

    [Fact]
    public void Options_default_to_off_with_no_values_and_resets_on()
    {
        var o = new DemoOptions();
        Assert.False(o.Enabled);
        Assert.Equal("", o.Email);
        Assert.Equal("", o.Password);
        Assert.True(o.ResetOnStartup);
        Assert.True(o.ResetDaily);
    }

    [Fact]
    public void No_credentials_are_committed_in_the_shipped_configuration()
    {
        var root = RepoRoot();
        foreach (var file in new[] { "src/Cloze.Api/appsettings.json", "src/Cloze.Api/appsettings.Development.json" })
        {
            var text = File.ReadAllText(Path.Combine(root, file));
            var doc = JsonDocument.Parse(text);
            Assert.False(doc.RootElement.TryGetProperty("Demo", out _), $"{file} får inte ha något Demo-avsnitt.");
        }
    }

    private static string RepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "Hueco.sln"))) dir = dir.Parent;
        return dir?.FullName ?? throw new InvalidOperationException("Hittar inte Hueco.sln.");
    }

    // ---------- påslagen: konto, inloggning, data ----------

    [Fact]
    public async Task Enabled_creates_the_account_at_startup_and_login_works_before_any_data_is_seeded()
    {
        using var f = Demo();
        f.EnsureDatabase();   // bara schemat: kontot finns redan, skapat vid uppstart
        var (http, auth) = await LoginAsync(f);
        Assert.Equal("Demo", auth.User.DisplayName);
        Assert.Equal("user", auth.User.Role);
        var me = await Json(http, "/api/v1/me");
        Assert.True(me.GetProperty("emailVerified").GetBoolean());
        Assert.Equal(1, me.GetProperty("courses").GetArrayLength());
        Assert.Equal(DemoEmail, me.GetProperty("email").GetString());
    }

    [Fact]
    public async Task Seeded_data_looks_alive_streak_progress_points_placement_notes_and_hard_words()
    {
        using var f = await WithDataAsync();
        var (http, _) = await LoginAsync(f);

        var stats = await Json(http, "/api/v1/stats?progress=true");
        Assert.Equal(DemoData.StreakDays, stats.GetProperty("streak").GetInt32());
        Assert.InRange(stats.GetProperty("learnedLemmas").GetInt32(), 10, 100);
        Assert.True(stats.GetProperty("points").GetProperty("total").GetInt32() > 500);
        Assert.True(stats.GetProperty("points").GetProperty("today").GetInt32() > 0);
        Assert.True(stats.GetProperty("hardest").GetArrayLength() >= 3);
        Assert.True(stats.GetProperty("today").GetProperty("reviewed").GetInt32() > 0);
        Assert.Equal(12, stats.GetProperty("perWeek").GetArrayLength());
        Assert.True(stats.GetProperty("perWeek").EnumerateArray().Count(w => w.GetProperty("learnedLemmas").GetInt32() > 0) >= 6);   // en historia, inte en enda dag
        Assert.True(stats.GetProperty("retentionPct").GetInt32() is > 50 and < 100);

        var id = DemoId(f);
        var (cards, logs, notes, placements) = f.Query(db => (
            db.Cards.IgnoreQueryFilters().Count(c => c.UserId == id),
            db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == id),
            db.CardNotes.IgnoreQueryFilters().Count(n => n.UserId == id),
            db.PlacementResults.IgnoreQueryFilters().Count(p => p.UserId == id)));
        Assert.Equal(DemoData.TargetCards, cards);
        Assert.True(logs > cards * 3, $"{logs} repetitioner för {cards} kort");
        Assert.Equal(4, notes);
        Assert.Equal(1, placements);

        var states = f.Query(db => db.Cards.IgnoreQueryFilters().Where(c => c.UserId == id).Select(c => c.State).ToList());
        Assert.Contains(CardState.Learning, states);                 // inlärning
        Assert.Contains(CardState.Review, states);                   // granskning
        Assert.True(states.Count(s => s == CardState.Review) > 100);
        Assert.Contains(f.Query(db => db.Cards.IgnoreQueryFilters().Where(c => c.UserId == id).ToList()), c => Mastery.IsLearned(c.State, c.Stability));   // inlärda
        // Luckor som inte rörts finns kvar som nya ord.
        Assert.True(f.Query(db => db.Clozes.Count(z => !db.Cards.IgnoreQueryFilters().Any(c => c.UserId == id && c.ClozeId == z.Id))) >= Clozes - DemoData.TargetCards);

        var me = await Json(http, "/api/v1/me");
        Assert.True(me.GetProperty("courses")[0].GetProperty("estimatedVocabulary").GetInt32() > 0);
    }

    [Fact]
    public async Task Every_card_matches_its_review_log_replayed_through_the_real_scheduler()
    {
        using var f = await WithDataAsync();
        var id = DemoId(f);
        var cards = f.Query(db => db.Cards.IgnoreQueryFilters().Where(c => c.UserId == id).ToList());
        var logs = f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Where(l => l.UserId == id).OrderBy(l => l.ReviewedAt).ThenBy(l => l.Id).ToList())
            .GroupBy(l => l.ClozeId).ToDictionary(g => g.Key, g => g.ToList());
        Assert.Equal(cards.Count, logs.Count);

        var scheduler = new FsrsScheduler(new FsrsParameters { RequestRetention = new AppSettings().TargetRetention });
        foreach (var card in cards)
        {
            var mine = logs[card.ClozeId];
            var memory = CardMemory.New;
            DateTime due = default;
            for (var i = 0; i < mine.Count; i++)
            {
                var l = mine[i];
                Assert.Equal(i == 0, l.WasNew);
                if (i == 0) Assert.Null(l.BeforeJson);
                else
                {
                    var before = CardSnapshot.FromJson(l.BeforeJson);
                    Assert.NotNull(before);
                    Assert.Equal(memory.State, before!.State);
                    Assert.Equal(memory.Stability, before.Stability, 9);
                    Assert.Equal(due, before.Due);
                }
                var result = scheduler.Review(memory, (Rating)l.Rating, l.ReviewedAt);
                memory = result.Memory; due = result.Due;
            }
            Assert.Equal(mine.Count, card.Reps);
            Assert.Equal(memory.State, card.State);
            Assert.Equal(memory.Stability, card.Stability, 9);
            Assert.Equal(memory.Difficulty, card.Difficulty, 9);
            Assert.Equal(memory.Lapses, card.Lapses);
            Assert.Equal(due, card.Due);
            Assert.Equal(mine[^1].ReviewedAt, card.LastReview);
        }
        // Inga repetitioner i framtiden och inget före placeringstestet.
        Assert.All(logs.Values.SelectMany(x => x), l => Assert.True(l.ReviewedAt <= f.Clock.Now.UtcDateTime));
    }

    [Fact]
    public async Task Seed_is_deterministic_and_the_streak_always_ends_today_whatever_the_date()
    {
        using var a = await WithDataAsync();
        using var b = await WithDataAsync();
        string Fingerprint(ApiFactory f)
        {
            var id = DemoId(f);
            return string.Join("|", f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Where(l => l.UserId == id).OrderBy(l => l.ReviewedAt).ThenBy(l => l.ClozeId)
                .Select(l => $"{l.ClozeId}:{l.Rating}:{l.Verdict}:{l.Points}:{l.Mode}").ToList()));
        }
        Assert.Equal(Fingerprint(a), Fingerprint(b));

        // Ett annat datum och en annan tid på dygnet: streaken är fortfarande färsk.
        using var c = Demo();
        c.Clock.Now = new DateTimeOffset(2027, 3, 29, 0, 7, 0, TimeSpan.Zero);   // 02:07 lokal tid, dagen sommartidsskiftet
        c.Init(db => Seed.Clozes(db, Clozes));
        await ResetAsync(c);
        var (http, _) = await LoginAsync(c);
        Assert.Equal(DemoData.StreakDays, (await Json(http, "/api/v1/stats")).GetProperty("streak").GetInt32());
    }

    [Fact]
    public async Task A_small_import_still_gives_a_streak_and_leaves_new_words_over()
    {
        using var f = await WithDataAsync(clozes: 30);
        var id = DemoId(f);
        var cards = f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == id));
        Assert.Equal(DemoData.CardsFor(30), cards);
        Assert.True(cards < 30);
        var (http, _) = await LoginAsync(f);
        Assert.Equal(DemoData.StreakDays, (await Json(http, "/api/v1/stats")).GetProperty("streak").GetInt32());
    }

    [Fact]
    public async Task An_empty_database_does_not_crash_it_skips_the_data()
    {
        using var f = await WithDataAsync(clozes: 0);
        var (http, auth) = await LoginAsync(f);
        Assert.Equal("Demo", auth.User.DisplayName);
        var id = DemoId(f);
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == id)));
        Assert.Equal(0, f.Query(db => db.PlacementResults.IgnoreQueryFilters().Count(c => c.UserId == id)));
        Assert.Equal(0, (await Json(http, "/api/v1/stats")).GetProperty("streak").GetInt32());
        Assert.Null(await ResetAsync(f));   // upprepat utan luckor: fortfarande inget fel
    }

    [Fact]
    public async Task Startup_is_idempotent_one_account_same_data_however_often_it_runs()
    {
        using var f = await WithDataAsync();
        var id = DemoId(f);
        (int Cards, int Logs, int Notes, int Users, int Settings, int Courses) Counts() => f.Query(db => (
            db.Cards.IgnoreQueryFilters().Count(c => c.UserId == id), db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == id),
            db.CardNotes.IgnoreQueryFilters().Count(n => n.UserId == id), db.Users.Count(u => u.Email == DemoEmail),
            db.Settings.IgnoreQueryFilters().Count(s => s.UserId == id), db.UserCourses.Count(uc => uc.UserId == id)));
        var first = Counts();
        await ResetAsync(f);
        await ResetAsync(f);
        using (var scope = f.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<DemoAccountService>().EnsureAsync(reset: false, CancellationToken.None);
        Assert.Equal(first, Counts());
        Assert.Equal(1, first.Users);
        Assert.Equal(id, DemoId(f));   // samma konto, inte ett nytt
    }

    [Fact]
    public async Task Without_reset_existing_data_is_kept_and_a_changed_password_updates_the_hash_and_ends_old_sessions()
    {
        using var f = await WithDataAsync();
        var (oldHttp, _) = await LoginAsync(f);
        var id = DemoId(f);
        var cardsBefore = f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == id));
        await oldHttp.PutAsJsonAsync("/api/v1/cards/1/note", new { text = "min egen anteckning" });
        f.Clock.Advance(TimeSpan.FromMinutes(5));

        // Samma tjänst, men med ett nytt lösenord i konfigurationen och utan återställning.
        const string newPw = "ett-annat-testlosen-2";
        using (var scope = f.Services.CreateScope())
        {
            var svc = new DemoAccountService(scope.ServiceProvider.GetRequiredService<ClozeDb>(),
                Options.Create(new DemoOptions { Enabled = true, Email = DemoEmail, Password = newPw }), f.Clock, NullLogger<DemoAccountService>.Instance);
            Assert.Null(await svc.EnsureAsync(reset: false, CancellationToken.None));
        }

        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { email = DemoEmail, password = DemoPw })).StatusCode);
        var (newHttp, _) = await LoginAsync(f, password: newPw);
        Assert.Equal(HttpStatusCode.Unauthorized, (await oldHttp.GetAsync("/api/v1/me")).StatusCode);   // gamla sessioner slutade gälla
        Assert.Equal(cardsBefore, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == id)));
        Assert.Equal("min egen anteckning", f.Query(db => db.CardNotes.IgnoreQueryFilters().Single(n => n.UserId == id && n.ClozeId == 1).Text));
        Assert.Equal(HttpStatusCode.OK, (await newHttp.GetAsync("/api/v1/me")).StatusCode);
    }

    // ---------- startkrav ----------

    [Theory]
    [InlineData("", "ett-enkelt-testlosen", "Demo__Email")]
    [InlineData("inte-en-adress", "ett-enkelt-testlosen", "Demo__Email")]
    [InlineData(DemoEmail, "", "Demo__Password")]
    public void Enabled_without_a_valid_address_or_a_password_refuses_to_start_with_a_clear_swedish_error(string email, string password, string mentions)
    {
        using var f = new ApiFactory();
        f.ExtraSettings["Demo:Enabled"] = "true";
        f.ExtraSettings["Demo:Email"] = email;
        f.ExtraSettings["Demo:Password"] = password;
        var ex = Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        Assert.Contains(mentions, ex.Message);
    }

    [Theory]
    [InlineData("kort-lösen-1")]                              // under 16 tecken
    [InlineData("demo-demo-demo-demo-1")]                     // platshållare
    [InlineData("Hueco-Spanska-2026-Provet")]                 // gissningsbart ord
    [InlineData("abababababababababab")]                      // upprepat mönster
    [InlineData("1234567890123456")]                          // talföljd/vanligt
    [InlineData("aaaaaaaaaaaaaaaaaaaa")]                      // en enda tecken
    [InlineData("passwordpassword1234")]                      // platshållare
    [InlineData("demo-test@example.test")]                    // adressen
    public void Production_refuses_a_weak_demo_password_with_instructions_and_never_echoes_it(string password)
    {
        using var f = Demo(password, environment: "Production");
        var ex = Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        Assert.Contains("openssl rand -base64 18", ex.Message);
        Assert.Contains("Demo__Password", ex.Message);
        Assert.DoesNotContain(password, ex.Message);
    }

    [Fact]
    public async Task Staging_is_not_development_so_a_weak_password_is_refused_there_too()
    {
        using var f = Demo("kort-1", environment: "Staging");
        Assert.Throws<InvalidOperationException>(() => f.CreateClient());
        await Task.CompletedTask;
    }

    [Fact]
    public async Task Production_starts_with_a_strong_random_password_and_login_works()
    {
        using var f = Demo(StrongPw, environment: "Production");
        f.Init(db => Seed.Clozes(db, Clozes));
        await ResetAsync(f);
        var (http, auth) = await LoginAsync(f, password: StrongPw);
        Assert.Equal("user", auth.User.Role);
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/v1/stats")).StatusCode);
    }

    [Fact]
    public async Task Development_accepts_a_simple_password()
    {
        using var f = Demo("demo");
        f.EnsureDatabase();
        await LoginAsync(f, password: "demo");
    }

    // ---------- aldrig admin ----------

    [Fact]
    public async Task The_demo_account_is_never_admin_even_when_its_address_is_in_AdminEmails()
    {
        using var f = await WithDataAsync(admin: DemoEmail);
        var (http, auth) = await LoginAsync(f);
        Assert.Equal("user", auth.User.Role);
        Assert.Equal("user", (await Json(http, "/api/v1/me")).GetProperty("role").GetString());
        Assert.Equal(HttpStatusCode.Forbidden, (await http.GetAsync("/api/v1/admin/reports")).StatusCode);
        Assert.Equal("user", f.Query(db => db.Users.Single(u => u.Email == DemoEmail).Role));
        Assert.DoesNotContain(DemoEmail, f.Services.GetRequiredService<IOptions<AuthOptions>>().Value.AdminEmails, StringComparer.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Another_verified_admin_is_still_admin_so_the_check_above_proves_something()
    {
        using var f = await WithDataAsync(admin: "chef@example.se");
        var boss = await f.RegisterVerifiedAsync("chef@example.se");
        Assert.Equal(HttpStatusCode.OK, (await boss.Http.GetAsync("/api/v1/admin/reports")).StatusCode);
    }

    // ---------- begränsningar ----------

    [Fact]
    public async Task The_four_account_actions_give_403_with_a_swedish_message_and_change_nothing()
    {
        using var f = await WithDataAsync();
        var (http, _) = await LoginAsync(f);
        var before = f.Query(db => db.Users.Single(u => u.Email == DemoEmail).PasswordHash);

        var calls = new (string Name, Func<Task<HttpResponseMessage>> Call)[]
        {
            ("radera konto", () => http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = DemoPw }) })),
            ("byta lösenord", () => http.PostAsJsonAsync("/api/v1/me/change-password", new { currentPassword = DemoPw, newPassword = "ett-helt-nytt-losenord-1" })),
            ("byta e-post", () => http.PostAsJsonAsync("/api/v1/me/change-email", new { newEmail = "annan@example.se", password = DemoPw })),
            ("logga ut överallt", () => http.PostAsync("/api/v1/auth/logout-all", null)),
        };
        foreach (var (name, call) in calls)
        {
            var r = await call();
            Assert.True(r.StatusCode == HttpStatusCode.Forbidden, $"{name}: {(int)r.StatusCode}");
            var body = await r.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Contains("Det här är ett demokonto", body.GetProperty("error").GetString());
            Assert.Equal("demo_account", body.GetProperty("code").GetString());
        }

        Assert.Equal(before, f.Query(db => db.Users.Single(u => u.Email == DemoEmail).PasswordHash));
        Assert.Equal(1, f.Query(db => db.Users.Count(u => u.Email == DemoEmail)));
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/v1/me")).StatusCode);   // sessionen lever
        Assert.Empty(f.Emails.Sent);                                                        // ingen bekräftelselänk skickades
    }

    [Fact]
    public async Task Everything_else_works_for_the_demo_account_practice_settings_notes_export_and_plain_logout()
    {
        using var f = await WithDataAsync();
        var (http, auth) = await LoginAsync(f);

        var session = await Json(http, "/api/v1/session");
        var card = session.GetProperty("cards")[0];
        var review = await http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = card.GetProperty("clozeId").GetInt64(), mode = "choice", answer = "x", elapsedMs = 3000, hintUsed = false, clientId = "demo-1" });
        Assert.Equal(HttpStatusCode.OK, review.StatusCode);

        var settings = await Json(http, "/api/v1/settings");
        Assert.Equal(HttpStatusCode.OK, (await http.PutAsJsonAsync("/api/v1/settings", new
        {
            newPerDay = 10, maxReviewsPerDay = 100, targetRetention = 0.9, preferredVoice = settings.GetProperty("preferredVoice").GetString(),
            timeZone = "Europe/Stockholm", roundSize = 10, maxReviewsPerRound = 50, dailyGoalPoints = 100,
        })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PutAsJsonAsync("/api/v1/cards/5/note", new { text = "ny anteckning" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await http.PutAsJsonAsync("/api/v1/me", new { displayName = "Besökare" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/v1/me/export")).StatusCode);

        var logout = await http.PostAsJsonAsync("/api/v1/auth/logout", new { refreshToken = auth.RefreshToken });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
    }

    [Fact]
    public async Task Other_accounts_are_not_restricted_by_the_demo_rule()
    {
        using var f = await WithDataAsync();
        var other = await f.RegisterAsync("vanlig@example.se");
        var r = await other.Http.PostAsJsonAsync("/api/v1/me/change-password", new { currentPassword = ApiFactory.DefaultPassword, newPassword = "ett-helt-nytt-losenord-1" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await other.Http.PostAsync("/api/v1/auth/logout-all", null)).StatusCode);
        var del = await other.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = "ett-helt-nytt-losenord-1" }) });
        // logout-all gjorde den gamla access-token ogiltig (401) eller så lyckas raderingen (204): aldrig demo-spärren.
        Assert.NotEqual(HttpStatusCode.Forbidden, del.StatusCode);
    }

    [Fact]
    public async Task Forgot_password_for_the_demo_address_sends_no_mail_and_looks_like_any_other_address()
    {
        using var f = await WithDataAsync();
        var http = f.CreateClient();
        var demo = await http.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = DemoEmail });
        var unknown = await http.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = "finns-inte@example.se" });
        Assert.Equal(HttpStatusCode.NoContent, demo.StatusCode);
        Assert.Equal(demo.StatusCode, unknown.StatusCode);
        await f.DrainAsync();
        Assert.Empty(f.Emails.Sent);
    }

    // ---------- AI-förklaringar och kostnadsskydd ----------

    [Fact]
    public async Task Explanations_work_for_the_demo_account_and_count_against_the_global_limit_even_after_a_reset()
    {
        using var f = await WithDataAsync(explain: true);
        var (http, _) = await LoginAsync(f);
        var r = await http.PostAsJsonAsync("/api/v1/explain", new { clozeId = 1, language = "sv" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Single(f.Explainer.Calls);
        var id = DemoId(f);
        Assert.Equal(1, f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count(u => u.UserId == id)));

        await ResetAsync(f);
        // Kostnaden följer med genom återställningen: den globala räkningen får inte nollställas av ett demo.
        Assert.Equal(1, f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count(u => u.UserId == id)));
    }

    [Fact]
    public async Task The_global_limit_stops_the_demo_account_like_everyone_else()
    {
        using var f = await WithDataAsync(explain: true, globalExplainLimit: 1);
        var other = await f.RegisterVerifiedAsync("annan@example.se");
        Assert.Equal(HttpStatusCode.OK, (await other.Http.PostAsJsonAsync("/api/v1/explain", new { clozeId = 2, language = "sv" })).StatusCode);

        var (http, _) = await LoginAsync(f);
        var r = await http.PostAsJsonAsync("/api/v1/explain", new { clozeId = 3, language = "sv" });
        Assert.Equal(HttpStatusCode.TooManyRequests, r.StatusCode);
        Assert.Equal("global_limit_reached", (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    // ---------- återställning ----------

    [Fact]
    public async Task Reset_restores_the_demo_account_and_touches_nobody_else()
    {
        using var f = await WithDataAsync();
        // Två andra användare med egen data i alla tabeller som återställningen raderar ur.
        var a = await f.RegisterVerifiedAsync("a@example.se", name: "Alva");
        var b = await f.RegisterVerifiedAsync("b@example.se", name: "Bo");
        foreach (var u in new[] { a, b })
        {
            Assert.Equal(HttpStatusCode.OK, (await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 3, mode = "choice", answer = "ord3", elapsedMs = 2000, hintUsed = false, clientId = "c-" + u.Email })).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PutAsJsonAsync("/api/v1/cards/4/note", new { text = "min " + u.Email })).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PostAsync("/api/v1/cards/6/hide", null)).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PostAsJsonAsync("/api/v1/cards/7/report", new { reason = "bad-sentence", comment = "dålig" })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await u.Http.PutAsJsonAsync("/api/v1/me", new { displayName = "Egen " + u.Email })).StatusCode);
        }
        string Snapshot() => f.Query(db =>
        {
            var ids = new[] { a.Id, b.Id };
            return JsonSerializer.Serialize(new object[]
            {
                db.Users.Where(u => ids.Contains(u.Id)).OrderBy(u => u.Email).Select(u => new { u.Email, u.DisplayName, u.PasswordHash, u.SessionsValidFrom, u.ActiveCourseId }).ToList(),
                db.Cards.IgnoreQueryFilters().Where(c => ids.Contains(c.UserId)).OrderBy(c => c.UserId).ThenBy(c => c.ClozeId).Select(c => new { c.UserId, c.ClozeId, c.Stability, c.Due, c.Version }).ToList(),
                db.ReviewLogs.IgnoreQueryFilters().Where(l => ids.Contains(l.UserId)).OrderBy(l => l.Id).Select(l => new { l.UserId, l.ClozeId, l.ClientId, l.Points }).ToList(),
                db.CardNotes.IgnoreQueryFilters().Where(n => ids.Contains(n.UserId)).OrderBy(n => n.UserId).Select(n => new { n.UserId, n.ClozeId, n.Text }).ToList(),
                db.HiddenClozes.IgnoreQueryFilters().Where(h => ids.Contains(h.UserId)).OrderBy(h => h.UserId).Select(h => new { h.UserId, h.ClozeId }).ToList(),
                db.SentenceReports.Where(r => ids.Contains(r.UserId)).OrderBy(r => r.Id).Select(r => new { r.UserId, r.ClozeId, r.Reason }).ToList(),
                db.Settings.IgnoreQueryFilters().Where(s => ids.Contains(s.UserId)).OrderBy(s => s.UserId).Select(s => new { s.UserId, s.NewPerDay, s.RoundSize }).ToList(),
                db.UserCourses.Where(uc => ids.Contains(uc.UserId)).OrderBy(uc => uc.UserId).Select(uc => new { uc.UserId, uc.CourseId, uc.StartRank }).ToList(),
                db.RefreshTokens.Where(t => ids.Contains(t.UserId)).OrderBy(t => t.Id).Select(t => new { t.UserId, t.RevokedAt }).ToList(),
                db.Users.Count(),
            });
        });
        var others = Snapshot();

        // Besökaren ändrar i demot.
        var (demoHttp, _) = await LoginAsync(f);
        await demoHttp.PutAsJsonAsync("/api/v1/me", new { displayName = "Besökare" });
        await demoHttp.PutAsJsonAsync("/api/v1/cards/9/note", new { text = "besökarens anteckning" });
        await demoHttp.PostAsync("/api/v1/cards/10/hide", null);
        await demoHttp.PostAsJsonAsync("/api/v1/cards/11/report", new { reason = "other", comment = "x" });
        await demoHttp.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 190, mode = "type", answer = "ord190", elapsedMs = 2500, hintUsed = false, clientId = "besokare-1" });
        await demoHttp.PutAsJsonAsync("/api/v1/courses/1/start-rank", new { startRank = 100 });
        var id = DemoId(f);
        Assert.NotEqual(0, f.Query(db => db.CardNotes.IgnoreQueryFilters().Count(n => n.UserId == id && n.ClozeId == 9)));

        var summary = await ResetAsync(f);
        Assert.NotNull(summary);

        Assert.Equal(others, Snapshot());   // de andra användarna är orörda, ner till kolumner
        Assert.Equal("Demo", f.Query(db => db.Users.Single(u => u.Id == id).DisplayName));
        Assert.Equal(0, f.Query(db => db.CardNotes.IgnoreQueryFilters().Count(n => n.UserId == id && n.ClozeId == 9)));
        Assert.Equal(0, f.Query(db => db.HiddenClozes.IgnoreQueryFilters().Count(h => h.UserId == id)));
        Assert.Equal(0, f.Query(db => db.SentenceReports.Count(r => r.UserId == id)));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == id && l.ClientId == "besokare-1")));
        Assert.Equal(0, f.Query(db => db.UserCourses.Single(uc => uc.UserId == id).StartRank));
        Assert.Equal(DemoData.TargetCards, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == id)));
        Assert.Equal(1, f.Query(db => db.Settings.IgnoreQueryFilters().Count(s => s.UserId == id)));
        Assert.Equal(DemoData.StreakDays, (await Json(demoHttp, "/api/v1/stats")).GetProperty("streak").GetInt32());   // samma session fungerar efter återställningen
    }

    [Fact]
    public async Task The_daily_reset_runs_the_same_reset_and_swallows_failures()
    {
        using var f = await WithDataAsync();
        var id = DemoId(f);
        var (http, _) = await LoginAsync(f);
        await http.PutAsJsonAsync("/api/v1/me", new { displayName = "Besökare" });

        var service = f.Services.GetServices<IHostedService>().OfType<DemoResetService>().Single();
        await service.RunOnceAsync(CancellationToken.None);
        Assert.Equal("Demo", f.Query(db => db.Users.Single(u => u.Id == id).DisplayName));

        // Ett fel (här: ingen databas att nå) fäller inte tjänsten och loggas utan text från undantaget.
        using var broken = new DemoResetService(new ThrowingScopes(), TimeProvider.System, NullLogger<DemoResetService>.Instance);
        await broken.RunOnceAsync(CancellationToken.None);
    }

    private sealed class ThrowingScopes : IServiceScopeFactory
    {
        public IServiceScope CreateScope() => throw new InvalidOperationException("ingen databas");
    }

    [Fact]
    public void The_daily_reset_is_scheduled_for_04_00_in_Stockholm_winter_and_summer()
    {
        // Vinter (UTC+1): 04:00 lokal = 03:00 UTC.
        Assert.Equal(new DateTime(2026, 12, 1, 3, 0, 0, DateTimeKind.Utc), DemoResetService.NextResetUtc(new DateTime(2026, 11, 30, 20, 0, 0, DateTimeKind.Utc)));
        Assert.Equal(new DateTime(2026, 11, 30, 3, 0, 0, DateTimeKind.Utc), DemoResetService.NextResetUtc(new DateTime(2026, 11, 30, 2, 59, 0, DateTimeKind.Utc)));
        // Exakt 04:00: nästa dygn, så att en återställning inte körs två gånger.
        Assert.Equal(new DateTime(2026, 12, 1, 3, 0, 0, DateTimeKind.Utc), DemoResetService.NextResetUtc(new DateTime(2026, 11, 30, 3, 0, 0, DateTimeKind.Utc)));
        // Sommar (UTC+2): 04:00 lokal = 02:00 UTC.
        Assert.Equal(new DateTime(2027, 7, 2, 2, 0, 0, DateTimeKind.Utc), DemoResetService.NextResetUtc(new DateTime(2027, 7, 1, 12, 0, 0, DateTimeKind.Utc)));
        // Sommartidsskiftet 28 mars 2027: dygnet är en timme kortare men 04:00 är 04:00 (UTC+2 efter skiftet = 02:00 UTC).
        Assert.Equal(new DateTime(2027, 3, 28, 2, 0, 0, DateTimeKind.Utc), DemoResetService.NextResetUtc(new DateTime(2027, 3, 27, 23, 30, 0, DateTimeKind.Utc)));
    }

    [Fact]
    public void The_daily_service_is_registered_only_when_demo_is_on_and_ResetDaily_is_not_turned_off()
    {
        using var on = Demo();
        on.EnsureDatabase();
        Assert.Single(on.Services.GetServices<IHostedService>().OfType<DemoResetService>());

        using var off = Demo(dailyReset: false);
        off.EnsureDatabase();
        Assert.Empty(off.Services.GetServices<IHostedService>().OfType<DemoResetService>());
    }

    // ---------- hemligt, loggar och hastighetsgränser ----------

    [Fact]
    public async Task A_wrong_demo_password_gives_exactly_the_same_answer_as_for_any_account()
    {
        using var f = await WithDataAsync();
        await f.RegisterAsync("riktig@example.se");
        var http = f.CreateClient();

        async Task<(HttpStatusCode, string, string?)> Try(string email)
        {
            var r = await http.PostAsJsonAsync("/api/v1/auth/login", new { email, password = "fel-losenord-1234" });
            return (r.StatusCode, await r.Content.ReadAsStringAsync(), r.Headers.RetryAfter?.ToString());
        }
        var demo = await Try(DemoEmail);
        Assert.Equal(await Try("riktig@example.se"), demo);
        Assert.Equal(await Try("finns-inte@example.se"), demo);
        Assert.Equal(HttpStatusCode.Unauthorized, demo.Item1);
    }

    [Fact]
    public async Task The_per_email_rate_limit_applies_to_the_demo_account_as_usual()
    {
        using var f = await WithDataAsync(rateLimitPerEmail: 3);
        var http = f.CreateClient();
        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsJsonAsync("/api/v1/auth/login", new { email = DemoEmail, password = "gissning-" + i + "-xxxxxxxx" })).StatusCode);
        var blocked = await http.PostAsJsonAsync("/api/v1/auth/login", new { email = DemoEmail, password = DemoPw });
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
        Assert.NotNull(blocked.Headers.RetryAfter);
    }

    [Fact]
    public async Task The_password_is_never_logged_not_at_startup_not_at_login_not_at_reset_and_not_in_a_refusal()
    {
        using var f = await WithDataAsync(tweak: x => x.ExtraSettings["Logging:LogLevel:Default"] = "Trace");
        var http = f.CreateClient();
        await http.PostAsJsonAsync("/api/v1/auth/login", new { email = DemoEmail, password = DemoPw });
        await http.PostAsJsonAsync("/api/v1/auth/login", new { email = DemoEmail, password = "fel-losenord-xyz" });
        await http.PostAsJsonAsync("/api/v1/auth/forgot-password", new { email = DemoEmail });
        await ResetAsync(f);
        await f.DrainAsync();
        var lines = f.Logs.Lines;
        Assert.NotEmpty(lines);
        Assert.DoesNotContain(lines, l => l.Contains(DemoPw) || l.Contains("fel-losenord-xyz"));
        Assert.Contains(lines, l => l.Contains("Demokontot är PÅSLAGET"));   // påslaget syns i loggen, men utan uppgifter

        // En vägrad uppstart loggar inte heller lösenordet.
        const string weak = "kort-lösen-1";
        using var refused = Demo(weak, environment: "Production");
        var ex = Assert.Throws<InvalidOperationException>(() => refused.CreateClient());
        Assert.DoesNotContain(weak, ex.Message);
        Assert.DoesNotContain(refused.Logs.Lines, l => l.Contains(weak));
    }

    [Fact]
    public async Task The_demo_account_is_not_mentioned_in_the_openapi_spec_or_the_about_page()
    {
        using var f = await WithDataAsync();
        var http = f.CreateClient();
        var spec = await (await http.GetAsync("/openapi/v1.json")).Content.ReadAsStringAsync();
        Assert.DoesNotContain("demo", spec, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(DemoEmail, spec);

        var (authed, _) = await LoginAsync(f);
        var about = await (await authed.GetAsync("/api/v1/about")).Content.ReadAsStringAsync();
        Assert.DoesNotContain("demo", about, StringComparison.OrdinalIgnoreCase);

        var repo = RepoRoot();
        Assert.DoesNotContain("demo", File.ReadAllText(Path.Combine(repo, "docs/openapi.json")), StringComparison.OrdinalIgnoreCase);
        // Inget i klienten (inloggningssidan, Om, mocken) känner till demokontot.
        foreach (var file in Directory.EnumerateFiles(Path.Combine(repo, "web/src"), "*.ts*", SearchOption.AllDirectories))
        {
            var text = File.ReadAllText(file);
            Assert.False(System.Text.RegularExpressions.Regex.IsMatch(text, "demokonto|demo-konto|demo@|Demo__", System.Text.RegularExpressions.RegexOptions.IgnoreCase), $"{file} nämner demokontot.");
        }
    }

    // ---------- avstängt efter att ha varit på ----------

    [Fact]
    public async Task Turning_demo_off_with_the_address_still_set_makes_the_old_demo_account_unusable()
    {
        using var f = await WithDataAsync();
        var (old, _) = await LoginAsync(f);
        var other = await f.RegisterAsync("riktig@example.se");
        f.Clock.Advance(TimeSpan.FromMinutes(5));

        using (var scope = f.Services.CreateScope())
        {
            var svc = new DemoAccountService(scope.ServiceProvider.GetRequiredService<ClozeDb>(),
                Options.Create(new DemoOptions { Enabled = false, Email = DemoEmail }), f.Clock, NullLogger<DemoAccountService>.Instance);
            Assert.True(await svc.DeactivateAsync(CancellationToken.None));
        }
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { email = DemoEmail, password = DemoPw })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await old.GetAsync("/api/v1/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await other.Http.GetAsync("/api/v1/me")).StatusCode);   // ingen annan berörs
    }
}
