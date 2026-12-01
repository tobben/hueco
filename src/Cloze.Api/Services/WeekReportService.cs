using Cloze.Core.Fsrs;
using Cloze.Core.Game;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Veckorapporten (E15-07, ADR 0018). Allt härleds ur svarsloggen och korten för den inloggade användaren (frågefiltren på <c>ReviewLog</c>, <c>Card</c> och
/// <c>Settings</c> ser till att ingen annans rader går att nå); ingen egen tabell, ingen migrering. Veckan är måndag–söndag i användarens tidszon (<see cref="WeekWindow"/>).
/// </summary>
public class WeekReportService(
    ClozeDb db,
    SettingsService settingsService,
    StatsService stats,
    ErrorStatsService errors,
    AchievementService achievements,
    CoverageService coverage,
    TimeProvider clock)
{
    /// <summary>Under så här många svar i en vecka visas ingen träffsäkerhet: några få svar säger mer om slump än om veckan.</summary>
    public const int MinAnswersForAccuracy = 5;
    public const int MaxWordSamples = 8;
    /// <summary>Grammatikpunkter under den här träffsäkerheten (30 dagar) föreslås som mål när veckomålet redan är nått.</summary>
    public const int WeakGrammarBelowPct = 75;
    /// <summary>En felklass med minst så här stor andel av felen föreslås som mål.</summary>
    public const int FrequentErrorSharePct = 30;
    /// <summary>Ett svar räknas som rätt om det gav poäng: rätt, ett godtaget alternativ eller en saknad accent (ADR 0009/0010). Ett stavfel och "visa svaret" gör det inte.</summary>
    private static readonly string[] HitVerdicts = ["correct", "alternative", "accent"];

    public async Task<WeekReportDto> GetAsync(int courseId, int offset, CancellationToken ct)
    {
        var settings = await settingsService.GetAsync(ct);
        var now = clock.GetUtcNow().UtcDateTime;
        var window = DayWindow.For(settings.TimeZone, now);
        var week = WeekWindow.For(window, offset);
        var inProgress = offset == 0;
        var goal = settings.WeeklyDays;

        // --- dagar, streak ---
        var days = await PlayDays.LoadAsync(db, courseId, window, window.StartOfDayUtc(window.Today.AddDays(-StatsService.StreakHorizonDays)), ct);
        var played = days.Select(d => d.Date).ToHashSet();
        var endDay = inProgress ? window.Today : week.Sunday;
        var atEnd = Streaks.Compute(played.Where(d => d <= endDay), endDay);
        var saved = atEnd.ProtectedDays.ToHashSet();
        var best = Streaks.Compute(played, window.Today);
        var newRecord = best.BestStreak >= 3 && best.BestReachedOn[best.BestStreak - 1] >= week.Monday && best.BestReachedOn[best.BestStreak - 1] <= week.Sunday;

        var weekDays = Enumerable.Range(0, 7).Select(i => week.Monday.AddDays(i))
            .Select(d => new WeekDayDto(Iso(d), played.Contains(d), !played.Contains(d) && saved.Contains(d), d > window.Today))
            .ToList();
        var playedDays = weekDays.Count(d => d.Played);

        // --- svar och träffsäkerhet, den här veckan och veckan före ---
        var (answers, hits) = await CountAsync(courseId, week.StartUtc, week.EndUtc, ct);
        var (prevAnswers, prevHits) = await CountAsync(courseId, week.PrevStartUtc, week.StartUtc, ct);
        int? Accuracy(int n, int h) => n >= MinAnswersForAccuracy ? (int)Math.Round(100.0 * h / n, MidpointRounding.AwayFromZero) : null;

        // --- nya ord och täckning (rekonstruktion som i Statistik: LearnedHistory) ---
        var (thisSet, prevSet) = await LearnedSetsAsync(courseId, window, week, ct);
        var gained = thisSet.Where(l => !prevSet.Contains(l)).Order(StringComparer.Ordinal).ToList();
        var lost = prevSet.Where(l => !thisSet.Contains(l)).ToList();
        var coverageChange = await coverage.ChangeAsync(db, courseId, gained, lost, ct);
        var coverageNow = inProgress ? (await coverage.GetAsync(db, courseId, ct))?.Pct : null;

        // --- prestationer som tjänades i veckan ---
        var earned = new List<WeekAchievementDto>();
        foreach (var a in (await achievements.GetAsync(courseId, ct)).Items.Where(a => a.Earned))
        {
            var inWeek = a.EarnedOn is { } on
                ? string.CompareOrdinal(on, Iso(week.Monday)) >= 0 && string.CompareOrdinal(on, Iso(week.Sunday)) <= 0
                // Ordtrösklarna har inget datum (ADR 0010): de räknas som tjänade i veckan när antalet inlärda ord passerade tröskeln då.
                : a.Id.StartsWith("words-", StringComparison.Ordinal) && prevSet.Count < a.Target && a.Target <= thisSet.Count;
            if (inWeek) earned.Add(new WeekAchievementDto(a.Id, a.Name, a.Description, a.EarnedOn));
        }

        // --- svagaste punkter just nu (bara pågående vecka: de är ett nuläge, inte en historik) ---
        WeakPointDto? weakGrammar = null;
        WeekErrorDto? weakError = null;
        if (inProgress)
        {
            weakGrammar = (await stats.WeakPointsAsync(courseId, ct)).FirstOrDefault();
            var e = await errors.GetAsync(courseId, 30, false, ct);
            if (e is { Enough: true, Kinds: [var top, ..] }) weakError = new WeekErrorDto(top.Kind, top.Name, top.Count, top.SharePct, e.Total);
        }

        var suggestion = inProgress ? Suggest(window.Today, played.Contains(window.Today), playedDays, goal, weakGrammar, weakError) : null;

        return new WeekReportDto(
            Iso(week.Monday), Iso(week.Sunday), offset, inProgress, answers > 0,
            weekDays, playedDays, goal,
            answers, prevAnswers, Accuracy(answers, hits), Accuracy(prevAnswers, prevHits),
            gained.Count, gained.Take(MaxWordSamples).ToList(), coverageChange, coverageNow,
            atEnd.Streak, best.BestStreak, newRecord,
            earned, weakGrammar, weakError, suggestion);
    }

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd");

    private async Task<(int Answers, int Hits)> CountAsync(int courseId, DateTime fromUtc, DateTime toUtc, CancellationToken ct)
    {
        var rows = await db.ReviewLogs.AsNoTracking()
            .Where(l => l.CourseId == courseId && l.ReviewedAt >= fromUtc && l.ReviewedAt < toUtc)
            .GroupBy(l => l.Verdict)
            .Select(g => new { Verdict = g.Key, N = g.Count() })
            .ToListAsync(ct);
        return (rows.Sum(r => r.N), rows.Where(r => HitVerdicts.Contains(r.Verdict)).Sum(r => r.N));
    }

    /// <summary>
    /// Mängderna inlärda lemman (stabilitet minst 60 dagar) vid slutet av veckan och av veckan före. Samma rekonstruktion som <c>perWeek</c> i /stats
    /// (<see cref="LearnedHistory"/>), men över fönstret "veckan före till nu" så att även en äldre vecka räknas rätt: sista delen av fönstret är alltid
    /// pågående vecka, där kortens faktiska tillstånd gäller. Kostnaden följer fönstret (högst fyra veckors loggrader), inte hela historiken.
    /// </summary>
    private async Task<(HashSet<string> End, HashSet<string> Before)> LearnedSetsAsync(int courseId, DayWindow window, WeekWindow week, CancellationToken ct)
    {
        var buckets = 2 - week.Offset;
        var firstMonday = week.Monday.AddDays(-7);
        var windowStart = week.PrevStartUtc;
        int Bucket(DateTime utc) => Math.Clamp((window.ToLocalDate(utc).DayNumber - firstMonday.DayNumber) / 7, 0, buckets - 1);

        var baseline = (await db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.State == CardState.Review && c.Stability >= StatsService.LearnedStabilityDays && (c.LastReview == null || c.LastReview < windowStart))
            .Select(c => c.Cloze.Word.Lemma).Distinct().ToListAsync(ct)).ToHashSet();
        var touched = await db.Cards.AsNoTracking()
            .Where(c => c.Cloze.Sentence.CourseId == courseId && c.LastReview >= windowStart)
            .Select(c => new LearnedCard(c.ClozeId, c.Cloze.Word.Lemma, c.State, c.Stability, c.LastReview))
            .ToListAsync(ct);
        var rows = await db.ReviewLogs.AsNoTracking().Where(l => l.CourseId == courseId && l.ReviewedAt >= windowStart)
            .Select(l => new { l.Id, l.ClozeId, l.ReviewedAt, l.Rating, l.WasNew, l.BeforeJson })
            .ToListAsync(ct);
        var logs = rows.Select(r =>
        {
            var before = CardSnapshot.FromJson(r.BeforeJson);
            return new LearnedLog(r.Id, r.ClozeId, r.ReviewedAt, (Rating)r.Rating, r.WasNew,
                before is null ? null : new CardMemory(before.State, before.Stability, before.Difficulty, before.LastReview, before.Reps, before.Lapses));
        });
        var sets = LearnedHistory.LemmasPerWeek(buckets, Bucket, baseline, touched, logs, new FsrsScheduler());
        return (sets[1], sets[0]);
    }

    private static string Days(int n) => n == 1 ? "1 dag" : $"{n} dagar";

    /// <summary>
    /// ETT förslag, deterministiskt: samma data ger alltid samma text. Första träffen av:
    /// (1) veckomålet är inte nått men går att nå: "öva N dagar till"; (2) veckomålet nås inte: ett litet steg (en dag mer än hittills, högst målet);
    /// (3) målet nått och en grammatikpunkt under <see cref="WeakGrammarBelowPct"/> %: ta dig an den; (4) målet nått och en felklass med minst
    /// <see cref="FrequentErrorSharePct"/> % av felen: öva på den; (5) målet nått: en dag mer (högst sju); (6) redan sju: fortsätt som nu.
    /// Regelmässigheten kommer först eftersom repetition med mellanrum bygger på att man kommer tillbaka.
    /// </summary>
    internal static WeekSuggestionDto Suggest(DateOnly today, bool playedToday, int playedDays, int goal, WeakPointDto? grammar, WeekErrorDto? error)
    {
        var dayIndex = ((int)today.DayOfWeek + 6) % 7;
        var playableLeft = 7 - dayIndex - (playedToday ? 1 : 0);   // dagar kvar i veckan där en ny dag kan bli spelad (idag räknas om den inte spelats)

        if (playedDays < goal && playedDays + playableLeft >= goal)
        {
            var need = goal - playedDays;
            return new WeekSuggestionDto("finish-week", $"Öva {Days(need)} till i veckan så når du veckomålet.", need, null, null);
        }
        if (playedDays < goal)
        {
            var next = Math.Min(goal, Math.Max(1, playedDays + 1));
            return new WeekSuggestionDto("days", $"Nästa vecka: öva {Days(next)}. Ett litet steg framåt räcker.", next, null, null);
        }
        if (grammar is { AccuracyPct: < WeakGrammarBelowPct })
            return new WeekSuggestionDto("grammar", $"Nästa vecka: ta dig an {grammar.Name}. Du hade {grammar.AccuracyPct} % rätt de senaste 30 dagarna.", null, grammar.Collection, null);
        if (error is { SharePct: >= FrequentErrorSharePct })
            return new WeekSuggestionDto("errors", $"Nästa vecka: öva på ditt vanligaste fel, {error.Name.ToLowerInvariant()} ({error.SharePct} % av dina fel).", null, null, error.Kind);
        if (goal < 7)
            return new WeekSuggestionDto("days", $"Nästa vecka: prova {Days(goal + 1)}. Du nådde målet på {Days(goal)} den här veckan.", goal + 1, null, null);
        return new WeekSuggestionDto("keep", "Nästa vecka: fortsätt som nu och öva varje dag.", 7, null, null);
    }
}
