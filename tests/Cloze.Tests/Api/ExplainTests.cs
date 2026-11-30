using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Cloze.Api.Explain;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Api;

public class ExplainTests
{
    private static JsonElement J(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return r.Content.ReadFromJsonAsync<JsonElement>().GetAwaiter().GetResult(); }
    private static Task<HttpResponseMessage> Ask(HttpClient http, long id, string? language = null) =>
        http.PostAsJsonAsync("/api/v1/explain", new { clozeId = id, language });

    [Fact]
    public async Task Disabled_by_default_status_says_so_and_asking_gives_501_with_a_code()
    {
        using var f = new ApiFactory();
        f.Init(db => Seed.Clozes(db, 3));
        var http = (await f.RegisterVerifiedAsync()).Http;

        Assert.False(J(await http.GetAsync("/api/v1/explain/status")).GetProperty("enabled").GetBoolean());
        var r = await Ask(http, 1);
        Assert.Equal(HttpStatusCode.NotImplemented, r.StatusCode);
        Assert.Equal("feature_disabled", (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Empty(f.Explainer.Calls);
    }

    [Fact]
    public async Task A_new_explanation_is_generated_once_marked_as_ai_and_cached_for_everyone()
    {
        using var f = new ApiFactory { ExplainerEnabled = true };
        f.Init(db => Seed.Clozes(db, 3));
        var a = await f.RegisterVerifiedAsync("a@example.se", name: "Alva Andersson");
        var b = await f.RegisterVerifiedAsync("b@example.se");

        var first = J(await Ask(a.Http, 1));
        Assert.False(first.GetProperty("cached").GetBoolean());
        Assert.True(first.GetProperty("aiGenerated").GetBoolean());
        Assert.Equal("sv", first.GetProperty("language").GetString());
        Assert.Contains("Förklaring (sv) av ord1", first.GetProperty("text").GetString());

        var again = J(await Ask(a.Http, 1));
        var other = J(await Ask(b.Http, 1));                      // en annan användare får samma förklaring utan nytt anrop
        Assert.True(again.GetProperty("cached").GetBoolean());
        Assert.True(other.GetProperty("cached").GetBoolean());
        Assert.Equal(first.GetProperty("text").GetString(), other.GetProperty("text").GetString());

        Assert.Single(f.Explainer.Calls);                            // bara ett LLM-anrop totalt
        Assert.Equal(1, f.Query(db => db.Explanations.Count()));
        Assert.Equal(1, f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count()));   // och bara det anropet kostade
    }

    [Fact]
    public async Task Only_the_sentence_is_sent_to_the_model_never_anything_about_the_user()
    {
        using var f = new ApiFactory { ExplainerEnabled = true };
        f.Init(db => Seed.Clozes(db, 2));
        var u = await f.RegisterVerifiedAsync("hemlig.person@example.se", name: "Hemlig Person");
        await Ask(u.Http, 1);

        var call = Assert.Single(f.Explainer.Calls);
        Assert.Equal("Yo quiero ____, por favor.", call.SentenceWithGap);
        Assert.Equal("ord1", call.Answer);
        Assert.Equal("I want word 1, please.", call.Translation);
        Assert.Equal("lemma1", call.Lemma);
        var everything = call.ToString() + string.Join(' ', typeof(ExplainInput).GetProperties().Select(p => p.GetValue(call)?.ToString()));
        Assert.DoesNotContain("hemlig", everything, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("example.se", everything);
        Assert.DoesNotContain(u.Id.ToString(), everything);
    }

    [Fact]
    public async Task Each_language_is_cached_separately_and_unknown_languages_are_rejected()
    {
        using var f = new ApiFactory { ExplainerEnabled = true };
        f.Init(db => Seed.Clozes(db, 2));
        var http = (await f.RegisterVerifiedAsync()).Http;

        Assert.Contains("(sv)", J(await Ask(http, 1, "sv")).GetProperty("text").GetString());
        Assert.Contains("(en)", J(await Ask(http, 1, "EN")).GetProperty("text").GetString());   // skiftlägesokänsligt
        Assert.Equal(2, f.Explainer.Calls.Count);
        Assert.True(J(await Ask(http, 1, "en")).GetProperty("cached").GetBoolean());
        Assert.Equal(HttpStatusCode.BadRequest, (await Ask(http, 1, "de")).StatusCode);
    }

    [Fact]
    public async Task Unknown_or_not_enrolled_sentences_give_404()
    {
        using var f = new ApiFactory { ExplainerEnabled = true };
        f.Init(db =>
        {
            Seed.Clozes(db, 1);
            db.Courses.Add(new Course { Id = 2, Name = "Franska", TargetLanguage = "fr", SupportLanguage = "en" });
            db.Sentences.Add(new Sentence { Id = 9100, CourseId = 2, Text = "Je veux du pain.", Translation = "I want bread.", AuthorEs = "x", AuthorEn = "y" });
            db.Words.Add(new Word { Id = 9100, CourseId = 2, Lemma = "pain", Form = "pain", FrequencyRank = 5, PartOfSpeech = "NOUN" });
            db.Clozes.Add(new Cloze.Data.Cloze { Id = 9100, SentenceId = 9100, WordId = 9100, CharStart = 11, CharLength = 4, Answer = "pain", Collection = "t", Rank = 1, Distractors = ["a", "b", "c"] });
        });
        var http = (await f.RegisterVerifiedAsync()).Http;
        f.Init(db => db.UserCourses.RemoveRange(db.UserCourses.Where(c => c.CourseId == 2)));   // nya konton skrivs in i alla kurser: ta bort franskan

        Assert.Equal(HttpStatusCode.NotFound, (await Ask(http, 424242)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Ask(http, 9100)).StatusCode);   // franska: inte inskriven
        Assert.Empty(f.Explainer.Calls);
    }

    [Fact]
    public async Task The_daily_limit_counts_new_generations_only_resets_at_local_midnight_and_leaves_cached_ones_readable()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainDailyLimit = 2 };
        f.Init(db => Seed.Clozes(db, 6));
        var http = (await f.RegisterVerifiedAsync()).Http;

        Assert.Equal(2, J(await http.GetAsync("/api/v1/explain/status")).GetProperty("remainingToday").GetInt32());
        Assert.Equal(1, J(await Ask(http, 1)).GetProperty("remainingToday").GetInt32());
        Assert.Equal(0, J(await Ask(http, 2)).GetProperty("remainingToday").GetInt32());

        var blocked = await Ask(http, 3);
        Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
        Assert.Equal("limit_reached", (await blocked.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Equal(2, f.Explainer.Calls.Count);

        Assert.Equal(HttpStatusCode.OK, (await Ask(http, 1)).StatusCode);             // redan hämtad: gratis trots gränsen
        Assert.Equal(2, f.Explainer.Calls.Count);

        // 21:00 lokal tid söndag -> efter midnatt (23:30 UTC) är det ett nytt dygn.
        f.Clock.Now = new DateTimeOffset(2026, 11, 29, 23, 30, 0, TimeSpan.Zero);
        Assert.Equal(HttpStatusCode.OK, (await Ask(http, 3)).StatusCode);
        Assert.Equal(3, f.Explainer.Calls.Count);
    }

    [Fact]
    public async Task The_limit_is_per_user()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainDailyLimit = 1 };
        f.Init(db => Seed.Clozes(db, 4));
        var a = await f.RegisterVerifiedAsync("a@example.se");
        var b = await f.RegisterVerifiedAsync("b@example.se");

        Assert.Equal(HttpStatusCode.OK, (await Ask(a.Http, 1)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Ask(a.Http, 2)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Ask(b.Http, 2)).StatusCode);                // B har sin egen kvot
        Assert.Equal(1, J(await a.Http.GetAsync("/api/v1/explain/status")).GetProperty("dailyLimit").GetInt32());
    }

    [Fact]
    public async Task A_failing_model_gives_502_does_not_count_against_the_limit_and_caches_nothing()
    {
        using var f = new ApiFactory { ExplainerEnabled = true, ExplainDailyLimit = 3 };
        f.Init(db => Seed.Clozes(db, 2));
        var http = (await f.RegisterVerifiedAsync()).Http;
        f.Explainer.Throw = new HttpRequestException("Anthropic API svarade 529.");

        var r = await Ask(http, 1);
        Assert.Equal(HttpStatusCode.BadGateway, r.StatusCode);
        var body = await r.Content.ReadAsStringAsync();
        Assert.Contains("explain_failed", body);
        Assert.DoesNotContain("Anthropic", body);                                // interna detaljer visas inte
        Assert.Equal(0, f.Query(db => db.Explanations.Count()));
        Assert.Equal(3, J(await http.GetAsync("/api/v1/explain/status")).GetProperty("remainingToday").GetInt32());

        f.Explainer.Throw = null;
        Assert.Equal(HttpStatusCode.OK, (await Ask(http, 1)).StatusCode);       // går att försöka igen
    }

    [Fact]
    public async Task Usage_is_recorded_per_user_with_tokens_and_removed_with_the_account()
    {
        using var f = new ApiFactory { ExplainerEnabled = true };
        f.Init(db => Seed.Clozes(db, 3));
        var a = await f.RegisterVerifiedAsync("a@example.se");
        await Ask(a.Http, 1);
        await Ask(a.Http, 2);

        var rows = f.Query(db => db.LlmUsages.IgnoreQueryFilters().Where(u => u.UserId == a.Id).ToList());
        Assert.Equal(2, rows.Count);
        Assert.All(rows, u => { Assert.Equal("explain", u.Kind); Assert.Equal(120, u.InputTokens); Assert.Equal(80, u.OutputTokens); });

        var del = await a.Http.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/api/v1/me") { Content = JsonContent.Create(new { password = ApiFactory.DefaultPassword }) });
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(0, f.Query(db => db.LlmUsages.IgnoreQueryFilters().Count(u => u.UserId == a.Id)));
        Assert.Equal(2, f.Query(db => db.Explanations.Count()));                  // delad förklaring finns kvar: den innehåller inget om användaren
    }

    [Fact]
    public async Task Explain_requires_login()
    {
        using var f = new ApiFactory { ExplainerEnabled = true };
        f.EnsureDatabase();
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/api/v1/explain", new { clozeId = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/v1/explain/status")).StatusCode);
    }
}

public class ClaudeExplainerTests
{
    private sealed class Scripted(Func<HttpRequestMessage, string, (HttpStatusCode, string)> handle) : HttpMessageHandler
    {
        public List<(string Url, string Body, Dictionary<string, string> Headers)> Calls { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var body = await request.Content!.ReadAsStringAsync(ct);
            Calls.Add((request.RequestUri!.ToString(), body, request.Headers.ToDictionary(h => h.Key, h => string.Join(",", h.Value))));
            var (code, content) = handle(request, body);
            return new HttpResponseMessage(code) { Content = new StringContent(content, Encoding.UTF8, "application/json") };
        }
    }

    private static ClaudeExplainer Make(Scripted h, string key = "sk-test") =>
        new(new HttpClient(h), Microsoft.Extensions.Options.Options.Create(new ExplainOptions { ApiKey = key, Model = "claude-haiku-5-5", MaxTokens = 300 }));

    private static readonly ExplainInput Input = new("Quiero ____ un café.", "tomar", "I want to have a coffee.", "tomar", "VERB", "sv");

    [Fact]
    public async Task Sends_the_right_request_and_parses_text_and_usage()
    {
        var h = new Scripted((_, _) => (HttpStatusCode.OK, """
            {"model":"claude-haiku-5-5","content":[{"type":"text","text":"Meningen betyder … "},{"type":"text","text":"Klart."}],"usage":{"input_tokens":210,"output_tokens":95}}
            """));
        var result = await Make(h).ExplainAsync(Input, CancellationToken.None);

        Assert.Equal("Meningen betyder … Klart.", result.Text);
        Assert.Equal((210, 95), (result.InputTokens, result.OutputTokens));

        var call = Assert.Single(h.Calls);
        Assert.Equal("https://api.anthropic.com/v1/messages", call.Url);
        Assert.Equal("sk-test", call.Headers["x-api-key"]);
        Assert.Equal("2023-06-01", call.Headers["anthropic-version"]);
        using var body = JsonDocument.Parse(call.Body);
        Assert.Equal("claude-haiku-5-5", body.RootElement.GetProperty("model").GetString());
        Assert.Equal(300, body.RootElement.GetProperty("max_tokens").GetInt32());
        Assert.Contains("svenska", body.RootElement.GetProperty("system").GetString());
        var user = body.RootElement.GetProperty("messages")[0].GetProperty("content").GetString()!;
        Assert.Contains("Quiero ____ un café.", user);
        Assert.Contains("tomar", user);
        Assert.Contains("I want to have a coffee.", user);
    }

    [Fact]
    public async Task English_requests_use_the_english_instructions()
    {
        var h = new Scripted((_, _) => (HttpStatusCode.OK, """{"content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":1,"output_tokens":1}}"""));
        await Make(h).ExplainAsync(Input with { Language = "en" }, CancellationToken.None);
        using var body = JsonDocument.Parse(h.Calls[0].Body);
        Assert.StartsWith("You are a Spanish teacher", body.RootElement.GetProperty("system").GetString());
    }

    [Theory]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.Unauthorized)]
    public async Task Error_statuses_throw_without_leaking_the_response_body(HttpStatusCode code)
    {
        var h = new Scripted((_, _) => (code, """{"error":{"message":"hemlig intern text med sk-test-nyckel"}}"""));
        var ex = await Assert.ThrowsAsync<HttpRequestException>(() => Make(h).ExplainAsync(Input, CancellationToken.None));
        Assert.DoesNotContain("hemlig", ex.Message);
        Assert.DoesNotContain("sk-test", ex.Message);
    }

    [Fact]
    public async Task An_empty_answer_from_the_model_is_an_error()
    {
        var h = new Scripted((_, _) => (HttpStatusCode.OK, """{"content":[],"usage":{"input_tokens":1,"output_tokens":0}}"""));
        await Assert.ThrowsAsync<InvalidOperationException>(() => Make(h).ExplainAsync(Input, CancellationToken.None));
    }

    [Fact]
    public void It_is_disabled_without_an_api_key() => Assert.False(Make(new Scripted((_, _) => (HttpStatusCode.OK, "{}")), key: "").Enabled);

    [Fact]
    public void The_prompt_forbids_invented_rules_and_asks_for_short_output()
    {
        Assert.Contains("Hitta inte på regler", ClaudeExplainer.SystemSv);
        Assert.Contains("högst 110 ord", ClaudeExplainer.SystemSv);
        Assert.Contains("Do not invent rules", ClaudeExplainer.SystemEn);
    }
}

public class ExplainBaseUrlTests
{
    [Fact]
    public async Task The_base_url_is_configurable_and_the_default_is_anthropic()
    {
        var calls = new List<string>();
        var handler = new DelegatingStub(req => { calls.Add(req.RequestUri!.ToString()); return """{"content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":1,"output_tokens":1}}"""; });
        var input = new ExplainInput("Quiero ____.", "café", "I want coffee.", "café", "NOUN", "sv");

        var local = new ClaudeExplainer(new HttpClient(handler), Microsoft.Extensions.Options.Options.Create(new ExplainOptions { ApiKey = "k", BaseUrl = "http://127.0.0.1:9999/" }));
        await local.ExplainAsync(input, CancellationToken.None);
        var def = new ClaudeExplainer(new HttpClient(handler), Microsoft.Extensions.Options.Options.Create(new ExplainOptions { ApiKey = "k" }));
        await def.ExplainAsync(input, CancellationToken.None);

        Assert.Equal("http://127.0.0.1:9999/v1/messages", calls[0]);            // avslutande snedstreck hanteras
        Assert.Equal("https://api.anthropic.com/v1/messages", calls[1]);
    }

    private sealed class DelegatingStub(Func<HttpRequestMessage, string> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(respond(request), Encoding.UTF8, "application/json") });
    }
}
