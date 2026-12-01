using Cloze.Api.Auth;
using Cloze.Core.Fsrs;
using Cloze.Core.Grading;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

public partial class SessionService(ClozeDb db, SettingsService settingsService, WordLists wordLists, ICurrentUser currentUser, TimeProvider clock)
{
    public const int MaxRoundSize = 50;

    /// <summary>Från vilken lemmarang nya kort börjar (0 = från början). Sätts av placeringstestet eller av användaren.</summary>
    public async Task<int> GetStartRankAsync(int courseId, CancellationToken ct)
    {
        var userId = currentUser.Required();
        return await db.UserCourses.AsNoTracking().Where(uc => uc.UserId == userId && uc.CourseId == courseId)
            .Select(uc => uc.StartRank).FirstOrDefaultAsync(ct);
    }

    /// <summary>Hur många repetitioner och nya kort som återstår av dagens gränser (<c>MaxReviewsPerDay</c> och <c>NewPerDay</c> minus det som redan svarats idag).</summary>
    internal async Task<(int Reviews, int New)> DailyCapsAsync(AppSettings settings, DayWindow window, int courseId, CancellationToken ct)
    {
        var reviewedToday = await db.ReviewLogs.CountAsync(l => l.CourseId == courseId && l.ReviewedAt >= window.TodayStartUtc && !l.WasNew, ct);
        var newToday = await db.ReviewLogs.CountAsync(l => l.CourseId == courseId && l.ReviewedAt >= window.TodayStartUtc && l.WasNew, ct);
        return (Math.Max(0, settings.MaxReviewsPerDay - reviewedToday), Math.Max(0, settings.NewPerDay - newToday));
    }

    /// <summary>Hur mycket som återstår av dagens gränser.</summary>
    public async Task<TodayCountsDto> TodayCountsAsync(AppSettings settings, DayWindow window, string? collection, bool needAudio, int courseId, int startRank, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;

        // Räkna bara upp till dagens gräns. Att räkna ALLA förfallna och olästa kort kostar O(biblioteket) per anrop,
        // medan svaret ändå aldrig blir större än gränsen.
        var (dueCap, newCap) = await DailyCapsAsync(settings, window, courseId, ct);
        var dueAvailable = dueCap == 0 ? 0 : await DueQuery(now, collection, needAudio, courseId).Take(dueCap).CountAsync(ct);
        var newAvailable = newCap == 0 ? 0 : await NewQuery(collection, needAudio, courseId, startRank).Take(newCap).CountAsync(ct);

        return new TodayCountsDto(dueAvailable, newAvailable);
    }

    /// <summary>
    /// Extra övning på det som är svårast just nu: kort man sett minst två gånger, med högst FSRS-svårighet först och därefter flest
    /// missar. Ignorerar förfallodatum och dagens gränser (det är frivillig extra övning), men repetitionerna räknas som vanliga.
    /// </summary>
    private async Task<List<Row>> HardCardsAsync(PlayMode mode, string? collection, int courseId, int size, bool needAudio, CancellationToken ct)
    {
        var q = db.Cards.Where(c => c.Cloze.Sentence.CourseId == courseId && c.Reps >= 2 && !c.Cloze.Disabled && c.Cloze.RetiredAt == null && !db.HiddenClozes.Any(h => h.ClozeId == c.ClozeId));
        q = InCollection(q, collection, courseId);
        if (needAudio) q = q.Where(c => c.Cloze.Sentence.AudioUrl != null);
        return await q.OrderByDescending(c => c.Difficulty).ThenByDescending(c => c.Lapses).ThenBy(c => c.ClozeId)
            .Take(size)
            .Select(c => new Row(c.Cloze, c.Cloze.Sentence, c.Cloze.Word, c.Reps, false, c.State, c.Stability, db.CardNotes.Where(n => n.ClozeId == c.ClozeId).Select(n => n.Text).FirstOrDefault()))
            .ToListAsync(ct);
    }

    /// <param name="clientSpeech">Klienten kan läsa upp meningarna själv (talsyntes i webbläsaren eller appen). Då kräver Lyssna och Diktamen inte
    /// att meningen har en förgenererad ljudfil.</param>
    public async Task<SessionDto> BuildAsync(PlayMode mode, int? requestedSize, string? collection, int courseId, CancellationToken ct, bool hardOnly = false, bool clientSpeech = false)
    {
        var settings = await settingsService.GetAsync(ct);
        var size = Math.Clamp(requestedSize ?? settings.RoundSize, 1, MaxRoundSize);
        var now = clock.GetUtcNow().UtcDateTime;
        var window = DayWindow.For(settings.TimeZone, now);
        // Lyssna och Diktamen spelar upp meningen: utan klientens talsyntes krävs en ljudfil.
        var needAudio = (mode is PlayMode.Listen or PlayMode.Dictate) && !clientSpeech;

        var startRank = await GetStartRankAsync(courseId, ct);
        var counts = await TodayCountsAsync(settings, window, collection, needAudio, courseId, startRank, ct);

        if (hardOnly)
            return new SessionDto(await ToDtosAsync(await HardCardsAsync(mode, collection, courseId, size, needAudio, ct), mode, courseId, ct), counts, settings.Accents);

        // Förfallna kort först, de mest försenade först.
        // Högst så många repetitioner per runda som användaren ställt in (0 = bara nya meningar).
        var dueTake = Math.Min(Math.Min(size, counts.DueRemaining), settings.MaxReviewsPerRound);
        var due = dueTake == 0
            ? []
            : await DueQuery(now, collection, needAudio, courseId)
                .OrderBy(c => c.Due).ThenBy(c => c.ClozeId)
                .Take(dueTake)
                .Select(c => new Row(c.Cloze, c.Cloze.Sentence, c.Cloze.Word, c.Reps, false, c.State, c.Stability, db.CardNotes.Where(n => n.ClozeId == c.ClozeId).Select(n => n.Text).FirstOrDefault()))
                .ToListAsync(ct);

        var newTake = Math.Min(size - due.Count, counts.NewRemaining);
        var fresh = new List<Row>();
        if (newTake > 0 && collection == MyWordsService.Slug)
            fresh.AddRange(await MyWordCandidatesAsync(newTake, needAudio, courseId, startRank, ct));
        else if (newTake > 0)
        {
            // Hämta lite fler än vi behöver så att samma lemma inte dyker upp två gånger i en runda.
            var candidates = await NewQuery(collection, needAudio, courseId, startRank)
                .OrderBy(z => z.Rank).ThenBy(z => z.Id)
                .Take(newTake * 4)
                .Select(z => new Row(z, z.Sentence, z.Word, 0, true, CardState.New, 0, db.CardNotes.Where(n => n.ClozeId == z.Id).Select(n => n.Text).FirstOrDefault()))
                .ToListAsync(ct);

            var lemmas = new HashSet<string>(due.Select(r => r.Word.Lemma));
            var skipped = new List<Row>();
            foreach (var r in candidates)
            {
                if (fresh.Count == newTake) break;
                // Ser/estar och por/para har bara två och tre olika lemman: där är det formerna, inte lemmat, som varierar.
                if (r.Cloze.GrammarTag is GrammarTracks.SerEstar or GrammarTracks.PorPara || lemmas.Add(r.Word.Lemma)) fresh.Add(r);
                else skipped.Add(r);
            }
            // Ett litet grammatikspår (imperativ: "mira" och "dar" är en tredjedel av luckorna) har färre olika verb än rundan är lång: fyll då upp med
            // kort av redan valda verb hellre än att ge en kort runda. Frekvenssamlingarna har gott om olika lemman och berörs inte.
            foreach (var r in skipped.Where(r => r.Cloze.GrammarTag is not null))
            {
                if (fresh.Count == newTake) break;
                fresh.Add(r);
            }
        }

        var cards = await ToDtosAsync(due.Concat(fresh).ToList(), mode, courseId, ct);
        return new SessionDto(cards, counts, settings.Accents);
    }

    internal IQueryable<Card> DueQuery(DateTime now, string? collection, bool needAudio, int courseId)
    {
        var q = db.Cards.Where(c => c.Due <= now && c.Cloze.Sentence.CourseId == courseId && !c.Cloze.Disabled && c.Cloze.RetiredAt == null && !db.HiddenClozes.Any(h => h.ClozeId == c.ClozeId));
        q = InCollection(q, collection, courseId);
        if (needAudio) q = q.Where(c => c.Cloze.Sentence.AudioUrl != null);
        return q;
    }

    /// <summary>Korten i en samling. "mina-ord" är virtuell: kort på luckor vars lemma användaren sparat (ADR 0014).</summary>
    /// <summary>Korten (redan sedda) som <see cref="Row"/>, med anteckning.</summary>
    internal IQueryable<Row> CardRows(IQueryable<Card> q) =>
        q.Select(c => new Row(c.Cloze, c.Cloze.Sentence, c.Cloze.Word, c.Reps, false, c.State, c.Stability, db.CardNotes.Where(n => n.ClozeId == c.ClozeId).Select(n => n.Text).FirstOrDefault()));

    /// <summary>Nya luckor (ingen Card än) som <see cref="Row"/>, med anteckning.</summary>
    internal IQueryable<Row> NewRows(IQueryable<Cloze.Data.Cloze> q) =>
        q.Select(z => new Row(z, z.Sentence, z.Word, 0, true, CardState.New, 0, db.CardNotes.Where(n => n.ClozeId == z.Id).Select(n => n.Text).FirstOrDefault()));

    private IQueryable<Card> InCollection(IQueryable<Card> q, string? collection, int courseId)
    {
        if (string.IsNullOrEmpty(collection)) return q;
        if (collection != MyWordsService.Slug) return q.Where(c => c.Cloze.Collection == collection);
        return q.Where(c => c.Cloze.GrammarTag == null && db.UserWords.Any(w => w.CourseId == courseId && w.Lemma == c.Cloze.Word.Lemma));
    }

    /// <summary>
    /// Nya kort för "Mina ord": korta meningar först (lättast att läsa), en runda över de sparade orden så att alla får lika stor plats, och
    /// samma mening aldrig två gånger (den kan ligga i flera frekvenssamlingar). Ett ord får flera meningar om rundan är längre än antalet ord.
    /// </summary>
    internal async Task<List<Row>> MyWordCandidatesAsync(int take, bool needAudio, int courseId, int startRank, CancellationToken ct)
    {
        var picks = await NewQuery(MyWordsService.Slug, needAudio, courseId, startRank)
            .OrderBy(z => z.Sentence.Text.Length).ThenBy(z => z.Rank).ThenBy(z => z.Id)
            .Take(2000).Select(z => new { z.Id, z.SentenceId, z.WordId, z.Word.Lemma }).ToListAsync(ct);
        var byLemma = picks.GroupBy(p => p.Lemma).Select(g => g.DistinctBy(p => (p.SentenceId, p.WordId)).ToList()).OrderBy(l => picks.IndexOf(l[0])).ToList();
        var ids = new List<long>();
        for (var i = 0; ids.Count < take && byLemma.Any(l => i < l.Count); i++)
            foreach (var l in byLemma) if (i < l.Count && ids.Count < take) ids.Add(l[i].Id);
        var rows = await db.Clozes.Where(z => ids.Contains(z.Id))
            .Select(z => new Row(z, z.Sentence, z.Word, 0, true, CardState.New, 0, db.CardNotes.Where(n => n.ClozeId == z.Id).Select(n => n.Text).FirstOrDefault()))
            .ToListAsync(ct);
        return ids.Select(id => rows.First(r => r.Cloze.Id == id)).ToList();
    }

    internal IQueryable<Cloze.Data.Cloze> NewQuery(string? collection, bool needAudio, int courseId, int startRank)
    {
        // Startrangen (placeringstestet) gäller ordförrådet, inte grammatiken: att man kan ordet "entrar" betyder inte att man kan pretéritum.
        // Nya grammatikkort kommer bara när man tränar ett spår (samling vald); den vanliga rundan är fortfarande frekvensordningen.
        var mine = collection == MyWordsService.Slug;
        // Mina ord väljer ord, inte frekvensnivå: placeringstestets startrang gäller inte (ett sparat ord är sparat för att användaren vill träna det).
        var q = db.Clozes.Where(z => z.Sentence.CourseId == courseId && (mine || z.GrammarTag != null || z.Rank >= startRank) && !z.Disabled && z.RetiredAt == null && !db.HiddenClozes.Any(h => h.ClozeId == z.Id) && !db.Cards.Any(c => c.ClozeId == z.Id));
        q = mine ? MyWordsService.OfMyWords(q, db, courseId)
            : !string.IsNullOrEmpty(collection) ? q.Where(z => z.Collection == collection) : q.Where(z => z.GrammarTag == null);
        if (needAudio) q = q.Where(z => z.Sentence.AudioUrl != null);
        return q;
    }

    internal sealed record Row(Cloze.Data.Cloze Cloze, Sentence Sentence, Word Word, int Reps, bool IsNew, CardState State, double Stability, string? Note);

    /// <summary>
    /// Korten, med de "lookalikes" klienten behöver för att rätta ett skrivet ord som servern (se <see cref="WordLists.ConfusablesAsync"/>).
    /// Godtagbara alternativ skickas <b>aldrig</b> hit: de skulle avslöja facit för andra ord, och en lookalike som också är ett alternativ tas bort.
    /// </summary>
    internal async Task<List<CardDto>> ToDtosAsync(IReadOnlyList<Row> rows, PlayMode mode, int courseId, CancellationToken ct)
    {
        var dtos = new List<CardDto>(rows.Count);
        var types = mode != PlayMode.Dictate;   // även Flerval: man kan byta till Skriv på kortet (E1-04)
        var ids = rows.Select(r => r.Cloze.Id).ToList();
        var alts = (await db.ClozeAlternatives.AsNoTracking().Where(a => ids.Contains(a.ClozeId)).Select(a => new { a.ClozeId, a.Form }).ToListAsync(ct))
            .ToLookup(a => a.ClozeId, a => a.Form);
        foreach (var r in rows)
        {
            IReadOnlyList<string>? confusable = null;
            var own = alts![r.Cloze.Id].ToHashSet(StringComparer.Ordinal);
            if (types) confusable = (await wordLists.ConfusablesAsync(courseId, r.Cloze.Answer, ct)).Where(w => !own.Contains(w)).ToList();
            dtos.Add(ToDto(r, mode, confusable, own));
        }
        return dtos;
    }

    private static CardDto ToDto(Row r, PlayMode mode, IReadOnlyList<string>? confusable, IReadOnlySet<string> alternatives)
    {
        var text = r.Sentence.Text;
        var start = Math.Clamp(r.Cloze.CharStart, 0, text.Length);
        var length = Math.Clamp(r.Cloze.CharLength, 0, text.Length - start);

        IReadOnlyList<string>? options = null;
        if (mode == PlayMode.Choice)
        {
            options = r.Cloze.Distractors
                .Where(d => !string.Equals(d, r.Cloze.Answer, StringComparison.OrdinalIgnoreCase))
                // Ett godtaget alternativ är aldrig ett felaktigt val (import och adminverktyget håller redan isär dem; här är ett sista skydd).
                .Where(d => !alternatives.Contains(AnswerChecker.Normalize(d)))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .Take(3)
                .Append(r.Cloze.Answer)
                .OrderBy(_ => Random.Shared.Next())
                .ToList();
        }

        return new CardDto(
            r.Cloze.Id,
            r.Sentence.Id,
            mode.ToWire(),
            r.Cloze.Collection,
            r.IsNew,
            text[..start],
            r.Cloze.Answer,
            text[(start + length)..],
            r.Sentence.Translation,
            options,
            r.Sentence.AudioUrl,
            r.Sentence.Voice,
            r.Word.Lemma,
            r.Word.PartOfSpeech,
            r.Word.FrequencyRank,
            r.Reps,
            r.Sentence.AuthorEs,
            r.Sentence.AuthorEn,
            Mastery.Percent(r.State, r.Stability),
            r.Note,
            confusable,
            r.Cloze.GrammarTag,
            r.Cloze.Morph);
    }
}
