using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Cloze.Api.Services;
using Cloze.Core.Fsrs;
using Cloze.Data;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>Export till Anki (E2-10): formatet rad för rad, de fyra omfången, dolda/avstängda meningar, tenancy, tak, gräns och strömning.</summary>
public class AnkiExportTests
{
    // ---------- Formatet (ren logik) ----------

    private static AnkiFormat.Card C(string text, string answerAt, string? translation = null, string? note = null, string authorEs = "Ana", string authorEn = "Bob",
        string lemma = "querer", string pos = "VERB", string collection = "top-1000", int? mastery = 50, long id = 7, long sentence = 1007, int occurrence = 0)
    {
        var at = -1;
        for (var i = 0; i <= occurrence; i++) at = text.IndexOf(answerAt, at + 1, StringComparison.Ordinal);
        return new AnkiFormat.Card(id, sentence, text, at, answerAt.Length, answerAt, translation ?? "I want it.", authorEs, authorEn, "CC BY 2.0 FR", lemma, pos, collection, mastery, note);
    }

    private static string[] Columns(string row) => row.Split('\t');

    /// <summary>Det Anki gör med ett citerat CSV-fält: tar bort omslutande citattecken och avdubblar de inre.</summary>
    private static string Unquote(string f) => f.Length >= 2 && f[0] == '"' && f[^1] == '"' ? f[1..^1].Replace("\"\"", "\"") : f;

    [Fact]
    public void The_header_declares_separator_html_guid_notetype_deck_and_optionally_tags()
    {
        Assert.Equal("#separator:tab\n#html:true\n#guid column:1\n#notetype:Cloze\n#deck:Hueco\n", AnkiFormat.Header(false));
        Assert.Equal("#separator:tab\n#html:true\n#guid column:1\n#notetype:Cloze\n#deck:Hueco\n#tags column:4\n", AnkiFormat.Header(true));
    }

    [Fact]
    public void A_row_has_guid_text_with_cloze_and_back_extra_with_translation_lemma_and_attribution()
    {
        var row = AnkiFormat.Row(C("Yo quiero café.", "quiero"), withTags: false, withNote: false)!;
        var cols = Columns(row);
        Assert.Equal(3, cols.Length);
        Assert.Equal("hueco:7", cols[0]);
        Assert.Equal("Yo {{c1::quiero}} café.", cols[1]);
        var back = Unquote(cols[2]);
        Assert.StartsWith("<b>I want it.</b><br>querer (verb)<br><small>Tatoeba, ", back);
        Assert.Contains("es: Ana · en: Bob", back);
        Assert.Contains("https://creativecommons.org/licenses/by/2.0/fr/", back);
        Assert.Contains("https://tatoeba.org/sentences/show/1007", back);
    }

    [Fact]
    public void The_answer_keeps_its_capital_letter_from_the_sentence()
    {
        var cols = Columns(AnkiFormat.Row(C("Quiero un café.", "Quiero"), false, false)!);
        Assert.Equal("{{c1::Quiero}} un café.", cols[1]);
    }

    [Fact]
    public void Only_the_specific_word_position_becomes_a_cloze_not_every_occurrence()
    {
        var c1 = Columns(AnkiFormat.Row(C("Si tú vienes, yo voy; si no, no voy.", "no", occurrence: 1), false, false)!);
        // Första "no" i "si no, no voy": luckan är den andra förekomsten.
        Assert.Equal("Si tú vienes, yo voy; si no, {{c1::no}} voy.", c1[1]);
        var first = Columns(AnkiFormat.Row(C("Si tú vienes, yo voy; si no, no voy.", "no", occurrence: 0), false, false)!);
        Assert.Equal("Si tú vienes, yo voy; si {{c1::no}}, no voy.", first[1]);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(first[1], @"\{\{c1::"));
    }

    [Fact]
    public void Tabs_newlines_and_control_characters_never_break_the_row()
    {
        var row = AnkiFormat.Row(C("Yo\tquiero\r\ncafé\nahora\u0007.", "quiero", translation: "I\twant\nit", note: "rad ett\nrad två\ttabb"), false, withNote: true)!;
        Assert.DoesNotContain('\n', row);
        Assert.DoesNotContain('\r', row);
        Assert.DoesNotContain('\u0007', row);
        var cols = Columns(row);
        Assert.Equal(3, cols.Length);                                  // tabbarna i texten gav inga extra kolumner
        Assert.Equal("Yo {{c1::quiero}} café ahora.", cols[1]);
        Assert.Contains("<b>I want it</b>", cols[2]);
        Assert.Contains("rad ett<br>rad två tabb", cols[2]);           // anteckningar behåller radbrytningar som <br>
    }

    [Fact]
    public void Html_is_escaped_so_text_is_not_interpreted_as_markup()
    {
        var cols = Columns(AnkiFormat.Row(C("Dijo <b>sí</b> & se fue.", "sí", translation: "He said <i>yes</i> & left"), false, false)!);
        Assert.Equal("Dijo &lt;b&gt;{{c1::sí}}&lt;/b&gt; &amp; se fue.", cols[1]);
        Assert.Contains("<b>He said &lt;i&gt;yes&lt;/i&gt; &amp; left</b>", cols[2]);
    }

    [Fact]
    public void Double_quotes_are_csv_quoted_with_doubled_quotes_and_a_field_starting_with_a_quote_stays_one_field()
    {
        var row = AnkiFormat.Row(C("\"Hola\", dijo ella.", "dijo"), false, false)!;
        var cols = Columns(row);
        Assert.Equal(3, cols.Length);
        Assert.Equal("\"\"\"Hola\"\", {{c1::dijo}} ella.\"", cols[1]);      // hela fältet i citattecken, inre " dubblerade
        Assert.StartsWith("\"<b>I want it.</b>", cols[2]);                  // länken i attributionen har " i href
        Assert.EndsWith("</small>\"", cols[2]);
    }

    [Fact]
    public void Braces_in_the_original_text_never_create_false_clozes()
    {
        var cols = Columns(AnkiFormat.Row(C("Escribe {{c2::esto}} y {{nada}} aquí, quiero eso.", "quiero", translation: "Type {{c1::this}}"), false, false)!);
        Assert.DoesNotContain("{{c2", cols[1]);
        Assert.DoesNotContain("{{nada", cols[1]);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(cols[1], @"\{\{"));   // bara den riktiga luckan
        Assert.Contains("{{c1::quiero}}", cols[1]);
        Assert.DoesNotContain("{{", cols[2].Replace("&#123;&#123;", ""));              // Back Extra: inga råa klammrar heller
    }

    [Fact]
    public void Double_colons_inside_the_answer_do_not_turn_into_a_hint()
    {
        var cols = Columns(AnkiFormat.Row(C("Es a::b hoy.", "a::b"), false, false)!);
        Assert.Equal("Es {{c1::a&#58;&#58;b}} hoy.", cols[1]);
    }

    [Fact]
    public void Unicode_passes_untouched_and_is_normalized_to_nfc()
    {
        var text = "¿Dónde está el niño? ¡Qué sorpresa, señor! Cigüeña, ü.";
        var cols = Columns(AnkiFormat.Row(C(text, "niño"), false, false)!);
        Assert.Equal("¿Dónde está el {{c1::niño}}? ¡Qué sorpresa, señor! Cigüeña, ü.", cols[1]);

        var decomposed = "Esta cómóda silla.".Replace("cómóda", "cómóda");   // o + U+0301 (NFD)
        var row = Columns(AnkiFormat.Row(C(decomposed, "silla"), false, false)!);
        Assert.Equal("Esta cómóda {{c1::silla}}.", row[1]);
        Assert.True(row[1].IsNormalized(NormalizationForm.FormC));
    }

    [Fact]
    public void Attribution_is_present_even_when_authors_are_missing_and_html_in_names_is_escaped()
    {
        var anon = AnkiFormat.Attribution(C("Hola amigo.", "amigo", authorEs: "", authorEn: "  "));
        Assert.Contains("es: okänd · en: okänd", anon);
        Assert.Contains("CC BY 2.0 FR", anon);
        var evil = AnkiFormat.Attribution(C("Hola amigo.", "amigo", authorEs: "<script>x</script>", authorEn: "A & B"));
        Assert.DoesNotContain("<script>", evil);
        Assert.Contains("&lt;script&gt;", evil);
        Assert.Contains("A &amp; B", evil);
    }

    [Fact]
    public void Tags_are_space_free_hierarchical_and_skip_unknown_mastery()
    {
        Assert.Equal("hueco::top-1000 pos::verb mastery::50", AnkiFormat.Tags(C("x quiero", "quiero")));
        Assert.Equal("hueco::fast-track pos::adj-sust", AnkiFormat.Tags(C("x quiero", "quiero", collection: "Fast Track", pos: "ADJ SUST", mastery: null)));
        var cols = Columns(AnkiFormat.Row(C("Yo quiero", "quiero"), withTags: true, withNote: false)!);
        Assert.Equal(4, cols.Length);
        Assert.Equal("hueco::top-1000 pos::verb mastery::50", cols[3]);
    }

    [Fact]
    public void A_cloze_without_a_usable_span_falls_back_to_the_answer_or_is_skipped()
    {
        var broken = C("Yo quiero café.", "quiero") with { CharStart = 0, CharLength = 0 };
        Assert.Equal("Yo {{c1::quiero}} café.", Columns(AnkiFormat.Row(broken, false, false)!)[1]);
        Assert.Null(AnkiFormat.Row(broken with { Answer = "nunca" }, false, false));
    }

    // ---------- Endpoint ----------

    internal static void AddCloze(ClozeDb db, int n, string text, string answer, string collection = "top-1000", string translation = "tr", bool disabled = false, int rank = 0, string authorEs = "Ana", string authorEn = "Bob")
    {
        db.Sentences.Add(new Sentence { Id = 1000 + n, Text = text, Translation = translation, TranslationId = 5000 + n, AuthorEs = authorEs, AuthorEn = authorEn, QualityScore = 3, AudioUrl = null });
        db.Words.Add(new Word { Id = n, Lemma = $"lemma{n}", Form = answer.ToLowerInvariant(), FrequencyRank = n * 10, PartOfSpeech = "NOUN" });
        db.Clozes.Add(new Cloze.Data.Cloze
        {
            Id = n, SentenceId = 1000 + n, WordId = n, TokenIndex = 0, CharStart = text.IndexOf(answer, StringComparison.Ordinal), CharLength = answer.Length,
            Answer = answer, Distractors = ["a", "b", "c"], Collection = collection, Rank = rank == 0 ? n : rank, Disabled = disabled,
        });
    }

    private static void AddCard(ClozeDb db, Guid user, long cloze, CardState state, double stability, double difficulty = 5, int reps = 3, int lapses = 0) =>
        db.Cards.Add(new Cloze.Data.Card { UserId = user, ClozeId = cloze, State = state, Stability = stability, Difficulty = difficulty, Due = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc), LastReview = new DateTime(2026, 11, 28, 0, 0, 0, DateTimeKind.Utc), Reps = reps, Lapses = lapses, Version = 1 });

    private sealed record Export(HttpStatusCode Status, string? Body, HttpResponseMessage Response)
    {
        public string[] Lines => Body!.Split('\n', StringSplitOptions.RemoveEmptyEntries);
        public string[] Rows => Lines.Where(l => !l.StartsWith('#')).ToArray();
        public string[] Header => Lines.Where(l => l.StartsWith('#')).ToArray();
    }

    private static async Task<Export> Get(HttpClient http, string query)
    {
        var r = await http.GetAsync("/api/v1/me/export/anki?" + query);
        return new Export(r.StatusCode, await r.Content.ReadAsStringAsync(), r);
    }

    internal static async Task<(ApiFactory F, TestUser A, TestUser B)> Setup(Action<ClozeDb, TestUser, TestUser>? seed = null, ApiFactory? factory = null)
    {
        var f = factory ?? new ApiFactory();
        f.EnsureDatabase();
        var a = await f.RegisterAsync("a@example.se");
        var b = await f.RegisterAsync("b@example.se");
        f.Init(db =>
        {
            AddCloze(db, 1, "Yo quiero café.", "quiero");
            AddCloze(db, 2, "Ella habla mucho.", "habla");
            AddCloze(db, 3, "Nosotros vamos ahora.", "vamos", collection: "cefr-a1");
            AddCloze(db, 4, "Tú tienes razón.", "tienes", collection: "cefr-a1");
            AddCloze(db, 5, "Ellos duermen poco.", "duermen", collection: "cefr-a1");
            seed?.Invoke(db, a, b);
        });
        return (f, a, b);
    }

    [Fact]
    public async Task The_response_is_a_streamed_utf8_text_download_with_header_and_one_row_per_card()
    {
        var (f, a, _) = await Setup((db, a, _) => { AddCard(db, a.Id, 1, CardState.Review, 90); AddCard(db, a.Id, 2, CardState.Review, 10); });
        using var _f = f;
        var r = await Get(a.Http, "scope=seen&tags=true");
        Assert.Equal(HttpStatusCode.OK, r.Status);
        Assert.Equal("text/plain; charset=utf-8", r.Response.Content.Headers.ContentType!.ToString());
        Assert.Equal(["#separator:tab", "#html:true", "#guid column:1", "#notetype:Cloze", "#deck:Hueco", "#tags column:4"], r.Header);
        Assert.Equal(2, r.Rows.Length);
        Assert.StartsWith("hueco:1\tYo {{c1::quiero}} café.\t", r.Rows[0]);
        Assert.EndsWith("\thueco::top-1000 pos::noun mastery::100", r.Rows[0]);
        Assert.EndsWith("\thueco::top-1000 pos::noun mastery::50", r.Rows[1]);   // stabilitet 10 dagar
        Assert.False(Encoding.UTF8.GetBytes(r.Body!).Take(3).SequenceEqual(new byte[] { 0xEF, 0xBB, 0xBF }));   // ingen BOM
        Assert.DoesNotContain('\r', r.Body!);
    }

    [Fact]
    public async Task The_content_disposition_header_is_exactly_attachment_with_a_quoted_dated_filename()
    {
        var (f, a, _) = await Setup((db, a, _) => AddCard(db, a.Id, 1, CardState.Review, 90));
        using var _f = f;
        var r = await Get(a.Http, "scope=seen");
        Assert.Equal("attachment; filename=\"hueco-anki-2026-11-29.txt\"", r.Response.Headers.Concat(r.Response.Content.Headers).Single(h => h.Key == "Content-Disposition").Value.Single());
    }

    [Fact]
    public async Task Tags_are_left_out_unless_asked_for()
    {
        var (f, a, _) = await Setup((db, a, _) => AddCard(db, a.Id, 1, CardState.Review, 90));
        using var _f = f;
        var r = await Get(a.Http, "scope=seen");
        Assert.DoesNotContain("#tags column", r.Body!);
        Assert.Equal(3, r.Rows.Single().Split('\t').Length);
    }

    [Fact]
    public async Task Scope_learned_means_review_state_with_stability_at_least_60_like_the_statistics()
    {
        var (f, a, _) = await Setup((db, a, _) =>
        {
            AddCard(db, a.Id, 1, CardState.Review, 60);        // inlärd (exakt gränsen)
            AddCard(db, a.Id, 2, CardState.Review, 59.9);      // inte än
            AddCard(db, a.Id, 3, CardState.Learning, 200);     // fel tillstånd
            AddCard(db, a.Id, 4, CardState.Review, 400);       // inlärd
        });
        using var _f = f;
        var r = await Get(a.Http, "scope=learned");
        Assert.Equal(["hueco:1", "hueco:4"], r.Rows.Select(x => x.Split('\t')[0]));
    }

    [Fact]
    public async Task Scope_seen_gives_every_card_the_user_has_practised_and_nothing_else()
    {
        var (f, a, _) = await Setup((db, a, _) => { AddCard(db, a.Id, 2, CardState.Learning, 1, reps: 1); AddCard(db, a.Id, 5, CardState.Review, 70); });
        using var _f = f;
        Assert.Equal(["hueco:2", "hueco:5"], (await Get(a.Http, "scope=seen")).Rows.Select(x => x.Split('\t')[0]));
    }

    [Fact]
    public async Task Scope_hard_takes_cards_seen_at_least_twice_hardest_first()
    {
        var (f, a, _) = await Setup((db, a, _) =>
        {
            AddCard(db, a.Id, 1, CardState.Review, 5, difficulty: 3, reps: 4);
            AddCard(db, a.Id, 2, CardState.Review, 5, difficulty: 9, reps: 2);
            AddCard(db, a.Id, 3, CardState.Learning, 1, difficulty: 10, reps: 1);   // bara en gång: inte "svår" än
            AddCard(db, a.Id, 4, CardState.Review, 5, difficulty: 6, reps: 3);
        });
        using var _f = f;
        Assert.Equal(["hueco:2", "hueco:4", "hueco:1"], (await Get(a.Http, "scope=hard")).Rows.Select(x => x.Split('\t')[0]));
    }

    [Fact]
    public async Task Scope_collection_gives_all_sentences_of_the_collection_even_unpractised_and_no_personal_notes()
    {
        var (f, a, _) = await Setup((db, a, _) => AddCard(db, a.Id, 3, CardState.Review, 90));
        using var _f = f;
        (await a.Http.PutAsJsonAsync("/api/v1/cards/3/note", new { text = "min privata anteckning" })).EnsureSuccessStatusCode();
        var r = await Get(a.Http, "scope=collection&collection=cefr-a1&tags=true");
        Assert.Equal(["hueco:3", "hueco:4", "hueco:5"], r.Rows.Select(x => x.Split('\t')[0]));
        Assert.DoesNotContain("privata", r.Body!);
        Assert.EndsWith("mastery::100", r.Rows[0]);                    // egna kort får nivåtagg
        Assert.DoesNotContain("mastery", r.Rows[1]);                   // ej övat: ingen nivå
    }

    [Fact]
    public async Task Personal_notes_follow_along_in_the_users_own_scopes()
    {
        var (f, a, _) = await Setup((db, a, _) => AddCard(db, a.Id, 1, CardState.Review, 90));
        using var _f = f;
        (await a.Http.PutAsJsonAsync("/api/v1/cards/1/note", new { text = "tänk på <querer> & \"quedar\"" })).EnsureSuccessStatusCode();
        var row = (await Get(a.Http, "scope=seen")).Rows.Single();
        Assert.Contains("tänk på &lt;querer&gt; &amp; \"\"quedar\"\"", row);
    }

    [Fact]
    public async Task Hidden_and_disabled_sentences_are_never_exported_in_any_scope()
    {
        var (f, a, _) = await Setup((db, a, _) =>
        {
            foreach (var id in new[] { 1, 2, 3 }) AddCard(db, a.Id, id, CardState.Review, 90, difficulty: 5 + id, reps: 3);
        });
        using var _f = f;
        (await a.Http.PostAsync("/api/v1/cards/1/hide", null)).EnsureSuccessStatusCode();
        f.Init(db => db.Clozes.First(z => z.Id == 2).Disabled = true);
        foreach (var scope in new[] { "learned", "seen", "hard" })
            Assert.Equal(["hueco:3"], (await Get(a.Http, "scope=" + scope)).Rows.Select(x => x.Split('\t')[0]));

        f.Init(db => db.Clozes.First(z => z.Id == 4).Disabled = true);
        (await a.Http.PostAsync("/api/v1/cards/5/hide", null)).EnsureSuccessStatusCode();
        Assert.Equal(["hueco:3"], (await Get(a.Http, "scope=collection&collection=cefr-a1")).Rows.Select(x => x.Split('\t')[0]));
    }

    [Fact]
    public async Task Another_users_cards_and_notes_never_show_up()
    {
        var (f, a, b) = await Setup((db, a, b) =>
        {
            AddCard(db, a.Id, 1, CardState.Review, 90);
            AddCard(db, b.Id, 2, CardState.Review, 90);
        });
        using var _f = f;
        (await b.Http.PutAsJsonAsync("/api/v1/cards/2/note", new { text = "Bs hemliga anteckning" })).EnsureSuccessStatusCode();
        (await a.Http.PutAsJsonAsync("/api/v1/cards/1/note", new { text = "As anteckning" })).EnsureSuccessStatusCode();
        (await b.Http.PostAsync("/api/v1/cards/1/hide", null)).EnsureSuccessStatusCode();   // B döljer 1: påverkar inte A

        var ra = await Get(a.Http, "scope=seen&tags=true");
        Assert.Equal(["hueco:1"], ra.Rows.Select(x => x.Split('\t')[0]));
        Assert.DoesNotContain("hemliga", ra.Body!);
        Assert.Contains("As anteckning", ra.Body!);
        Assert.Equal(["hueco:2"], (await Get(b.Http, "scope=learned")).Rows.Select(x => x.Split('\t')[0]));
        Assert.DoesNotContain("As anteckning", (await Get(b.Http, "scope=seen")).Body!);
        // En samling visar bara A:s egen nivå, aldrig B:s kort.
        var coll = await Get(a.Http, "scope=collection&collection=top-1000&tags=true");
        Assert.Contains(coll.Rows, x => x.StartsWith("hueco:1\t") && x.EndsWith("mastery::100"));
        Assert.Contains(coll.Rows, x => x.StartsWith("hueco:2\t") && !x.Contains("mastery"));
    }

    [Fact]
    public async Task Every_row_carries_source_license_and_both_authors()
    {
        var (f, a, _) = await Setup((db, a, _) =>
        {
            AddCloze(db, 6, "Una frase más.", "frase", authorEs: "María José", authorEn: "O'Brien");
            AddCard(db, a.Id, 6, CardState.Review, 90);
            AddCard(db, a.Id, 1, CardState.Review, 90);
        });
        using var _f = f;
        var r = await Get(a.Http, "scope=seen");
        Assert.Equal(2, r.Rows.Length);
        foreach (var row in r.Rows)
        {
            Assert.Contains("Tatoeba, <a href=\"\"https://creativecommons.org/licenses/by/2.0/fr/\"\">CC BY 2.0 FR</a>, es: ", row);
            Assert.Contains(" · en: ", row);
        }
        Assert.Contains("es: María José · en: O'Brien", r.Rows[1]);
    }

    [Fact]
    public async Task Bad_parameters_empty_scope_and_unknown_collection_give_clear_errors()
    {
        var (f, a, _) = await Setup();
        using var _f = f;
        var bad = await a.Http.GetAsync("/api/v1/me/export/anki?scope=allt");
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.Http.GetAsync("/api/v1/me/export/anki")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.Http.GetAsync("/api/v1/me/export/anki?scope=collection")).StatusCode);

        var empty = await a.Http.GetAsync("/api/v1/me/export/anki?scope=learned");
        Assert.Equal(HttpStatusCode.NotFound, empty.StatusCode);
        var body = await empty.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("nothing_to_export", body.GetProperty("code").GetString());
        Assert.Equal("Inga kort att exportera.", body.GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/v1/me/export/anki?scope=collection&collection=finns-inte")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.Http.GetAsync("/api/v1/me/export/anki?scope=seen&course=99")).StatusCode);
    }

    [Fact]
    public async Task Exceeding_the_row_cap_gives_a_clear_422_before_any_file_is_written()
    {
        var f = new ApiFactory(); f.ExtraSettings["Security:AnkiExportMaxRows"] = "4";
        var (_, a, _) = await Setup(factory: f);
        using var _f = f;
        // cefr-a1 har 3 rader: ryms. top-1000 har 2, så allt som lärts ryms också; lägg till fler så att "seen" blir 5.
        f.Init(db => { AddCloze(db, 6, "Seis veces.", "veces"); AddCloze(db, 7, "Siete días.", "días"); });
        f.Init(db => { foreach (var id in new[] { 1, 2, 3, 4, 5 }) AddCard(db, a.Id, id, CardState.Review, 90); });

        Assert.Equal(HttpStatusCode.OK, (await Get(a.Http, "scope=collection&collection=cefr-a1")).Status);
        var over = await a.Http.GetAsync("/api/v1/me/export/anki?scope=seen");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, over.StatusCode);
        Assert.Equal("application/json", over.Content.Headers.ContentType!.MediaType);
        var body = await over.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("export_too_large", body.GetProperty("code").GetString());
        Assert.Contains("högst 4", body.GetProperty("error").GetString());
        Assert.False(over.Content.Headers.ContentDisposition is not null);
    }

    [Fact]
    public async Task The_cap_is_exact_exactly_max_rows_pass_one_more_fails()
    {
        var f = new ApiFactory(); f.ExtraSettings["Security:AnkiExportMaxRows"] = "3";
        var (_, a, _) = await Setup(factory: f);
        using var _f = f;
        Assert.Equal(3, (await Get(a.Http, "scope=collection&collection=cefr-a1")).Rows.Length);
        f.Init(db => AddCloze(db, 6, "Seis veces.", "veces", collection: "cefr-a1"));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await Get(a.Http, "scope=collection&collection=cefr-a1")).Status);
    }

    [Fact]
    public async Task The_export_limit_applies_one_per_minute_and_user_with_retry_after()
    {
        var f = new ApiFactory { ExportRateLimitPerMinute = 1 };
        var (_, a, b) = await Setup((db, a, b) => { AddCard(db, a.Id, 1, CardState.Review, 90); AddCard(db, b.Id, 1, CardState.Review, 90); }, f);
        using var _f = f;
        Assert.Equal(HttpStatusCode.OK, (await Get(a.Http, "scope=seen")).Status);
        var second = await Get(a.Http, "scope=seen");
        Assert.Equal(HttpStatusCode.TooManyRequests, second.Status);
        Assert.True(second.Response.Headers.Contains("Retry-After"));
        Assert.Contains("För många anrop", second.Body!);
        Assert.Equal(HttpStatusCode.OK, (await Get(b.Http, "scope=seen")).Status);     // egen kvot
        // Gränsen delas med JSON-exporten: det är samma "export".
        Assert.Equal(HttpStatusCode.TooManyRequests, (await a.Http.GetAsync("/api/v1/me/export")).StatusCode);
    }

    [Fact]
    public async Task An_unverified_user_may_export_when_verification_is_required_like_the_other_me_routes()
    {
        using var f = new ApiFactory { RequireVerifiedEmail = true };
        f.Init(db => AddCloze(db, 1, "Yo quiero café.", "quiero"));
        var u = await f.RegisterAsync("overifierad@example.se");
        Assert.Equal(HttpStatusCode.Forbidden, (await u.Http.GetAsync("/api/v1/session")).StatusCode);   // övningen är spärrad...
        f.Init(db => AddCard(db, u.Id, 1, CardState.Review, 90));
        var r = await Get(u.Http, "scope=seen");
        Assert.Equal(HttpStatusCode.OK, r.Status);                                                        // ...men exporten av egna data är det inte
        Assert.Single(r.Rows);
    }

    [Fact]
    public async Task The_export_requires_a_login()
    {
        using var f = new ApiFactory();
        f.EnsureDatabase();
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/v1/me/export/anki?scope=seen")).StatusCode);
    }

    [Fact]
    public async Task A_hostile_sentence_cannot_break_the_file_structure()
    {
        var (f, a, _) = await Setup((db, a, _) =>
        {
            AddCloze(db, 6, "\"Mira\"\t{{c1::esto}}\r\n#no soy un huvud\n}} y {{ <img src=x onerror=1> & más: quiero.", "quiero", translation: "\"quoted\"\ttab\nnewline {{c3::x}}", authorEs: "A\tB\n#C");
            AddCard(db, a.Id, 6, CardState.Review, 90);
        });
        using var _f = f;
        var r = await Get(a.Http, "scope=seen&tags=true");
        Assert.Single(r.Rows);                                   // en rad, trots radbrytningar i meningen
        Assert.Equal(6, r.Header.Length);                        // separator, html, guid, notetype, deck, tags: inget läckte in i huvudet
        var cols = r.Rows[0].Split('\t');
        Assert.Equal(4, cols.Length);
        Assert.StartsWith("hueco:6", cols[0]);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(cols[1], @"\{\{"));
        Assert.DoesNotContain("<img", cols[1]);
    }
}
