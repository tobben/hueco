using Cloze.Data;
using Cloze.Importer;
using Cloze.Importer.Steps;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Importer;

/// <summary>E15: godtagbara alternativ per lucka (belägg ur korpusen), kända ordformer och inläsningen av dem.</summary>
public class AlternativeFinderTests
{
    private static PairRecord P(long id, string text, string translation) => new(id, text, id + 1000, translation, "a", "b");

    [Fact]
    public void A_sibling_sentence_with_the_same_translation_and_one_different_word_gives_an_alternative()
    {
        var finder = new AlternativeFinder([
            P(1, "Dos vasos de zumo de naranja, por favor.", "Two glasses of orange juice, please."),
            P(2, "Dos vasos de jugo de naranja, por favor.", "Two glasses of orange juice, please."),
        ]);
        var start = "Dos vasos de zumo de naranja, por favor.".IndexOf("zumo", StringComparison.Ordinal);
        Assert.Equal(["jugo"], finder.Find(1, start));
        Assert.Equal(["zumo"], finder.Find(2, start));
    }

    [Fact]
    public void The_translation_must_match_so_a_merely_grammatical_fit_is_not_an_alternative()
    {
        // "en la terraza" / "en la escuela" passar grammatiskt men betyder något annat: olika översättning, inget alternativ.
        var finder = new AlternativeFinder([
            P(1, "Solo puedes fumar en la terraza.", "You can only smoke on the terrace."),
            P(2, "Solo puedes fumar en la escuela.", "You can only smoke at school."),
        ]);
        Assert.Empty(finder.Find(1, "Solo puedes fumar en la ".Length));
    }

    [Fact]
    public void Everything_else_in_the_sentence_must_be_identical()
    {
        var finder = new AlternativeFinder([
            P(1, "Tom me enseñó cómo hacerlo.", "Tom showed me how to do it."),
            P(2, "Tom mostró cómo hacerlo.", "Tom showed me how to do it."),          // annan ordlängd
            P(3, "Tom me mostró cómo hacerla.", "Tom showed me how to do it."),       // två ord skiljer
        ]);
        Assert.Empty(finder.Find(1, "Tom me ".Length));
    }

    [Fact]
    public void Punctuation_is_part_of_the_match_and_an_unknown_gap_gives_nothing()
    {
        var finder = new AlternativeFinder([
            P(1, "¿Por qué eres tan listo?", "Why are you so smart?"),
            P(2, "¿Por qué sos tan listo?", "Why are you so smart?"),
            P(3, "Por qué sos tan listo.", "Why are you so smart?"),                   // annan interpunktion
        ]);
        var start = "¿Por qué ".Length;
        Assert.Equal(["sos"], finder.Find(1, start));
        Assert.Empty(finder.Find(1, 2));            // luckan hamnar inte på ett ord
        Assert.Empty(finder.Find(99, start));       // okänd mening
    }

    [Fact]
    public void Translation_keys_ignore_case_and_punctuation()
    {
        Assert.Equal(AlternativeFinder.TranslationKey("Two glasses, please."), AlternativeFinder.TranslationKey("two  GLASSES please"));
    }
}

public class ClozeAlternativesTests
{
    private static SentenceTokens S(long id, params (string Text, string Pos, string Morph)[] words)
    {
        var tokens = new List<TokenRecord>();
        var pos = 0;
        foreach (var (text, p, m) in words)
        {
            tokens.Add(new TokenRecord(text, text.ToLowerInvariant(), p, m, pos, pos + text.Length, true, ""));
            pos += text.Length + 1;
        }
        return new SentenceTokens(id, tokens);
    }

    private static PairRecord P(long id, string text, string translation) => new(id, text, id + 1000, translation, "a", "b");

    [Fact]
    public void Only_siblings_with_the_same_part_of_speech_and_inflection_become_alternatives_and_they_are_never_distractors()
    {
        // Mening 1: "Dos vasos de zumo de naranja". 2: samma med jugo (samma ordklass och böjning). 3: samma med "zumos" (annan böjning).
        string[] t = ["Dos", "vasos", "de", "zumo", "de", "naranja"];
        (string, string, string) W(string w, int i) => (w, i is 1 or 3 ? "NOUN" : "ADP", w.EndsWith('s') && i == 3 ? "Number=Plur" : i is 1 or 3 ? "Gender=Masc|Number=Sing" : "");
        SentenceTokens Sent(long id, string zumo) => S(id, t.Select((w, i) => i == 3 ? W(zumo, 3) : W(w, i)).ToArray());
        string Text(string zumo) => $"Dos vasos de {zumo} de naranja";

        var sentences = new[] { Sent(1, "zumo"), Sent(2, "jugo"), Sent(3, "zumos"), Sent(4, "licor"), Sent(5, "vino"), Sent(6, "agua"), Sent(7, "cafe") };
        var ranks = new Dictionary<string, int> { ["zumo"] = 3000, ["jugo"] = 3100, ["zumos"] = 3000, ["licor"] = 3200, ["vino"] = 3300, ["agua"] = 3400, ["cafe"] = 3500, ["vasos"] = 100 };
        var pairs = new[]
        {
            P(1, Text("zumo"), "Two glasses of orange juice"), P(2, Text("jugo"), "Two glasses of orange juice"),
            P(3, Text("zumos"), "Two glasses of orange juices"), P(4, Text("licor"), "Two glasses of orange liqueur"),
            P(5, Text("vino"), "Two glasses of orange wine"), P(6, Text("agua"), "Two glasses of orange water"), P(7, Text("cafe"), "Two glasses of orange coffee"),
        };

        var all = ClozeStep.Select(sentences, ranks, null, new AlternativeFinder(pairs));
        var zumo = all.Single(c => c.SentenceId == 1);
        Assert.Equal("zumo", zumo.Answer);
        Assert.Equal(["jugo"], zumo.Alternatives);
        // Ett alternativ är aldrig en distraktor för samma lucka, och svaret är det aldrig heller.
        Assert.Empty(zumo.Distractors.Intersect(zumo.Alternatives!));
        Assert.DoesNotContain("zumo", zumo.Alternatives!);
        Assert.DoesNotContain("jugo", zumo.Distractors);
        Assert.Equal(3, zumo.Distractors.Count);
    }

    [Fact]
    public void A_sibling_of_another_inflection_is_neither_an_alternative_nor_a_distractor()
    {
        // "zumos" (plural) har belägg som syskon men annan böjning: inte ett alternativ, och inte heller en distraktor, eftersom det ändå passar.
        SentenceTokens Sent(long id, string w, string morph) => S(id, ("Quiero", "VERB", ""), (w, "NOUN", morph), ("fresco", "ADJ", ""));
        var sentences = new[]
        {
            Sent(1, "zumo", "Number=Sing"), Sent(2, "zumos", "Number=Plur"),
            Sent(3, "vino", "Number=Sing"), Sent(4, "agua", "Number=Sing"), Sent(5, "cafe", "Number=Sing"), Sent(6, "licor", "Number=Sing"),
        };
        var ranks = new Dictionary<string, int> { ["zumo"] = 3000, ["zumos"] = 3001, ["vino"] = 3100, ["agua"] = 3200, ["cafe"] = 3300, ["licor"] = 3400, ["quiero"] = 10, ["fresco"] = 20 };
        var pairs = new[]
        {
            P(1, "Quiero zumo fresco", "I want fresh juice"), P(2, "Quiero zumos fresco", "I want fresh juice"),
            P(3, "Quiero vino fresco", "I want wine"), P(4, "Quiero agua fresco", "I want water"), P(5, "Quiero cafe fresco", "I want coffee"), P(6, "Quiero licor fresco", "I want liqueur"),
        };
        var zumo = ClozeStep.Select(sentences, ranks, null, new AlternativeFinder(pairs)).Single(c => c.SentenceId == 1);
        Assert.Empty(zumo.Alternatives!);
        Assert.DoesNotContain("zumos", zumo.Distractors);
    }

    [Fact]
    public void A_word_that_differs_only_by_accent_is_not_an_alternative()
    {
        SentenceTokens Sent(long id, string w) => S(id, ("Me", "PRON", ""), ("gusta", "VERB", ""), ("la", "DET", ""), (w, "NOUN", "Number=Sing"));
        var sentences = new[] { Sent(1, "canción"), Sent(2, "cancion"), Sent(3, "casa"), Sent(4, "mesa"), Sent(5, "silla"), Sent(6, "playa") };
        var ranks = new Dictionary<string, int> { ["canción"] = 3000, ["cancion"] = 3001, ["casa"] = 3100, ["mesa"] = 3200, ["silla"] = 3300, ["playa"] = 3400, ["gusta"] = 10 };
        var pairs = new[] { P(1, "Me gusta la canción", "I like the song"), P(2, "Me gusta la cancion", "I like the song"), P(3, "Me gusta la casa", "x"), P(4, "Me gusta la mesa", "y"), P(5, "Me gusta la silla", "z"), P(6, "Me gusta la playa", "w") };
        var c = ClozeStep.Select(sentences, ranks, null, new AlternativeFinder(pairs)).Single(x => x.SentenceId == 1);
        Assert.Empty(c.Alternatives!);          // "cancion" är verdict accent, inte alternativ
        Assert.DoesNotContain("cancion", c.Distractors);   // och en dålig distraktor eftersom det i praktiken är samma ord
    }
}

public class KnownFormsStepTests
{
    [Fact]
    public void Forms_in_at_least_two_sentences_and_the_top_of_the_frequency_list_are_known()
    {
        var texts = new[] { "Mi perro es grande.", "El perro come.", "Un gato raro.", "Tengo un xyzzy." };
        var known = KnownFormsStep.Build(texts, ["de 1000", "pero 900", "123 5", "perro 800"]);
        Assert.Contains("perro", known);          // två meningar
        Assert.Contains("un", known);             // två meningar
        Assert.Contains("pero", known);           // frekvenslistan
        Assert.DoesNotContain("gato", known);     // en mening och inte i listan: kan vara ett tryckfel i korpusen
        Assert.DoesNotContain("xyzzy", known);
        Assert.DoesNotContain("123", known);      // bara bokstäver
    }

    [Fact]
    public void A_form_is_counted_once_per_sentence_and_keeps_its_accents()
    {
        var known = KnownFormsStep.Build(["está está está", "Está aquí."], null);
        Assert.Contains("está", known);           // två meningar (inte tre förekomster i en)
        Assert.DoesNotContain("aquí", known);
        Assert.DoesNotContain("esta", known);
    }
}

public sealed class LoadAlternativesTests : IDisposable
{
    private readonly SqliteConnection _conn = new("DataSource=:memory:");
    private readonly ClozeDb _db;

    public LoadAlternativesTests()
    {
        _conn.Open();
        _db = new ClozeDb(new DbContextOptionsBuilder<ClozeDb>().UseSqlite(_conn).Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose() { _db.Dispose(); _conn.Dispose(); }

    private static PairRecord P(long id) => new(id, "Dos vasos de zumo de naranja", id + 5000, "Two glasses of orange juice", "ana", "bob");
    private static ClozeRecord C(long sid, string answer = "zumo", List<string>? alternatives = null, List<string>? distractors = null) =>
        new(sid, answer, answer, "NOUN", 3, 13, answer.Length, answer, distractors ?? ["vino", "agua", "licor"], 300, "top-1000", alternatives);
    private static QualityRecord Q(long sid) => new(sid, 3, null);

    private Task<LoadSummary> Load(ClozeRecord c, IReadOnlyCollection<string>? known = null) =>
        LoadStep.LoadAsync(_db, new Dictionary<long, PairRecord> { [c.SentenceId] = P(c.SentenceId) }, [c], new Dictionary<long, QualityRecord> { [c.SentenceId] = Q(c.SentenceId) },
            new Dictionary<long, AudioRecord>(), knownForms: known);

    [Fact]
    public async Task Alternatives_are_stored_normalized_and_exclude_the_answer_accent_variants_and_distractors()
    {
        var s = await Load(C(1, alternatives: ["Jugo", "zumo", "vino", "zúmo", "jugo"]));
        Assert.Equal(["jugo"], _db.ClozeAlternatives.Select(a => a.Form).ToList());
        Assert.Equal(1, s.AlternativesAdded);
        Assert.Equal(ClozeAlternative.ImportSource, _db.ClozeAlternatives.Single().Source);
    }

    [Fact]
    public async Task Reloading_replaces_the_imports_alternatives_but_keeps_the_admins_and_never_resets_cards()
    {
        await Load(C(1, alternatives: ["jugo", "néctar"]));
        var cloze = _db.Clozes.Single();
        _db.ClozeAlternatives.Add(new ClozeAlternative { ClozeId = cloze.Id, Form = "mosto", Source = ClozeAlternative.AdminSource, CreatedAt = DateTime.UtcNow });
        var userId = Guid.NewGuid();
        _db.Users.Add(new User { Id = userId, Email = "u@x.se", DisplayName = "u", CreatedAt = DateTime.UtcNow });
        _db.Cards.Add(new Card { UserId = userId, ClozeId = cloze.Id, Due = DateTime.UtcNow, Reps = 3 });
        await _db.SaveChangesAsync();

        var s = await Load(C(1, alternatives: ["jugo", "caldo"]));       // néctar borta, caldo ny
        Assert.Equal(["caldo", "jugo", "mosto"], _db.ClozeAlternatives.Select(a => a.Form).OrderBy(x => x).ToList());
        Assert.Equal(1, s.AlternativesAdded);
        Assert.Equal(1, s.AlternativesRemoved);
        Assert.Equal(0, s.ResetCards);
        Assert.Equal(3, _db.Cards.IgnoreQueryFilters().Single().Reps);   // kortet är orört
        Assert.Equal(ClozeAlternative.AdminSource, _db.ClozeAlternatives.Single(a => a.Form == "mosto").Source);
    }

    [Fact]
    public async Task An_empty_list_removes_the_imports_alternatives_but_a_missing_list_leaves_them()
    {
        await Load(C(1, alternatives: ["jugo"]));
        await Load(C(1, alternatives: null));                            // äldre clozes.jsonl utan fältet: oförändrat
        Assert.Equal(["jugo"], _db.ClozeAlternatives.Select(a => a.Form).ToList());
        await Load(C(1, alternatives: []));
        Assert.Empty(_db.ClozeAlternatives);
    }

    [Fact]
    public async Task A_changed_answer_removes_an_alternative_that_became_the_answer()
    {
        await Load(C(1, alternatives: ["jugo"]));
        await Load(C(1, answer: "jugo", alternatives: ["zumo"]));       // svaret byts mot det som var alternativ
        Assert.Equal(["zumo"], _db.ClozeAlternatives.Select(a => a.Form).ToList());
    }

    [Fact]
    public async Task Known_forms_are_synced_as_a_set()
    {
        var s = await Load(C(1), ["pero", "perro", "Casa"]);
        Assert.Equal(3, s.KnownForms);
        Assert.Equal(["casa", "pero", "perro"], _db.KnownForms.Select(f => f.Form).OrderBy(x => x).ToList());
        await Load(C(1), ["pero", "gato"]);
        Assert.Equal(["gato", "pero"], _db.KnownForms.Select(f => f.Form).OrderBy(x => x).ToList());
    }
}
