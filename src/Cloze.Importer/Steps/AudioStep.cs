using System.Net;
using System.Security;
using System.Text;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;

namespace Cloze.Importer.Steps;

public interface IAudioSink
{
    /// <summary>Sparar filen och returnerar URL:en appen ska spela upp.</summary>
    Task<string> SaveAsync(string fileName, byte[] mp3, CancellationToken ct);
}

public sealed class LocalAudioSink(string dir, string baseUrl) : IAudioSink
{
    public async Task<string> SaveAsync(string fileName, byte[] mp3, CancellationToken ct)
    {
        Directory.CreateDirectory(dir);
        await File.WriteAllBytesAsync(Path.Combine(dir, fileName), mp3, ct);
        return $"{baseUrl.TrimEnd('/')}/{fileName}";
    }
}

/// <summary>Blob Storage bakom en CDN-URL. <paramref name="baseUrl"/> är CDN:ens adress till containern.</summary>
public sealed class BlobAudioSink(BlobContainerClient container, string baseUrl) : IAudioSink
{
    public async Task<string> SaveAsync(string fileName, byte[] mp3, CancellationToken ct)
    {
        var blob = container.GetBlobClient(fileName);
        await blob.UploadAsync(new BinaryData(mp3), new BlobUploadOptions
        {
            HttpHeaders = new BlobHttpHeaders { ContentType = "audio/mpeg", CacheControl = "public, max-age=31536000, immutable" },
        }, ct);
        return $"{baseUrl.TrimEnd('/')}/{fileName}";
    }
}

/// <summary>Steg 7: en MP3 per mening via Azure Neural TTS (SSML). Växlar mellan en es-ES- och en es-MX-röst.</summary>
public static class AudioStep
{
    public static readonly string[] DefaultVoices = ["es-ES-ElviraNeural", "es-MX-DaliaNeural"];
    public const string OutputFormat = "audio-24khz-48kbitrate-mono-mp3";

    public static string VoiceFor(long sentenceId, IReadOnlyList<string> voices) => voices[(int)(sentenceId % voices.Count)];

    public static string BuildSsml(string text, string voice)
    {
        var lang = voice.Length >= 5 ? voice[..5] : "es-ES";
        return $"<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xml:lang=\"{lang}\">"
               + $"<voice name=\"{voice}\">{SecurityElement.Escape(text)}</voice></speak>";
    }

    public static async Task RunAsync(
        WorkDir work, HttpClient http, string region, string key, IAudioSink sink,
        IReadOnlyList<string> voices, int? limit, int concurrency, CancellationToken ct)
    {
        var pairs = Jsonl.Read<PairRecord>(work.Pairs).ToDictionary(p => p.Id);
        var quality = File.Exists(work.Quality)
            ? Jsonl.Read<QualityRecord>(work.Quality).ToDictionary(q => q.SentenceId)
            : [];
        var done = File.Exists(work.AudioResults)
            ? Jsonl.Read<AudioRecord>(work.AudioResults).ToDictionary(a => a.SentenceId)
            : [];

        var todo = Jsonl.Read<ClozeRecord>(work.Clozes)
            .Where(c => pairs.ContainsKey(c.SentenceId)
                        && quality.TryGetValue(c.SentenceId, out var q) && q.Score >= FilterStep.MinScore
                        && !done.ContainsKey(c.SentenceId))
            .Select(c => c.SentenceId)
            .Distinct()   // en mening kan ha luckor i flera samlingar
            .Take(limit ?? int.MaxValue)
            .ToList();

        Console.WriteLine($"Ljud: {todo.Count} meningar att generera ({done.Count} klara)");
        var endpoint = $"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1";
        var gate = new SemaphoreSlim(Math.Max(1, concurrency));
        var results = new System.Collections.Concurrent.ConcurrentBag<AudioRecord>();
        var failed = 0;

        await Task.WhenAll(todo.Select(async id =>
        {
            await gate.WaitAsync(ct);
            try
            {
                var voice = VoiceFor(id, voices);
                var mp3 = await Synthesize(http, endpoint, key, BuildSsml(pairs[id].Text, voice), ct);
                var url = await sink.SaveAsync($"{id}.mp3", mp3, ct);
                results.Add(new AudioRecord(id, url, voice));
            }
            catch (Exception ex) when (ex is HttpRequestException or IOException or Azure.RequestFailedException)
            {
                Interlocked.Increment(ref failed);
                Console.WriteLine($"  Misslyckades för {id}: {ex.Message}");
            }
            finally { gate.Release(); }
        }));

        foreach (var r in results) done[r.SentenceId] = r;
        Jsonl.Write(work.AudioResults, done.Values.OrderBy(a => a.SentenceId));
        Console.WriteLine($"Ljud klart: {results.Count} nya, {failed} misslyckade -> {work.AudioResults}");
        if (failed > 0) Console.WriteLine("Kör steget igen för att försöka om de som misslyckades.");
    }

    private static async Task<byte[]> Synthesize(HttpClient http, string endpoint, string key, string ssml, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, endpoint)
            {
                Content = new StringContent(ssml, Encoding.UTF8, "application/ssml+xml"),
            };
            req.Headers.Add("Ocp-Apim-Subscription-Key", key);
            req.Headers.Add("X-Microsoft-OutputFormat", OutputFormat);
            req.Headers.UserAgent.ParseAdd("hueco-importer");

            using var resp = await http.SendAsync(req, ct);
            if (resp.IsSuccessStatusCode) return await resp.Content.ReadAsByteArrayAsync(ct);

            var transient = resp.StatusCode is HttpStatusCode.TooManyRequests or HttpStatusCode.ServiceUnavailable
                or HttpStatusCode.BadGateway or HttpStatusCode.GatewayTimeout;
            if (!transient || attempt >= 5)
                throw new HttpRequestException($"TTS svarade {(int)resp.StatusCode}: {await resp.Content.ReadAsStringAsync(ct)}");
            await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt)), ct);
        }
    }
}
