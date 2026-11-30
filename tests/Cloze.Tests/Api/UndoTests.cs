using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>E1-07: ångra senaste svaret.</summary>
public class UndoTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }

    private static Task<HttpResponseMessage> Answer(HttpClient h, long id, string? answer, string clientId, string mode = "type") =>
        h.PostAsJsonAsync("/api/v1/reviews", new { clozeId = id, mode, answer, elapsedMs = 6000, clientId });

    private static Task<HttpResponseMessage> Undo(HttpClient h, string clientId) => h.PostAsync($"/api/v1/reviews/{clientId}/undo", null);

    [Fact]
    public async Task Undoing_the_first_answer_on_a_new_card_removes_the_card_and_the_log_and_the_points()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();

        Assert.Equal(HttpStatusCode.OK, (await Answer(http, id, c.GetProperty("answer").GetString(), "u1")).StatusCode);
        Assert.Equal(1, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));

        Assert.Equal(HttpStatusCode.NoContent, (await Undo(http, "u1")).StatusCode);
        Assert.Equal(0, f.Query(db => db.Cards.IgnoreQueryFilters().Count()));
        Assert.Equal(0, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        // Kortet är nytt igen och kommer tillbaka i nästa runda.
        Assert.Equal(id, J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0].GetProperty("clozeId").GetInt64());
    }

    [Fact]
    public async Task Undoing_a_repeat_restores_the_exact_previous_schedule()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();
        var right = c.GetProperty("answer").GetString();

        await Answer(http, id, right, "first");
        f.Clock.Advance(TimeSpan.FromDays(3));
        var before = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single());

        await Answer(http, id, "fel", "second");                               // lapse
        var changed = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single());
        Assert.NotEqual(before.Stability, changed.Stability);

        Assert.Equal(HttpStatusCode.NoContent, (await Undo(http, "second")).StatusCode);
        var after = f.Query(db => db.Cards.IgnoreQueryFilters().AsNoTracking().Single());
        Assert.Equal(before.State, after.State);
        Assert.Equal(before.Stability, after.Stability);
        Assert.Equal(before.Difficulty, after.Difficulty);
        Assert.Equal(before.Due, after.Due);
        Assert.Equal(before.LastReview, after.LastReview);
        Assert.Equal(before.Reps, after.Reps);
        Assert.Equal(before.Lapses, after.Lapses);
        Assert.True(after.Version > changed.Version);                          // versionsnumret går aldrig bakåt
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));   // bara det första svaret finns kvar
    }

    [Fact]
    public async Task Only_the_latest_answer_can_be_undone_and_only_once()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();
        var right = c.GetProperty("answer").GetString();

        await Answer(http, id, right, "a");
        f.Clock.Advance(TimeSpan.FromSeconds(30));
        await Answer(http, id, right, "b");

        Assert.Equal(HttpStatusCode.Conflict, (await Undo(http, "a")).StatusCode);        // "b" kom efter
        Assert.Equal(HttpStatusCode.NoContent, (await Undo(http, "b")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Undo(http, "b")).StatusCode);        // redan ångrat
        Assert.Equal(HttpStatusCode.NoContent, (await Undo(http, "a")).StatusCode);       // nu är "a" det senaste
    }

    [Fact]
    public async Task It_is_too_late_after_the_window_and_unknown_ids_are_404()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        await Answer(http, c.GetProperty("clozeId").GetInt64(), "x", "late");

        f.Clock.Advance(Cloze.Api.Services.ReviewService.UndoWindow + TimeSpan.FromSeconds(1));
        Assert.Equal(HttpStatusCode.Conflict, (await Undo(http, "late")).StatusCode);
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
        Assert.Equal(HttpStatusCode.NotFound, (await Undo(http, "finns-inte")).StatusCode);
    }

    [Fact]
    public async Task Marking_a_card_as_known_after_the_answer_blocks_the_undo()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();
        await Answer(http, id, "fel", "k1");
        f.Clock.Advance(TimeSpan.FromSeconds(5));
        Assert.Equal(HttpStatusCode.OK, (await http.PostAsync($"/api/v1/cards/{id}/known", null)).StatusCode);

        Assert.Equal(HttpStatusCode.Conflict, (await Undo(http, "k1")).StatusCode);       // "kan redan" ska inte skrivas över
        Assert.True(f.Query(db => db.Cards.IgnoreQueryFilters().Single().Stability) >= 60);
    }

    [Fact]
    public async Task Users_cannot_undo_each_others_answers()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        var c = J(await a.Http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        await Answer(a.Http, c.GetProperty("clozeId").GetInt64(), c.GetProperty("answer").GetString(), "mine");

        Assert.Equal(HttpStatusCode.NotFound, (await Undo(b.Http, "mine")).StatusCode);
        Assert.Equal(1, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }

    [Fact]
    public async Task Old_log_rows_without_a_snapshot_cannot_be_undone_for_repeats_but_do_not_crash()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterAsync()).Http;
        var c = J(await http.GetAsync("/api/v1/session?mode=type&size=1")).GetProperty("cards")[0];
        var id = c.GetProperty("clozeId").GetInt64();
        await Answer(http, id, c.GetProperty("answer").GetString(), "first");
        f.Clock.Advance(TimeSpan.FromDays(2));
        await Answer(http, id, c.GetProperty("answer").GetString(), "second");
        f.Query(db => db.Database.ExecuteSqlRaw("UPDATE \"ReviewLogs\" SET \"BeforeJson\" = NULL"));

        Assert.Equal(HttpStatusCode.Conflict, (await Undo(http, "second")).StatusCode);
        Assert.Equal(2, f.Query(db => db.ReviewLogs.IgnoreQueryFilters().Count()));
    }
}
