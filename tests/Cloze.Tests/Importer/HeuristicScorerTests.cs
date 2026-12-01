using Cloze.Importer;
using Cloze.Importer.Steps;
using Xunit;

namespace Cloze.Tests.Importer;

public class HeuristicScorerTests : IDisposable
{
    private readonly HeuristicScorer _default = new();
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "hueco-heur-" + Guid.NewGuid().ToString("N"));

    public HeuristicScorerTests() => Directory.CreateDirectory(_dir);
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static TokenRecord Tok(string text, string pos) => new(text, text.ToLowerInvariant(), pos, "", 0, text.Length, true, "");

    [Theory]
    [InlineData("Esa puta me fastidia todos los días.", "That bitch annoys me every day.", 0, "olämpligt")]
    [InlineData("Quiero hablar de sexo con mi médico hoy.", "I want to talk about sex with my doctor today.", 1, "känsligt")]
    [InlineData("Quiero comer una manzana\u00A0roja hoy.", "I want to eat a red apple today.", 0, "avvikande tecken")]
    public void Offensive_sensitive_and_odd_character_sentences_are_scored_down(string es, string en, int score, string note)
    {
        var v = _default.Evaluate(es, en);
        Assert.Equal(score, v.Score);
        Assert.Contains(note, v.Note);
    }

    [Fact]
    public void A_normal_sentence_gets_2_without_warnings()
    {
        var v = _default.Evaluate("Quiero comer una manzana roja.", "I want to eat a red apple.");

        Assert.Equal(2, v.Score);
        Assert.Empty(v.Reasons);
        Assert.Equal("inga varningar", v.Note);
    }

    [Theory]
    [InlineData("Mira www.ejemplo.org para más información hoy.", "Look at www.example.org for more information today.")]
    [InlineData("Escríbeme a tom@ejemplo.com cuando puedas hoy.", "Write me at tom@example.com when you can today.")]
    [InlineData("Esto es <b>muy importante</b> para todos nosotros.", "This is very important to all of us.")]
    public void Urls_email_and_markup_give_0(string es, string en)
    {
        var v = _default.Evaluate(es, en);
        Assert.Equal(0, v.Score);
        Assert.Contains("URL", v.Note);
    }

    [Fact]
    public void Double_angle_quotes_typed_as_less_than_are_not_markup() =>
        Assert.Equal(2, _default.Evaluate("Dijo <<Hola amigo>> y se fue a casa.", "He said \"Hello friend\" and went home.").Score);

    [Fact]
    public void Other_scripts_and_untranslated_text_give_0()
    {
        Assert.Equal(0, _default.Evaluate("Cómo se escribe «허신» en español hoy.", "How do you write it in Spanish today.").Score);
        Assert.Equal(0, _default.Evaluate("Tom come pan.", "TOM, come: pan").Score);   // översättningen = samma bokstäver
    }

    [Theory]
    [InlineData("A todo el mundo le gusta la música.", "Everybody loves music.")]                       // 8 mot 3 ord = 2,67
    [InlineData("Dime la verdad.", "Please tell me the whole truth about what happened yesterday.")]  // 3 mot 10 ord = 0,3
    public void A_hopeless_length_ratio_against_the_translation_gives_0(string es, string en)
    {
        var v = _default.Evaluate(es, en);
        Assert.Equal(0, v.Score);
        Assert.Contains("orimligt längdförhållande", v.Note);
    }

    [Fact]
    public void A_normal_length_ratio_is_not_flagged() =>
        Assert.Equal(2, _default.Evaluate("A Tom le gustan las palomitas.", "Tom really likes popcorn a lot.").Score);   // 6 mot 6

    [Fact]
    public void Ratio_between_soft_and_hard_limits_gives_1_and_names_the_word_counts()
    {
        // 6 mot 3 ord = 2,0: över mjuk gräns (1,9), under hård (2,5)
        var v = _default.Evaluate("Voy al centro de la ciudad.", "I'm going downtown.");

        Assert.Equal(1, v.Score);
        Assert.Contains("6 mot 3 ord", v.Note);
    }

    [Fact]
    public void Too_short_too_long_and_all_caps_give_1()
    {
        Assert.Equal(1, _default.Evaluate("No lo sé.", "I don't know.").Score);                      // 3 ord < 4
        Assert.Equal(1, new HeuristicScorer(new HeuristicOptions(MaxWords: 5)).Evaluate("Me gusta mucho esta ciudad grande.", "I like this big city a lot.").Score);
        Assert.Equal(1, _default.Evaluate("NO TE VAYAS TODAVÍA POR FAVOR.", "Don't leave yet please.").Score);
    }

    [Fact]
    public void Digits_and_proper_nouns_are_off_by_default_and_on_in_strict_mode()
    {
        var digits = ("Hay 31 días en diciembre.", "There are 31 days in December.");
        var names = ("Tom y Mary son amigos de John.", "Tom and Mary are friends with John.");
        IReadOnlyList<TokenRecord> nameTokens = [Tok("Tom", "PROPN"), Tok("y", "CCONJ"), Tok("Mary", "PROPN"), Tok("son", "AUX"), Tok("amigos", "NOUN"), Tok("John", "PROPN")];
        var strict = new HeuristicScorer(HeuristicOptions.Strict);

        Assert.Equal(2, _default.Evaluate(digits.Item1, digits.Item2).Score);
        Assert.Equal(1, strict.Evaluate(digits.Item1, digits.Item2).Score);

        Assert.Equal(2, _default.Evaluate(names.Item1, names.Item2, nameTokens).Score);
        var v = strict.Evaluate(names.Item1, names.Item2, nameTokens);
        Assert.Equal(0, v.Score);
        Assert.Contains("3 egennamn", v.Note);
        Assert.Equal(2, strict.Evaluate(names.Item1, names.Item2).Score);   // utan tokens hoppas egennamnsregeln över
    }

    [Fact]
    public void A_hard_warning_beats_soft_ones_and_all_reasons_are_listed()
    {
        var v = new HeuristicScorer(HeuristicOptions.Strict).Evaluate("Hay 31 días.", "Hay 31 días.");

        Assert.Equal(0, v.Score);                       // identisk översättning är hård
        Assert.Contains("identisk", v.Note);
        Assert.Contains("siffror", v.Note);
        Assert.Contains("kort", v.Note);
    }

    // ---- Genom FilterStep: bara betyg 2 behålls, och tokens läses bara när en regel behöver dem ----

    private static PairRecord Pair(long id, string es, string en) => new(id, es, id + 1000, en, "a", "b");

    private static ClozeRecord Cloze(long id, string es, string answer) =>
        new(id, answer, answer, "NOUN", 0, es.IndexOf(answer, StringComparison.Ordinal), answer.Length, answer, ["x", "y", "z"], 100, "top-1000");

    private async Task<Dictionary<long, QualityRecord>> RunFilter(IQualityScorer scorer, bool withTokens)
    {
        var work = new WorkDir(_dir);
        PairRecord[] pairs =
        [
            Pair(1, "Quiero comer una manzana roja.", "I want to eat a red apple."),
            Pair(2, "A todo el mundo le gusta la música.", "Everybody loves music."),
            Pair(3, "Tom y Mary son amigos de John.", "Tom and Mary are friends with John."),
        ];
        Jsonl.Write(work.Pairs, pairs);
        Jsonl.Write(work.Clozes, new[] { Cloze(1, pairs[0].Text, "manzana"), Cloze(2, pairs[1].Text, "música"), Cloze(3, pairs[2].Text, "amigos") });
        if (withTokens)
            Jsonl.Write(work.Tokens, new[]
            {
                new SentenceTokens(1, [Tok("manzana", "NOUN")]),
                new SentenceTokens(2, [Tok("música", "NOUN")]),
                new SentenceTokens(3, [Tok("Tom", "PROPN"), Tok("Mary", "PROPN"), Tok("John", "PROPN")]),
            });

        await FilterStep.RunAsync(work, scorer, limit: null, CancellationToken.None);
        return Jsonl.Read<QualityRecord>(work.Quality).ToDictionary(q => q.SentenceId);
    }

    [Fact]
    public async Task Filter_step_with_default_heuristics_drops_only_the_free_translation()
    {
        var q = await RunFilter(new HeuristicScorer(), withTokens: false);

        Assert.Equal(2, q[1].Score);
        Assert.Equal(0, q[2].Score);                    // 8 mot 3 ord
        Assert.Equal(2, q[3].Score);                    // egennamn är av som standard
        Assert.Contains("längdförhållande", q[2].Note);
    }

    [Fact]
    public async Task Filter_step_loads_tokens_for_strict_mode()
    {
        var q = await RunFilter(new HeuristicScorer(HeuristicOptions.Strict), withTokens: true);

        Assert.Equal(0, q[3].Score);
        Assert.Contains("3 egennamn", q[3].Note);
    }
}
