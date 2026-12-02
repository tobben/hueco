using System.Text.Json;
using System.Text.Json.Serialization;

namespace Cloze.Importer;

/// <summary>Steg 2: ett spanskt meningspar. Skrivs till pairs.jsonl.</summary>
public record PairRecord(
    long Id,
    string Text,
    long TranslationId,
    string Translation,
    string AuthorEs,
    string AuthorEn);

/// <summary>Steg 3: en token från spaCy. Skrivs i tokens.jsonl, en rad per mening.</summary>
public record TokenRecord(
    string Text,
    string Lemma,
    string Pos,
    string Morph,
    int Start,
    int End,
    bool IsAlpha,
    string Ent);

public record SentenceTokens(long Id, List<TokenRecord> Tokens);

/// <summary>Steg 5: en vald lucka. Skrivs till clozes.jsonl.</summary>
public record ClozeRecord(
    long SentenceId,
    string Lemma,
    string Form,
    string PartOfSpeech,
    int TokenIndex,
    int CharStart,
    int CharLength,
    string Answer,
    List<string> Distractors,
    int FrequencyRank,
    string Collection,
    /// <summary>
    /// Andra ord som också passar i luckan (samma ordklass och böjning, belagda i samma sammanhang i korpusen). Aldrig en distraktor
    /// och aldrig svaret själv. Null i clozes.jsonl från före E15.
    /// </summary>
    List<string>? Alternatives = null,
    /// <summary>Grammatikspåret luckan tränar (slug, se <see cref="GrammarTags"/>); satt bara på luckor i en <c>gram-</c>-samling.</summary>
    string? GrammarTag = null,
    /// <summary>Verbets böjning ur spaCy och ändelsekontrollen, t.ex. <c>Mood=Ind|Tense=Past|Person=3|Number=Sing</c>. Null om ordet inte är en verbform.</summary>
    string? Morph = null,
    /// <summary>Ordning inom samlingen när lemmats frekvensrang inte duger (ser/estar och por/para växlar mellan formerna). Null = <see cref="FrequencyRank"/>.</summary>
    int? Order = null);

/// <summary>Steg 6: LLM-bedömning 0–3. Skrivs till quality.jsonl. Allt under <see cref="MinScore"/> slängs vid inläsningen.</summary>
public record QualityRecord(long SentenceId, int Score, string? Note)
{
    public const int MinScore = 2;
}

/// <summary>Steg 7: genererat ljud. Skrivs till audio.jsonl.</summary>
public record AudioRecord(long SentenceId, string Url, string Voice);

/// <summary>
/// En rad i <c>glosses.jsonl</c> (och tabellen <c>WordGlosses</c>). Egen post: <see cref="Glosses"/> har innehåll och <see cref="Lemma"/>
/// är ordet självt. Pekare: <see cref="Glosses"/> är tom och <see cref="Lemma"/> är grundformen vars poster ska visas.
/// <see cref="Pos"/> är på en pekare den ordklass ordformen oftast har i korpusen (så att rätt ordklass visas först), annars tom.
/// <see cref="Rank"/> (bara på sense 0) är ordets plats bland de vanligaste orden: det bästa av grundformens, lemmatiseringens och formens
/// egen rang, högst 20 000; null om ordet inte är med. Utan det skulle <c>un</c> (lemma <c>uno</c>) och <c>tan</c> (<c>tanto</c>) visas som ovanliga.
/// </summary>
public sealed record GlossRecord(string Form, int Sense, string Lemma, string Pos, string? Gender, List<string> Glosses, string? Relation, int? Rank = null);

public static class Jsonl
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = false,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static IEnumerable<T> Read<T>(string path)
    {
        foreach (var line in File.ReadLines(path))
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            yield return JsonSerializer.Deserialize<T>(line, Options)
                         ?? throw new InvalidDataException($"Tom rad i {path}");
        }
    }

    public static void Write<T>(string path, IEnumerable<T> items)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path))!);
        // Skriv till en temporär fil först så att ett avbrutet steg inte lämnar en halv mellanfil.
        var tmp = path + ".tmp";
        using (var w = new StreamWriter(tmp, false, new System.Text.UTF8Encoding(false)))
        {
            foreach (var item in items) w.WriteLine(JsonSerializer.Serialize(item, Options));
        }
        File.Move(tmp, path, overwrite: true);
    }
}

/// <summary>Var mellanfilerna ligger. Varje steg läser och skriver bara här så att de kan köras om ett i taget.</summary>
public sealed class WorkDir(string root)
{
    public string Root { get; } = Path.GetFullPath(root);
    public string Raw => Path.Combine(Root, "raw");
    public string SpaSentences => Path.Combine(Raw, "spa_sentences_detailed.tsv");
    public string EngSentences => Path.Combine(Raw, "eng_sentences_detailed.tsv");
    public string Links => Path.Combine(Raw, "links.csv");
    /// <summary>Källa <c>doozan</c>: utdrag av Tatoeba från GitHub (<c>fetch --source doozan</c>).</summary>
    public string DoozanSentences => Path.Combine(Raw, "doozan_sentences.tsv");
    public string AudioIndex => Path.Combine(Raw, "sentences_with_audio.csv");
    public string FrequencyList => Path.Combine(Raw, "es_50k.txt");
    /// <summary>Källa <c>wiktionary</c>: <c>es-en.data</c> ur doozan/spanish_data (<c>fetch --source wiktionary</c>), underlag för ordslagningen.</summary>
    public string Dictionary => Path.Combine(Raw, "es-en.data");
    public string Pairs => Path.Combine(Root, "pairs.jsonl");
    public string Tokens => Path.Combine(Root, "tokens.jsonl");
    public string FormLemmas => Path.Combine(Root, "form_lemmas.json");
    public string LemmaRanks => Path.Combine(Root, "lemma_ranks.json");
    /// <summary>Lemma -> antal förekomster i frekvenslistan (summerat över formerna), skrivs av <c>rank</c> och ger ordförrådstäckningen dess nämnare.</summary>
    public string LemmaCounts => Path.Combine(Root, "lemma_counts.json");
    /// <summary>Ordbok för ordslagning, byggd av steget <c>gloss</c>, begränsad till ord som behövs.</summary>
    public string Glosses => Path.Combine(Root, "glosses.jsonl");
    public string Clozes => Path.Combine(Root, "clozes.jsonl");
    /// <summary>Alla grammatikluckor före urvalet (<c>grammar</c>-steget), så att urvalet kan granskas och göras om.</summary>
    public string ClozesGrammar => Path.Combine(Root, "clozes.grammar.jsonl");
    /// <summary>Alla luckor före urvalet, så att urvalet kan göras om utan att köra om spaCy.</summary>
    public string ClozesAll => Path.Combine(Root, "clozes.all.jsonl");
    public string Quality => Path.Combine(Root, "quality.jsonl");
    public string AudioDir => Path.Combine(Root, "audio");
    public string AudioResults => Path.Combine(Root, "audio.jsonl");
}
