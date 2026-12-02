using System.Text;
using System.Text.RegularExpressions;

namespace Cloze.Importer.Steps;

/// <summary>Hur strikt korpuskontrollen av distraktorer är.</summary>
public enum DistractorCheckMode
{
    /// <summary>Ingen kontroll (tidigare beteende).</summary>
    Off,
    /// <summary>Avvisa om hela meningen med distraktorn insatt finns i korpusen.</summary>
    Sentence,
    /// <summary>Avvisa om trigrammet föregående ord + distraktor + nästa ord finns i korpusen (standard).</summary>
    Trigram,
    /// <summary>Strängare: avvisa om både bigrammet före (föregående + distraktor) och efter (distraktor + nästa) finns var för sig.</summary>
    Bigrams,
}

/// <param name="Mode">Vilken kontroll som görs.</param>
/// <param name="MinCount">Så många förekomster i korpusen krävs för att avvisa (1 = en enda räcker).</param>
public sealed record DistractorCheckOptions(DistractorCheckMode Mode = DistractorCheckMode.Trigram, int MinCount = 1)
{
    public static DistractorCheckOptions Off { get; } = new(DistractorCheckMode.Off);

    public static bool TryParseMode(string? value, out DistractorCheckMode mode) =>
        Enum.TryParse(value, ignoreCase: true, out mode) && Enum.IsDefined(mode);
}

/// <summary>Räknare som fylls i av <see cref="DistractorFilter"/> och <see cref="ClozeStep.Select"/>.</summary>
public sealed class DistractorStats
{
    /// <summary>Distraktorkandidater som kontrollerats mot korpusen.</summary>
    public int Checked { get; set; }
    /// <summary>Kandidater som avvisades.</summary>
    public int Rejected { get; set; }
    /// <summary>Luckor där minst en kandidat avvisades.</summary>
    public int ClozesWithRejection { get; set; }
    /// <summary>Luckor som föll bort för att färre än tre distraktorer återstod efter kontrollen (men inte utan den).</summary>
    public int ClozesDropped { get; set; }

    public override string ToString() =>
        $"{Rejected} av {Checked} kontrollerade distraktorer avvisades, {ClozesWithRejection} luckor berördes, {ClozesDropped} föll bort";
}

/// <summary>
/// Deterministisk kontroll mot korpusen (pairs.jsonl) av att en distraktor inte också är ett giltigt svar: förekommer meningen,
/// eller trigrammet runt luckan, med distraktorn insatt någonstans i korpusen räknas distraktorn som lika bra som svaret och
/// avvisas. Orden jämförs med gemener och utan skiljetecken; ett skiljetecken räknas som gräns så att ett trigram aldrig
/// korsar komma eller punkt (meningsändar markeras <c>&lt;s&gt;</c> och <c>&lt;/s&gt;</c>).
/// <para>
/// Kontrollen hittar bara det som korpusen råkar innehålla, så den fångar fler fall ju större korpusen är och missar många som
/// ändå är fel. Den ersätter inte LLM-granskningen (E7-02), den lägger bara till ett billigt, förklarbart filter före den.
/// </para>
/// </summary>
public sealed partial class DistractorFilter
{
    private const string Start = "<s>", End = "</s>";

    private readonly Dictionary<long, string> _texts = [];
    private readonly Dictionary<string, int> _counts = new(StringComparer.Ordinal);

    public DistractorCheckOptions Options { get; }
    public DistractorStats Stats { get; } = new();

    public DistractorFilter(IEnumerable<PairRecord> corpus, DistractorCheckOptions? options = null)
    {
        Options = options ?? new DistractorCheckOptions();
        if (Options.MinCount < 1) throw new ArgumentException("MinCount måste vara minst 1.", nameof(options));
        foreach (var p in corpus)
        {
            _texts[p.Id] = p.Text;
            if (Options.Mode != DistractorCheckMode.Off) Index(p.Text);
        }
    }

    /// <summary>Ett ord (<see cref="Word"/> satt) eller ett skiljetecken (<see cref="Word"/> null) med sin plats i texten.</summary>
    public readonly record struct Piece(string? Word, int Start, int Length, string Raw);

    [GeneratedRegex(@"(?<w>[\p{L}\p{M}\p{N}]+)|[^\s\p{L}\p{M}\p{N}]")]
    private static partial Regex PieceRegex();

    public static List<Piece> Pieces(string text)
    {
        var list = new List<Piece>();
        foreach (Match m in PieceRegex().Matches(text))
        {
            list.Add(new Piece(m.Groups["w"].Success ? Normalize(m.Value) : null, m.Index, m.Length, m.Value));
        }
        return list;
    }

    private static string Normalize(string word) => word.Normalize(NormalizationForm.FormC).ToLowerInvariant();

    private static string Trigram(string prev, string word, string next) => $"3|{prev} {word} {next}";
    private static string Before(string prev, string word) => $"b|{prev} {word}";
    private static string After(string word, string next) => $"a|{word} {next}";

    private static string SentenceKey(IReadOnlyList<Piece> pieces, int replaceAt, string? replacement)
    {
        var sb = new StringBuilder("s|");
        for (var i = 0; i < pieces.Count; i++)
            sb.Append(i == replaceAt ? replacement : pieces[i].Word ?? pieces[i].Raw).Append(' ');
        return sb.ToString();
    }

    private void Index(string text)
    {
        var pieces = Pieces(text);
        if (Options.Mode == DistractorCheckMode.Sentence) Bump(SentenceKey(pieces, -1, null));
        for (var i = 0; i < pieces.Count; i++)
        {
            if (pieces[i].Word is not { } w) continue;
            var (prev, next) = Neighbours(pieces, i);
            if (Options.Mode == DistractorCheckMode.Trigram) Bump(Trigram(prev, w, next));
            if (Options.Mode == DistractorCheckMode.Bigrams) { Bump(Before(prev, w)); Bump(After(w, next)); }
        }
    }

    private void Bump(string key) => _counts[key] = _counts.GetValueOrDefault(key) + 1;

    private static (string Prev, string Next) Neighbours(IReadOnlyList<Piece> pieces, int i) =>
        (i > 0 && pieces[i - 1].Word is { } p ? p : Start, i + 1 < pieces.Count && pieces[i + 1].Word is { } n ? n : End);

    /// <summary>
    /// Avvisas <paramref name="distractor"/> i luckan som börjar på <paramref name="charStart"/> i mening <paramref name="sentenceId"/>?
    /// En mening som saknas i korpusen eller en lucka som inte hamnar på ett ord avvisar aldrig något.
    /// </summary>
    public bool Rejects(long sentenceId, int charStart, string distractor)
    {
        Stats.Checked++;
        var rejected = Check(sentenceId, charStart, distractor);
        if (rejected) Stats.Rejected++;
        return rejected;
    }

    private bool Check(long sentenceId, int charStart, string distractor)
    {
        if (Options.Mode == DistractorCheckMode.Off || !_texts.TryGetValue(sentenceId, out var text)) return false;
        var pieces = PiecesOf(sentenceId, text);
        var k = pieces.FindIndex(p => p.Start == charStart && p.Word is not null);
        if (k < 0) return false;

        var d = Normalize(distractor);
        var (prev, next) = Neighbours(pieces, k);
        var min = Options.MinCount;
        return Options.Mode switch
        {
            DistractorCheckMode.Sentence => Count(SentenceKey(pieces, k, d)) >= min,
            DistractorCheckMode.Trigram => Count(Trigram(prev, d, next)) >= min,
            DistractorCheckMode.Bigrams => Count(Before(prev, d)) >= min && Count(After(d, next)) >= min,
            _ => false,
        };
    }

    private long _cachedId = long.MinValue;
    private List<Piece> _cached = [];

    private List<Piece> PiecesOf(long id, string text)
    {
        if (id != _cachedId) { _cached = Pieces(text); _cachedId = id; }
        return _cached;
    }

    private int Count(string key) => _counts.GetValueOrDefault(key);
}
