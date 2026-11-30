using System.Net;
using Cloze.Importer;
using Cloze.Importer.Steps;
using Xunit;

namespace Cloze.Tests.Importer;

public class DoozanStepTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "hueco-doozan-" + Guid.NewGuid().ToString("N"));

    public DoozanStepTests() => Directory.CreateDirectory(_dir);
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static string Fixture() => Path.Combine(AppContext.BaseDirectory, "fixtures", "doozan", "sentences.tsv");

    [Fact]
    public void Convert_keeps_only_complete_level_5_plus_rows_and_counts_every_other_row()
    {
        var lines = File.ReadAllLines(Fixture());
        Assert.Equal(20, lines.Length);

        var (pairs, stats) = DoozanStep.Convert(lines);

        // Spanska id:n som ska överleva: nivå 5 och 6, komplett attribution, 3–20 ord, första av dubbletterna.
        Assert.Equal([2001L, 2002, 2003, 2004, 2007, 2018], pairs.Select(p => p.Id).ToArray());
        Assert.Equal(new DoozanStep.Stats(Read: 20, Kept: 6, Broken: 4, NoAttribution: 2, LowLevel: 4, OutsideLength: 2, Duplicates: 2), stats);

        var first = pairs[0];
        Assert.Equal("Quiero comer una manzana.", first.Text);
        Assert.Equal(1001, first.TranslationId);
        Assert.Equal("I want to eat an apple.", first.Translation);
        Assert.Equal("swyter", first.AuthorEs);
        Assert.Equal("anna", first.AuthorEn);

        // Dubbletten med samma id (2007) och samma text i versaler får inte komma med; den första raden vinner.
        Assert.Equal("Hoy llueve mucho.", pairs.Single(p => p.Id == 2007).Text);
        Assert.Equal("María-José", pairs.Last().AuthorEs); // accenter och bindestreck i författarnamn bevaras
    }

    [Theory]
    [InlineData(0, 9)]   // utan nivåkrav kommer nivå 0 och 4 med (trasiga, dubbletter och för korta försvinner ändå)
    [InlineData(5, 6)]
    [InlineData(6, 2)]   // bara nivå 6: 2002 och 2003
    public void Convert_respects_min_level(int minLevel, int expected)
    {
        var (pairs, _) = DoozanStep.Convert(File.ReadAllLines(Fixture()), minLevel);
        Assert.Equal(expected, pairs.Count);
    }

    [Fact]
    public void Run_writes_pairs_jsonl_that_the_rest_of_the_chain_can_read()
    {
        var work = new WorkDir(_dir);
        Directory.CreateDirectory(work.Raw);
        File.Copy(Fixture(), work.DoozanSentences);

        DoozanStep.Run(work);

        var pairs = Jsonl.Read<PairRecord>(work.Pairs).ToList();
        Assert.Equal(6, pairs.Count);
        Assert.All(pairs, p => Assert.True(PairStep.WordCount(p.Text) is >= 3 and <= 20));
    }

    [Fact]
    public void Run_without_fetched_file_explains_what_to_do()
    {
        var ex = Assert.Throws<FileNotFoundException>(() => DoozanStep.Run(new WorkDir(_dir)));
        Assert.Contains("fetch --source doozan", ex.Message);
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

    private static HttpResponseMessage Ok(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body) };

    private static HttpResponseMessage Redirect(string to) =>
        new(HttpStatusCode.Found) { Headers = { Location = new Uri(to) } };

    private static readonly string[] Hosts = ["raw.githubusercontent.com"];

    [Fact]
    public async Task FetchAsync_downloads_sentences_and_frequency_list_from_the_fixed_urls()
    {
        var handler = new FakeHandler(r => Ok(r.RequestUri!.AbsolutePath.EndsWith(".tsv") ? "a\tb\n" : "de 100\n"));
        var work = new WorkDir(_dir);

        await DoozanStep.FetchAsync(work, force: false, SafeDownload.CreateClient(handler));

        Assert.Equal(["/doozan/spanish_data/master/sentences.tsv", "/hermitdave/FrequencyWords/master/content/2018/es/es_50k.txt"],
            handler.Requests.Select(u => u.AbsolutePath).ToArray());
        Assert.Equal("a\tb\n", File.ReadAllText(work.DoozanSentences));
        Assert.Equal("de 100\n", File.ReadAllText(work.FrequencyList));
        Assert.Empty(Directory.GetFiles(work.Raw, "*.part"));

        // En andra körning hämtar inget om filerna finns, men --force gör det.
        await DoozanStep.FetchAsync(work, force: false, SafeDownload.CreateClient(handler));
        Assert.Equal(2, handler.Requests.Count);
        await DoozanStep.FetchAsync(work, force: true, SafeDownload.CreateClient(handler));
        Assert.Equal(4, handler.Requests.Count);
    }

    [Fact]
    public async Task Download_follows_redirects_only_to_allowed_hosts()
    {
        var handler = new FakeHandler(r => r.RequestUri!.Host switch
        {
            "raw.githubusercontent.com" when r.RequestUri.AbsolutePath == "/a" => Redirect("https://evil.example.com/payload"),
            "raw.githubusercontent.com" when r.RequestUri.AbsolutePath == "/b" => Redirect("https://raw.githubusercontent.com/c"),
            "raw.githubusercontent.com" when r.RequestUri.AbsolutePath == "/loop" => Redirect("https://raw.githubusercontent.com/loop"),
            _ => Ok("innehåll"),
        });
        using var http = SafeDownload.CreateClient(handler);
        var target = Path.Combine(_dir, "ut.txt");

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(
            () => SafeDownload.DownloadAsync(http, "https://raw.githubusercontent.com/a", target, 1000, Hosts));
        Assert.Contains("evil.example.com", ex.Message);
        Assert.DoesNotContain(handler.Requests, u => u.Host == "evil.example.com"); // kontrollerades före hämtning
        Assert.False(File.Exists(target));

        await SafeDownload.DownloadAsync(http, "https://raw.githubusercontent.com/b", target, 1000, Hosts);
        Assert.Equal("innehåll", File.ReadAllText(target));

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => SafeDownload.DownloadAsync(http, "https://raw.githubusercontent.com/loop", target, 1000, Hosts));
    }

    [Theory]
    [InlineData("http://raw.githubusercontent.com/x")]
    [InlineData("https://example.com/x")]
    public async Task Download_rejects_http_and_unknown_hosts_without_any_request(string url)
    {
        var handler = new FakeHandler(_ => Ok("x"));
        using var http = SafeDownload.CreateClient(handler);

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => SafeDownload.DownloadAsync(http, url, Path.Combine(_dir, "x"), 1000, Hosts));
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task Download_enforces_size_limit_and_leaves_no_partial_file()
    {
        // Utan Content-Length (strömmad) måste gränsen ändå gälla.
        var handler = new FakeHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new MemoryStream(new byte[5000])) });
        using var http = SafeDownload.CreateClient(handler);
        var target = Path.Combine(_dir, "stor.bin");

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(
            () => SafeDownload.DownloadAsync(http, "https://raw.githubusercontent.com/stor", target, 1000, Hosts));
        Assert.Contains("gränsen", ex.Message);
        Assert.False(File.Exists(target));
        Assert.False(File.Exists(target + ".part"));

        // Under gränsen går det bra.
        Assert.Equal(5000, await SafeDownload.DownloadAsync(http, "https://raw.githubusercontent.com/stor", target, 6000, Hosts));
    }

    [Fact]
    public async Task Download_rejects_http_error_status()
    {
        var handler = new FakeHandler(_ => new HttpResponseMessage(HttpStatusCode.NotFound));
        using var http = SafeDownload.CreateClient(handler);
        await Assert.ThrowsAsync<HttpRequestException>(
            () => SafeDownload.DownloadAsync(http, "https://raw.githubusercontent.com/saknas", Path.Combine(_dir, "x"), 1000, Hosts));
    }
}
