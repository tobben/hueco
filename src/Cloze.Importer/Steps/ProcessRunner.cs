using System.Diagnostics;

namespace Cloze.Importer.Steps;

public static class ProcessRunner
{
    public static async Task RunAsync(string file, IEnumerable<string> args, string? workingDir = null)
    {
        var psi = new ProcessStartInfo(file) { WorkingDirectory = workingDir ?? Environment.CurrentDirectory };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new InvalidOperationException($"Kunde inte starta {file}");
        await p.WaitForExitAsync();
        if (p.ExitCode != 0) throw new InvalidOperationException($"{file} avslutades med kod {p.ExitCode}");
    }
}
