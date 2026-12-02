using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Importer.Steps;

public record LoadSummary(int Sentences, int NewClozes, int UpdatedClozes, int ResetCards, int SkippedLowQuality, int AlternativesAdded = 0, int AlternativesRemoved = 0, int KnownForms = 0,
    int LemmaFrequencies = 0, int GlossRows = 0, int WordCounts = 0, int StaleClozes = 0, RetireReport? Retire = null);

/// <summary>
/// Steg 8: skriv till Postgres. Matchar på Tatoeba-id (och samling) så att en ny import kan köras om utan att
/// FSRS-historiken förloras. Ändras en lucka (annat svar) nollställs bara det kortet; <c>ReviewLog</c> rörs aldrig.
/// <para>
/// Alternativ per lucka (<c>ClozeAlternatives</c>) ersätts vid varje körning, men bara de som importen själv skrivit (<c>Source = import</c>):
/// de en administratör godkänt ("Godkänn som alternativ") lever kvar, och inga kort nollställs av att alternativen ändras.
/// Ett alternativ som blivit lika med svaret eller en distraktor tas bort. Kända ordformer (<c>KnownForms</c>) synkas som en mängd.
/// </para>
/// <para>
/// Ordförrådstäckningen (E3): <c>Word.FrequencyCount</c> sätts ur <c>lemma_counts.json</c> på alla kursens ord (nya och gamla), och
/// <c>LemmaFrequencies</c> (de 20 000 vanligaste lemmana, nämnaren) synkas som en mängd. Ordboken för ordslagning (<c>WordGlosses</c>) synkas
/// per ordform: oförändrade former rörs inte, ändrade byts och former som försvunnit tas bort.
/// </para>
/// </summary>
public static class LoadStep
{
    public static async Task<LoadSummary> LoadAsync(
        ClozeDb db,
        IReadOnlyDictionary<long, PairRecord> pairs,
        IEnumerable<ClozeRecord> clozes,
        IReadOnlyDictionary<long, QualityRecord> quality,
        IReadOnlyDictionary<long, AudioRecord> audio,
        int courseId = Course.SpanishFromEnglishId,
        CancellationToken ct = default,
        IReadOnlyCollection<string>? knownForms = null,
        IReadOnlyDictionary<string, int>? lemmaRanks = null,
        IReadOnlyDictionary<string, long>? lemmaCounts = null,
        IReadOnlyCollection<GlossRecord>? glosses = null,
        RetireOptions? retire = null)
    {
        var words = await db.Words.Where(w => w.CourseId == courseId).ToDictionaryAsync(w => (w.Lemma, w.Form), ct);
        var sentences = await db.Sentences.ToDictionaryAsync(s => s.Id, ct);
        var existing = await db.Clozes.ToDictionaryAsync(c => (c.SentenceId, c.Collection), ct);

        int newClozes = 0, updated = 0, reset = 0, lowQuality = 0;
        var touched = new HashSet<long>();
        var seen = new HashSet<(long, string)>();
        var withAlternatives = new List<(Cloze.Data.Cloze Cloze, List<string> Forms)>();

        foreach (var c in clozes)
        {
            if (!pairs.TryGetValue(c.SentenceId, out var pair)) continue;
            if (!quality.TryGetValue(c.SentenceId, out var q) || q.Score < QualityRecord.MinScore) { lowQuality++; continue; }

            // --- mening ---
            if (!sentences.TryGetValue(pair.Id, out var sentence))
            {
                sentence = new Sentence { Id = pair.Id, CourseId = courseId };
                db.Sentences.Add(sentence);
                sentences[pair.Id] = sentence;
            }
            sentence.Text = pair.Text;
            sentence.Translation = pair.Translation;
            sentence.TranslationId = pair.TranslationId;
            sentence.AuthorEs = pair.AuthorEs;
            sentence.AuthorEn = pair.AuthorEn;
            sentence.QualityScore = q.Score;
            if (audio.TryGetValue(pair.Id, out var a)) { sentence.AudioUrl = a.Url; sentence.Voice = a.Voice; }
            touched.Add(pair.Id);

            // --- ord ---
            if (!words.TryGetValue((c.Lemma, c.Form), out var word))
            {
                word = new Word { CourseId = courseId, Lemma = c.Lemma, Form = c.Form };
                db.Words.Add(word);
                words[(c.Lemma, c.Form)] = word;
            }
            word.FrequencyRank = c.FrequencyRank;
            word.PartOfSpeech = c.PartOfSpeech;
            seen.Add((c.SentenceId, c.Collection));

            // --- lucka ---
            if (existing.TryGetValue((c.SentenceId, c.Collection), out var cloze))
            {
                if (!string.Equals(cloze.Answer, c.Answer, StringComparison.Ordinal))
                {
                    // Importen har ingen inloggad användare: nollställ kortet för alla användare, men rör aldrig ReviewLog.
                    var cards = await db.Cards.IgnoreQueryFilters().Where(x => x.ClozeId == cloze.Id).ToListAsync(ct);
                    db.Cards.RemoveRange(cards);
                    reset += cards.Count;
                }
                updated++;
            }
            else
            {
                cloze = new Cloze.Data.Cloze { SentenceId = c.SentenceId, Collection = c.Collection };
                db.Clozes.Add(cloze);
                existing[(c.SentenceId, c.Collection)] = cloze;
                newClozes++;
            }
            cloze.Sentence = sentence;
            cloze.Word = word;
            cloze.TokenIndex = c.TokenIndex;
            cloze.CharStart = c.CharStart;
            cloze.CharLength = c.CharLength;
            cloze.Answer = c.Answer;
            cloze.Distractors = c.Distractors;
            cloze.Rank = c.Order ?? c.FrequencyRank;
            // Grammatikspåret och böjningen skrivs om vid varje körning (en ändrad regel ska kunna rätta en gammal tagg); kort rörs inte.
            cloze.GrammarTag = c.GrammarTag;
            cloze.Morph = c.Morph;
            if (c.Alternatives is not null) withAlternatives.Add((cloze, c.Alternatives));
        }

        await db.SaveChangesAsync(ct);
        // Luckor som finns i databasen men inte längre i urvalet (en strängare regel, ett annat urval). De tas inte bort: ett kort kan ha historik,
        // och att dra tillbaka en lucka kräver ett medvetet beslut (docs/CONTENT-QUALITY.md). Bara de samlingar som filen innehåller räknas.
        var collections = existing.Keys.Where(k => seen.Any(x => x.Item2 == k.Collection)).Select(k => k.Collection).ToHashSet();
        var stale = existing.Keys.Count(k => collections.Contains(k.Collection) && !seen.Contains((k.SentenceId, k.Collection)));
        var (altAdded, altRemoved) = await SyncAlternativesAsync(db, withAlternatives, ct);
        var known = knownForms is null ? 0 : await SyncKnownFormsAsync(db, courseId, knownForms, ct);
        var wordCounts = lemmaCounts is null ? 0 : await SetWordCountsAsync(db, courseId, lemmaCounts, ct);
        var lemmaFreq = lemmaRanks is null || lemmaCounts is null ? 0 : await SyncLemmaFrequenciesAsync(db, courseId, lemmaRanks, lemmaCounts, ct);
        var glossRows = glosses is null ? 0 : await SyncGlossesAsync(db, courseId, glosses, ct);
        // Dra tillbaka luckor som lämnat urvalet eller har blockerat innehåll och återställ de som kommit med igen (ADR 0021). Sist, så att tidigare steg
        // inte ser ändringen; med --no-retire/--legacy dras inget tillbaka (ändringen av ReviewLog/kort sker aldrig här).
        db.ChangeTracker.Clear();
        var retireReport = await RetireStep.RunAsync(db, courseId, seen, seen.Select(x => x.Item2).ToHashSet(), retire ?? new RetireOptions(), ct: ct);
        return new LoadSummary(touched.Count, newClozes, updated, reset, lowQuality, altAdded, altRemoved, known, lemmaFreq, glossRows, wordCounts, stale, retireReport);
    }

    /// <summary>Sätter <c>FrequencyCount</c> på kursens alla ord (även de som inte är med i den här körningens luckor). Ger antal ord som fick ett värde.</summary>
    private static async Task<int> SetWordCountsAsync(ClozeDb db, int courseId, IReadOnlyDictionary<string, long> counts, CancellationToken ct)
    {
        var words = await db.Words.Where(w => w.CourseId == courseId).ToListAsync(ct);
        var set = 0;
        foreach (var w in words)
        {
            var n = counts.GetValueOrDefault(w.Lemma);
            if (n > 0) set++;
            w.FrequencyCount = n;
        }
        await db.SaveChangesAsync(ct);
        return set;
    }

    /// <summary>Gör kursens <c>LemmaFrequencies</c> lika med de <see cref="LemmaFrequency.MaxRank"/> vanligaste lemmana (rang och antal).</summary>
    private static async Task<int> SyncLemmaFrequenciesAsync(ClozeDb db, int courseId, IReadOnlyDictionary<string, int> ranks, IReadOnlyDictionary<string, long> counts, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        var wanted = ranks.Where(kv => kv.Value is >= 1 and <= LemmaFrequency.MaxRank && kv.Key.Length is > 0 and <= 60 && counts.ContainsKey(kv.Key))
            .ToDictionary(kv => kv.Key, kv => (Rank: kv.Value, Count: counts[kv.Key]), StringComparer.Ordinal);
        var have = await db.LemmaFrequencies.Where(f => f.CourseId == courseId).AsNoTracking().ToDictionaryAsync(f => f.Lemma, StringComparer.Ordinal, ct);
        // Ändrad rang eller antal byts (rang är unik, så borttagning före insättning).
        var stale = have.Where(kv => !wanted.TryGetValue(kv.Key, out var w) || w.Rank != kv.Value.Rank || w.Count != kv.Value.Count).Select(kv => kv.Key).ToList();
        foreach (var chunk in stale.Chunk(1000))
            await db.LemmaFrequencies.Where(f => f.CourseId == courseId && chunk.Contains(f.Lemma)).ExecuteDeleteAsync(ct);
        var staleSet = stale.ToHashSet(StringComparer.Ordinal);
        db.LemmaFrequencies.AddRange(wanted.Where(kv => !have.ContainsKey(kv.Key) || staleSet.Contains(kv.Key))
            .Select(kv => new LemmaFrequency { CourseId = courseId, Lemma = kv.Key, Rank = kv.Value.Rank, Count = kv.Value.Count }));
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();
        return wanted.Count;
    }

    private static string Signature(IEnumerable<GlossRecord> rows) =>
        string.Join("\n", rows.OrderBy(r => r.Sense).Select(r => $"{r.Sense}|{r.Lemma}|{r.Pos}|{r.Gender}|{r.Relation}|{r.Rank}|{string.Join("\u001f", r.Glosses)}"));

    /// <summary>Gör kursens <c>WordGlosses</c> lika med <paramref name="rows"/>, form för form: oförändrade formers rader lämnas orörda.</summary>
    private static async Task<int> SyncGlossesAsync(ClozeDb db, int courseId, IReadOnlyCollection<GlossRecord> rows, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        var wanted = rows.Where(r => r.Form.Length is > 0 and <= 60 && r.Lemma.Length is > 0 and <= 60).GroupBy(r => r.Form, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.Ordinal);
        var haveRows = await db.WordGlosses.Where(g => g.CourseId == courseId).AsNoTracking().ToListAsync(ct);
        var have = haveRows.GroupBy(r => r.Form, StringComparer.Ordinal).ToDictionary(g => g.Key,
            g => Signature(g.Select(r => new GlossRecord(r.Form, r.Sense, r.Lemma, r.PartOfSpeech, r.Gender, r.Glosses, r.Relation, r.Rank))), StringComparer.Ordinal);

        var changed = have.Where(kv => !wanted.TryGetValue(kv.Key, out var w) || Signature(w) != kv.Value).Select(kv => kv.Key).ToList();
        foreach (var chunk in changed.Chunk(1000))
            await db.WordGlosses.Where(g => g.CourseId == courseId && chunk.Contains(g.Form)).ExecuteDeleteAsync(ct);
        var changedSet = changed.ToHashSet(StringComparer.Ordinal);

        db.ChangeTracker.AutoDetectChangesEnabled = false;
        var pending = 0;
        foreach (var (form, list) in wanted)
        {
            if (have.ContainsKey(form) && !changedSet.Contains(form)) continue;
            foreach (var r in list)
                db.WordGlosses.Add(new WordGloss { CourseId = courseId, Form = form, Sense = r.Sense, Lemma = r.Lemma, PartOfSpeech = r.Pos, Gender = r.Gender, Glosses = r.Glosses, Relation = r.Relation, Rank = r.Rank });
            if (++pending >= 2000) { await db.SaveChangesAsync(ct); db.ChangeTracker.Clear(); pending = 0; }
        }
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();
        db.ChangeTracker.AutoDetectChangesEnabled = true;
        return wanted.Values.Sum(l => l.Count);
    }

    private static string Norm(string s) => Cloze.Core.Grading.AnswerChecker.Normalize(s);

    /// <summary>Ersätter importens alternativ per lucka (inte administratörens) och rensar alternativ som krockar med svaret eller distraktorerna.</summary>
    private static async Task<(int Added, int Removed)> SyncAlternativesAsync(ClozeDb db, List<(Cloze.Data.Cloze Cloze, List<string> Forms)> wanted, CancellationToken ct)
    {
        if (wanted.Count == 0) return (0, 0);
        var ids = wanted.Select(w => w.Cloze.Id).ToList();
        var have = (await db.ClozeAlternatives.Where(a => ids.Contains(a.ClozeId)).ToListAsync(ct)).ToLookup(a => a.ClozeId);
        var now = DateTime.UtcNow;
        int added = 0, removed = 0;

        foreach (var (cloze, forms) in wanted)
        {
            var answer = Norm(cloze.Answer);
            var answerPlain = Cloze.Core.Grading.AnswerChecker.StripAccents(answer);
            var distractors = cloze.Distractors.Select(Norm).ToHashSet();
            var target = forms.Select(Norm).Where(f => f != answer && Cloze.Core.Grading.AnswerChecker.StripAccents(f) != answerPlain && !distractors.Contains(f))
                .Distinct().ToHashSet();

            var mine = have[cloze.Id].ToList();
            foreach (var row in mine)
            {
                // Importens rader ersätts; administratörens bara om de blivit lika med svaret (svaret ändrades).
                var stale = row.Source == ClozeAlternative.ImportSource ? !target.Contains(row.Form) : (row.Form == answer || Cloze.Core.Grading.AnswerChecker.StripAccents(row.Form) == answerPlain);
                if (!stale) continue;
                db.ClozeAlternatives.Remove(row);
                removed++;
            }
            var existing = mine.Select(r => r.Form).ToHashSet();
            foreach (var f in target.Where(f => !existing.Contains(f)))
            {
                db.ClozeAlternatives.Add(new ClozeAlternative { ClozeId = cloze.Id, Form = f, Source = ClozeAlternative.ImportSource, CreatedAt = now });
                added++;
            }
        }
        await db.SaveChangesAsync(ct);
        return (added, removed);
    }

    /// <summary>Gör kursens kända former lika med <paramref name="forms"/> (lägger till saknade, tar bort de som inte längre finns).</summary>
    private static async Task<int> SyncKnownFormsAsync(ClozeDb db, int courseId, IReadOnlyCollection<string> forms, CancellationToken ct)
    {
        var wanted = forms.Select(Norm).Where(f => f.Length is > 0 and <= KnownFormsStep.MaxLength).ToHashSet(StringComparer.Ordinal);
        var have = await db.KnownForms.Where(f => f.CourseId == courseId).Select(f => f.Form).ToListAsync(ct);
        var haveSet = have.ToHashSet(StringComparer.Ordinal);
        var stale = have.Where(f => !wanted.Contains(f)).ToList();
        foreach (var chunk in stale.Chunk(1000))
            await db.KnownForms.Where(f => f.CourseId == courseId && chunk.Contains(f.Form)).ExecuteDeleteAsync(ct);
        db.KnownForms.AddRange(wanted.Where(f => !haveSet.Contains(f)).Select(f => new KnownForm { CourseId = courseId, Form = f }));
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();
        return wanted.Count;
    }

    /// <summary>
    /// Läser arbetskatalogens filer och laddar dem med <see cref="LoadAsync"/>. Delas av kommandot <c>load</c> och API:ts ContentSeeder,
    /// så att det finns en enda laddningslogik. <paramref name="warn"/> får varningarna om valfria filer som saknas.
    /// </summary>
    public static async Task<LoadSummary> LoadWorkDirAsync(ClozeDb db, WorkDir work, int courseId, RetireOptions? retire, Action<string>? warn, CancellationToken ct)
    {
        // Minnessnålt (API:t läser in det här i en container med begränsat minne): luckorna läses först, och av de ~130 000 paren och ~70 000 betygen
        // behålls bara de som en lucka pekar på. Alla pars texter räknas ändå med för de kända formerna, men strömmas förbi utan att sparas.
        var clozes = Jsonl.Read<ClozeRecord>(work.Clozes).ToList();
        var needed = clozes.Select(c => c.SentenceId).ToHashSet();
        var quality = Jsonl.Read<QualityRecord>(work.Quality).Where(q => needed.Contains(q.SentenceId)).ToDictionary(q => q.SentenceId);
        var audio = File.Exists(work.AudioResults)
            ? Jsonl.Read<AudioRecord>(work.AudioResults).Where(a => needed.Contains(a.SentenceId)).ToDictionary(a => a.SentenceId)
            : [];

        // Kända ordformer ur hela korpusen (inte bara de valda luckorna) och frekvenslistan, för att skilja stavfel från andra ord.
        var pairs = new Dictionary<long, PairRecord>();
        IEnumerable<string> Texts()
        {
            foreach (var p in Jsonl.Read<PairRecord>(work.Pairs))
            {
                if (needed.Contains(p.Id)) pairs[p.Id] = p;
                yield return p.Text;
            }
        }
        var knownForms = KnownFormsStep.Build(Texts(), File.Exists(work.FrequencyList) ? File.ReadLines(work.FrequencyList) : null);

        // Frekvenserna (E3-täckningen) och ordboken (E3-ordslagningen) är valfria: en arbetskatalog från före dem laddas som förut.
        var ranks = File.Exists(work.LemmaRanks) ? System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, int>>(File.ReadAllText(work.LemmaRanks)) : null;
        var counts = File.Exists(work.LemmaCounts) ? System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, long>>(File.ReadAllText(work.LemmaCounts)) : null;
        if (counts is null) warn?.Invoke("lemma_counts.json saknas; täckningen får ingen nämnare. Kör steget rank om.");
        var glosses = File.Exists(work.Glosses) ? Jsonl.Read<GlossRecord>(work.Glosses).ToList() : null;
        if (glosses is null) warn?.Invoke("glosses.jsonl saknas; ordslagningen får ingen ordbok. Kör fetch --source wiktionary och steget gloss.");

        return await LoadAsync(db, pairs, clozes, quality, audio, courseId, ct, knownForms, ranks, counts, glosses, retire);
    }

    /// <summary>En rad som beskriver vad en inläsning gjorde (för konsolen och loggen).</summary>
    public static string Describe(LoadSummary summary) =>
        $"{summary.Sentences} meningar, {summary.NewClozes} nya luckor, {summary.UpdatedClozes} uppdaterade, " +
        $"{summary.ResetCards} kort nollställda, {summary.SkippedLowQuality} under kvalitetsgränsen; " +
        $"alternativ: {summary.AlternativesAdded} nya, {summary.AlternativesRemoved} borttagna; {summary.KnownForms} kända former; " +
        $"täckning: {summary.LemmaFrequencies} lemman med frekvens, {summary.WordCounts} ord med antal; ordbok: {summary.GlossRows} rader";

    public static async Task RunAsync(WorkDir work, string connectionString, bool migrate, int courseId, CancellationToken ct, RetireOptions? retire = null)
    {
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(connectionString).Options;
        await using var db = new ClozeDb(options);
        if (migrate) await db.Database.MigrateAsync(ct);

        var summary = await LoadWorkDirAsync(db, work, courseId, retire, w => Console.WriteLine("Varning: " + w), ct);
        Console.WriteLine("Inläst: " + Describe(summary));
        if (summary.Retire is { } r)
        {
            foreach (var line in r.Lines(false)) Console.WriteLine(line);
            if (r.Guarded) Console.WriteLine("Resten av inläsningen är klar. Kör om med --force-retire (eller retire --force-retire) när du kontrollerat siffrorna.");
            else if (r.Retired + r.Restored > 0) Console.WriteLine("Kör ANALYZE \"Clozes\"; i Postgres efteråt (docs/DRIFT.md).");
        }
        if (summary.StaleClozes > 0 && retire is { Retire: false })
            Console.WriteLine($"Obs: {summary.StaleClozes} luckor i databasen ingår inte längre i urvalet. Indragning är avstängd (--no-retire/--legacy): de serveras fortfarande. Kör retire för att dra tillbaka dem.");
    }
}
