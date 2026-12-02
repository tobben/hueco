using System.Formats.Tar;
using System.IO.Compression;
using Cloze.Importer;

namespace Cloze.Api.Content;

/// <summary>
/// Packar upp innehållspaketet (.tar.gz med importerns arbetsfiler). Bara de filer laddningen läser packas upp, och bara under sina egna namn
/// (aldrig en sökväg ur arkivet), så att ett konstigt paket inte kan skriva utanför målkatalogen.
/// </summary>
public static class ContentPackage
{
    private static readonly string[] Wanted =
        ["pairs.jsonl", "quality.jsonl", "clozes.jsonl", "lemma_ranks.json", "lemma_counts.json", "glosses.jsonl", "audio.jsonl"];
    private static readonly string[] Required = ["pairs.jsonl", "quality.jsonl", "clozes.jsonl"];

    public static async Task<WorkDir> ExtractAsync(string packagePath, string destination, CancellationToken ct)
    {
        if (!File.Exists(packagePath)) throw new FileNotFoundException($"Innehållspaketet saknas: {packagePath}");
        Directory.CreateDirectory(destination);
        var found = new HashSet<string>(StringComparer.Ordinal);
        await using (var file = File.OpenRead(packagePath))
        await using (var gz = new GZipStream(file, CompressionMode.Decompress))
        await using (var tar = new TarReader(gz))
        {
            while (await tar.GetNextEntryAsync(copyData: false, ct) is { } entry)
            {
                if (entry.EntryType is not (TarEntryType.RegularFile or TarEntryType.V7RegularFile) || entry.DataStream is null) continue;
                var name = Path.GetFileName(entry.Name);
                if (!Wanted.Contains(name)) continue;
                await using var output = File.Create(Path.Combine(destination, name));
                await entry.DataStream.CopyToAsync(output, ct);
                found.Add(name);
            }
        }
        var missing = Required.Where(r => !found.Contains(r)).ToList();
        if (missing.Count > 0) throw new InvalidDataException($"Innehållspaketet {Path.GetFileName(packagePath)} saknar {string.Join(", ", missing)}.");
        return new WorkDir(destination);
    }
}
