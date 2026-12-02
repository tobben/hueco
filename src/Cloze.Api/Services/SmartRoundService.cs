using Cloze.Core.Fsrs;
using Cloze.Core.Game;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// "Dagens runda" (E15-05, ADR 0016): <c>GET /session?smart=true</c>. Samlar tre kandidatlistor ur samma underlag som övriga rundor (förfallna kort,
/// kort i de svagaste grammatikspåren, nya ord inklusive sparade ord) och låter <see cref="SmartRound"/> blanda dem enligt kvoten 60/20/20.
/// Ingen ny tabell och ingen ny rättning: svaren går som vanligt till <c>POST /reviews</c>.
/// </summary>
public class SmartRoundService(ClozeDb db, SettingsService settingsService, SessionService sessions, StatsService stats, TimeProvider clock)
{
    /// <summary>Ett spår räknas som en svag punkt när träffsäkerheten (se <see cref="StatsService.WeakPointsAsync"/>) är lägre än så här.</summary>
    public const int WeakBelowPct = 80;

    /// <summary>Högst så här många spår tas med som källa för svaga punkter (de svagaste).</summary>
    public const int MaxWeakTracks = 2;

    /// <summary>Mål-temats grammatikspår lyfts som nya kort först efter så här många besvarade kort (ADR 0024).</summary>
    public const int ThemeGrammarAfterAnswers = 30;

    public const string DueLabel = "repetition";
    public const string NewLabel = "nytt ord";
    public const string MineLabel = "mina ord";
    public static string WeakLabel(string trackName) => $"svag punkt: {trackName}";

    public async Task<SessionDto> BuildAsync(PlayMode mode, int? requestedSize, int courseId, CancellationToken ct, bool clientSpeech = false)
    {
        var settings = await settingsService.GetAsync(ct);
        var size = Math.Clamp(requestedSize ?? settings.RoundSize, 1, SessionService.MaxRoundSize);
        var now = clock.GetUtcNow().UtcDateTime;
        var window = DayWindow.For(settings.TimeZone, now);
        var needAudio = (mode is PlayMode.Listen or PlayMode.Dictate) && !clientSpeech;

        var startRank = await sessions.GetStartRankAsync(courseId, ct);
        var counts = await sessions.TodayCountsAsync(settings, window, null, needAudio, courseId, startRank, ct);
        var (reviewCap, newCap) = await sessions.DailyCapsAsync(settings, window, courseId, ct);
        var maxRepetitions = Math.Min(reviewCap, settings.MaxReviewsPerRound);

        var rows = new Dictionary<long, SessionService.Row>();
        SmartCandidate Add(SessionService.Row r, SmartReason reason, string label, bool uniqueLemma = false)
        {
            rows.TryAdd(r.Cloze.Id, r);
            return new SmartCandidate(r.Cloze.Id, r.Sentence.Id, reason, r.IsNew, r.Word.Lemma, uniqueLemma, label);
        }

        // Sparade ord (lemman). Ett förfallet eller nytt kort på ett sparat ord får förklaringen "mina ord" (samma definition som samlingen mina-ord, ADR 0014).
        var saved = (await db.UserWords.AsNoTracking().Where(w => w.CourseId == courseId).Select(w => w.Lemma).ToListAsync(ct)).ToHashSet(StringComparer.Ordinal);

        // 1) Förfallna kort, de mest försenade först, ur alla samlingar (grammatikkort repeteras som alla kort).
        var due = new List<SmartCandidate>();
        if (maxRepetitions > 0)
        {
            var dueRows = await sessions.CardRows(sessions.DueQuery(now, null, needAudio, courseId).OrderBy(c => c.Due).ThenBy(c => c.ClozeId).Take(size * 2)).ToListAsync(ct);
            due.AddRange(dueRows.Select(r => saved.Contains(r.Word.Lemma) && r.Cloze.GrammarTag is null ? Add(r, SmartReason.Mine, MineLabel) : Add(r, SmartReason.Due, DueLabel)));
        }

        // 2) Svaga grammatikpunkter: de svagaste spåren (minst GrammarTracks.MinAnswers svar de senaste 30 dagarna, under WeakBelowPct %).
        var weak = new List<SmartCandidate>();
        // Mål-temat (ADR 0024) lyfter sina spår först bland de svaga; kvoten och tröskeln är oförändrade.
        var theme = settings.GoalTheme;
        var tracks = GoalThemes.PreferThemed((await stats.WeakPointsAsync(courseId, ct)).Where(w => w.AccuracyPct < WeakBelowPct), w => w.Collection, theme).Take(MaxWeakTracks).ToList();
        foreach (var t in tracks)
        {
            var label = WeakLabel(t.Name);
            // Förfallna först, sedan sedda kort som inte är förfallna (svårast först, men inte de man redan svarat på idag), sist nya kort i spåret.
            if (maxRepetitions > 0)
            {
                var weakDue = await sessions.CardRows(sessions.DueQuery(now, t.Collection, needAudio, courseId).OrderBy(c => c.Due).ThenBy(c => c.ClozeId).Take(size)).ToListAsync(ct);
                weak.AddRange(weakDue.Select(r => Add(r, SmartReason.Weak, label)));

                var seen = db.Cards.Where(c => c.Due > now && c.LastReview < window.TodayStartUtc && c.Cloze.Sentence.CourseId == courseId && c.Cloze.Collection == t.Collection
                                               && !c.Cloze.Disabled && c.Cloze.RetiredAt == null && !db.HiddenClozes.Any(h => h.ClozeId == c.ClozeId));
                if (needAudio) seen = seen.Where(c => c.Cloze.Sentence.AudioUrl != null);
                var weakSeen = await sessions.CardRows(seen.OrderByDescending(c => c.Difficulty).ThenByDescending(c => c.Lapses).ThenBy(c => c.ClozeId).Take(size)).ToListAsync(ct);
                weak.AddRange(weakSeen.Select(r => Add(r, SmartReason.Weak, label)));
            }
            if (newCap > 0)
            {
                var weakNew = await sessions.NewRows(sessions.NewQuery(t.Collection, needAudio, courseId, startRank).OrderBy(z => z.Rank).ThenBy(z => z.Id).Take(size)).ToListAsync(ct);
                weak.AddRange(weakNew.Select(r => Add(r, SmartReason.Weak, label)));
            }
        }

        // 3) Nya ord: sparade ord och frekvensord omväxlande (sparade först). Frekvensorden följer startrangen och ger högst ett kort per lemma.
        var fresh = new List<SmartCandidate>();
        if (newCap > 0)
        {
            var mine = saved.Count == 0
                ? []
                : (await sessions.MyWordCandidatesAsync(size * 2, needAudio, courseId, startRank, ct)).Select(r => Add(r, SmartReason.Mine, MineLabel)).ToList();
            var frequency = (await sessions.NewRows(sessions.NewQuery(null, needAudio, courseId, startRank).OrderBy(z => z.Rank).ThenBy(z => z.Id).Take(size * 4)).ToListAsync(ct))
                .Select(r => Add(r, SmartReason.New, NewLabel, uniqueLemma: true)).ToList();
            fresh = SmartRound.Interleave(mine, frequency);

            // Mål-temat (ADR 0024): ett nytt kort ur temats band eller spår för vart annat nytt kort (milt: högst hälften av nya-kvoten).
            // Spåren (grammatik) lyfts först när man svarat på en handfull kort, så att en nybörjare inte möter pretéritum i första veckan.
            var themed = new List<SmartCandidate>();
            foreach (var col in GoalThemes.VocabularyCollections(theme))
            {
                var rowsOf = await sessions.NewRows(sessions.NewQuery(col, needAudio, courseId, startRank).OrderBy(z => z.Rank).ThenBy(z => z.Id).Take(size)).ToListAsync(ct);
                themed.AddRange(rowsOf.Select(r => Add(r, SmartReason.New, NewLabel, uniqueLemma: true)));
            }
            if (GoalThemes.GrammarTags(theme).Count > 0 && await db.ReviewLogs.CountAsync(l => l.CourseId == courseId, ct) >= ThemeGrammarAfterAnswers)
                foreach (var track in GoalThemes.GrammarTags(theme).Select(t => GrammarTracks.All.FirstOrDefault(g => g.Tag == t)).OfType<GrammarTrack>())
                {
                    var rowsOf = await sessions.NewRows(sessions.NewQuery(track.Collection, needAudio, courseId, startRank).OrderBy(z => z.Rank).ThenBy(z => z.Id).Take(size)).ToListAsync(ct);
                    themed.AddRange(rowsOf.Select(r => Add(r, SmartReason.New, $"nytt: {track.Name}")));
                }
            if (themed.Count > 0) fresh = SmartRound.Interleave(fresh, themed);
        }

        var picked = SmartRound.Compose(size, maxRepetitions, newCap, due, weak, fresh);
        var dtos = await sessions.ToDtosAsync(picked.Select(p => rows[p.ClozeId]).ToList(), mode, courseId, ct);
        var cards = dtos.Select((d, i) => d with { Reason = picked[i].Reason.ToWire(), ReasonLabel = picked[i].Label }).ToList();
        return new SessionDto(cards, counts, settings.Accents);
    }
}
