using System.Formats.Tar;
using System.IO.Compression;
using System.Text;
using Cloze.Importer;
using Cloze.Importer.Steps;

namespace Cloze.Tests.Content;

/// <summary>En liten innehållstarball för testerna: tre meningar (två frekvensluckor och en grammatikslucka) och tre ordboksrader.</summary>
public static class ContentFixture
{
    public const string Pkg = "hueco-content-test.tar.gz";

    public static string TempDir()
    {
        var d = Path.Combine(Path.GetTempPath(), "hueco-ct-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(d);
        return d;
    }

    /// <summary>Skriver arbetsfilerna till en katalog och packar dem till <paramref name="tarball"/> (plus filer som inte ska packas upp).</summary>
    public static string Build(string dir, string? tarball = null, bool withDictionary = true, bool withTraversal = false)
    {
        var work = new WorkDir(Path.Combine(dir, "w"));
        Jsonl.Write(work.Pairs,
        [
            new PairRecord(101, "Ella dijo la verdad ayer.", 9101, "She told the truth yesterday.", "ana", "bob"),
            new PairRecord(102, "Me gusta, pero no tengo tiempo.", 9102, "I like it, but I have no time.", "ana", "bob"),
            new PairRecord(103, "Ayer él habló con su madre.", 9103, "Yesterday he spoke with his mother.", "ana", "bob"),
        ]);
        Jsonl.Write(work.Quality, new[] { 101L, 102, 103 }.Select(id => new QualityRecord(id, 3, null)));
        Jsonl.Write(work.Clozes,
        [
            new ClozeRecord(101, "decir", "dijo", "VERB", 1, 5, 4, "dijo", ["dice", "decía", "dirá"], 40, "top-1000"),
            new ClozeRecord(102, "pero", "pero", "CCONJ", 3, 10, 4, "pero", ["perro", "pera", "pero"], 25, "top-1000"),
            new ClozeRecord(103, "hablar", "habló", "VERB", 2, 9, 5, "habló", ["habla", "hablaba", "hablará"], 300, "gram-preteritum", GrammarTag: GrammarTags.Preteritum, Morph: "Mood=Ind|Tense=Past|Person=3|Number=Sing"),
        ]);
        File.WriteAllText(work.LemmaRanks, """{"decir":1,"pero":2,"hablar":3}""");
        File.WriteAllText(work.LemmaCounts, """{"decir":900,"pero":800,"hablar":700}""");
        if (withDictionary)
            Jsonl.Write(work.Glosses,
            [
                new GlossRecord("dijo", 0, "decir", "verb", null, ["he/she said"], null, 1),
                new GlossRecord("peros", 0, "pero", "noun", "m", ["objections"], null, 2),
                new GlossRecord("casa", 0, "casa", "noun", "f", ["house", "home"], null, 3),
            ]);
        File.WriteAllText(work.ClozesGrammar, "[]");   // finns i det riktiga paketet men ska inte packas upp

        var path = tarball ?? Path.Combine(dir, Pkg);
        using (var file = File.Create(path))
        using (var gz = new GZipStream(file, CompressionLevel.Fastest))
        using (var tar = new TarWriter(gz))
        {
            foreach (var f in Directory.GetFiles(work.Root))
                tar.WriteEntry(f, "./" + Path.GetFileName(f));
            if (withTraversal)
                tar.WriteEntry(new PaxTarEntry(TarEntryType.RegularFile, "../escaped.txt") { DataStream = new MemoryStream(Encoding.UTF8.GetBytes("nej")) });
        }
        return path;
    }
}
