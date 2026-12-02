using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Cloze.Importer.Steps;

/// <param name="Tokens">spaCy-tokens för meningen när de finns (används av <see cref="HeuristicScorer"/>).</param>
public record ScoreItem(long SentenceId, string Spanish, string Gap, string Answer, string English, IReadOnlyList<string> Distractors,
    IReadOnlyList<TokenRecord>? Tokens = null);

public interface IQualityScorer
{
    Task<IReadOnlyDictionary<long, QualityRecord>> ScoreAsync(IReadOnlyList<ScoreItem> items, CancellationToken ct);
}

/// <summary>Steg 6: LLM-filtrering i omgångar om 50. Allt under <see cref="MinScore"/> slängs vid inläsningen.</summary>
public static class FilterStep
{
    public const int BatchSize = 50;
    public const int MinScore = QualityRecord.MinScore;

    public const string Prompt = """
        Du granskar meningar till en app som lär ut spanska (för engelsktalande) med luckövningar.
        För varje mening får du den spanska meningen med en lucka (____), det rätta ordet, den engelska översättningen
        och tre distraktorer som visas som felaktiga alternativ.

        Ge varje mening ett betyg 0–3:
          3 = naturlig, korrekt spanska; översättningen stämmer; luckan har exakt ett rimligt svar och distraktorerna är fel.
          2 = bra nog: mindre stilbrister eller en lätt snäv översättning, men luckan är entydig.
          1 = tveksamt: onaturlig eller felaktig spanska, fel översättning, eller en distraktor passar också i luckan.
          0 = oanvändbar: grammatiskt fel, obegriplig utan sammanhang, stötande eller en dålig översättning.

        Svara ENDAST med en JSON-lista, utan förklaring runt: [{"id": 123, "score": 3, "note": "kort skäl vid betyg under 3"}]
        Lista varje id exakt en gång.

        Meningar:
        """;

    public static string BuildPrompt(IEnumerable<ScoreItem> batch)
    {
        var sb = new StringBuilder(Prompt).AppendLine();
        foreach (var i in batch)
        {
            sb.AppendLine(JsonSerializer.Serialize(new
            {
                id = i.SentenceId,
                es = i.Gap,
                answer = i.Answer,
                en = i.English,
                distractors = i.Distractors,
            }, Jsonl.Options));
        }
        return sb.ToString();
    }

    /// <summary>Plockar ut JSON-listan även om modellen skriver text runt den.</summary>
    public static List<QualityRecord> ParseResponse(string text, ISet<long> expectedIds)
    {
        var start = text.IndexOf('[');
        var end = text.LastIndexOf(']');
        if (start < 0 || end <= start) return [];
        try
        {
            var arr = JsonNode.Parse(text[start..(end + 1)])!.AsArray();
            var list = new List<QualityRecord>();
            foreach (var n in arr)
            {
                var id = n?["id"]?.GetValue<long>();
                var score = n?["score"]?.GetValue<int>();
                if (id is null || score is null || !expectedIds.Contains(id.Value)) continue;
                list.Add(new QualityRecord(id.Value, Math.Clamp(score.Value, 0, 3), n?["note"]?.GetValue<string>()));
            }
            return list;
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException)
        {
            return [];
        }
    }

    public static string GapText(PairRecord pair, ClozeRecord c) =>
        pair.Text[..c.CharStart] + "____" + pair.Text[(c.CharStart + c.CharLength)..];

    /// <summary>Fler än så här meningar kostar tillräckligt för att kräva ett medvetet val (<c>--limit</c> eller <c>--force</c>).</summary>
    public const int GuardThreshold = 20_000;

    public static async Task RunAsync(WorkDir work, IQualityScorer scorer, int? limit, CancellationToken ct, bool force = false)
    {
        var pairs = Jsonl.Read<PairRecord>(work.Pairs).ToDictionary(p => p.Id);
        var existing = File.Exists(work.Quality)
            ? Jsonl.Read<QualityRecord>(work.Quality).ToDictionary(q => q.SentenceId)
            : [];

        // En mening kan ha flera luckor (en per grammatiksamling, ADR 0011); betyget gäller meningen, så den bedöms en gång.
        var todo = Jsonl.Read<ClozeRecord>(work.Clozes)
            .GroupBy(c => c.SentenceId).Select(g => g.First())
            .Where(c => pairs.ContainsKey(c.SentenceId) && !existing.ContainsKey(c.SentenceId))
            .Take(limit ?? int.MaxValue)
            .Select(c => new ScoreItem(c.SentenceId, pairs[c.SentenceId].Text, GapText(pairs[c.SentenceId], c),
                c.Answer, pairs[c.SentenceId].Translation, c.Distractors))
            .ToList();

        if (scorer is HeuristicScorer { NeedsTokens: true } && todo.Count > 0 && File.Exists(work.Tokens))
        {
            var wanted = todo.Select(t => t.SentenceId).ToHashSet();
            var tokens = Jsonl.Read<SentenceTokens>(work.Tokens).Where(s => wanted.Contains(s.Id)).ToDictionary(s => s.Id, s => s.Tokens);
            todo = todo.Select(t => tokens.TryGetValue(t.SentenceId, out var tk) ? t with { Tokens = tk } : t).ToList();
        }

        Console.WriteLine($"Filter: {todo.Count} meningar att bedöma ({existing.Count} redan bedömda)");
        if (todo.Count > GuardThreshold && !force && scorer is not ConstantScorer)
            throw new InvalidOperationException(
                $"{todo.Count} meningar skulle skickas till en betald LLM. Kör steget cloze med ett lägre --max, ange --limit, eller bekräfta med --force.");
        if (todo.Count > 0)
        {
            var scored = await scorer.ScoreAsync(todo, ct);
            foreach (var (id, q) in scored) existing[id] = q;
        }

        Jsonl.Write(work.Quality, existing.Values.OrderBy(q => q.SentenceId));
        var kept = existing.Values.Count(q => q.Score >= MinScore);
        Console.WriteLine($"Behåller {kept} av {existing.Count} ({(existing.Count == 0 ? 0 : 100 - 100 * kept / existing.Count)} % bortfall) -> {work.Quality}");
    }
}

/// <summary>Ger allt samma betyg. Endast för att prova resten av kedjan utan API-nyckel; INTE en kvalitetskontroll.</summary>
public sealed class ConstantScorer(int score = FilterStep.MinScore) : IQualityScorer
{
    public Task<IReadOnlyDictionary<long, QualityRecord>> ScoreAsync(IReadOnlyList<ScoreItem> items, CancellationToken ct) =>
        Task.FromResult<IReadOnlyDictionary<long, QualityRecord>>(
            items.ToDictionary(i => i.SentenceId, i => new QualityRecord(i.SentenceId, score, "ofiltrerad")));
}

/// <summary>Anthropic Message Batches API: billigare och tillräckligt snabbt för en engångskörning.</summary>
public sealed class ClaudeBatchScorer(HttpClient http, string apiKey, string model, TimeSpan? pollInterval = null) : IQualityScorer
{
    private readonly TimeSpan _poll = pollInterval ?? TimeSpan.FromSeconds(30);

    public async Task<IReadOnlyDictionary<long, QualityRecord>> ScoreAsync(IReadOnlyList<ScoreItem> items, CancellationToken ct)
    {
        var chunks = items.Chunk(FilterStep.BatchSize).ToList();
        var requests = chunks.Select((chunk, i) => new
        {
            custom_id = $"b{i}",
            @params = new
            {
                model,
                max_tokens = 4096,
                messages = new[] { new { role = "user", content = FilterStep.BuildPrompt(chunk) } },
            },
        }).ToList();

        using var create = Request(HttpMethod.Post, "https://api.anthropic.com/v1/messages/batches");
        create.Content = JsonContent.Create(new { requests });
        var created = await Send(create, ct);
        var batchId = created["id"]!.GetValue<string>();
        Console.WriteLine($"Batch {batchId}: {chunks.Count} förfrågningar skickade");

        string? resultsUrl;
        while (true)
        {
            await Task.Delay(_poll, ct);
            using var get = Request(HttpMethod.Get, $"https://api.anthropic.com/v1/messages/batches/{batchId}");
            var status = await Send(get, ct);
            var counts = status["request_counts"];
            Console.WriteLine($"  {status["processing_status"]} (klara {counts?["succeeded"]}, fel {counts?["errored"]})");
            if (status["processing_status"]?.GetValue<string>() == "ended")
            {
                resultsUrl = status["results_url"]?.GetValue<string>();
                break;
            }
        }
        if (resultsUrl is null) throw new InvalidOperationException("Batchen saknar results_url.");

        using var res = Request(HttpMethod.Get, resultsUrl);
        using var resp = await http.SendAsync(res, ct);
        resp.EnsureSuccessStatusCode();
        var body = await resp.Content.ReadAsStringAsync(ct);

        var scores = new Dictionary<long, QualityRecord>();
        foreach (var line in body.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            var row = JsonNode.Parse(line)!;
            var idx = int.Parse(row["custom_id"]!.GetValue<string>()[1..]);
            var result = row["result"]!;
            if (result["type"]?.GetValue<string>() != "succeeded")
            {
                Console.WriteLine($"  Omgång {idx} misslyckades: {result["type"]}");
                continue;
            }
            var text = string.Concat(result["message"]!["content"]!.AsArray()
                .Where(b => b?["type"]?.GetValue<string>() == "text").Select(b => b!["text"]!.GetValue<string>()));
            var expected = chunks[idx].Select(c => c.SentenceId).ToHashSet();
            foreach (var q in FilterStep.ParseResponse(text, expected)) scores[q.SentenceId] = q;
        }
        // Meningar som modellen inte betygsatte får inget betyg här och tas med i nästa körning.
        return scores;
    }

    private HttpRequestMessage Request(HttpMethod method, string url)
    {
        var r = new HttpRequestMessage(method, url);
        r.Headers.Add("x-api-key", apiKey);
        r.Headers.Add("anthropic-version", "2023-06-01");
        return r;
    }

    private async Task<JsonNode> Send(HttpRequestMessage req, CancellationToken ct)
    {
        using var resp = await http.SendAsync(req, ct);
        var text = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode) throw new HttpRequestException($"Anthropic API {(int)resp.StatusCode}: {text}");
        return JsonNode.Parse(text)!;
    }
}
