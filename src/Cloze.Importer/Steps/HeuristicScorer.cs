using System.Text.RegularExpressions;

namespace Cloze.Importer.Steps;

/// <param name="MinWords">Färre ord än så i den spanska meningen är en mjuk varning.</param>
/// <param name="MaxWords">Fler ord än så är en mjuk varning.</param>
/// <param name="SoftRatioMin">Spanska/engelska ordkvot under detta är en mjuk varning (typiskt värde 1,0; p1-p99 i doozan ca 0,6-1,75).</param>
/// <param name="SoftRatioMax">Kvot över detta är en mjuk varning.</param>
/// <param name="HardRatioMin">Kvot under detta tyder på en översättning som inte hör till meningen: hård varning.</param>
/// <param name="HardRatioMax">Kvot över detta: hård varning.</param>
/// <param name="FlagDigits">Siffror i meningen är en mjuk varning. Av som standard: stickprovet visade bara hela, naturliga meningar.</param>
/// <param name="MaxProperNouns">Fler egennamn (spaCy PROPN) än så ger en hård varning; null = av (standard). Stickprovet visade bara hela
/// meningar ("Tom sabe que Mary ama a John"), och spaCy sätter ibland PROPN på vanliga ord.</param>
public sealed record HeuristicOptions(
    int MinWords = 4,
    int MaxWords = 18,
    double SoftRatioMin = 0.55,
    double SoftRatioMax = 1.9,
    double HardRatioMin = 0.4,
    double HardRatioMax = 2.5,
    bool FlagDigits = false,
    int? MaxProperNouns = null)
{
    /// <summary>Slår på de regler som är av som standard (siffror, fler än två egennamn).</summary>
    public static HeuristicOptions Strict { get; } = new(FlagDigits: true, MaxProperNouns: 2);

    public bool NeedsTokens => MaxProperNouns is not null;
}

/// <summary>
/// Kvalitetsbetyg utan LLM, för <c>filter --no-llm</c>: enkla regler som går att förklara, betyg 0–2.
/// <list type="bullet">
/// <item>2 = inga varningar.</item>
/// <item>1 = minst en mjuk varning (ovanlig längd, ovanligt längdförhållande mot översättningen, bara versaler; strikt: siffror).</item>
/// <item>0 = minst en hård varning (URL eller markup, andra skriftsystem, oöversatt, förkastat längdförhållande, svordomar, avvikande tecken; strikt: många egennamn).</item>
/// </list>
/// Eftersom <see cref="FilterStep.MinScore"/> är 2 slängs både 0 och 1; skillnaden finns för att se hur allvarligt det är i noteringen.
/// Reglerna fångar bara formella brister. Längdförhållandet är den regel som visat sig hitta något verkligt (fria översättningar,
/// där den engelska inte följer den spanska ordagrant); de andra träffar sällan. De säger inget om huruvida spanskan är naturlig eller
/// översättningen rätt; det gör bara LLM-granskningen (E7-02). En regel "saknar verb" prövades och togs bort: spaCy taggar ofta
/// förstapersonsformer ("Juego", "Leo", "Almuerzo") som substantiv, så varje träff i stickprovet var ett falsklarm.
/// </summary>
public sealed partial class HeuristicScorer(HeuristicOptions? options = null) : IQualityScorer
{
    private readonly HeuristicOptions _o = options ?? new HeuristicOptions();

    public bool NeedsTokens => _o.NeedsTokens;

    [GeneratedRegex(@"https?://|www\.|[\w.\-]+@[\w\-]+\.\w+|\.(com|org|net)\b", RegexOptions.IgnoreCase)]
    private static partial Regex UrlRegex();

    [GeneratedRegex(@"(?<!<)</?[a-zA-Z][^>]*>|[{}\[\]|\\^~]")]
    private static partial Regex MarkupRegex();

    [GeneratedRegex(@"\d")]
    private static partial Regex DigitRegex();

    public sealed record Verdict(int Score, IReadOnlyList<string> Reasons)
    {
        public string Note => Reasons.Count == 0 ? "inga varningar" : string.Join("; ", Reasons);
    }

    public Task<IReadOnlyDictionary<long, QualityRecord>> ScoreAsync(IReadOnlyList<ScoreItem> items, CancellationToken ct) =>
        Task.FromResult<IReadOnlyDictionary<long, QualityRecord>>(items.ToDictionary(i => i.SentenceId, i =>
        {
            var v = Evaluate(i.Spanish, i.English, i.Tokens);
            return new QualityRecord(i.SentenceId, v.Score, v.Note);
        }));

    /// <summary>
    /// Bedömer ett par. <paramref name="tokens"/> (spaCy) behövs bara för egennamnsregeln; utan dem hoppas den över.
    /// </summary>
    public Verdict Evaluate(string spanish, string english, IReadOnlyList<TokenRecord>? tokens = null)
    {
        var hard = new List<string>();
        var soft = new List<string>();

        if (UrlRegex().IsMatch(spanish) || UrlRegex().IsMatch(english) || MarkupRegex().IsMatch(spanish))
            hard.Add("URL, e-postadress eller markup");
        if (spanish.Any(c => char.IsLetter(c) && c > 'ɏ'))
            hard.Add("tecken från andra skriftsystem än latinska");
        if (LettersOnly(spanish) == LettersOnly(english))
            hard.Add("översättningen är identisk med den spanska texten");
        // E16: svordomar och könsord är en hård varning, känsligt innehåll (sex, nakenhet, självmord) en mjuk; avvikande tecken (hårda blanksteg,
        // nollbreddstecken, trasig kodning) är hårda eftersom de ger fel rättning och konstiga mellanrum.
        switch (ContentRules.Assess(spanish, english))
        {
            case Offense.Blocked: hard.Add("svordomar, könsord eller annat olämpligt språk"); break;
            case Offense.Sensitive: soft.Add("känsligt innehåll (sex, nakenhet eller självmord)"); break;
        }
        if (ContentRules.HasOddCharacters(spanish) || ContentRules.HasOddCharacters(english)) hard.Add("avvikande tecken (hårt blanksteg, nollbreddstecken, trasig kodning)");

        var es = PairStep.WordCount(spanish);
        var en = Math.Max(1, PairStep.WordCount(english));
        var ratio = (double)es / en;
        if (ratio < _o.HardRatioMin || ratio > _o.HardRatioMax)
            hard.Add($"orimligt längdförhållande mot översättningen ({es} mot {en} ord)");
        else if (ratio < _o.SoftRatioMin || ratio > _o.SoftRatioMax)
            soft.Add($"ovanligt längdförhållande mot översättningen ({es} mot {en} ord)");

        if (es < _o.MinWords) soft.Add($"kort ({es} ord)");
        if (es > _o.MaxWords) soft.Add($"lång ({es} ord)");
        if (_o.FlagDigits && DigitRegex().IsMatch(spanish)) soft.Add("innehåller siffror");

        var letters = spanish.Where(char.IsLetter).ToList();
        if (letters.Count >= 4 && !letters.Any(char.IsLower)) soft.Add("bara versaler");

        if (_o.MaxProperNouns is { } max && tokens is { Count: > 0 })
        {
            var proper = tokens.Count(t => t.Pos == "PROPN");
            if (proper > max) hard.Add($"{proper} egennamn");
        }

        var score = hard.Count > 0 ? 0 : soft.Count > 0 ? 1 : 2;
        return new Verdict(score, [.. hard, .. soft]);
    }

    private static string LettersOnly(string s) =>
        new(s.Where(char.IsLetter).Select(char.ToLowerInvariant).ToArray());
}
