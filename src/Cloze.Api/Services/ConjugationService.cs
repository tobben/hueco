using System.Collections.Concurrent;
using Cloze.Core.Conjugation;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Api.Services;

/// <summary>
/// Verbtabellen för "Böj verbet" (E15-06, ADR 0017) per kurs, byggd av <see cref="FormBank"/> ur befintliga <c>Cloze</c>-rader (lemma, <c>Morph</c> och formen i meningen).
/// Singleton med minnescache som <see cref="WordLists"/>: en fråga över alla verbluckor kostar, men tabellen är gemensam för alla användare och ändras bara vid en import.
/// Tom databas (utvecklingsdatabas som inte importerats) ger en tom tabell, och då visar klienten ett tomt läge.
/// </summary>
public sealed class ConjugationBank(IServiceScopeFactory scopes, TimeProvider clock)
{
    public static readonly TimeSpan Ttl = TimeSpan.FromMinutes(10);

    public sealed class Loaded(DateTime at, IReadOnlyList<ConfirmedForm> forms)
    {
        public DateTime At { get; } = at;
        public IReadOnlyList<ConfirmedForm> Forms { get; } = forms;
        public IReadOnlyDictionary<string, ConfirmedForm> ById { get; } = forms.ToDictionary(f => f.Id, StringComparer.Ordinal);
        public ILookup<string, ConfirmedForm> ByLemma { get; } = forms.ToLookup(f => f.Lemma, StringComparer.Ordinal);
    }

    private readonly ConcurrentDictionary<int, Loaded> _cache = new();
    private readonly SemaphoreSlim _gate = new(1, 1);

    public void Invalidate() => _cache.Clear();

    public async Task<Loaded> GetAsync(int courseId, CancellationToken ct)
    {
        if (_cache.TryGetValue(courseId, out var hit) && clock.GetUtcNow().UtcDateTime - hit.At < Ttl) return hit;
        await _gate.WaitAsync(ct);
        try
        {
            if (_cache.TryGetValue(courseId, out hit) && clock.GetUtcNow().UtcDateTime - hit.At < Ttl) return hit;
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<ClozeDb>();
            // Bara verb (spaCy: VERB eller AUX) med böjning, ur luckor som inte stängts av. Unikt per (lemma, böjning, form, mening).
            var rows = await db.Clozes.AsNoTracking()
                .Where(z => z.Sentence.CourseId == courseId && !z.Disabled && z.RetiredAt == null && z.Morph != null && (z.Word.PartOfSpeech == "VERB" || z.Word.PartOfSpeech == "AUX"))
                .Select(z => new { z.Word.Lemma, z.Morph, z.Answer, z.SentenceId, z.Word.FrequencyRank })
                .Distinct()
                .ToListAsync(ct);
            // Rang ur frekvenslistan (lemmats plats) när den finns, annars ordets egen rang.
            var lemmaRank = await db.LemmaFrequencies.AsNoTracking().Where(f => f.CourseId == courseId).ToDictionaryAsync(f => f.Lemma, f => f.Rank, ct);
            var observed = rows.Select(r =>
            {
                var lemma = FormBank.Norm(r.Lemma);
                return new ObservedForm(lemma, r.Morph, r.Answer, r.SentenceId, lemmaRank.TryGetValue(lemma, out var rank) ? rank : r.FrequencyRank);
            });
            var loaded = new Loaded(clock.GetUtcNow().UtcDateTime, FormBank.Build(observed));
            _cache[courseId] = loaded;
            return loaded;
        }
        finally { _gate.Release(); }
    }
}

/// <summary>Tempusen i "Böj verbet": namn och en kort förklaring på svenska. Samma namn som grammatikspåren där ett spår finns.</summary>
public static class ConjugationTenses
{
    public sealed record Info(string Tense, string Name, string Description);

    public static readonly IReadOnlyList<Info> All =
    [
        new(Tenses.Presens, "Presente", "Det som sker nu och det man brukar göra: hablo, comes, vive."),
        new(Tenses.Preteritum, "Pretérito indefinido", "Avslutade händelser i det förflutna: hablé, comió, fueron."),
        new(Tenses.Imperfekt, "Pretérito imperfecto", "Vanor och beskrivande tillstånd i det förflutna: hablaba, era, tenía."),
        new(Tenses.Futurum, "Futuro simple", "Det som kommer att hända: hablaré, vendrá."),
        new(Tenses.Konditionalis, "Condicional", "Det som skulle hända, och artiga önskemål: hablaría, me gustaría."),
        new(Tenses.PresensKonjunktiv, "Presente de subjuntivo", "Önskan, tvivel och känslor, ofta efter que: quiero que vengas."),
        new(Tenses.Participio, "Participio", "Perfektparticip, det som används efter haber: hablado, comido, hecho."),
        new(Tenses.Gerundio, "Gerundio", "Något som pågår, ofta efter estar: hablando, comiendo."),
    ];

    public static Info Of(string tense) => All.First(t => t.Tense == tense);
}

/// <summary>Väljer en runda ur verbtabellen och lägger på betydelse och övriga former (ADR 0017). Ingen skrivning: svaren rättas och minns av klienten.</summary>
public class ConjugationService(ConjugationBank bank, StatsService stats, ClozeDb db)
{
    /// <summary>Ett tempus är en svag punkt under den här träffsäkerheten (samma gräns som Dagens runda).</summary>
    public const int WeakBelowPct = SmartRoundService.WeakBelowPct;

    /// <summary>Högst så många andra former av samma verb följer med ett kort (för rättningens "det där är imperfekt").</summary>
    public const int MaxOtherForms = 30;

    public abstract record Outcome
    {
        public sealed record Ok(ConjugationSetDto Set) : Outcome;
        public sealed record InvalidTense : Outcome;
        public sealed record InvalidList : Outcome;
    }

    public async Task<Outcome> BuildAsync(int courseId, string? tense, int? size, string? skipRaw, string? retryRaw, CancellationToken ct)
    {
        if (!string.IsNullOrEmpty(tense) && !Tenses.IsValid(tense)) return new Outcome.InvalidTense();
        if (ConjugationRound.ParseIds(skipRaw, ConjugationRound.MaxSkip) is not { } skip
            || ConjugationRound.ParseIds(retryRaw, ConjugationRound.MaxRetry) is not { } retry) return new Outcome.InvalidList();
        var only = string.IsNullOrEmpty(tense) ? null : tense;

        var loaded = await bank.GetAsync(courseId, ct);
        // Svaga tempus ur samma underlag som Statistik och Dagens runda (användarens egna svar, 30 dagar).
        var weakTenses = (await stats.WeakPointsAsync(courseId, ct))
            .Where(w => w.AccuracyPct < WeakBelowPct && Tenses.IsValid(w.Tag)).Select(w => w.Tag).ToList();

        var chosen = ConjugationRound.Compose(loaded.Forms, ConjugationRound.ClampSize(size), only, weakTenses, skip.ToHashSet(StringComparer.Ordinal), retry);
        var order = chosen.ToList();
        Random.Shared.Shuffle(System.Runtime.InteropServices.CollectionsMarshal.AsSpan(order));

        var glosses = await GlossesAsync(courseId, order.Select(f => f.Lemma).Distinct().ToList(), ct);
        var items = order.Select(f => new ConjugationItemDto(
            f.Id, f.Lemma, glosses.GetValueOrDefault(f.Lemma), f.Tense, ConjugationTenses.Of(f.Tense).Name, f.Person, f.Form,
            loaded.ByLemma[f.Lemma].Where(o => o.Id != f.Id && o.Form != f.Form)
                .OrderBy(o => Tenses.OrderOf(o.Tense)).ThenBy(o => Tenses.PersonOrder(o.Person)).Take(MaxOtherForms)
                .Select(o => new ConjugationFormDto(o.Form, o.Tense, o.Person)).ToList())).ToList();

        var tenses = ConjugationTenses.All.Select(t =>
        {
            var forms = loaded.Forms.Where(f => f.Tense == t.Tense).ToList();
            return new ConjugationTenseDto(t.Tense, t.Name, t.Description, forms.Count, forms.Select(f => f.Lemma).Distinct().Count(), weakTenses.Contains(t.Tense));
        }).ToList();
        return new Outcome.Ok(new ConjugationSetDto(items, tenses));
    }

    /// <summary>Betydelsen (högst två engelska översättningar) ur ordboken, för lemman som har en verbpost med innehåll.</summary>
    private async Task<Dictionary<string, string>> GlossesAsync(int courseId, List<string> lemmas, CancellationToken ct)
    {
        if (lemmas.Count == 0) return [];
        var rows = await db.WordGlosses.AsNoTracking().Where(g => g.CourseId == courseId && lemmas.Contains(g.Form) && g.PartOfSpeech == "verb").ToListAsync(ct);
        return rows.Where(g => g.Glosses.Count > 0).GroupBy(g => g.Form)
            .ToDictionary(g => g.Key, g => string.Join(", ", g.OrderBy(x => x.Sense).First().Glosses.Take(2)));
    }
}
