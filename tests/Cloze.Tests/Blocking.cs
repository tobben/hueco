namespace Cloze.Tests;

/// <summary>
/// Blockerande väntan på asynkrona anrop i hjälpmetoder som inte kan vara async (<c>J(...)</c>, <c>Stats(...)</c> och liknande).
/// xUnit 2 kör testerna på en synkroniseringskontext med lika många trådar som processorkärnor, och HttpClient mot TestServer fortsätter på den
/// kontexten. Blockerar flera tester samtidigt med <c>.GetAwaiter().GetResult()</c> är alla tråd-platser upptagna och ingen kan fortsätta:
/// körningen hänger (hände på CI-körare med två kärnor men aldrig på fyra). <c>Task.Run</c> startar anropet utan kontexten, så fortsättningen
/// går på trådpoolen och väntan kan inte låsa sig. Använd alltid den här i stället för <c>.GetAwaiter().GetResult()</c> i testerna.
/// </summary>
internal static class Blocking
{
    public static T Run<T>(Func<Task<T>> f) => Task.Run(f).GetAwaiter().GetResult();
    public static void Run(Func<Task> f) => Task.Run(f).GetAwaiter().GetResult();
}
