namespace Cloze.Importer.Steps;

/// <summary>
/// Säker nedladdning för källor som hämtas utan att vi litar på servern: bara https mot en fast lista av värdar,
/// omdirigeringar följs för hand och bara om målet också är en tillåten värd, och hämtningen avbryts vid en storleksgräns.
/// </summary>
public static class SafeDownload
{
    public const int MaxRedirects = 3;

    /// <summary>Klient som aldrig följer omdirigeringar själv. <paramref name="inner"/> används av tester.</summary>
    public static HttpClient CreateClient(HttpMessageHandler? inner = null)
    {
        var http = new HttpClient(inner ?? new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromMinutes(10) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("hueco-importer");
        return http;
    }

    public static void EnsureAllowed(Uri uri, IReadOnlyCollection<string> allowedHosts)
    {
        if (uri.Scheme != Uri.UriSchemeHttps)
            throw new InvalidOperationException($"Endast https tillåts: {uri}");
        if (!allowedHosts.Contains(uri.Host, StringComparer.OrdinalIgnoreCase))
            throw new InvalidOperationException($"Värden {uri.Host} finns inte i listan över tillåtna källor.");
    }

    /// <summary>Hämtar <paramref name="url"/> till <paramref name="target"/> (via en .part-fil) och returnerar antal byte.</summary>
    public static async Task<long> DownloadAsync(
        HttpClient http, string url, string target, long maxBytes, IReadOnlyCollection<string> allowedHosts, CancellationToken ct = default)
    {
        var uri = new Uri(url);
        for (var hops = 0; ; hops++)
        {
            EnsureAllowed(uri, allowedHosts);
            using var resp = await http.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, ct);

            if ((int)resp.StatusCode is >= 300 and < 400)
            {
                if (hops >= MaxRedirects) throw new InvalidOperationException($"För många omdirigeringar från {url}.");
                var next = resp.Headers.Location ?? throw new InvalidOperationException($"Omdirigering utan mål från {uri}.");
                uri = next.IsAbsoluteUri ? next : new Uri(uri, next);
                continue; // EnsureAllowed kontrollerar det nya målet innan något hämtas
            }

            resp.EnsureSuccessStatusCode();
            if (resp.Content.Headers.ContentLength is { } declared && declared > maxBytes)
                throw new InvalidOperationException($"{uri} är {declared} byte, över gränsen {maxBytes}.");

            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(target))!);
            var tmp = target + ".part";
            long total = 0;
            try
            {
                await using (var s = await resp.Content.ReadAsStreamAsync(ct))
                await using (var f = File.Create(tmp))
                {
                    var buffer = new byte[81920];
                    int n;
                    while ((n = await s.ReadAsync(buffer, ct)) > 0)
                    {
                        total += n;
                        if (total > maxBytes) throw new InvalidOperationException($"{uri} överskred gränsen {maxBytes} byte; avbröt.");
                        await f.WriteAsync(buffer.AsMemory(0, n), ct);
                    }
                }
                File.Move(tmp, target, overwrite: true);
            }
            finally
            {
                if (File.Exists(tmp)) File.Delete(tmp);
            }
            return total;
        }
    }
}
