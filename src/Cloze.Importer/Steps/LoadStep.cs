using Cloze.Data;
using Microsoft.EntityFrameworkCore;

namespace Cloze.Importer.Steps;

public record LoadSummary(int Sentences, int NewClozes, int UpdatedClozes, int ResetCards, int SkippedLowQuality);

/// <summary>
/// Steg 8: skriv till Postgres. Matchar på Tatoeba-id (och samling) så att en ny import kan köras om utan att
/// FSRS-historiken förloras. Ändras en lucka (annat svar) nollställs bara det kortet; <c>ReviewLog</c> rörs aldrig.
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
        CancellationToken ct = default)
    {
        var words = await db.Words.Where(w => w.CourseId == courseId).ToDictionaryAsync(w => (w.Lemma, w.Form), ct);
        var sentences = await db.Sentences.ToDictionaryAsync(s => s.Id, ct);
        var existing = await db.Clozes.ToDictionaryAsync(c => (c.SentenceId, c.Collection), ct);

        int newClozes = 0, updated = 0, reset = 0, lowQuality = 0;
        var touched = new HashSet<long>();

        foreach (var c in clozes)
        {
            if (!pairs.TryGetValue(c.SentenceId, out var pair)) continue;
            if (!quality.TryGetValue(c.SentenceId, out var q) || q.Score < FilterStep.MinScore) { lowQuality++; continue; }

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
            cloze.Rank = c.FrequencyRank;
        }

        await db.SaveChangesAsync(ct);
        return new LoadSummary(touched.Count, newClozes, updated, reset, lowQuality);
    }

    public static async Task RunAsync(WorkDir work, string connectionString, bool migrate, int courseId, CancellationToken ct)
    {
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(connectionString).Options;
        await using var db = new ClozeDb(options);
        if (migrate) await db.Database.MigrateAsync(ct);

        var pairs = Jsonl.Read<PairRecord>(work.Pairs).ToDictionary(p => p.Id);
        var quality = Jsonl.Read<QualityRecord>(work.Quality).ToDictionary(q => q.SentenceId);
        var audio = File.Exists(work.AudioResults)
            ? Jsonl.Read<AudioRecord>(work.AudioResults).ToDictionary(a => a.SentenceId)
            : [];

        var summary = await LoadAsync(db, pairs, Jsonl.Read<ClozeRecord>(work.Clozes), quality, audio, courseId, ct);
        Console.WriteLine($"Inläst: {summary.Sentences} meningar, {summary.NewClozes} nya luckor, {summary.UpdatedClozes} uppdaterade, " +
                          $"{summary.ResetCards} kort nollställda, {summary.SkippedLowQuality} under kvalitetsgränsen");
    }
}
