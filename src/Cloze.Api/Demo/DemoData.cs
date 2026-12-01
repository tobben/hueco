using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Demo;

public sealed record DemoSeedSummary(int Cards, int Reviews, int LearnedCards, int StreakDays, int Notes);

/// <summary>
/// Bygger demokontots framstegsdata så att appen ser levande ut direkt vid inloggning. Datan är en SIMULERING som körs med de riktiga
/// delarna (FsrsScheduler, RatingDeriver, Scoring, Card.Apply, CardSnapshot) i stället för handskrivna värden eller SQL, så att varje kort
/// stämmer med sin ReviewLog: antalet repetitioner, tillståndet före och efter, och poängen.
///
/// Deterministisk: samma luckor och samma datum ger samma simulering (en fast slumpkälla, inget beroende av klockslag utom att dagens
/// repetitioner läggs mellan dygnets början och "nu"). Alla tider räknas bakåt från "nu", så streaken är alltid färsk: de senaste
/// <see cref="StreakDays"/> dagarna (dagens inräknad) har repetitioner, dagen före har inga.
/// </summary>
public static class DemoData
{
    public const int TargetCards = 150;
    public const int HistoryDays = 100;
    public const int StreakDays = 12;
    private const int ReviewsPerPastDay = 18;
    private const int ReviewsToday = 12;
    private const int NewToday = 5;
    private const int MinEventsPerStreakDay = 3;

    /// <summary>Hur många luckor som tas med i demot: upp till 150, men lämna alltid några orörda så att "nya ord" finns kvar.</summary>
    public static int CardsFor(int availableClozes) =>
        availableClozes <= 0 ? 0 : availableClozes >= TargetCards + 15 ? TargetCards : Math.Max(1, (int)(availableClozes * 0.8));

    public static async Task<DemoSeedSummary?> SeedAsync(ClozeDb db, Guid userId, int courseId, string timeZone, DateTime nowUtc, CancellationToken ct)
    {
        var total = await db.Clozes.CountAsync(z => !z.Disabled && z.RetiredAt == null && z.GrammarTag == null && z.Sentence.CourseId == courseId, ct);
        var target = CardsFor(total);
        if (target == 0) return null;   // tom import: inget att så av

        var clozes = (await db.Clozes.AsNoTracking()
                .Where(z => !z.Disabled && z.RetiredAt == null && z.GrammarTag == null && z.Sentence.CourseId == courseId)
                .OrderBy(z => z.Rank).ThenBy(z => z.Id).Take(target)
                .Select(z => new { z.Id, z.Answer, z.Distractors })
                .ToListAsync(ct))
            .Select(z => new ClozeInfo(z.Id, z.Answer, z.Distractors)).ToList();

        var window = DayWindow.For(timeZone, nowUtc);
        var sim = new Simulation(userId, courseId, window, nowUtc, clozes);
        sim.Run();

        db.Cards.AddRange(sim.Cards.Values);
        db.ReviewLogs.AddRange(sim.Logs);

        // Några anteckningar på kort som introducerats tidigt (privata minnesstöd).
        var noted = sim.Introduced.Where((_, i) => i is 2 or 11 or 26 or 41).Take(4).ToList();
        string[] noteTexts =
        [
            "Hör ordet i mitt huvud med melodin från en låt, då fastnar det.",
            "Samma ord som på svenska om man tänker efter, bara annan stavning.",
            "Se upp med betoningen. Skriv alltid accenten.",
            "Förväxlas med ett liknande ord. Kolla vilket som passar i meningen.",
        ];
        for (var i = 0; i < noted.Count; i++)
            db.CardNotes.Add(new CardNote { UserId = userId, ClozeId = noted[i].Info.Id, Text = noteTexts[i], UpdatedAt = noted[i].Card.LastReview ?? nowUtc });

        // Ett placeringstest strax före första övningen: 4 frågor per band, avtagande träffsäkerhet uppåt.
        int[] correct = [4, 4, 3, 2, 1];
        var bands = Placement.Bands.Select((b, i) => new BandResult(b.From, b.To, Placement.ItemsPerBand, correct[i])).ToList();
        var estimate = Placement.Estimate(bands);
        db.PlacementResults.Add(new PlacementResult
        {
            UserId = userId,
            CourseId = courseId,
            TakenAt = window.StartOfDayUtc(window.Today.AddDays(-HistoryDays)).AddHours(18),
            Vocabulary = estimate.Vocabulary,
            Cefr = estimate.Cefr,
            Partial = estimate.Partial,
            SuggestedStartRank = estimate.SuggestedStartRank,
            Items = bands.Sum(b => b.Items),
            Correct = bands.Sum(b => b.Correct),
            BandsJson = JsonSerializer.Serialize(bands.Select(b => new { b.FromRank, b.ToRank, b.Items, b.Correct }), new JsonSerializerOptions(JsonSerializerDefaults.Web)),
        });

        await db.SaveChangesAsync(ct);

        var learned = sim.Cards.Values.Count(c => Mastery.IsLearned(c.State, c.Stability));
        return new DemoSeedSummary(sim.Cards.Count, sim.Logs.Count, learned, sim.StreakDaysProduced, noted.Count);
    }

    private sealed record ClozeInfo(long Id, string Answer, List<string> Distractors);

    private sealed class SimCard(ClozeInfo info, Card card, bool tricky)
    {
        public ClozeInfo Info { get; } = info;
        public Card Card { get; } = card;
        public bool Tricky { get; } = tricky;
        public DateTime? LastReviewedDay { get; set; }
    }

    /// <summary>SplitMix64: liten, snabb och identisk överallt (System.Random garanterar inte samma följd mellan versioner).</summary>
    private sealed class Rng(ulong seed)
    {
        private ulong _s = seed;
        public double Next()
        {
            _s += 0x9E3779B97F4A7C15UL;
            var z = _s;
            z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL;
            z = (z ^ (z >> 27)) * 0x94D049BB133111EBUL;
            z ^= z >> 31;
            return (z >> 11) / (double)(1UL << 53);
        }
    }

    private sealed class Simulation
    {
        private readonly Guid _userId;
        private readonly int _courseId;
        private readonly DayWindow _window;
        private readonly DateTime _now;
        private readonly List<ClozeInfo> _clozes;
        private readonly Rng _rng = new(0xC10_2E_5EED);
        private readonly FsrsScheduler _scheduler = new(new FsrsParameters { RequestRetention = new AppSettings().TargetRetention });
        private readonly List<SimCard> _all = [];
        private int _nextToIntroduce;

        public Simulation(Guid userId, int courseId, DayWindow window, DateTime now, List<ClozeInfo> clozes)
        {
            (_userId, _courseId, _window, _now, _clozes) = (userId, courseId, window, now, clozes);
        }

        public Dictionary<long, Card> Cards => _all.ToDictionary(c => c.Info.Id, c => c.Card);
        public List<ReviewLog> Logs { get; } = [];
        public IReadOnlyList<(ClozeInfo Info, Card Card)> Introduced => _all.Select(c => (c.Info, c.Card)).ToList();
        public int StreakDaysProduced { get; private set; }

        public void Run()
        {
            var n = _clozes.Count;
            var newToday = Math.Min(NewToday, n);
            var burst = Math.Min(n - newToday, (int)Math.Round(n * 0.23));
            var mid = n - newToday - burst;

            // Vilka dagar som är aktiva. Dag 0 = idag, negativa = bakåt. Dagen före streaken (−12) är alltid tom, så att streaken blir exakt StreakDays.
            var firstDay = -(HistoryDays - 1);
            var activeMid = new List<int>();
            for (var d = firstDay + 1; d < 0; d++)
                if (d >= -(StreakDays - 1) || (d != -StreakDays && Hash(d) % 10 < 6)) activeMid.Add(d);
            if (activeMid.Count == 0) { burst += mid; mid = 0; }

            for (var d = firstDay; d <= 0; d++)
            {
                var quota = d == firstDay ? burst : d == 0 ? newToday : activeMid.Contains(d) ? Share(mid, activeMid.IndexOf(d), activeMid.Count) : -1;
                if (quota < 0) continue;   // inaktiv dag
                RunDay(d, quota);
            }
        }

        private static int Share(int total, int index, int parts) => total * (index + 1) / parts - total * index / parts;

        private static ulong Hash(int x) => unchecked((ulong)((x * 2654435761L + 40503) & 0x7fffffff));

        private void RunDay(int dayOffset, int newQuota)
        {
            var day = _window.Today.AddDays(dayOffset);
            var isToday = dayOffset == 0;
            var dayStart = _window.StartOfDayUtc(day);
            var cap = isToday ? ReviewsToday : ReviewsPerPastDay;
            var slots = newQuota + cap;

            DateTime SlotTime(int k) => isToday
                ? dayStart + TimeSpan.FromTicks((_now - dayStart).Ticks * (k + 1) / (slots + 1))   // alltid mellan dygnets början och nu
                : dayStart.AddHours(8).AddSeconds(90 * k);

            var reviewedToday = new HashSet<long>();
            var events = 0;
            var newLeft = newQuota;
            for (var k = 0; k < slots; k++)
            {
                var t = SlotTime(k);
                var due = _all.Where(c => c.Card.Due <= t && !reviewedToday.Contains(c.Info.Id)).OrderBy(c => c.Card.Due).ThenBy(c => c.Info.Id).FirstOrDefault();
                if (newLeft > 0 && _nextToIntroduce < _clozes.Count && (k % 3 == 0 || due is null))
                {
                    var wrong = isToday && newQuota - newLeft == 1;   // idag besvaras det andra nya ordet fel, så ett kort står i Inlärning
                    var sc = Introduce();
                    reviewedToday.Add(sc.Info.Id);
                    Review(sc, t, forceWrong: wrong);
                    newLeft--;
                    events++;
                }
                else if (due is not null)
                {
                    reviewedToday.Add(due.Info.Id);
                    Review(due, t, forceWrong: false);
                    events++;
                }
                else if (newLeft == 0) break;
            }

            // En streakdag ska ha några repetitioner även om inget förföll: extra övning på de kort som legat längst.
            if (dayOffset >= -(StreakDays - 1))
            {
                var extra = 0;
                foreach (var sc in _all.Where(c => !reviewedToday.Contains(c.Info.Id)).OrderBy(c => c.Card.LastReview).ThenBy(c => c.Info.Id).ToList())
                {
                    if (events >= MinEventsPerStreakDay) break;
                    var t = isToday ? dayStart + TimeSpan.FromTicks((_now - dayStart).Ticks * (slots + 1 + extra) / (slots + 8)) : dayStart.AddHours(9).AddSeconds(90 * extra);
                    if (t <= (sc.Card.LastReview ?? DateTime.MinValue)) continue;
                    reviewedToday.Add(sc.Info.Id);
                    Review(sc, t, forceWrong: false);
                    events++; extra++;
                }
                if (events > 0) StreakDaysProduced++;
            }
        }

        private SimCard Introduce()
        {
            var info = _clozes[_nextToIntroduce];
            // Vart tolfte ord är "svårt": fler fel, högre svårighetsgrad, hamnar bland "svåra ord".
            var tricky = _nextToIntroduce % 12 == 5;
            _nextToIntroduce++;
            var card = new Card { UserId = _userId, ClozeId = info.Id, State = CardState.New, Due = DateTime.MinValue };
            var sc = new SimCard(info, card, tricky);
            _all.Add(sc);
            return sc;
        }

        private static readonly PlayMode[] Modes = [PlayMode.Choice, PlayMode.Choice, PlayMode.Type, PlayMode.Type, PlayMode.Listen];

        /// <summary>Samma väg som ReviewService.SubmitOnceAsync: härled betyg, schemalägg, tillämpa på kortet och logga med tillståndet före.</summary>
        private void Review(SimCard sc, DateTime at, bool forceWrong)
        {
            var card = sc.Card;
            var mode = Modes[(int)(_rng.Next() * Modes.Length)];
            var pCorrect = sc.Tricky ? 0.45 : 0.93;
            var verdict = forceWrong ? Verdict.Wrong : RollVerdict(mode, pCorrect);
            var elapsed = (long)(2_000 + Math.Pow(_rng.Next(), 1.5) * 12_000);
            var hint = verdict is Verdict.Correct && _rng.Next() < 0.07;
            var rating = RatingDeriver.Derive(verdict, mode, elapsed, hint, 1);

            var wasNew = card.State == CardState.New;
            var early = !wasNew && card.Due - at > Scoring.EarlyThreshold;
            var before = wasNew ? null : CardSnapshot.Of(card).ToJson();
            card.Apply(_scheduler.Review(card.ToMemory(), rating, at));
            var points = Scoring.Points(verdict, mode, Mastery.Percent(card.ToMemory()), hint, early);

            Logs.Add(new ReviewLog
            {
                UserId = _userId,
                CourseId = _courseId,
                ClozeId = sc.Info.Id,
                Mode = mode.ToWire(),
                Rating = (int)rating,
                Verdict = ReviewService.VerdictName(verdict),
                Points = points,
                Answer = AnswerFor(sc.Info, mode, verdict),
                ElapsedMs = elapsed,
                HintUsed = hint,
                WasNew = wasNew,
                ReviewedAt = at,
                BeforeJson = before,
            });
        }

        private Verdict RollVerdict(PlayMode mode, double pCorrect)
        {
            if (_rng.Next() < pCorrect) return Verdict.Correct;
            var r = _rng.Next();
            if (mode == PlayMode.Choice) return r < 0.85 ? Verdict.Wrong : Verdict.Shown;
            return r < 0.12 ? Verdict.Accent : r < 0.30 ? Verdict.Almost : r < 0.85 ? Verdict.Wrong : Verdict.Shown;
        }

        private static string? AnswerFor(ClozeInfo c, PlayMode mode, Verdict v) => v switch
        {
            Verdict.Correct => c.Answer,
            Verdict.Accent => AnswerChecker.StripAccents(c.Answer),
            Verdict.Almost => c.Answer.Length > 3 ? c.Answer[..^1] : c.Answer + "s",
            Verdict.Wrong => mode == PlayMode.Choice && c.Distractors.Count > 0 ? c.Distractors[0] : "no sé",
            _ => null,
        };
    }
}
