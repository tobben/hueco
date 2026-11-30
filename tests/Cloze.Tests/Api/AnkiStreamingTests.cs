using System.Text;
using Xunit;

namespace Cloze.Tests.Api;

/// <summary>
/// Minnesmätningen kör för sig själv: GC-måttet gäller hela processen, så andra tester som kör samtidigt skulle störa det.
/// </summary>
[CollectionDefinition("Minnesmätning", DisableParallelization = true)]
public class MemoryMeasurementCollection;

[Collection("Minnesmätning")]
public class AnkiStreamingTests
{
    [Fact]
    public async Task A_collection_of_5000_rows_is_streamed_without_the_memory_following_the_file_size()
    {
        var (f, a, _) = await AnkiExportTests.Setup();
        using var _f = f;
        var filler = string.Join(' ', Enumerable.Repeat("traducción larga con acentos y ñ", 45));   // ~1,5 kB per rad
        f.Init(db =>
        {
            for (var i = 0; i < 5000; i++) AnkiExportTests.AddCloze(db, 100 + i, $"Frase número {i} con la palabra clave aquí.", "clave", collection: "stor", translation: filler);
        });

        var baselineGc = GcMb();
        using var resp = await a.Http.GetAsync("/api/v1/me/export/anki?scope=collection&collection=stor", HttpCompletionOption.ResponseHeadersRead);
        resp.EnsureSuccessStatusCode();
        await using var stream = await resp.Content.ReadAsStreamAsync();
        using var reader = new StreamReader(stream, Encoding.UTF8);
        var rows = 0; long bytes = 0; double peak = 0;
        while (await reader.ReadLineAsync() is { } line)
        {
            bytes += line.Length + 1;
            if (line.StartsWith('#')) continue;
            if (++rows % 250 == 0) peak = Math.Max(peak, GcMb() - baselineGc);
        }
        Assert.Equal(5000, rows);
        var fileMb = bytes / 1024.0 / 1024;
        Assert.True(fileMb > 8, $"filen är {fileMb:F1} MB, för liten för att bevisa något");
        // En server som byggde hela filen i minnet skulle ha hela filen (minst ~{fileMb} MB) levande under läsningen. Strömmande: bråkdelen.
        Assert.True(peak < fileMb / 2, $"levande minne växte med {peak:F1} MB under läsning av en fil på {fileMb:F1} MB");
    }

    private static double GcMb()
    {
        GC.Collect(2, GCCollectionMode.Forced, blocking: true, compacting: true);
        return GC.GetTotalMemory(true) / 1024.0 / 1024;
    }
}
