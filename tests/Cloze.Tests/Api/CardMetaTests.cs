using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

public class CardMetaTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static Task<HttpResponseMessage> Note(HttpClient h, long id, string? text) => h.PutAsJsonAsync($"/api/v1/cards/{id}/note", new { text });
    private static Task<HttpResponseMessage> Report(HttpClient h, long id, string reason, string? comment = null) =>
        h.PostAsJsonAsync($"/api/v1/cards/{id}/report", new { reason, comment });
    private static List<long> SessionIds(HttpClient h, string query = "mode=type&size=50") =>
        J(Blocking.Run(() => h.GetAsync($"/api/v1/session?{query}"))).GetProperty("cards").EnumerateArray().Select(c => c.GetProperty("clozeId").GetInt64()).ToList();

    // ---------- rapportera ett ord som saknas i ordboken (ADR 0023) ----------

    [Fact]
    public async Task Reporting_an_unknown_word_is_saved_with_the_word_as_comment_and_does_not_hide_the_sentence()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var before = SessionIds(http);

        Assert.Equal(HttpStatusCode.NoContent, (await Report(http, 1, "unknown-word", "lingotes")).StatusCode);

        Assert.Equal(("unknown-word", "lingotes"), f.Query(db => db.SentenceReports.IgnoreQueryFilters().Select(r => new { r.Reason, r.Comment }).AsEnumerable().Select(r => (r.Reason, r.Comment!)).Single()));
        Assert.Equal(0, f.Query(db => db.HiddenClozes.IgnoreQueryFilters().Count()));   // meningen är bra: bara ordboken saknar ordet
        Assert.Equal(before, SessionIds(http));
    }

    // ---------- anteckningar ----------

    [Fact]
    public async Task A_note_is_saved_shown_on_the_card_updated_and_deleted_by_saving_it_empty()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;

        Assert.Equal(JsonValueKind.Null, J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("note").ValueKind);

        Assert.Equal(HttpStatusCode.NoContent, (await Note(http, 1, "  quiero = jag vill  ")).StatusCode);
        Assert.Equal("quiero = jag vill", J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("note").GetString());   // trimmad

        await Note(http, 1, "ny text");
        Assert.Equal("ny text", J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("note").GetString());
        Assert.Equal(1, f.Query(db => db.CardNotes.IgnoreQueryFilters().Count()));        // uppdaterad, inte dubblerad

        await Note(http, 1, "   ");
        Assert.Equal(0, f.Query(db => db.CardNotes.IgnoreQueryFilters().Count()));
        Assert.Equal(JsonValueKind.Null, J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("note").ValueKind);
    }

    [Fact]
    public async Task Notes_are_private_limited_to_500_characters_and_need_a_known_sentence()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 2));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");

        await Note(a.Http, 1, "min hemliga anteckning");
        var seenByB = J(await b.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        Assert.Equal(JsonValueKind.Null, seenByB.GetProperty("note").ValueKind);

        Assert.Equal(HttpStatusCode.NoContent, (await Note(a.Http, 2, new string('x', 500))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Note(a.Http, 2, new string('x', 501))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Note(a.Http, 424242, "x")).StatusCode);
    }

    [Fact]
    public async Task A_note_also_follows_the_card_in_hard_practice_and_due_rounds()
    {
        using var f = new ApiFactory();
        var user = await f.RegisterAsync();
        f.Init(db =>
        {
            Seed.Clozes(db, 3);
            var now = f.Clock.Now.UtcDateTime;
            db.Cards.Add(new Card { UserId = user.Id, ClozeId = 1, State = CardState.Review, Stability = 5, Difficulty = 9, Due = now.AddDays(-1), LastReview = now.AddDays(-5), Reps = 4, Lapses = 2 });
        });
        await Note(user.Http, 1, "svårt ord");

        var due = J(await user.Http.GetAsync("/api/v1/session?mode=type&size=5")).GetProperty("cards").EnumerateArray().First(c => c.GetProperty("clozeId").GetInt64() == 1);
        var hard = J(await user.Http.GetAsync("/api/v1/session?mode=type&focus=hard")).GetProperty("cards")[0];
        Assert.Equal("svårt ord", due.GetProperty("note").GetString());
        Assert.Equal("svårt ord", hard.GetProperty("note").GetString());
    }

    // ---------- dölj ----------

    [Fact]
    public async Task A_hidden_sentence_disappears_from_rounds_and_counts_and_comes_back_when_unhidden()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 5));
        var http = (await f.RegisterAsync()).Http;
        Assert.Contains(1L, SessionIds(http));
        var before = J(await http.GetAsync("/api/v1/stats")).GetProperty("today").GetProperty("newRemaining").GetInt32();

        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsync("/api/v1/cards/1/hide", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsync("/api/v1/cards/1/hide", null)).StatusCode);   // idempotent
        Assert.DoesNotContain(1L, SessionIds(http));
        Assert.Equal(before - 1, J(await http.GetAsync("/api/v1/stats")).GetProperty("today").GetProperty("newRemaining").GetInt32());
        Assert.Equal(1, f.Query(db => db.HiddenClozes.IgnoreQueryFilters().Count()));

        var list = J(await http.GetAsync("/api/v1/cards/hidden"));
        Assert.Equal(1, list.GetArrayLength());
        Assert.Equal("ord1", list[0].GetProperty("answer").GetString());
        Assert.Equal("Yo quiero ", list[0].GetProperty("before").GetString());

        Assert.Equal(HttpStatusCode.NoContent, (await http.DeleteAsync("/api/v1/cards/1/hide")).StatusCode);
        Assert.Contains(1L, SessionIds(http));
        Assert.Empty(J(await http.GetAsync("/api/v1/cards/hidden")).EnumerateArray());
    }

    [Fact]
    public async Task A_hidden_due_card_is_not_served_but_keeps_its_history_and_hiding_is_per_user()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 4));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        foreach (var u in new[] { a, b })
            await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "fel", elapsedMs = 1000 });
        f.Clock.Advance(TimeSpan.FromDays(3));

        await a.Http.PostAsync("/api/v1/cards/1/hide", null);
        Assert.DoesNotContain(1L, SessionIds(a.Http));
        Assert.Contains(1L, SessionIds(b.Http));                                                  // B ser det som vanligt
        Assert.Equal(1, f.Query(db => db.Cards.IgnoreQueryFilters().Count(c => c.UserId == a.Id && c.ClozeId == 1)));   // historiken finns kvar
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count(l => l.UserId == a.Id)));
    }

    [Fact]
    public async Task Hiding_an_unknown_sentence_is_404()
    {
        using var f = new ApiFactory();
        var http = (await f.RegisterAsync()).Http;
        Assert.Equal(HttpStatusCode.NotFound, (await http.PostAsync("/api/v1/cards/424242/hide", null)).StatusCode);
    }

    // ---------- rapportera ----------

    [Fact]
    public async Task Reporting_stores_the_report_and_hides_the_sentence_for_the_reporter()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var u = await f.RegisterAsync();

        Assert.Equal(HttpStatusCode.NoContent, (await Report(u.Http, 2, "wrong-translation", "  Fel översättning  ")).StatusCode);
        var r = f.Query(db => db.SentenceReports.Single());
        Assert.Equal((u.Id, 2L, "wrong-translation", "Fel översättning"), (r.UserId, r.ClozeId, r.Reason, r.Comment));
        Assert.False(r.Resolved);
        Assert.DoesNotContain(2L, SessionIds(u.Http));
    }

    [Theory]
    [InlineData("bad-sentence")]
    [InlineData("wrong-translation")]
    [InlineData("wrong-audio")]
    [InlineData("other")]
    public async Task All_documented_reasons_are_accepted(string reason)
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 2));
        Assert.Equal(HttpStatusCode.NoContent, (await Report((await f.RegisterAsync()).Http, 1, reason)).StatusCode);
    }

    [Fact]
    public async Task Bad_reports_are_rejected_and_the_daily_limit_protects_the_admin_list()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 25));
        var http = (await f.RegisterAsync()).Http;

        Assert.Equal(HttpStatusCode.BadRequest, (await Report(http, 1, "inte-en-orsak")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/v1/cards/1/report", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Report(http, 1, "other", new string('x', 301))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Report(http, 424242, "other")).StatusCode);

        for (var id = 1; id <= 20; id++) Assert.Equal(HttpStatusCode.NoContent, (await Report(http, id, "bad-sentence")).StatusCode);
        var blocked = await Report(http, 21, "bad-sentence");
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
        Assert.Equal("limit_reached", (await blocked.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        f.Clock.Advance(TimeSpan.FromHours(25));
        Assert.Equal(HttpStatusCode.NoContent, (await Report(http, 21, "bad-sentence")).StatusCode);
    }

    // ---------- administratör ----------

    [Fact]
    public async Task The_admin_area_is_closed_to_normal_users_and_anonymous_requests()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        f.Init(db => Seed.Clozes(db, 2));
        var user = await f.RegisterAsync("vanlig@example.se");

        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.GetAsync("/api/v1/admin/reports")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.PostAsync("/api/v1/admin/reports/1/resolve", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.Http.PutAsJsonAsync("/api/v1/admin/clozes/1/disabled", new { disabled = true })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/v1/admin/reports")).StatusCode);
        Assert.Equal("user", user.Auth.User.Role);
    }

    [Fact]
    public async Task An_admin_sees_reports_grouped_per_sentence_resolves_them_and_can_disable_a_sentence_for_everyone()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        f.Init(db => Seed.Clozes(db, 4));
        var admin = await f.RegisterAsync("admin@example.se");
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        Assert.Equal("user", admin.Auth.User.Role);       // obekräftad adress: ingen admin ännu
        await f.VerifyEmailAsync("admin@example.se");
        Assert.Equal("admin", (await admin.Http.GetFromJsonAsync<JsonElement>("/api/v1/me")).GetProperty("role").GetString());

        await Report(a.Http, 2, "wrong-translation", "Fel översättning");
        await Report(b.Http, 2, "bad-sentence", "Konstig mening");
        await Report(b.Http, 3, "wrong-audio");

        var list = J(await admin.Http.GetAsync("/api/v1/admin/reports")).EnumerateArray().ToList();
        Assert.Equal([2L, 3L], list.Select(r => r.GetProperty("clozeId").GetInt64()).ToArray());      // flest rapporter först
        var top = list[0];
        Assert.Equal(2, top.GetProperty("reports").GetInt32());
        Assert.Equal("Yo quiero ____, por favor.", top.GetProperty("sentenceWithGap").GetString());
        Assert.Equal("ord2", top.GetProperty("answer").GetString());
        Assert.Equal(1, top.GetProperty("reasons").GetProperty("wrong-translation").GetInt32());
        Assert.Equal(2, top.GetProperty("comments").GetArrayLength());
        Assert.False(top.GetProperty("disabled").GetBoolean());

        // Avstängd: borta för ALLA (även de som inte rapporterat), och rapporterna räknas som hanterade.
        var c = await f.RegisterAsync("c@example.se");
        Assert.Contains(2L, SessionIds(c.Http));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.PutAsJsonAsync("/api/v1/admin/clozes/2/disabled", new { disabled = true })).StatusCode);
        Assert.DoesNotContain(2L, SessionIds(c.Http));
        Assert.DoesNotContain(2L, J(await admin.Http.GetAsync("/api/v1/admin/reports")).EnumerateArray().Select(r => r.GetProperty("clozeId").GetInt64()));
        Assert.Contains(2L, J(await admin.Http.GetAsync("/api/v1/admin/reports?resolved=true")).EnumerateArray().Select(r => r.GetProperty("clozeId").GetInt64()));

        // Slå på igen.
        await admin.Http.PutAsJsonAsync("/api/v1/admin/clozes/2/disabled", new { disabled = false });
        Assert.Contains(2L, SessionIds(c.Http));

        // Lös utan att stänga av.
        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.PostAsync("/api/v1/admin/reports/3/resolve", null)).StatusCode);
        Assert.Empty(J(await admin.Http.GetAsync("/api/v1/admin/reports")).EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, (await admin.Http.PutAsJsonAsync("/api/v1/admin/clozes/424242/disabled", new { disabled = true })).StatusCode);
    }

    [Fact]
    public async Task Disabled_sentences_are_also_left_out_of_placement_new_counts_and_hard_practice()
    {
        using var f = new ApiFactory { AdminEmail = "admin@example.se" };
        f.Init(db => { Seed.Clozes(db, 3); db.Clozes.Find(1L)!.Disabled = true; });
        var user = await f.RegisterAsync("admin@example.se");

        Assert.DoesNotContain(1L, SessionIds(user.Http));
        Assert.Equal(2, J(await user.Http.GetAsync("/api/v1/stats")).GetProperty("today").GetProperty("newRemaining").GetInt32());
        Assert.DoesNotContain(J(await user.Http.GetAsync("/api/v1/placement")).GetProperty("items").EnumerateArray(), i => i.GetProperty("clozeId").GetInt64() == 1);
    }

    // ---------- export och radering ----------

    [Fact]
    public async Task The_export_contains_everything_the_user_has_created_and_deletion_removes_it_all()
    {
        using var f = new ApiFactory { ExplainerEnabled = true };
        f.Init(db => Seed.Clozes(db, 6));
        var u = await f.RegisterVerifiedAsync();
        await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "ord1", elapsedMs = 2000 });
        await Note(u.Http, 1, "anteckning");
        await u.Http.PostAsync("/api/v1/cards/2/hide", null);
        await Report(u.Http, 3, "other", "kommentar");
        await u.Http.PostAsJsonAsync("/api/v1/explain", new { clozeId = 1, language = "sv" });
        var items = J(await u.Http.GetAsync("/api/v1/placement")).GetProperty("items").EnumerateArray().Select(i => new { clozeId = i.GetProperty("clozeId").GetInt64(), answer = "x" }).ToList();
        if (items.Count > 0) await u.Http.PostAsJsonAsync("/api/v1/placement/results", new { answers = items });

        var export = J(await u.Http.GetAsync("/api/v1/me/export"));
        Assert.Equal(1, export.GetProperty("cards").GetArrayLength());
        Assert.Equal(1, export.GetProperty("reviews").GetArrayLength());
        Assert.Equal("anteckning", export.GetProperty("notes")[0].GetProperty("text").GetString());
        Assert.Contains(2L, export.GetProperty("hiddenClozeIds").EnumerateArray().Select(x => x.GetInt64()));
        Assert.Contains(export.GetProperty("reports").EnumerateArray(), r => r.GetProperty("comment").GetString() == "kommentar");
        Assert.Equal(1, export.GetProperty("llmUsage").GetArrayLength());
        Assert.Equal(items.Count > 0 ? 1 : 0, export.GetProperty("placementResults").GetArrayLength());

        var del = await u.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(0, f.Query(db => db.CardNotes.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.HiddenClozes.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.SentenceReports.Count()));
        Assert.Equal(0, f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.PlacementResults.IgnoreQueryFilters().Count()));
    }
}
