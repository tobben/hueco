using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Importer.Steps;

/// <summary>Varför en lucka dras tillbaka (ADR 0021). En lucka räknas under den första träffande orsaken, i den här ordningen.</summary>
public enum RetireReason
{
    /// <summary>Meningen (spanska eller engelska) har svordomar, könsord, slurs m.m. enligt <see cref="ContentRules.Assess"/> (eller sex/självmord utan <c>--allow-sensitive</c>).</summary>
    BlockedSentence,
    /// <summary>Svaret eller en distraktor är ett ord som aldrig får visas (<see cref="ContentRules.IsBlockedWord"/>).</summary>
    BlockedWord,
    /// <summary>Luckan ingår inte längre i det inlästa urvalet (strängare regler, annat urval, kvaliteten under gränsen).</summary>
    NotInSelection,
}

/// <param name="Retire">Falskt: dra inte tillbaka något (<c>--no-retire</c>, <c>--legacy</c>); luckor som kommit med igen återställs ändå.</param>
/// <param name="Blocklist">Pensionera luckor i meningar med blockerat innehåll och luckor med blockerade ord (av i <c>--legacy</c>).</param>
/// <param name="AllowSensitive">Släpp igenom sex/nakenhet/självmord (samma flagga som <c>cloze</c>).</param>
/// <param name="Force">Hoppa över skyddet mot att dra tillbaka mer än <see cref="RetireStep.MaxShare"/> av kursens aktiva luckor i en körning.</param>
/// <param name="DryRun">Beräkna och rapportera, skriv inget.</param>
public sealed record RetireOptions(bool Retire = true, bool Blocklist = true, bool AllowSensitive = false, bool Force = false, bool DryRun = false);

/// <summary>Vad en körning gör (eller, vid torrkörning, skulle göra).</summary>
public sealed record RetireReport(int Active, IReadOnlyDictionary<RetireReason, int> ToRetire, int ToRestore, bool Guarded, bool Applied, bool RetireDisabled)
{
    public int RetireTotal => ToRetire.Values.Sum();
    /// <summary>Antal luckor som faktiskt fick <c>RetiredAt</c> satt.</summary>
    public int Retired => Applied && !Guarded && !RetireDisabled ? RetireTotal : 0;
    public int Restored => Applied ? ToRestore : 0;

    public static string Name(RetireReason r) => r switch
    {
        RetireReason.BlockedSentence => "blockerad mening (svordomar m.m.)",
        RetireReason.BlockedWord => "blockerat ord som svar eller distraktor",
        _ => "ingår inte längre i urvalet",
    };

    public IEnumerable<string> Lines(bool dryRun)
    {
        var verb = dryRun ? "skulle dras tillbaka" : RetireDisabled ? "skulle ha dragits tillbaka (avstängt)" : Guarded ? "skulle ha dragits tillbaka (stoppat av skyddet)" : "indragna";
        yield return $"Aktiva luckor i kursen: {Active}. {RetireTotal} luckor {verb}:";
        foreach (var r in Enum.GetValues<RetireReason>()) yield return $"  {Name(r)}: {ToRetire.GetValueOrDefault(r)}";
        yield return $"{(dryRun ? "Skulle återställas" : "Återställda")} (kom med i urvalet igen): {ToRestore}";
        if (Guarded)
            yield return $"STOPP: {RetireTotal} av {Active} aktiva luckor ({100.0 * RetireTotal / Math.Max(1, Active):0.#} %) är mer än {RetireStep.MaxShare:P0}. " +
                         "Inget drogs tillbaka. Kontrollera att urvalet och blocklistan är rätta, kör annars om med --force-retire.";
    }
}

/// <summary>
/// "Dra tillbaka" luckor (ADR 0021): sätter <c>Cloze.RetiredAt</c> så att luckan aldrig serveras som ny, utan att röra kort, <c>ReviewLog</c> eller statistik.
/// Delas av <c>load</c> (urvalet som just lästs in) och kommandot <c>retire</c> (urvalet ur arbetskatalogen, eller bara blocklistan med <c>--blocklist</c>).
/// Idempotent: en redan indragen lucka stämplas inte om, och en körning utan ändringar skriver ingenting.
/// </summary>
public static class RetireStep
{
    /// <summary>Mer än så här av kursens aktiva luckor i en körning kräver <c>--force-retire</c> (ett felaktigt tomt urval ska inte tömma appen).</summary>
    public const double MaxShare = 0.30;

    /// <param name="selection">Luckorna (mening, samling) i det inlästa urvalet; null = okänt urval (bara blocklistan prövas och inget återställs).</param>
    /// <param name="selectionCollections">Samlingarna som urvalet täcker: luckor i andra samlingar bedöms inte (grammatikspåren om <c>grammar</c> inte körts).</param>
    public static async Task<RetireReport> RunAsync(ClozeDb db, int courseId, ISet<(long SentenceId, string Collection)>? selection, ISet<string>? selectionCollections,
        RetireOptions options, DateTime? now = null, CancellationToken ct = default)
    {
        var blocked = new HashSet<long>();
        if (options.Blocklist)
        {
            var sentences = await db.Sentences.AsNoTracking().Where(s => s.CourseId == courseId).Select(s => new { s.Id, s.Text, s.Translation }).ToListAsync(ct);
            foreach (var s in sentences)
            {
                var offense = ContentRules.Assess(s.Text, s.Translation);
                if (offense == Offense.Blocked || (offense == Offense.Sensitive && !options.AllowSensitive)) blocked.Add(s.Id);
            }
        }

        var clozes = await db.Clozes.AsNoTracking().Where(z => z.Sentence.CourseId == courseId)
            .Select(z => new { z.Id, z.SentenceId, z.Collection, z.Answer, z.Distractors, z.RetiredAt }).ToListAsync(ct);

        var toRetire = new Dictionary<RetireReason, List<long>>();
        var toRestore = new List<long>();
        var active = 0;
        foreach (var z in clozes)
        {
            RetireReason? reason = null;
            if (options.Blocklist && blocked.Contains(z.SentenceId)) reason = RetireReason.BlockedSentence;
            else if (options.Blocklist && (ContentRules.IsBlockedWord(z.Answer) || z.Distractors.Any(ContentRules.IsBlockedWord))) reason = RetireReason.BlockedWord;
            var inSelection = selection is not null && selection.Contains((z.SentenceId, z.Collection));
            if (reason is null && selection is not null && selectionCollections is not null && selectionCollections.Contains(z.Collection) && !inSelection)
                reason = RetireReason.NotInSelection;

            if (z.RetiredAt is null)
            {
                active++;
                if (reason is { } r)
                {
                    if (!toRetire.TryGetValue(r, out var list)) toRetire[r] = list = [];
                    list.Add(z.Id);
                }
            }
            else if (reason is null && inSelection) toRestore.Add(z.Id);
        }

        var retireTotal = toRetire.Values.Sum(l => l.Count);
        var guarded = options.Retire && !options.Force && retireTotal * 10 > 3 * active;
        var report = new RetireReport(active, Enum.GetValues<RetireReason>().ToDictionary(r => r, r => toRetire.TryGetValue(r, out var l) ? l.Count : 0),
            toRestore.Count, guarded, Applied: !options.DryRun, RetireDisabled: !options.Retire);
        if (options.DryRun) return report;

        var stamp = now ?? DateTime.UtcNow;
        if (options.Retire && !guarded)
            foreach (var chunk in toRetire.Values.SelectMany(l => l).Chunk(1000))
                await db.Clozes.Where(z => chunk.Contains(z.Id) && z.RetiredAt == null).ExecuteUpdateAsync(s => s.SetProperty(z => z.RetiredAt, stamp), ct);
        foreach (var chunk in toRestore.Chunk(1000))
            await db.Clozes.Where(z => chunk.Contains(z.Id) && z.RetiredAt != null).ExecuteUpdateAsync(s => s.SetProperty(z => z.RetiredAt, (DateTime?)null), ct);
        return report;
    }

    /// <summary>
    /// Urvalet som <c>load</c> skulle läsa in ur arbetskatalogen, utan att skriva något: luckor vars mening finns bland paren och har kvalitet över gränsen.
    /// Samma grindar som <see cref="LoadStep.LoadAsync"/>.
    /// </summary>
    public static (HashSet<(long, string)> Selection, HashSet<string> Collections) SelectionFromWork(WorkDir work)
    {
        var pairs = Jsonl.Read<PairRecord>(work.Pairs).Select(p => p.Id).ToHashSet();
        var quality = Jsonl.Read<QualityRecord>(work.Quality).ToDictionary(q => q.SentenceId);
        var selection = new HashSet<(long, string)>();
        foreach (var c in Jsonl.Read<ClozeRecord>(work.Clozes))
            if (pairs.Contains(c.SentenceId) && quality.TryGetValue(c.SentenceId, out var q) && q.Score >= QualityRecord.MinScore) selection.Add((c.SentenceId, c.Collection));
        return (selection, selection.Select(s => s.Item2).ToHashSet());
    }

    /// <summary><c>retire [--blocklist] [--dry-run] [--force-retire] [--allow-sensitive] [--course 1] [--connection ...] [--work ...]</c>.</summary>
    public static async Task RunCommandAsync(WorkDir work, string connectionString, int courseId, bool blocklistOnly, RetireOptions options, CancellationToken ct)
    {
        var db = new ClozeDb(new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(connectionString).Options);
        await using var _ = db;
        // Inga automatiska migreringar här: kolumnen RetiredAt måste finnas (kör load eller starta API:t en gång först).
        RetireReport report;
        if (blocklistOnly) report = await RunAsync(db, courseId, null, null, options, ct: ct);
        else
        {
            var (selection, collections) = SelectionFromWork(work);
            report = await RunAsync(db, courseId, selection, collections, options, ct: ct);
        }
        foreach (var line in report.Lines(options.DryRun)) Console.WriteLine(line);
        if (options.DryRun) Console.WriteLine("Torrkörning: inget skrevs.");
        else if (report.Guarded) throw new InvalidOperationException("Skyddet stoppade körningen (se ovan).");
        else Console.WriteLine("Klart. Kör ANALYZE \"Clozes\"; i Postgres efteråt (docs/DRIFT.md).");
    }
}
