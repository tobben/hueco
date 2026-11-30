using System.Text.RegularExpressions;
using Xunit;

namespace Cloze.Tests.Core;

/// <summary>
/// Vakt mot det som fick CI att hänga: blockerande väntan (<c>.GetAwaiter().GetResult()</c>, <c>.Result</c>, <c>.Wait()</c>) på HttpClient-anrop i testerna.
/// xUnit 2 har lika många trådar som kärnor, så på en körare med två kärnor låste sig körningen. Se <c>Blocking.cs</c>.
/// </summary>
public class NoBlockingInTestsTests
{
    private static string TestsDir()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d is not null && !File.Exists(Path.Combine(d.FullName, "Blocking.cs"))) d = d.Parent;
        return d?.FullName ?? throw new InvalidOperationException("Hittar inte testprojektets källkod (Blocking.cs).");
    }

    [Fact]
    public void Tests_never_block_on_http_calls_without_the_Blocking_helper()
    {
        var offenders = new List<string>();
        foreach (var file in Directory.EnumerateFiles(TestsDir(), "*.cs", SearchOption.AllDirectories))
        {
            if (file.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}") || file.Contains($"{Path.DirectorySeparatorChar}bin{Path.DirectorySeparatorChar}")) continue;
            if (Path.GetFileName(file) is "Blocking.cs" or "NoBlockingInTestsTests.cs") continue;
            var n = 0;
            foreach (var line in File.ReadLines(file))
            {
                n++;
                // Processströmmar (stdout/stderr) i Anki-testet är redan klara när de läses och rör ingen HttpClient.
                if (Regex.IsMatch(line, @"(?<!stderr|stdout)\.GetAwaiter\(\)\.GetResult\(\)") && !Regex.IsMatch(line, @"std(out|err)\.GetAwaiter"))
                    offenders.Add($"{Path.GetFileName(file)}:{n}");
            }
        }
        Assert.True(offenders.Count == 0, "Använd Blocking.Run(...) i stället för .GetAwaiter().GetResult(): " + string.Join(", ", offenders));
    }
}
