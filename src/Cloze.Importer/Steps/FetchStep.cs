namespace Cloze.Importer.Steps;

/// <summary>Steg 1: hämta Tatoebas exporter och frekvenslistan. Kräver <c>bzip2</c> och <c>tar</c> i PATH.</summary>
public static class FetchStep
{
    private const string Exports = "https://downloads.tatoeba.org/exports";

    // Frekvenslista byggd på OpenSubtitles (hermitdave/FrequencyWords). Kontrollera licensen innan du släpper appen offentligt.
    public const string FrequencyUrl =
        "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/es/es_50k.txt";

    public static async Task RunAsync(WorkDir work, bool force)
    {
        Directory.CreateDirectory(work.Raw);
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(30) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("hueco-importer");

        await Download(http, $"{Exports}/per_language/spa/spa_sentences_detailed.tsv.bz2", work.SpaSentences, bzip2: true, force);
        await Download(http, $"{Exports}/per_language/eng/eng_sentences_detailed.tsv.bz2", work.EngSentences, bzip2: true, force);
        await DownloadTar(http, $"{Exports}/links.tar.bz2", work.Links, force);
        await DownloadTar(http, $"{Exports}/sentences_with_audio.tar.bz2", work.AudioIndex, force);
        await Download(http, FrequencyUrl, work.FrequencyList, bzip2: false, force);
    }

    private static async Task Download(HttpClient http, string url, string target, bool bzip2, bool force)
    {
        if (File.Exists(target) && !force) { Console.WriteLine($"Finns redan: {target}"); return; }
        Console.WriteLine($"Hämtar {url}");
        var tmp = target + (bzip2 ? ".bz2" : ".part");
        await using (var s = await http.GetStreamAsync(url))
        await using (var f = File.Create(tmp))
            await s.CopyToAsync(f);

        if (bzip2)
        {
            await ProcessRunner.RunAsync("bzip2", ["-d", "-f", tmp]); // lämnar target utan .bz2
        }
        else
        {
            File.Move(tmp, target, overwrite: true);
        }
    }

    private static async Task DownloadTar(HttpClient http, string url, string target, bool force)
    {
        if (File.Exists(target) && !force) { Console.WriteLine($"Finns redan: {target}"); return; }
        Console.WriteLine($"Hämtar {url}");
        var tmp = Path.Combine(Path.GetDirectoryName(target)!, Path.GetFileName(url));
        await using (var s = await http.GetStreamAsync(url))
        await using (var f = File.Create(tmp))
            await s.CopyToAsync(f);
        await ProcessRunner.RunAsync("tar", ["-xjf", tmp, "-C", Path.GetDirectoryName(target)!]);
        File.Delete(tmp);
    }
}
