namespace Cloze.Importer.Steps;

/// <summary>Steg 3: tokenisera och lemmatisera via spaCy i ett litet Python-skript som skriver JSON.</summary>
public static class LemmatizeStep
{
    public static async Task RunAsync(WorkDir work, string python, string? scriptPath)
    {
        var script = scriptPath ?? Path.Combine(AppContext.BaseDirectory, "lemmatize.py");
        if (!File.Exists(script)) throw new FileNotFoundException("Hittar inte lemmatize.py", script);

        Console.WriteLine("Lemmatiserar meningar (spaCy)…");
        await ProcessRunner.RunAsync(python, [script, "sentences", work.Pairs, work.Tokens]);

        if (File.Exists(work.FrequencyList))
        {
            Console.WriteLine("Lemmatiserar frekvenslistan…");
            await ProcessRunner.RunAsync(python, [script, "words", work.FrequencyList, work.FormLemmas]);
        }
    }
}
