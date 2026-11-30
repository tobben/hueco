using System.Net;
using Cloze.Data;
using Cloze.Importer;
using Cloze.Importer.Steps;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Importer;

/// <summary>
/// Ordboken för ordslagning (E3): parsern för es-en.data, rensningen av wikimarkup, begränsningen till behövda ord, hanteringen av böjda
/// former och inläsningen. Fixturen <c>wiktionary/es-en.sample.data</c> är verkliga poster ur doozan/spanish_data (casa, vivir, esta, te, vino,
/// Madrid …) plus handskrivna trasiga poster.
/// </summary>
public class DictionaryParserTests
{
    private static string Fixture() => Path.Combine(AppContext.BaseDirectory, "fixtures", "wiktionary", "es-en.sample.data");
    private static List<DictEntry> Parse() => DictionaryParser.Parse(File.ReadLines(Fixture())).ToList();

    [Fact]
    public void Parses_pos_blocks_gender_glosses_and_qualifiers_of_a_real_entry()
    {
        var vivir = Parse().Single(e => e.Headword == "vivir");

        Assert.Equal(["v", "n"], vivir.Blocks.Select(b => b.Pos).ToArray());
        Assert.Null(vivir.Blocks[0].Gender);
        Assert.Equal("m", vivir.Blocks[1].Gender);
        Assert.Equal(4, vivir.Blocks[0].Glosses.Count);
        Assert.Equal(new DictGloss("to live; to be alive", "intransitive"), vivir.Blocks[0].Glosses[0]);
        Assert.Equal(new DictGloss("to experience, to live through", "transitive"), vivir.Blocks[0].Glosses[3]);
        Assert.Equal(new DictGloss("life; lifestyle", null), vivir.Blocks[1].Glosses[0]);   // syn:-raden på djup 4 är inte en kvalificerare
    }

    [Fact]
    public void Several_pos_blocks_in_one_record_stay_separate()
    {
        var que = Parse().Single(e => e.Headword == "que");
        Assert.Equal(["conj", "pron"], que.Blocks.Select(b => b.Pos).ToArray());
        Assert.Equal("that", que.Blocks[0].Glosses[0].Text);
        Assert.Equal("who; that", que.Blocks[1].Glosses[0].Text);
    }

    [Fact]
    public void Broken_records_never_stop_the_rest_of_the_file()
    {
        var heads = Parse().Select(e => e.Headword).ToList();

        // Poster utan ord (börjar med indrag), utan pos-rad, utan något annat än okända nycklar och tomma poster ger ingen post.
        Assert.DoesNotContain("trasig1", heads);
        Assert.DoesNotContain("saknarpos", heads);
        Assert.DoesNotContain("post utan ord", heads);
        // Efter dem läses poster som vanligt.
        Assert.Contains("mallgloss", heads);
        Assert.Contains("Alsacia", heads);
        Assert.Equal(1, heads.Count(h => h == "vivir"));   // ingen post läses dubbelt eller delas
    }

    [Fact]
    public void Empty_gloss_lines_are_skipped_and_unknown_lines_and_keys_are_ignored()
    {
        var e = Parse().Single(x => x.Headword == "tomgloss");
        var block = Assert.Single(e.Blocks);
        Assert.Equal("m", block.Gender);
        Assert.Equal(new DictGloss("riktig översättning", "efter tom gloss"), Assert.Single(block.Glosses));
    }

    [Fact]
    public void Handles_crlf_line_endings_and_a_file_without_a_leading_separator()
    {
        var lines = new[] { "casa\r", "pos: n\r", "  g: f\r", "  gloss: house\r", "_____\r", "perro\r", "pos: n\r", "  gloss: dog\r", "_____\r" };
        var entries = DictionaryParser.Parse(lines).ToList();
        Assert.Equal(["casa", "perro"], entries.Select(e => e.Headword).ToArray());
        Assert.Equal("house", entries[0].Blocks[0].Glosses[0].Text);
        Assert.Equal("f", entries[0].Blocks[0].Gender);
    }

    [Fact]
    public void An_empty_or_garbage_input_gives_no_entries_and_no_exception()
    {
        Assert.Empty(DictionaryParser.Parse([]));
        Assert.Empty(DictionaryParser.Parse(["", "skräp", "  gloss: x", "_____", "_____", ""]));
    }
}

public class GlossTextTests
{
    [Theory]
    [InlineData("{{tcl|es|FYROM|place_acronym_of=Antigua<eq:former>}}", null)]
    [InlineData("Alsace (A cultural region former adr >> since 2016, part of the <<adr.)", null)]
    [InlineData("[[länk|text]] med ''kursiv'' och <b>html</b> &amp; mer", "text med kursiv och html & mer")]
    [InlineData("see [[house]] here", "see house here")]
    [InlineData("  to  live;\tto be alive  ", "to live; to be alive")]
    [InlineData("(see usage notes) which one, what, which", "which one, what, which")]
    [InlineData("(see usage notes)", null)]
    [InlineData("a thing {{q|rare}}", "a thing")]
    [InlineData("", null)]
    public void Clean_removes_wiki_markup_and_drops_broken_text(string raw, string? expected) =>
        Assert.Equal(expected, GlossText.Clean(raw));

    [Fact]
    public void Shorten_keeps_short_text_and_whole_semicolon_parts()
    {
        Assert.Equal("to live; to be alive", GlossText.Shorten("to live; to be alive"));
        var long1 = "to live in a place for a long time, reside; to inhabit a house or dwelling; to dwell somewhere forever and ever";
        Assert.Equal("to live in a place for a long time, reside; to inhabit a house or dwelling", GlossText.Shorten(long1));
    }

    [Fact]
    public void Shorten_drops_a_trailing_explanatory_parenthesis_without_ellipsis()
    {
        Assert.Equal("wine", GlossText.Shorten("wine (An alcoholic beverage made by fermenting grape juice, with an ABV ranging from 5.5-16%.)"));
    }

    [Fact]
    public void Shorten_cuts_at_a_word_boundary_with_an_ellipsis_and_never_inside_a_parenthesis()
    {
        var s = GlossText.Shorten("a very long definition without any separators at all that just keeps going and going and going on and on");
        Assert.True(s.Length <= GlossText.MaxLength + 1);
        Assert.EndsWith("…", s);
        Assert.DoesNotContain("  ", s);
        Assert.Equal(s.Count(c => c == '('), s.Count(c => c == ')'));

        var p = GlossText.Shorten("to do something quite unusual (which is mostly seen in formal contexts in the countryside of some regions, rarely heard)x");
        Assert.Equal(p.Count(c => c == '('), p.Count(c => c == ')'));
    }
}

public class GlossBuildTests
{
    private static string Fixture() => Path.Combine(AppContext.BaseDirectory, "fixtures", "wiktionary", "es-en.sample.data");
    private static List<DictEntry> Entries() => DictionaryParser.Parse(File.ReadLines(Fixture())).ToList();
    private static NeededForm N(string? lemma = null, params (string Pos, int Votes)[] votes) =>
        new(lemma, votes.ToDictionary(v => v.Pos, v => v.Votes));

    private static Dictionary<string, List<GlossRecord>> Build(Dictionary<string, NeededForm> needed, out GlossStats stats)
    {
        var (rows, s) = GlossStep.Build(Entries(), needed);
        stats = s;
        return rows.GroupBy(r => r.Form).ToDictionary(g => g.Key, g => g.OrderBy(r => r.Sense).ToList());
    }

    [Fact]
    public void A_form_with_its_own_entry_gets_pos_gender_and_cleaned_glosses()
    {
        var rows = Build(new() { ["casa"] = N() }, out _);

        var casa = Assert.Single(rows["casa"]);
        Assert.Equal(("casa", "noun", "f"), (casa.Lemma, casa.Pos, casa.Gender));
        Assert.Equal(["house"], casa.Glosses);
        Assert.Null(casa.Relation);
    }

    [Fact]
    public void An_inflected_form_without_an_entry_points_at_the_lemma_from_the_lemmatiser_and_the_lemma_gets_its_own_rows()
    {
        var rows = Build(new() { ["vive"] = N("vivir", ("verb", 5)), ["vivir"] = N("vivir") }, out var stats);

        var vive = Assert.Single(rows["vive"]);
        Assert.Equal(("vivir", "verb", "", null), (vive.Lemma, vive.Pos, string.Join("|", vive.Glosses), vive.Relation));
        Assert.Empty(vive.Glosses);
        Assert.Equal(["verb", "noun"], rows["vivir"].Select(r => r.Pos).ToArray());
        Assert.Equal(["(intransitive) to live; to be alive", "(intransitive) to make a living, to live on", "(intransitive) to live in, reside, inhabit"], rows["vivir"][0].Glosses);   // högst tre per ordklass
        Assert.Equal(1, stats.Pointers);
        Assert.Equal(1, stats.Direct);
    }

    [Fact]
    public void The_corpus_decides_which_pos_comes_first_when_an_entry_has_several()
    {
        var dictionaryOrder = Build(new() { ["te"] = N() }, out _)["te"];
        Assert.Equal(["noun", "pron"], dictionaryOrder.Select(r => r.Pos).ToArray());   // ordbokens ordning utan röster

        var pron = Build(new() { ["te"] = N(null, ("noun", 2), ("pron", 9)) }, out _)["te"];
        Assert.Equal(["pron", "noun"], pron.Select(r => r.Pos).ToArray());
        Assert.Equal(["to you, for you", "you", "(reflexive pronoun) yourself"], pron[0].Glosses);   // "inflection of …: to you" visar översättningen, inte relationen
    }

    [Fact]
    public void A_form_that_only_says_feminine_singular_of_follows_the_chain_to_the_lemma_and_keeps_the_relation_in_swedish()
    {
        // esta -> (alternativ stavning av) ésta -> (femininum singular av) éste: en kedja på två steg.
        var rows = Build(new() { ["esta"] = N("este") }, out var stats);

        var esta = Assert.Single(rows["esta"]);
        Assert.Equal("éste", esta.Lemma);
        Assert.Equal("alternativ stavning av ésta", esta.Relation);
        Assert.Empty(esta.Glosses);
        Assert.NotEmpty(rows["éste"][0].Glosses);   // grundformen följer med
        Assert.False(rows.ContainsKey("ésta"));     // mellanledet behövs inte och tas inte med
        Assert.Equal(1, stats.Pointers);
    }

    [Fact]
    public void Mixed_entries_keep_their_form_of_lines_as_text()
    {
        var al = Assert.Single(Build(new() { ["al"] = N() }, out _)["al"]);
        Assert.Equal(["contraction of el", "(followed by a verb) upon"], al.Glosses);
        Assert.Equal("contraction", al.Pos);
    }

    [Fact]
    public void Derived_words_keep_their_text_without_quotes()
    {
        var perrito = Assert.Single(Build(new() { ["perrito"] = N() }, out _)["perrito"]);
        Assert.Equal(["doggy, diminutive of perro", "puppy", "hot dog"], perrito.Glosses);
    }

    [Fact]
    public void Capitalised_entries_do_not_hijack_a_common_word_unless_the_corpus_uses_it_as_a_name()
    {
        // "Casas" (efternamn) finns som post, "casas" är plural av casa.
        var common = Build(new() { ["casas"] = N("casa") }, out _);
        Assert.Equal(("casa", ""), (common["casas"][0].Lemma, string.Join("", common["casas"][0].Glosses)));

        var asName = Build(new() { ["casas"] = N("casa", ("prop", 3)) }, out _);
        Assert.Equal("Casas", asName["casas"][0].Lemma);

        // Ett namn utan gemen post och utan lemma som leder någonstans är ändå bättre än ingenting.
        var madrid = Build(new() { ["madrid"] = N("madrid") }, out _);
        Assert.Equal(("Madrid", "prop"), (madrid["madrid"][0].Lemma, madrid["madrid"][0].Pos));
    }

    [Fact]
    public void A_lowercase_entry_wins_over_a_same_spelled_abbreviation()
    {
        var al = Build(new() { ["al"] = N() }, out _)["al"];
        Assert.Equal("al", al[0].Lemma);          // inte "AL"
        Assert.DoesNotContain(al, r => r.Pos == "prop");
    }

    [Fact]
    public void Wiki_junk_in_gloss_text_is_cleaned_and_unusable_entries_are_left_out()
    {
        var rows = Build(new() { ["mallgloss"] = N(), ["arym"] = N(), ["alsacia"] = N() }, out var stats);

        Assert.Equal(["text med kursiv och html & mer"], rows["mallgloss"][0].Glosses);   // mallen {{tcl|…}} försvinner, resten städas
        Assert.False(rows.ContainsKey("alsacia"));     // trasig text (<<…>>) ger ingen gloss
        Assert.False(rows.ContainsKey("arym"));        // bara en mall kvar efter rensningen
        Assert.Equal(2, stats.WithoutEntry);
    }

    [Fact]
    public void Only_needed_forms_and_the_lemmas_they_point_at_are_written()
    {
        var rows = Build(new() { ["casas"] = N("casa"), ["perrito"] = N() }, out var stats);

        Assert.Equal(["casa", "casas", "perrito"], rows.Keys.OrderBy(k => k, StringComparer.Ordinal).ToArray());
        Assert.Equal(3, stats.Rows);
        Assert.False(rows.ContainsKey("perro"));       // finns i ordboken men behövs inte
    }

    [Fact]
    public void Forms_not_in_the_dictionary_are_counted_and_get_no_row_and_non_word_headwords_are_ignored()
    {
        var rows = Build(new() { ["xyzzy"] = N("xyzzy"), ["hablo"] = N("zzzar") }, out var stats);

        Assert.Empty(rows.Keys.Where(k => k == "xyzzy"));
        Assert.Equal(2, stats.WithoutEntry);           // xyzzy, och hablo vars lemma saknas
        Assert.Equal(0, stats.Rows);
        Assert.False(rows.ContainsKey("-a"));
    }

    [Fact]
    public void See_usage_notes_is_removed_and_the_text_kept()
    {
        var cual = Build(new() { ["cuál"] = N() }, out _)["cuál"];
        Assert.Contains("which one, what, which", cual.SelectMany(r => r.Glosses));
        Assert.DoesNotContain(cual.SelectMany(r => r.Glosses), g => g.Contains("usage notes"));
    }

    [Fact]
    public void A_relation_followed_by_its_own_translation_shows_the_translation_in_a_mixed_entry()
    {
        // mi: "apocopic form of "mío", my" (determinativ) ligger bredvid substantiven "mu" och "mi" (musik): hela posten behåller sin text.
        var mi = Build(new() { ["mi"] = N(null, ("det", 4)) }, out _)["mi"];
        Assert.Equal("det", mi[0].Pos);
        Assert.Equal(["(before the noun) my"], mi[0].Glosses);
        Assert.Contains(mi, r => r.Pos == "noun");

        // lo: "inflection of "él" and usted (when referring to a man), and a variant of ello in many constructions; him, you (formal), it, that"
        var lo = Build(new() { ["lo"] = N(null, ("pron", 3)) }, out _)["lo"];
        Assert.Equal("pron", lo[0].Pos);
        Assert.Equal(["him, you (formal), it, that"], lo[0].Glosses);
    }

    [Fact]
    public void An_entry_that_says_inflection_of_the_lemma_the_corpus_gave_points_at_that_lemma()
    {
        // había: "smart inflection of haber" + en vag förklaring. Lemmatiseringen säger haber, och posten säger det också.
        var rows = Build(new() { ["había"] = N("haber", ("verb", 12)), ["haber"] = N("haber", ("verb", 30)) }, out var stats);

        var había = Assert.Single(rows["había"]);
        Assert.Empty(había.Glosses);
        Assert.Equal(("haber", "böjning av haber"), (había.Lemma, había.Relation));
        Assert.NotEmpty(rows["haber"][0].Glosses);
        Assert.Equal(1, stats.Pointers);

        // sé: "smart inflection of saber", "smart inflection of ser": målet som lemmatiseringen valde gäller.
        var sé = Assert.Single(Build(new() { ["sé"] = N("saber", ("verb", 9)) }, out _)["sé"]);
        Assert.Equal(("saber", "böjning av saber"), (sé.Lemma, sé.Relation));
        var seAsSer = Assert.Single(Build(new() { ["sé"] = N("ser", ("verb", 9)) }, out _)["sé"]);
        Assert.Equal(("ser", "böjning av ser"), (seAsSer.Lemma, seAsSer.Relation));
    }

    [Fact]
    public void Corpus_use_that_the_entry_does_not_describe_gives_way_to_the_lemma()
    {
        // era: substantiv ("era, age") i ordboken, men korpusen använder det som verb (era <- ser).
        var verbUse = Build(new() { ["era"] = N("ser", ("verb", 20)), ["ser"] = N("ser", ("verb", 50)) }, out _);
        var era = Assert.Single(verbUse["era"]);
        Assert.Equal(("ser", ""), (era.Lemma, string.Join("", era.Glosses)));
        Assert.Null(era.Relation);

        // Används det som substantiv, eller finns inga röster alls, behåller posten sina egna ordklasser.
        Assert.Equal("era", Build(new() { ["era"] = N("ser", ("noun", 4)) }, out _)["era"][0].Lemma);
        Assert.Equal("era", Build(new() { ["era"] = N("ser") }, out _)["era"][0].Lemma);

        // cuarta: bara substantiv i ordboken, korpusen säger adjektiv, lemmat cuarto har adjektiv.
        var cuarta = Assert.Single(Build(new() { ["cuarta"] = N("cuarto", ("adj", 5)) }, out _)["cuarta"]);
        Assert.Equal("cuarto", cuarta.Lemma);
    }

    [Fact]
    public void A_capitalised_common_word_entry_is_not_the_word_and_a_word_with_no_lowercase_entry_is_unknown()
    {
        // Ordboken saknar "a" (prepositionen); versalposten "A" är en schackpjäs och får aldrig bli svaret.
        var (rows, stats) = GlossStep.Build(Entries(), new Dictionary<string, NeededForm> { ["a"] = N("a", ("prep", 40)) }, null, supplement: []);
        Assert.Empty(rows);
        Assert.Equal(1, stats.WithoutEntry);
    }

    [Fact]
    public void A_name_entry_is_used_only_when_the_corpus_mostly_uses_the_word_as_a_name()
    {
        // 42 förekomster, 2 märkta som egennamn (spaCy-fel): "a" är prepositionen, inte en schackpjäs, och ordboken saknar den.
        var misTagged = new NeededForm("a", new Dictionary<string, int> { ["prep"] = 40, ["prop"] = 2, ["noun"] = 2 }, 42);
        Assert.Empty(GlossStep.Build(Entries(), new Dictionary<string, NeededForm> { ["a"] = misTagged }, null, supplement: []).Rows);

        // Madrid: nästan alla förekomster är egennamn.
        var name = new NeededForm("madrid", new Dictionary<string, int> { ["prop"] = 9, ["noun"] = 9 }, 10);
        Assert.Equal("Madrid", GlossStep.Build(Entries(), new Dictionary<string, NeededForm> { ["madrid"] = name }).Rows.Single(r => r.Sense == 0).Lemma);
    }

    [Fact]
    public void A_form_whose_lemma_is_only_a_capitalised_non_name_entry_gets_no_row_and_the_entry_is_never_emitted_as_a_lemma()
    {
        var (rows, stats) = GlossStep.Build(Entries(), new Dictionary<string, NeededForm> { ["ha"] = N("a"), ["a"] = N("a", ("prep", 40)) }, null, supplement: []);
        Assert.Empty(rows);                    // varken "ha" (lemma a) eller "a" själv: schackpjäsen "A" får inte bli ordets post
        Assert.Equal(2, stats.WithoutEntry);
    }

    [Fact]
    public void The_supplement_covers_a_missing_top_word_but_the_source_always_wins()
    {
        // Utan tillägg: ordboken saknar "a" (se testet ovan). Med standardtillägget finns prepositionen, och schackpjäsen "A" är fortfarande utanför.
        var rows = GlossStep.Build(Entries(), new Dictionary<string, NeededForm> { ["a"] = N("a", ("prep", 40)) }).Rows;
        var a = Assert.Single(rows);
        Assert.Equal(("a", "prep"), (a.Lemma, a.Pos));
        Assert.Equal("to; at; in the direction of", a.Glosses[0]);
        Assert.DoesNotContain(a.Glosses, g => g.Contains("bishop"));

        // Har källan en gemen post för ordet går den före tillägget.
        var source = new DictEntry("a", [new DictBlock("n", "f", [new DictGloss("the letter a", null)])]);
        var withSource = GlossStep.Build([source], new Dictionary<string, NeededForm> { ["a"] = N("a") }).Rows.Single();
        Assert.Equal(["the letter a"], withSource.Glosses);
    }

    [Fact]
    public void A_capitalised_abbreviation_entry_does_not_stop_the_lemma_route()
    {
        // "Alsacia" är ett riktigt namn men "A" är en schackpjäs: finns bara versalposten ska lemmat ändå användas ("ha" -> haber).
        var rows = Build(new() { ["a"] = N("haber", ("verb", 30)), ["haber"] = N("haber", ("verb", 30)) }, out _);
        var a = Assert.Single(rows["a"]);
        Assert.Equal("haber", a.Lemma);
        Assert.Empty(a.Glosses);
    }

    [Fact]
    public void The_lemma_wins_over_the_entry_only_when_the_corpus_uses_it_at_least_three_times_as_often()
    {
        NeededForm Era(int verb, int noun) => new("ser", new Dictionary<string, int> { ["verb"] = verb, ["noun"] = noun }, verb + noun);
        string LemmaFor(NeededForm e) => GlossStep.Build(Entries(), new Dictionary<string, NeededForm> { ["era"] = e, ["ser"] = N("ser", ("verb", 50)) }).Rows.Single(r => r.Form == "era" && r.Sense == 0).Lemma;

        Assert.Equal("ser", LemmaFor(Era(verb: 30, noun: 3)));     // 30 >= 3 × 3: verbet
        Assert.Equal("era", LemmaFor(Era(verb: 30, noun: 11)));    // 30 < 3 × 11: ordboken har rätt nog
        Assert.Equal("era", LemmaFor(Era(verb: 0, noun: 5)));
    }

    [Fact]
    public void Vulgar_senses_come_last_so_a_learner_is_not_met_by_them_first()
    {
        var entry = new DictEntry("palabrota", [new DictBlock("n", "f", [new DictGloss("a coarse thing", "slang, vulgar"), new DictGloss("swear word", null), new DictGloss("curse", null), new DictGloss("oath", null)])]);
        var rows = GlossStep.Build([entry], new Dictionary<string, NeededForm> { ["palabrota"] = N() }).Rows;
        Assert.Equal(["swear word", "curse", "oath"], rows.Single().Glosses);   // den vulgära raden är fjärde och faller bort

        var only = new DictEntry("palabrota", [new DictBlock("n", "f", [new DictGloss("a coarse thing", "slang, vulgar")])]);
        Assert.Equal(["(slang, vulgar) a coarse thing"], GlossStep.Build([only], new Dictionary<string, NeededForm> { ["palabrota"] = N() }).Rows.Single().Glosses);   // är den ensam visas den
    }

    [Fact]
    public void CollectNeeded_counts_the_tokens_of_each_form()
    {
        var tokens = new[] { new SentenceTokens(1, [new TokenRecord("era", "ser", "AUX", "", 0, 3, true, ""), new TokenRecord("Era", "ser", "AUX", "", 4, 7, true, "")]) };
        var needed = GlossStep.CollectNeeded([], new Dictionary<string, string>(), tokens);
        Assert.Equal(2, needed["era"].Tokens);
    }

    [Fact]
    public void Rows_carry_the_best_rank_of_the_shown_lemma_the_lemmatiser_lemma_and_the_form_itself_but_never_beyond_20000()
    {
        var ranks = new Dictionary<string, int> { ["vivir"] = 138, ["casa"] = 78, ["este"] = 19, ["uno"] = 7, ["sällsynt"] = GlossStep.RankLimit + 1, ["perro"] = 3000 };
        var needed = new Dictionary<string, NeededForm> { ["vive"] = N("vivir"), ["vivir"] = N("vivir"), ["casas"] = N("casa"), ["esta"] = N("este"), ["perrito"] = N() };
        var (rows, _) = GlossStep.Build(Entries(), needed, ranks);
        int? RankOf(string form, int sense = 0) => rows.Single(r => r.Form == form && r.Sense == sense).Rank;

        Assert.Equal(138, RankOf("vive"));          // pekaren: grundformen vivir
        Assert.Equal(138, RankOf("vivir"));
        Assert.Null(RankOf("vivir", 1));            // bara sense 0 bär rangen
        Assert.Equal(78, RankOf("casas"));
        Assert.Equal(78, RankOf("casa"));           // lemmat casa kom med som grundform
        Assert.Equal(19, RankOf("esta"));           // éste är inte rankat, men lemmatiseringens "este" är (det visade lemmat är sällsynt, ordet inte)
        Assert.Null(RankOf("perrito"));             // varken perrito eller lemmat har rang
        var (noRanks, _) = GlossStep.Build(Entries(), needed);
        Assert.All(noRanks, r => Assert.Null(r.Rank));
        var (perro, _) = GlossStep.Build(Entries(), new Dictionary<string, NeededForm> { ["perro"] = N("sällsynt") }, ranks);
        Assert.Equal(3000, perro.Single(r => r.Sense == 0).Rank);   // ett lemma över 20 000 räknas inte, formen själv gör det
    }

    [Fact]
    public void Output_is_deterministic_regardless_of_input_order()
    {
        var needed = new Dictionary<string, NeededForm> { ["vive"] = N("vivir"), ["casas"] = N("casa"), ["te"] = N(), ["esta"] = N("este") };
        var a = GlossStep.Build(Entries(), needed).Rows;
        var b = GlossStep.Build(Entries().AsEnumerable().Reverse(), needed.Reverse().ToDictionary(kv => kv.Key, kv => kv.Value)).Rows;
        Assert.Equal(a.Select(r => r.Form + r.Sense + r.Lemma + string.Join("|", r.Glosses)), b.Select(r => r.Form + r.Sense + r.Lemma + string.Join("|", r.Glosses)));
    }

    [Theory]
    [InlineData("m", "m")]
    [InlineData("f", "f")]
    [InlineData("mfbysense", "mf")]
    [InlineData("mfequiv", "mf")]
    [InlineData("m-p", "m")]
    [InlineData("f-s", "f")]
    [InlineData("m; f", "mf")]
    [InlineData("f<q:less common>", "f")]
    [InlineData("gneut", "n")]
    [InlineData("?", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Gender_is_normalised(string? raw, string? expected) => Assert.Equal(expected, GlossStep.NormalizeGender(raw));

    [Theory]
    [InlineData("plural of \"casa\"", "plural av", true, "casa")]
    [InlineData("feminine singular of \"alguno\"", "femininum singular av", true, "alguno")]
    [InlineData("pronunciation spelling of \"estamos\"", "uttalsstavning av", true, "estamos")]
    [InlineData("alternative spelling of \"ésta\" (“this one”)", "alternativ stavning av", true, "ésta")]
    [InlineData("(archaic except in English contexts) abbreviation of \"y,e\"", "förkortning av", false, "y")]
    [InlineData("diminutive of \"perro\"", "diminutiv av", false, "perro")]
    public void Form_of_lines_are_recognised(string gloss, string relation, bool inflection, string target)
    {
        var r = GlossStep.ParseFormOf(gloss);
        Assert.NotNull(r);
        Assert.Equal((relation, inflection, target), (r!.Value.Relation, r.Value.Inflection, r.Value.Target));
    }

    [Theory]
    [InlineData("to live")]
    [InlineData("smart inflection of \"-ar\"")]            // okänd relation
    [InlineData("plural of \"two words\"")]                // mål med mellanslag
    [InlineData("plural of \"\"")]
    public void Other_lines_are_not_form_of(string gloss) => Assert.Null(GlossStep.ParseFormOf(gloss));
}

public sealed class GlossRunAndLoadTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "hueco-gloss-" + Guid.NewGuid().ToString("N"));
    private readonly SqliteConnection _conn = new("DataSource=:memory:");
    private readonly ClozeDb _db;

    public GlossRunAndLoadTests()
    {
        Directory.CreateDirectory(_dir);
        _conn.Open();
        _db = new ClozeDb(new DbContextOptionsBuilder<ClozeDb>().UseSqlite(_conn).Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose() { _db.Dispose(); _conn.Dispose(); try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static string Fixture() => Path.Combine(AppContext.BaseDirectory, "fixtures", "wiktionary", "es-en.sample.data");

    private WorkDir PrepareWork()
    {
        var work = new WorkDir(_dir);
        Directory.CreateDirectory(work.Raw);
        File.Copy(Fixture(), work.Dictionary);
        File.WriteAllLines(work.FrequencyList, ["de 1000", "casa 600", "casas 100", "vive 90", "vivir 80", "perrito 20", "123 5", "xyzzy 3", "ok-ish 2"]);
        File.WriteAllText(work.FormLemmas, """{"casas":"casa","vive":"vivir"}""");
        return work;
    }

    // ---- CollectNeeded ----

    [Fact]
    public void CollectNeeded_takes_the_top_frequency_forms_and_letters_only_and_prefers_the_lemma_from_the_sentences()
    {
        var lemmas = new Dictionary<string, string> { ["fue"] = "ir", ["casas"] = "casa" };
        var tokens = new[]
        {
            new SentenceTokens(1, [new TokenRecord("Fue", "ser", "AUX", "", 0, 3, true, ""), new TokenRecord(".", ".", "PUNCT", "", 3, 4, false, "")]),
            new SentenceTokens(2, [new TokenRecord("fue", "ser", "VERB", "", 0, 3, true, ""), new TokenRecord("Madrid", "Madrid", "PROPN", "", 4, 10, true, "LOC")]),
        };

        var needed = GlossStep.CollectNeeded(["de 10", "casas 9", "123 8", "ok-ish 7", "cortado 6"], lemmas, tokens, frequencyTop: 2);

        Assert.Equal(["casas", "de", "fue", "madrid"], needed.Keys.OrderBy(k => k, StringComparer.Ordinal).ToArray());   // topp 2 ur listan (de, casas) + meningarnas ord
        Assert.Equal("ser", needed["fue"].Lemma);                      // meningen går före form_lemmas.json ("ir")
        Assert.Equal(2, needed["fue"].PosVotes["verb"]);
        Assert.Equal("casa", needed["casas"].Lemma);
        Assert.Equal(1, needed["madrid"].PosVotes["prop"]);
        Assert.DoesNotContain("cortado", needed.Keys);                 // utanför topp 2
    }

    // ---- Run ----

    [Fact]
    public void Run_writes_glosses_for_the_needed_words_only_and_twice_gives_the_same_file()
    {
        var work = PrepareWork();

        var stats = GlossStep.Run(work);
        var first = File.ReadAllText(work.Glosses);
        GlossStep.Run(work);

        Assert.Equal(first, File.ReadAllText(work.Glosses));
        var rows = Jsonl.Read<GlossRecord>(work.Glosses).ToList();
        Assert.Equal(["casa", "casas", "perrito", "vive", "vivir"], rows.Select(r => r.Form).Distinct().OrderBy(f => f, StringComparer.Ordinal).ToArray());
        Assert.Equal(rows.Count, stats.Rows);
        Assert.DoesNotContain(rows, r => r.Form is "perro" or "estar");   // fanns i ordboken men behövs inte
    }

    [Fact]
    public void Run_explains_what_to_do_when_the_dictionary_is_missing()
    {
        var work = new WorkDir(_dir);
        var ex = Assert.Throws<FileNotFoundException>(() => GlossStep.Run(work));
        Assert.Contains("fetch --source wiktionary", ex.Message);
    }

    // ---- Nedladdning ----

    private sealed class FakeHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public List<Uri> Requests { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Requests.Add(request.RequestUri!);
            return Task.FromResult(respond(request));
        }
    }

    [Fact]
    public async Task Fetch_downloads_the_dictionary_from_the_fixed_url_once_and_again_with_force()
    {
        var handler = new FakeHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("_____\nhola\npos: interj\n  gloss: hello\n") });
        var work = new WorkDir(_dir);

        await GlossStep.FetchAsync(work, false, SafeDownload.CreateClient(handler));
        await GlossStep.FetchAsync(work, false, SafeDownload.CreateClient(handler));
        Assert.Equal(["/doozan/spanish_data/master/es-en.data"], handler.Requests.Select(u => u.AbsolutePath).ToArray());
        Assert.Equal("raw.githubusercontent.com", handler.Requests[0].Host);
        Assert.Contains("hello", File.ReadAllText(work.Dictionary));
        await GlossStep.FetchAsync(work, true, SafeDownload.CreateClient(handler));
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task Fetch_refuses_other_hosts_plain_http_and_files_over_the_size_limit()
    {
        var work = new WorkDir(_dir);
        var elsewhere = new FakeHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("x") });

        await Assert.ThrowsAsync<InvalidOperationException>(() => GlossStep.FetchAsync(work, true, SafeDownload.CreateClient(elsewhere), "https://example.com/es-en.data"));
        await Assert.ThrowsAsync<InvalidOperationException>(() => GlossStep.FetchAsync(work, true, SafeDownload.CreateClient(elsewhere), "http://raw.githubusercontent.com/es-en.data"));
        Assert.Empty(elsewhere.Requests);

        // En fil över 30 MB (här: innehållet är större än gränsen enligt Content-Length) hämtas inte klart.
        var big = new FakeHandler(_ =>
        {
            var content = new ByteArrayContent(new byte[1024]);
            content.Headers.ContentLength = GlossStep.MaxDictionaryBytes + 1;
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = content };
        });
        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() => GlossStep.FetchAsync(work, true, SafeDownload.CreateClient(big)));
        Assert.Contains("gränsen", ex.Message);
        Assert.False(File.Exists(work.Dictionary));
    }

    // ---- Täckningens frekvenser i RankStep ----

    [Fact]
    public void RankWithCounts_sums_forms_per_lemma_and_agrees_with_Rank()
    {
        var lines = new[] { "de 1000", "hablo 300", "habló 250", "hablar 200", "casa 600", "casas 100" };
        var forms = new Dictionary<string, string> { ["hablo"] = "hablar", ["habló"] = "hablar", ["casas"] = "casa" };

        var (ranks, counts) = RankStep.RankWithCounts(lines, forms);

        Assert.Equal(new Dictionary<string, long> { ["de"] = 1000, ["hablar"] = 750, ["casa"] = 700 }, counts);
        Assert.Equal(RankStep.Rank(lines, forms), ranks);
    }

    [Fact]
    public void RankStep_Run_writes_counts_in_rank_order_next_to_the_ranks()
    {
        var work = PrepareWork();
        RankStep.Run(work);
        var counts = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, long>>(File.ReadAllText(work.LemmaCounts))!;
        Assert.Equal(["de", "casa", "vivir", "perrito", "xyzzy"], counts.Keys.ToArray());
        Assert.Equal(700, counts["casa"]);
        Assert.Equal(170, counts["vivir"]);
    }

    // ---- Inläsning ----

    private static GlossRecord Row(string form, string lemma, string pos = "noun", params string[] glosses) => new(form, 0, lemma, pos, null, glosses.ToList(), null);

    [Fact]
    public async Task Load_keeps_the_rank_and_changes_a_form_whose_rank_changed()
    {
        await Sync([new GlossRecord("un", 0, "un", "art", "m", ["a; an"], null, 7)]);
        Assert.Equal(7, _db.WordGlosses.AsNoTracking().Single().Rank);
        await Sync([new GlossRecord("un", 0, "un", "art", "m", ["a; an"], null, 9)]);
        Assert.Equal(9, _db.WordGlosses.AsNoTracking().Single().Rank);
        await Sync([new GlossRecord("un", 0, "un", "art", "m", ["a; an"], null, null)]);
        Assert.Null(_db.WordGlosses.AsNoTracking().Single().Rank);
    }

    [Fact]
    public async Task Load_syncs_glosses_per_form_idempotently_changes_edited_forms_and_removes_vanished_ones()
    {
        var rows = new List<GlossRecord> { Row("casa", "casa", "noun", "house"), Row("casas", "casa", ""), Row("perro", "perro", "noun", "dog") };
        await Sync(rows);
        Assert.Equal(3, _db.WordGlosses.Count());

        await Sync(rows);   // idempotent
        Assert.Equal(3, _db.WordGlosses.Count());

        rows[0] = Row("casa", "casa", "noun", "house", "home");
        rows.RemoveAt(2);
        rows.Add(new GlossRecord("perro", 1, "perro", "verb", null, ["to dog"], null));
        rows.Add(new GlossRecord("casa", 1, "casa", "verb", null, ["to marry"], null));
        await Sync(rows);

        var casa = _db.WordGlosses.AsNoTracking().Where(g => g.Form == "casa").OrderBy(g => g.Sense).ToList();
        Assert.Equal([["house", "home"], ["to marry"]], casa.Select(g => g.Glosses).ToArray());
        Assert.Equal(["perro"], _db.WordGlosses.Where(g => g.Form == "perro").Select(g => g.Form).Distinct().ToArray());
        Assert.Equal(4, _db.WordGlosses.Count());
        Assert.Equal("casa", _db.WordGlosses.Single(g => g.Form == "casas").Lemma);

        await Sync([Row("casa", "casa", "noun", "house")]);   // allt annat borta
        Assert.Equal(["casa"], _db.WordGlosses.Select(g => g.Form).ToArray());
    }

    private async Task<LoadSummary> Sync(List<GlossRecord> rows) =>
        await LoadStep.LoadAsync(_db, new Dictionary<long, PairRecord>(), [], new Dictionary<long, QualityRecord>(), new Dictionary<long, AudioRecord>(), glosses: rows.ToList());

    [Fact]
    public async Task Load_sets_FrequencyCount_on_every_word_of_the_course_and_syncs_the_top_20000_lemma_frequencies()
    {
        _db.Words.AddRange(new Word { Lemma = "casa", Form = "casa", FrequencyRank = 3 }, new Word { Lemma = "casa", Form = "casas", FrequencyRank = 3 }, new Word { Lemma = "sinantal", Form = "sinantal" });
        await _db.SaveChangesAsync();
        var ranks = new Dictionary<string, int> { ["de"] = 1, ["que"] = 2, ["casa"] = 3, ["lång"] = LemmaFrequency.MaxRank + 1, ["saknarantal"] = 4 };
        var counts = new Dictionary<string, long> { ["de"] = 1000, ["que"] = 900, ["casa"] = 700, ["lång"] = 1 };

        var first = await LoadStep.LoadAsync(_db, new Dictionary<long, PairRecord>(), [], new Dictionary<long, QualityRecord>(), new Dictionary<long, AudioRecord>(), lemmaRanks: ranks, lemmaCounts: counts);

        Assert.Equal(3, first.LemmaFrequencies);   // lång (rang över gränsen) och saknarantal (inget antal) kommer inte med
        Assert.Equal(new long[] { 700, 700, 0 }, _db.Words.OrderBy(w => w.Id).Select(w => w.FrequencyCount).ToArray());
        Assert.Equal([("de", 1, 1000L), ("que", 2, 900L), ("casa", 3, 700L)], _db.LemmaFrequencies.OrderBy(f => f.Rank).AsEnumerable().Select(f => (f.Lemma, f.Rank, f.Count)).ToArray());

        // Om körningen: ett ändrat antal och en ny rangordning uppdateras utan dubbletter.
        counts["que"] = 2000;
        ranks["que"] = 1; ranks["de"] = 2;
        await LoadStep.LoadAsync(_db, new Dictionary<long, PairRecord>(), [], new Dictionary<long, QualityRecord>(), new Dictionary<long, AudioRecord>(), lemmaRanks: ranks, lemmaCounts: counts);
        Assert.Equal([("que", 1, 2000L), ("de", 2, 1000L), ("casa", 3, 700L)], _db.LemmaFrequencies.AsNoTracking().OrderBy(f => f.Rank).AsEnumerable().Select(f => (f.Lemma, f.Rank, f.Count)).ToArray());
    }

    [Fact]
    public async Task Load_without_the_new_files_behaves_as_before_and_leaves_existing_glosses_alone()
    {
        await Sync([Row("casa", "casa", "noun", "house")]);
        var s = await LoadStep.LoadAsync(_db, new Dictionary<long, PairRecord>(), [], new Dictionary<long, QualityRecord>(), new Dictionary<long, AudioRecord>());
        Assert.Equal((0, 0, 0), (s.LemmaFrequencies, s.GlossRows, s.WordCounts));
        Assert.Equal(1, _db.WordGlosses.Count());
    }
}
