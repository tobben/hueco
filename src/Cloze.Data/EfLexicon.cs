using Cloze.Core.Lexicon;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Data;

/// <summary>Ordboken (<c>WordGlosses</c>), de kända formerna (<c>KnownForms</c>) och frekvenserna (<c>LemmaFrequencies</c>) för en kurs, för <see cref="LookupResolver"/>.</summary>
public sealed class EfLexicon(ClozeDb db, int courseId) : ILexicon
{
    public async Task<IReadOnlyList<GlossRow>> GlossesAsync(IReadOnlyCollection<string> forms, CancellationToken ct)
    {
        if (forms.Count == 0) return [];
        var list = forms.ToList();
        var rows = await db.WordGlosses.AsNoTracking().Where(g => g.CourseId == courseId && list.Contains(g.Form)).ToListAsync(ct);
        return rows.Select(g => new GlossRow(g.Form, g.Sense, g.Lemma, g.PartOfSpeech, g.Gender, g.Glosses, g.Relation, g.Rank)).ToList();
    }

    public async Task<IReadOnlySet<string>> KnownAsync(IReadOnlyCollection<string> forms, CancellationToken ct)
    {
        if (forms.Count == 0) return new HashSet<string>();
        var list = forms.ToList();
        return (await db.KnownForms.AsNoTracking().Where(k => k.CourseId == courseId && list.Contains(k.Form)).Select(k => k.Form).ToListAsync(ct)).ToHashSet(StringComparer.Ordinal);
    }

    public async Task<IReadOnlyList<string>> KnownByLengthAsync(int min, int max, CancellationToken ct) =>
        await db.KnownForms.AsNoTracking().Where(k => k.CourseId == courseId && k.Form.Length >= min && k.Form.Length <= max).Select(k => k.Form).ToListAsync(ct);

    public Task<int?> LemmaRankAsync(string lemma, CancellationToken ct) =>
        db.LemmaFrequencies.AsNoTracking().Where(f => f.CourseId == courseId && f.Lemma == lemma).Select(f => (int?)f.Rank).FirstOrDefaultAsync(ct);
}
