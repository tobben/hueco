using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Core.Grading;
using Cloze.Data;
using Xunit;
using static Cloze.Tests.Core.AccuracyTests;

namespace Cloze.Tests.Api;

/// <summary>
/// ADR 0020: samma svarshistorik ger samma procent i Veckorapporten, Svaga punkter (/stats/grammar) och Dina vanligaste fel (/stats/errors).
/// Loggraderna kommer från de delade fallen (tests/shared/accuracy-cases.json) och körs genom alla tre endpoints.
/// Klockan står på söndag 29 november 2026 (veckan 23–29 november), så raderna ligger i veckan och i båda felfönstren.
/// </summary>
public class AccuracyConsistencyTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return Blocking.Run(() => r.Content.ReadFromJsonAsync<JsonElement>()); }
    private static readonly DateTime Noon = new(2026, 11, 29, 12, 0, 0, DateTimeKind.Utc);

    /// <summary>Lucka 1 är en vanlig lucka, lucka 11 en grammatiklucka (pretérito), lucka 404 finns inte (en borttagen lucka räknas som vanlig).</summary>
    private static void Seeded(ClozeDb db)
    {
        Seed.Clozes(db, 12);
        db.Clozes.Local.Single(c => c.Id == 11).GrammarTag = "preteritum";
    }

    private static void Log(ApiFactory f, Guid userId, IEnumerable<Row> rows, int daysAgo = 0) =>
        f.Query(db =>
        {
            var i = 0;
            foreach (var r in rows)
                for (var k = 0; k < r.N; k++)
                {
                    var ok = r.Verdict is "correct" or "alternative" or "accent";
                    db.ReviewLogs.Add(new ReviewLog
                    {
                        UserId = userId, CourseId = Course.SpanishFromEnglishId, ClozeId = r.Gap == "grammar" ? 11 : r.Gap == "gone" ? 404 : 1, Mode = "type", Rating = ok ? 3 : 1,
                        Verdict = r.Verdict, ReviewedAt = Noon.AddDays(-daysAgo).AddMinutes(i++), Points = ok ? 4 : 0,
                    });
                }
            db.SaveChanges();
            return 0;
        });

    [Fact]
    public async Task The_same_answer_history_gives_the_same_percent_in_week_weak_points_and_errors()
    {
        foreach (var h in Load().Histories)
        {
            using var f = new ApiFactory();
            f.Init(Seeded);
            var u = await f.RegisterAsync();
            Log(f, u.Id, h.Rows);

            var week = J(await u.Http.GetAsync("/api/v1/stats/week"));
            var errors = J(await u.Http.GetAsync("/api/v1/stats/errors?days=30"));
            var weak = J(await u.Http.GetAsync("/api/v1/stats/grammar")).EnumerateArray().ToList();

            int? Pct(JsonElement e, string name) => e.GetProperty(name).ValueKind == JsonValueKind.Null ? null : e.GetProperty(name).GetInt32();
            Assert.True(h.All.Pct == Pct(week, "accuracyPct"), $"{h.Name}: veckan");
            Assert.True(h.All.Pct == Pct(errors, "accuracyPct"), $"{h.Name}: felstatistiken");
            Assert.Equal(h.All.Answers, week.GetProperty("answers").GetInt32());
            Assert.Equal(h.All.Answers, errors.GetProperty("answers").GetInt32());
            Assert.Equal(h.All.Nearly, week.GetProperty("nearly").GetInt32());
            Assert.Equal(h.All.Nearly, errors.GetProperty("nearly").GetInt32());

            if (h.Grammar is null) Assert.True(weak.Count == 0, $"{h.Name}: inga svaga punkter");
            else
            {
                var w = Assert.Single(weak);
                Assert.True((h.Grammar.Answers, h.Grammar.Right, h.Grammar.Nearly, h.Grammar.Pct)
                    == (w.GetProperty("answers").GetInt32(), w.GetProperty("correct").GetInt32(), w.GetProperty("nearly").GetInt32(), w.GetProperty("accuracyPct").GetInt32()), $"{h.Name}: svaga punkter");
            }
            // Där alla svar är grammatiksvar är tre siffror samma siffra.
            if (h.Rows.All(r => r.Gap == "grammar") && h.Grammar is not null)
                Assert.True(Pct(week, "accuracyPct") == Pct(errors, "accuracyPct") && Pct(week, "accuracyPct") == h.Grammar.Pct, $"{h.Name}: samma procent överallt");
        }
    }

    [Fact]
    public async Task A_log_row_whose_cloze_is_gone_counts_as_a_plain_cloze_everywhere()
    {
        using var f = new ApiFactory();
        f.Init(Seeded);
        var u = await f.RegisterAsync();
        // Fem svar på en saknad lucka: saknad accent är rätt (vanlig lucka), stavfel nästan.
        Log(f, u.Id, [new Row("accent", "gone", 3), new Row("almost", "gone", 1), new Row("wrong", "gone", 1)]);
        var week = J(await u.Http.GetAsync("/api/v1/stats/week"));
        var errors = J(await u.Http.GetAsync("/api/v1/stats/errors"));
        Assert.Equal((60, 1), (week.GetProperty("accuracyPct").GetInt32(), week.GetProperty("nearly").GetInt32()));
        Assert.Equal((60, 1), (errors.GetProperty("accuracyPct").GetInt32(), errors.GetProperty("nearly").GetInt32()));
    }

    [Fact]
    public async Task Each_window_counts_only_its_own_answers_and_never_another_users()
    {
        using var f = new ApiFactory();
        f.Init(Seeded);
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        Log(f, a.Id, [new Row("correct", "freq", 5)]);                    // i veckan
        Log(f, a.Id, [new Row("wrong", "freq", 5)], daysAgo: 10);         // före veckan, men inom 30 dagar
        Log(f, b.Id, [new Row("wrong", "freq", 9)]);                      // någon annans svar

        var week = J(await a.Http.GetAsync("/api/v1/stats/week"));
        var errors = J(await a.Http.GetAsync("/api/v1/stats/errors?days=30"));
        Assert.Equal((5, 100), (week.GetProperty("answers").GetInt32(), week.GetProperty("accuracyPct").GetInt32()));
        Assert.Equal((10, 50), (errors.GetProperty("answers").GetInt32(), errors.GetProperty("accuracyPct").GetInt32()));
        // Veckan före (offset -1) har fem fel: samma regler, andra fönstret.
        var last = J(await a.Http.GetAsync("/api/v1/stats/week?offset=-1"));
        Assert.Equal((5, 0), (last.GetProperty("answers").GetInt32(), last.GetProperty("accuracyPct").GetInt32()));
        Assert.Equal(0, J(await b.Http.GetAsync("/api/v1/stats/errors")).GetProperty("accuracyPct").GetInt32());
    }
}
