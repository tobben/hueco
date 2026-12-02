using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Ordslagning (GET /lookup) och ordförrådstäckning (<c>coverage</c> i GET /stats?progress=true), E3.</summary>
public class LookupTests
{
    private static void SeedDictionary(ClozeDb db)
    {
        db.WordGlosses.AddRange(
            new WordGloss { Form = "vivir", Sense = 0, Lemma = "vivir", PartOfSpeech = "verb", Glosses = ["(intransitive) to live; to be alive", "to make a living"] },
            new WordGloss { Form = "vivir", Sense = 1, Lemma = "vivir", PartOfSpeech = "noun", Gender = "m", Glosses = ["life; lifestyle"] },
            new WordGloss { Form = "vive", Sense = 0, Lemma = "vivir", PartOfSpeech = "verb", Glosses = [] },
            new WordGloss { Form = "vivo", Sense = 0, Lemma = "vivir", PartOfSpeech = "adj", Glosses = [] },          // ordklassen formen oftast har i korpusen kommer först
            new WordGloss { Form = "casa", Sense = 0, Lemma = "casa", PartOfSpeech = "noun", Gender = "f", Glosses = ["house"] },
            new WordGloss { Form = "casas", Sense = 0, Lemma = "casa", PartOfSpeech = "noun", Glosses = [] },
            new WordGloss { Form = "ésta", Sense = 0, Lemma = "éste", PartOfSpeech = "pron", Glosses = [], Relation = "femininum singular av éste" },
            new WordGloss { Form = "éste", Sense = 0, Lemma = "éste", PartOfSpeech = "pron", Glosses = ["this one"] },
            new WordGloss { Form = "cuál", Sense = 0, Lemma = "cuál", PartOfSpeech = "pron", Glosses = ["which one, what, which"] },
            new WordGloss { Form = "trasig", Sense = 0, Lemma = "saknasihelatagetordboken", PartOfSpeech = "noun", Glosses = [] });   // pekare utan mål
        db.LemmaFrequencies.AddRange(
            new LemmaFrequency { Lemma = "vivir", Rank = 138, Count = 1000 },
            new LemmaFrequency { Lemma = "casa", Rank = 78, Count = 2000 });
    }

    private static async Task<(ApiFactory F, TestUser U)> Start(ApiFactory? factory = null)
    {
        var f = factory ?? new ApiFactory();
        f.Init(SeedDictionary);
        return (f, await f.RegisterAsync());
    }

    private static async Task<JsonElement> Ok(HttpClient h, string word)
    {
        var r = await h.GetAsync($"/api/v1/lookup?word={Uri.EscapeDataString(word)}");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        return await r.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task A_known_word_gives_lemma_pos_gender_glosses_rank_and_the_source()
    {
        var (f, u) = await Start();
        using var _ = f;

        var casa = await Ok(u.Http, "casa");

        Assert.Equal("casa", casa.GetProperty("word").GetString());
        Assert.Equal("casa", casa.GetProperty("lemma").GetString());
        Assert.Equal("noun", casa.GetProperty("partOfSpeech").GetString());
        Assert.Equal("f", casa.GetProperty("gender").GetString());
        Assert.Equal(["house"], casa.GetProperty("glosses").EnumerateArray().Select(g => g.GetString()).ToArray());
        Assert.Equal(78, casa.GetProperty("frequencyRank").GetInt32());
        Assert.Equal(JsonValueKind.Null, casa.GetProperty("inflectedFrom").ValueKind);
        Assert.Equal(0, casa.GetProperty("otherSenses").GetArrayLength());
        var source = casa.GetProperty("source");
        Assert.Equal("Wiktionary via doozan/spanish_data", source.GetProperty("name").GetString());
        Assert.Equal("CC BY-SA 3.0", source.GetProperty("license").GetString());
        Assert.StartsWith("https://", source.GetProperty("url").GetString());
    }

    [Fact]
    public async Task An_inflected_form_shows_the_lemmas_entry_and_says_what_it_is_inflected_from()
    {
        var (f, u) = await Start();
        using var _ = f;

        var vive = await Ok(u.Http, "vive");

        Assert.Equal("vive", vive.GetProperty("word").GetString());
        Assert.Equal("vivir", vive.GetProperty("lemma").GetString());
        Assert.Equal("vivir", vive.GetProperty("inflectedFrom").GetString());
        Assert.Equal("verb", vive.GetProperty("partOfSpeech").GetString());
        Assert.Equal(2, vive.GetProperty("glosses").GetArrayLength());
        Assert.Equal(138, vive.GetProperty("frequencyRank").GetInt32());
        var other = Assert.Single(vive.GetProperty("otherSenses").EnumerateArray());
        Assert.Equal(("noun", "m"), (other.GetProperty("partOfSpeech").GetString(), other.GetProperty("gender").GetString()));

        var casas = await Ok(u.Http, "casas");
        Assert.Equal(("casa", "casa"), (casas.GetProperty("lemma").GetString(), casas.GetProperty("inflectedFrom").GetString()));
        Assert.Equal(JsonValueKind.Null, casas.GetProperty("relation").ValueKind);   // lemmatiseringen säger inget om slaget av böjning
    }

    [Fact]
    public async Task The_rank_on_the_row_wins_over_the_lemmas_rank_and_a_word_without_either_has_none()
    {
        var f = new ApiFactory();
        f.Init(db =>
        {
            SeedDictionary(db);
            db.WordGlosses.AddRange(
                new WordGloss { Form = "un", Sense = 0, Lemma = "un", PartOfSpeech = "art", Gender = "m", Glosses = ["a; an"], Rank = 7 },        // lemma uno har rang 7 i frekvenslistan, "un" själv är inte ett lemma
                new WordGloss { Form = "raro", Sense = 0, Lemma = "raro", PartOfSpeech = "adj", Glosses = ["strange"] });                        // varken rang på raden eller i listan
            db.LemmaFrequencies.Add(new LemmaFrequency { Lemma = "un", Rank = 12000, Count = 1 });                                                // raden går före listan
        });
        var u = await f.RegisterAsync();
        using var _ = f;

        Assert.Equal(7, (await Ok(u.Http, "un")).GetProperty("frequencyRank").GetInt32());
        Assert.Equal(78, (await Ok(u.Http, "casa")).GetProperty("frequencyRank").GetInt32());          // ingen rang på raden: frekvenslistan
        Assert.Equal(JsonValueKind.Null, (await Ok(u.Http, "raro")).GetProperty("frequencyRank").ValueKind);
    }

    [Fact]
    public async Task The_pos_the_form_usually_has_in_the_corpus_comes_first_and_the_dictionarys_own_relation_is_passed_on()
    {
        var (f, u) = await Start();
        using var _ = f;

        var vivo = await Ok(u.Http, "vivo");
        Assert.Equal("verb", vivo.GetProperty("partOfSpeech").GetString());   // pekaren föredrar adj, men grundformen har ingen adj: ordbokens ordning gäller

        var esta = await Ok(u.Http, "ésta");
        Assert.Equal("éste", esta.GetProperty("lemma").GetString());
        Assert.Equal("femininum singular av éste", esta.GetProperty("relation").GetString());
        Assert.Equal("this one", esta.GetProperty("glosses")[0].GetString());
    }

    [Theory]
    [InlineData("CASA")]
    [InlineData("Casa")]
    [InlineData("  casa  ")]
    [InlineData("CuÁl")]
    [InlineData("cuál")]    // á som a + kombinerande accent (NFD) ska bli samma ord som á
    public async Task The_word_is_normalised_to_lowercase_nfc_and_trimmed_before_lookup(string input)
    {
        var (f, u) = await Start();
        using var _ = f;
        var r = await Ok(u.Http, input);
        Assert.Contains(r.GetProperty("word").GetString(), new[] { "casa", "cuál" });
        Assert.Equal(r.GetProperty("word").GetString()!.Normalize(System.Text.NormalizationForm.FormC), r.GetProperty("word").GetString());
    }

    [Fact]
    public async Task An_unknown_word_is_a_friendly_200_with_found_false_a_hint_and_suggestions_never_404()
    {
        var (f, u) = await Start();
        using var _ = f;

        foreach (var w in new[] { "xyzzy", "' OR 1=1 --", "<script>alert(1)</script>", "dos palabras", "trasig", new string('a', 64) })
        {
            var r = await u.Http.GetAsync($"/api/v1/lookup?word={Uri.EscapeDataString(w)}");
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            var body = await r.Content.ReadFromJsonAsync<JsonElement>();
            Assert.False(body.GetProperty("found").GetBoolean(), w);
            Assert.Equal("unknown", body.GetProperty("kind").GetString());
            Assert.False(string.IsNullOrWhiteSpace(body.GetProperty("hint").GetString()));
            Assert.Equal(JsonValueKind.Array, body.GetProperty("suggestions").ValueKind);
            // de äldre fälten finns kvar (tomma), så att en äldre klient inte kraschar
            Assert.Equal("", body.GetProperty("lemma").GetString());
            Assert.Equal(0, body.GetProperty("glosses").GetArrayLength());
            Assert.Equal(0, body.GetProperty("otherSenses").GetArrayLength());
            Assert.Equal("CC BY-SA 3.0", body.GetProperty("source").GetProperty("license").GetString());
        }
    }

    [Fact]
    public async Task A_misspelled_word_gets_the_nearest_known_words_and_the_base_form_as_suggestions()
    {
        var f = new ApiFactory();
        f.Init(db =>
        {
            SeedDictionary(db);
            db.KnownForms.AddRange(new[] { "casa", "casas", "cosa", "caso", "perro", "vivir", "cuál" }.Select(x => new KnownForm { Form = x }));
        });
        var u = await f.RegisterAsync();
        using var _ = f;

        var r = await Ok(u.Http, "csa");
        Assert.False(r.GetProperty("found").GetBoolean());
        var s = r.GetProperty("suggestions").EnumerateArray().Select(x => x.GetString()).ToList();
        Assert.Contains("casa", s);
        Assert.Contains("cosa", s);
        Assert.DoesNotContain("perro", s);
        Assert.True(s.Count <= 4);

        var diminutive = await Ok(u.Http, "casitas");   // en regel löser det: ingen återvändsgränd
        Assert.True(diminutive.GetProperty("found").GetBoolean());
        Assert.Equal("casa", diminutive.GetProperty("lemma").GetString());
        Assert.Equal("diminutive", diminutive.GetProperty("rule").GetString());
        Assert.Equal("diminutiv av casa", diminutive.GetProperty("relation").GetString());
    }

    [Fact]
    public async Task The_fallback_chain_resolves_accents_clitics_contractions_numbers_and_names_over_http()
    {
        var f = new ApiFactory();
        f.Init(db =>
        {
            SeedDictionary(db);
            db.WordGlosses.AddRange(
                new WordGloss { Form = "decir", Sense = 0, Lemma = "decir", PartOfSpeech = "verb", Glosses = ["to say"] },
                new WordGloss { Form = "dar", Sense = 0, Lemma = "dar", PartOfSpeech = "verb", Glosses = ["to give"] },
                new WordGloss { Form = "dijó", Sense = 0, Lemma = "decir", PartOfSpeech = "verb", Glosses = [] },
                new WordGloss { Form = "di", Sense = 0, Lemma = "decir", PartOfSpeech = "verb", Glosses = [] },
                new WordGloss { Form = "pero", Sense = 0, Lemma = "pero", PartOfSpeech = "noun", Gender = "m", Glosses = ["fault"] },
                new WordGloss { Form = "rápido", Sense = 0, Lemma = "rápido", PartOfSpeech = "adj", Glosses = ["fast"] },
                new WordGloss { Form = "de", Sense = 0, Lemma = "de", PartOfSpeech = "prep", Glosses = ["of; from"] },
                new WordGloss { Form = "a", Sense = 0, Lemma = "a", PartOfSpeech = "prep", Glosses = ["to; at"] },
                new WordGloss { Form = "el", Sense = 0, Lemma = "el", PartOfSpeech = "art", Gender = "m", Glosses = ["the"] });
        });
        var u = await f.RegisterAsync();
        using var _ = f;

        var dijo = await Ok(u.Http, "dijo");
        Assert.Equal(("decir", "accent"), (dijo.GetProperty("lemma").GetString(), dijo.GetProperty("rule").GetString()));
        Assert.Contains("dijó", dijo.GetProperty("note").GetString());

        var dimelo = await Ok(u.Http, "dímelo");
        Assert.Equal("clitic", dimelo.GetProperty("rule").GetString());
        Assert.Equal(["di", "me", "lo"], dimelo.GetProperty("parts").EnumerateArray().Select(p => p.GetProperty("form").GetString()).ToArray());
        Assert.Equal("decir", dimelo.GetProperty("inflectedFrom").GetString());

        var darselo = await Ok(u.Http, "dárselo");
        Assert.Equal(["dar", "se", "lo"], darselo.GetProperty("parts").EnumerateArray().Select(p => p.GetProperty("form").GetString()).ToArray());

        Assert.Equal("plural av pero", (await Ok(u.Http, "peros")).GetProperty("relation").GetString());
        Assert.Equal("rápido", (await Ok(u.Http, "rápidamente")).GetProperty("lemma").GetString());

        var del = await Ok(u.Http, "del");
        Assert.Equal("contraction", del.GetProperty("kind").GetString());
        Assert.Equal(["de", "el"], del.GetProperty("parts").EnumerateArray().Select(p => p.GetProperty("form").GetString()).ToArray());

        var number = await Ok(u.Http, "1984");
        Assert.Equal(("number", true), (number.GetProperty("kind").GetString(), number.GetProperty("found").GetBoolean()));
        Assert.Contains("tal", number.GetProperty("note").GetString());

        var name = await Ok(u.Http, "María");   // versal mitt i meningen
        Assert.Equal(("name", true, "María"), (name.GetProperty("kind").GetString(), name.GetProperty("found").GetBoolean(), name.GetProperty("lemma").GetString()));
        Assert.Equal(JsonValueKind.Null, name.GetProperty("hint").ValueKind);

        var start = await u.Http.GetFromJsonAsync<JsonElement>("/api/v1/lookup?word=Casa&start=true");   // först i meningen: ingen anmärkning om namn
        Assert.Equal(JsonValueKind.Null, start.GetProperty("note").ValueKind);
        var mid = await u.Http.GetFromJsonAsync<JsonElement>("/api/v1/lookup?word=Casa");
        Assert.Contains("namn", mid.GetProperty("note").GetString());

        // gamla fält oförändrade för ett vanligt ord
        var casa = await Ok(u.Http, "casa");
        Assert.True(casa.GetProperty("found").GetBoolean());
        Assert.Equal("entry", casa.GetProperty("kind").GetString());
        Assert.Equal(JsonValueKind.Null, casa.GetProperty("rule").ValueKind);
    }

    [Fact]
    public async Task A_word_over_64_characters_or_empty_or_missing_is_400_and_exactly_64_is_looked_up()
    {
        var (f, u) = await Start();
        using var _ = f;

        Assert.Equal(HttpStatusCode.OK, (await u.Http.GetAsync($"/api/v1/lookup?word={new string('a', 64)}")).StatusCode);
        foreach (var url in new[] { $"/api/v1/lookup?word={new string('a', 65)}", "/api/v1/lookup?word=", "/api/v1/lookup?word=%20%20", "/api/v1/lookup" })
        {
            var r = await u.Http.GetAsync(url);
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
            Assert.Equal("invalid_word", (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        }
    }

    [Fact]
    public async Task A_pointer_whose_lemma_has_no_entry_is_unknown_not_an_error()
    {
        var (f, u) = await Start();
        using var _ = f;
        var r = await u.Http.GetAsync("/api/v1/lookup?word=trasig");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.False((await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("found").GetBoolean());
    }

    [Fact]
    public async Task Only_a_real_dictionary_word_can_be_saved_to_my_words_not_a_number_name_or_unknown_word()
    {
        var (f, u) = await Start();
        using var _ = f;
        Assert.Equal(HttpStatusCode.NotFound, (await u.Http.PutAsync("/api/v1/me/words/1984", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await u.Http.PutAsync("/api/v1/me/words/xyzzy", null)).StatusCode);
    }

    [Fact]
    public async Task Lookup_requires_a_login()
    {
        var (f, _) = await Start();
        using var __ = f;
        var anon = f.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/v1/lookup?word=casa")).StatusCode);
    }

    [Fact]
    public async Task A_course_the_user_is_not_enrolled_in_is_404_course_not_found()
    {
        var (f, u) = await Start();
        using var _ = f;
        var r = await u.Http.GetAsync("/api/v1/lookup?word=casa&course=999");
        Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);
        Assert.NotEqual("unknown_word", (await r.Content.ReadFromJsonAsync<JsonElement>()).TryGetProperty("code", out var c) ? c.GetString() : null);
    }

    [Fact]
    public async Task Sixty_lookups_per_minute_and_user_then_429_with_retry_after_and_each_user_has_their_own_budget()
    {
        var f = new ApiFactory { LookupRateLimitPerMinute = 5 };
        var (_, u) = await Start(f);
        using var __ = f;
        var other = await f.RegisterAsync("annan@example.se");

        for (var i = 0; i < 5; i++) Assert.Equal(HttpStatusCode.OK, (await u.Http.GetAsync("/api/v1/lookup?word=casa")).StatusCode);
        var limited = await u.Http.GetAsync("/api/v1/lookup?word=casa");
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.True(limited.Headers.Contains("Retry-After"));
        Assert.Equal("rate_limited", (await limited.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());

        Assert.Equal(HttpStatusCode.OK, (await other.Http.GetAsync("/api/v1/lookup?word=casa")).StatusCode);   // den andra användarens budget är orörd
        Assert.Equal(HttpStatusCode.OK, (await other.Http.GetAsync("/api/v1/lookup?word=xyzzy")).StatusCode);   // okända ord räknas också (200 med förslag)
    }

    [Fact]
    public void The_default_limit_is_sixty_per_minute()
    {
        Assert.Equal(60, new Cloze.Api.SecurityOptions().LookupRateLimitPerMinute);
    }

    [Fact]
    public async Task The_about_page_lists_wiktionary_with_its_license()
    {
        using var f = new ApiFactory();
        var about = await f.CreateClient().GetFromJsonAsync<JsonElement>("/api/v1/about");
        var wik = about.GetProperty("sources").EnumerateArray().Single(s => s.GetProperty("name").GetString()!.StartsWith("Wiktionary"));
        Assert.Equal("CC BY-SA 3.0", wik.GetProperty("license").GetString());
        Assert.Contains("doozan/spanish_data", wik.GetProperty("name").GetString());
        Assert.Contains("creativecommons.org/licenses/by-sa/3.0", wik.GetProperty("licenseUrl").GetString());
        Assert.False(string.IsNullOrWhiteSpace(wik.GetProperty("description").GetString()));
    }
}

public class CoverageTests
{
    // Tio lemman med fallande frekvens, summa 2 000: lemma1 står för 50 % av texten, lemma1+lemma2 för 75 %.
    private static readonly long[] Counts = [1000, 500, 250, 125, 60, 30, 15, 10, 5, 5];

    private static void Seed(ClozeDb db, int lemmas = 10)
    {
        Api.Seed.Clozes(db, lemmas);
        foreach (var w in db.Words.Local)
        {
            w.FrequencyRank = w.Id;
            w.FrequencyCount = Counts[w.Id - 1];
        }
        for (var i = 1; i <= lemmas; i++) db.LemmaFrequencies.Add(new LemmaFrequency { Lemma = $"lemma{i}", Rank = i, Count = Counts[i - 1] });
    }

    private static void Learn(ApiFactory f, Guid user, params long[] clozeIds)
    {
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            foreach (var id in clozeIds)
                db.Cards.Add(new Card { UserId = user, ClozeId = id, State = CardState.Review, Stability = 90, Difficulty = 4, Due = now.AddDays(30), LastReview = now.AddDays(-5), Reps = 5 });
        });
    }

    private static async Task<JsonElement> Stats(HttpClient h, bool progress = true) =>
        await (await h.GetAsync(progress ? "/api/v1/stats?progress=true" : "/api/v1/stats")).Content.ReadFromJsonAsync<JsonElement>();

    private static async Task<JsonElement> Cov(HttpClient h) => (await Stats(h)).GetProperty("coverage");

    [Fact]
    public async Task No_learned_words_is_zero_percent_with_the_distance_to_every_goal()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var u = await f.RegisterAsync();

        var c = await Cov(u.Http);

        Assert.Equal(0.0, c.GetProperty("pct").GetDouble());
        Assert.Equal(0, c.GetProperty("learnedLemmas").GetInt32());
        Assert.Equal(10, c.GetProperty("ofTop").GetInt32());
        var goals = c.GetProperty("goals").EnumerateArray().Select(g => (g.GetProperty("targetPct").GetInt32(), g.GetProperty("words").GetInt32(), g.GetProperty("missing").GetInt32(), g.GetProperty("reached").GetBoolean())).ToArray();
        // 80 % av 2 000 = 1 600 (nås med 3 lemman: 1 750), 90 % = 1 800 (4: 1 875), 95 % = 1 900 (5: 1 935).
        Assert.Equal([(80, 3, 3, false), (90, 4, 4, false), (95, 5, 5, false)], goals);
    }

    [Fact]
    public async Task Learned_lemmas_add_their_share_of_running_text_and_reduce_the_distance()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var u = await f.RegisterAsync();
        Learn(f, u.Id, 1);

        var c = await Cov(u.Http);
        Assert.Equal(50.0, c.GetProperty("pct").GetDouble());
        Assert.Equal(1, c.GetProperty("learnedLemmas").GetInt32());
        Assert.Equal([2, 3, 4], c.GetProperty("goals").EnumerateArray().Select(g => g.GetProperty("missing").GetInt32()).ToArray());

        Learn(f, u.Id, 3);   // lemma3: 250 av 2 000 = 12,5 %
        c = await Cov(u.Http);
        Assert.Equal(62.5, c.GetProperty("pct").GetDouble());
        Assert.Equal(2, c.GetProperty("learnedLemmas").GetInt32());
        Assert.Equal([1, 2, 3], c.GetProperty("goals").EnumerateArray().Select(g => g.GetProperty("missing").GetInt32()).ToArray());   // topp 3 har två av tre
    }

    [Fact]
    public async Task All_words_learned_is_exactly_one_hundred_percent_and_every_goal_is_reached()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var u = await f.RegisterAsync();
        Learn(f, u.Id, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10);

        var c = await Cov(u.Http);
        Assert.Equal(100.0, c.GetProperty("pct").GetDouble());
        Assert.Equal(10, c.GetProperty("learnedLemmas").GetInt32());
        Assert.All(c.GetProperty("goals").EnumerateArray(), g => { Assert.True(g.GetProperty("reached").GetBoolean()); Assert.Equal(0, g.GetProperty("missing").GetInt32()); });
    }

    [Fact]
    public async Task The_same_lemma_on_several_cards_and_forms_counts_once()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Seed(db);
            // Ytterligare en lucka och en annan ordform för lemma1 (hablo/habló-fallet), alla med samma lemma och antal.
            db.Words.Add(new Word { Id = 50, Lemma = "lemma1", Form = "ord1b", FrequencyRank = 1, FrequencyCount = 1000 });
            db.Sentences.Add(new Sentence { Id = 2050, Text = "Yo quiero ord1b, por favor.", Translation = "x", TranslationId = 1, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
            db.Clozes.Add(new Cloze.Data.Cloze { Id = 50, SentenceId = 2050, WordId = 50, TokenIndex = 2, CharStart = 10, CharLength = 5, Answer = "ord1b", Distractors = ["a", "b", "c"], Collection = "top-1000", Rank = 1 });
        });
        var u = await f.RegisterAsync();
        Learn(f, u.Id, 1, 50);

        var c = await Cov(u.Http);
        Assert.Equal(50.0, c.GetProperty("pct").GetDouble());          // inte 100 %
        Assert.Equal(1, c.GetProperty("learnedLemmas").GetInt32());
    }

    [Fact]
    public async Task Only_cards_that_count_as_learned_in_Statistik_count_here_too()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var u = await f.RegisterAsync();
        var now = f.Clock.Now.UtcDateTime;
        f.Init(db =>
        {
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 1, State = CardState.Review, Stability = 59.9, Difficulty = 4, Due = now.AddDays(30), LastReview = now, Reps = 5 });     // för låg stabilitet
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 2, State = CardState.Relearning, Stability = 99, Difficulty = 4, Due = now.AddDays(1), LastReview = now, Reps = 5 });   // glömd: inte Review
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 3, State = CardState.Learning, Stability = 99, Difficulty = 4, Due = now.AddDays(1), LastReview = now, Reps = 1 });
            db.Cards.Add(new Card { UserId = u.Id, ClozeId = 4, State = CardState.Review, Stability = Mastery.LearnedStabilityDays, Difficulty = 4, Due = now.AddDays(30), LastReview = now, Reps = 5 });   // exakt på gränsen räknas
        });

        var s = await Stats(u.Http);
        Assert.Equal(1, s.GetProperty("learnedLemmas").GetInt32());     // Statistiks egen definition
        var c = s.GetProperty("coverage");
        Assert.Equal(6.3, c.GetProperty("pct").GetDouble());            // 125 av 2 000 = 6,25 -> 6,3
        Assert.Equal(1, c.GetProperty("learnedLemmas").GetInt32());
    }

    [Fact]
    public async Task Undoing_an_answer_that_made_a_card_forgotten_gives_the_coverage_back()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var u = await f.RegisterAsync();
        Learn(f, u.Id, 1);
        Assert.Equal(50.0, (await Cov(u.Http)).GetProperty("pct").GetDouble());

        // Fel svar på ett inlärt kort: det blir en lapse (Relearning) och lemmat är inte längre inlärt.
        f.Clock.Advance(TimeSpan.FromDays(40));
        (await u.Http.PostAsJsonAsync("/api/v1/reviews", new { clozeId = 1, mode = "type", answer = "fel", elapsedMs = 5000, clientId = "forgot-1" })).EnsureSuccessStatusCode();
        Assert.Equal(0.0, (await Cov(u.Http)).GetProperty("pct").GetDouble());

        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PostAsync("/api/v1/reviews/forgot-1/undo", null)).StatusCode);
        var c = await Cov(u.Http);
        Assert.Equal(50.0, c.GetProperty("pct").GetDouble());
        Assert.Equal(1, c.GetProperty("learnedLemmas").GetInt32());
    }

    [Fact]
    public async Task Another_users_learned_words_are_invisible()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        Learn(f, a.Id, 1, 2);

        Assert.Equal(75.0, (await Cov(a.Http)).GetProperty("pct").GetDouble());
        var cb = await Cov(b.Http);
        Assert.Equal(0.0, cb.GetProperty("pct").GetDouble());
        Assert.Equal(0, cb.GetProperty("learnedLemmas").GetInt32());
    }

    [Fact]
    public async Task The_denominator_is_limited_to_the_top_20000_and_lemmas_beyond_it_never_count()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Seed(db);
            // En lång svans: rang 20 001 med ett enormt antal skulle späda ut nämnaren om den inte begränsades.
            db.LemmaFrequencies.Add(new LemmaFrequency { Lemma = "svans", Rank = LemmaFrequency.MaxRank + 1, Count = 1_000_000 });
            // Ett lärt ord utanför topp 20 000: kan inte höja täckningen (det ingår inte i nämnaren).
            db.Words.Add(new Word { Id = 60, Lemma = "svans", Form = "svans", FrequencyRank = LemmaFrequency.MaxRank + 1, FrequencyCount = 1_000_000 });
            db.Sentences.Add(new Sentence { Id = 2060, Text = "Yo quiero svans, por favor.", Translation = "x", TranslationId = 2, AuthorEs = "a", AuthorEn = "b", QualityScore = 3 });
            db.Clozes.Add(new Cloze.Data.Cloze { Id = 60, SentenceId = 2060, WordId = 60, TokenIndex = 2, CharStart = 10, CharLength = 5, Answer = "svans", Distractors = ["a", "b", "c"], Collection = "top-1000", Rank = 1 });
        });
        var u = await f.RegisterAsync();
        Learn(f, u.Id, 1, 60);

        var c = await Cov(u.Http);
        Assert.Equal(50.0, c.GetProperty("pct").GetDouble());           // inte 99,8 %, inte över 100
        Assert.Equal(10, c.GetProperty("ofTop").GetInt32());
        Assert.Equal(1, c.GetProperty("learnedLemmas").GetInt32());
    }

    [Fact]
    public async Task Inconsistent_counts_never_give_more_than_one_hundred_percent()
    {
        using var f = new ApiFactory();
        f.Init(db =>
        {
            Seed(db);
            foreach (var w in db.Words.Local) w.FrequencyCount = 10_000_000;   // trasigt importläge: antalen på orden stämmer inte med nämnaren
        });
        var u = await f.RegisterAsync();
        Learn(f, u.Id, 1);
        Assert.Equal(100.0, (await Cov(u.Http)).GetProperty("pct").GetDouble());
    }

    [Fact]
    public async Task Without_frequency_data_coverage_is_null_and_so_it_is_without_progress_true()
    {
        using var f = new ApiFactory();
        f.Init(db => Api.Seed.Clozes(db, 3));          // ingen LemmaFrequencies: databasen är inte importerad med frekvenserna
        var u = await f.RegisterAsync();
        var s = await Stats(u.Http);
        Assert.Equal(JsonValueKind.Null, s.GetProperty("coverage").ValueKind);

        using var g = new ApiFactory();
        g.Init(db => Seed(db));
        var v = await g.RegisterAsync();
        Assert.Equal(JsonValueKind.Null, (await Stats(v.Http, progress: false)).GetProperty("coverage").ValueKind);   // Hem frågar utan progress och betalar inget
        Assert.Equal(JsonValueKind.Object, (await Stats(v.Http, progress: true)).GetProperty("coverage").ValueKind);
    }

    [Fact]
    public async Task The_curve_is_increasing_ends_at_all_lemmas_and_one_hundred_percent()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var u = await f.RegisterAsync();

        var curve = (await Cov(u.Http)).GetProperty("curve").EnumerateArray().Select(p => (p.GetProperty("words").GetInt32(), p.GetProperty("pct").GetDouble())).ToArray();

        Assert.Equal((10, 100.0), curve[^1]);
        Assert.Equal(curve.OrderBy(p => p.Item1).ToArray(), curve);
        Assert.Equal(curve.OrderBy(p => p.Item2).ToArray(), curve);
        Assert.Equal(curve.Select(p => p.Item1).Distinct().Count(), curve.Length);
    }

    [Fact]
    public async Task The_denominator_is_cached_but_follows_a_new_import_after_the_ttl()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed(db));
        var u = await f.RegisterAsync();
        Learn(f, u.Id, 1);
        Assert.Equal(50.0, (await Cov(u.Http)).GetProperty("pct").GetDouble());

        f.Init(db => db.LemmaFrequencies.Single(l => l.Lemma == "lemma2").Count = 2500);   // ny import: lemma2 är mycket vanligare
        Assert.Equal(50.0, (await Cov(u.Http)).GetProperty("pct").GetDouble());           // gammal nämnare i cachen
        f.Clock.Advance(CoverageService.Ttl + TimeSpan.FromSeconds(1));
        Assert.Equal(25.0, (await Cov(u.Http)).GetProperty("pct").GetDouble());          // 1 000 av 4 000
    }

    [Theory]
    [InlineData(80, 3)]
    [InlineData(90, 4)]
    [InlineData(95, 5)]
    [InlineData(100, 10)]
    [InlineData(1, 1)]
    public void WordsFor_uses_integer_arithmetic_at_the_boundaries(int pct, int expected)
    {
        var cumulative = Counts.Select((_, i) => Counts.Take(i + 1).Sum()).ToArray();
        Assert.Equal(expected, CoverageService.WordsFor(cumulative, 2000, pct));
    }

    [Fact]
    public void WordsFor_hits_a_goal_exactly_on_the_boundary_without_floating_point_error()
    {
        // 90 % av 1 000 = 900 exakt: det nionde lemmat (kumulativt 900) räcker, inte det tionde.
        var cumulative = Enumerable.Range(1, 10).Select(i => (long)i * 100).ToArray();
        Assert.Equal(9, CoverageService.WordsFor(cumulative, 1000, 90));
    }
}
