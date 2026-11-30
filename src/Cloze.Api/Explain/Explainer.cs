using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Explain;

public class ExplainOptions
{
    public const string Section = "Explain";

    /// <summary>"anthropic" slår på förklaringar. Tomt = avstängt (knappen ska döljas).</summary>
    public string Provider { get; set; } = "";
    public string ApiKey { get; set; } = "";
    /// <summary>Anthropic Messages API. Kan pekas om till en proxy (eller en låtsasserver i test).</summary>
    public string BaseUrl { get; set; } = "https://api.anthropic.com";
    public string Model { get; set; } = "claude-haiku-5-5";
    public int MaxTokens { get; set; } = 500;

    /// <summary>Högst så många NYA förklaringar per användare och dygn. Redan cachade förklaringar kostar ingenting och räknas inte.</summary>
    public int DailyLimitPerUser { get; set; } = 30;

    /// <summary>
    /// Högst så många NYA förklaringar totalt för alla användare under de senaste 24 timmarna. Tak för kostnaden även om
    /// någon skapar många konton (registreringen är öppen). 0 stänger av nya förklaringar helt.
    /// </summary>
    public int GlobalDailyLimit { get; set; } = 1000;

    /// <summary>Högst så många leverantörsanrop pågående samtidigt (totalt). Fler får 429 med koden <c>busy</c>.</summary>
    public int MaxConcurrent { get; set; } = 4;

    public string[] Languages { get; set; } = ["sv", "en"];
}

/// <summary>Bara det som behövs för att förklara en mening. Aldrig något om användaren.</summary>
public record ExplainInput(string SentenceWithGap, string Answer, string Translation, string Lemma, string PartOfSpeech, string Language);

public record ExplainOutput(string Text, string Model, int InputTokens, int OutputTokens);

public interface IExplainer
{
    bool Enabled { get; }
    Task<ExplainOutput> ExplainAsync(ExplainInput input, CancellationToken ct);
}

public sealed class DisabledExplainer : IExplainer
{
    public bool Enabled => false;
    public Task<ExplainOutput> ExplainAsync(ExplainInput input, CancellationToken ct) =>
        throw new InvalidOperationException("Förklaringar är avstängda.");
}

/// <summary>Anthropic Messages API. Nyckeln läses från konfiguration (miljövariabel), aldrig från koden.</summary>
public sealed class ClaudeExplainer(HttpClient http, IOptions<ExplainOptions> options) : IExplainer
{
    public bool Enabled => !string.IsNullOrWhiteSpace(options.Value.ApiKey);

    public const string SystemSv = """
        Du är spansklärare och förklarar för en svensktalande person som lär sig spanska med luckövningar.
        Du får en spansk mening där ett ord är utbytt mot ____, det rätta ordet och en engelsk översättning.

        Skriv en kort förklaring på svenska, högst 110 ord, uppdelad i korta stycken:
        1. Vad meningen betyder.
        2. Vad luckordet är och varför just den formen används (tempus, person, genus eller numerus, preposition eller liknande).
        3. En vanlig förväxling eller fallgrop för en svensktalande.
        4. Ett eget, kort exempel.

        Använd enkelt språk. Hitta inte på regler: är du osäker, säg det. Svara endast med förklaringen, utan inledning.
        """;

    public const string SystemEn = """
        You are a Spanish teacher explaining to someone who practises Spanish with fill-in-the-gap exercises.
        You get a Spanish sentence where one word is replaced by ____, the correct word and an English translation.

        Write a short explanation in English, at most 110 words, in short paragraphs:
        1. What the sentence means.
        2. What the missing word is and why exactly that form is used (tense, person, gender or number, preposition, and so on).
        3. A common mix-up or pitfall.
        4. One short example of your own.

        Use plain language. Do not invent rules: if you are unsure, say so. Reply with the explanation only, with no preamble.
        """;

    public async Task<ExplainOutput> ExplainAsync(ExplainInput input, CancellationToken ct)
    {
        var o = options.Value;
        var body = new
        {
            model = o.Model,
            max_tokens = o.MaxTokens,
            system = input.Language == "en" ? SystemEn : SystemSv,
            messages = new[] { new { role = "user", content = BuildUserMessage(input) } },
        };

        using var req = new HttpRequestMessage(HttpMethod.Post, o.BaseUrl.TrimEnd('/') + "/v1/messages") { Content = JsonContent.Create(body) };
        req.Headers.Add("x-api-key", o.ApiKey);
        req.Headers.Add("anthropic-version", "2023-06-01");

        using var resp = await http.SendAsync(req, ct);
        var text = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode) throw new HttpRequestException($"Anthropic API svarade {(int)resp.StatusCode}.");

        var json = JsonNode.Parse(text)!;
        var content = string.Concat(json["content"]!.AsArray()
            .Where(b => b?["type"]?.GetValue<string>() == "text").Select(b => b!["text"]!.GetValue<string>())).Trim();
        if (content.Length == 0) throw new InvalidOperationException("Tomt svar från modellen.");

        return new ExplainOutput(content, json["model"]?.GetValue<string>() ?? o.Model,
            json["usage"]?["input_tokens"]?.GetValue<int>() ?? 0, json["usage"]?["output_tokens"]?.GetValue<int>() ?? 0);
    }

    public static string BuildUserMessage(ExplainInput i) =>
        $"Mening: {i.SentenceWithGap}\nRätt ord: {i.Answer}\nGrundform: {i.Lemma} ({i.PartOfSpeech})\nÖversättning: {i.Translation}";
}

/// <summary>
/// Delat tillstånd för kostnadsskyddet (en instans per process): en lås för själva reserveringen av kvot och en räknare för
/// pågående leverantörsanrop. Se ADR 0006.
/// </summary>
public sealed class ExplainGate
{
    private readonly SemaphoreSlim _reserve = new(1, 1);
    private int _inFlight;

    /// <summary>Tar ett samtidighetsutrymme eller ger null om <paramref name="max"/> anrop redan pågår.</summary>
    public IDisposable? TryEnter(int max)
    {
        if (Interlocked.Increment(ref _inFlight) > Math.Max(1, max))
        {
            Interlocked.Decrement(ref _inFlight);
            return null;
        }
        return new Slot(this);
    }

    /// <summary>Serialiserar kontroll + reservation inom processen (billigt: två korta frågor och en skrivning).</summary>
    public async Task<IDisposable> LockReserveAsync(CancellationToken ct)
    {
        await _reserve.WaitAsync(ct);
        return new Releaser(_reserve);
    }

    private sealed class Slot(ExplainGate g) : IDisposable
    {
        private int _done;
        public void Dispose() { if (Interlocked.Exchange(ref _done, 1) == 0) Interlocked.Decrement(ref g._inFlight); }
    }

    private sealed class Releaser(SemaphoreSlim s) : IDisposable
    {
        private int _done;
        public void Dispose() { if (Interlocked.Exchange(ref _done, 1) == 0) s.Release(); }
    }
}
