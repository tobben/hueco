namespace Cloze.Api;

/// <summary>Cache-regler för de statiska PWA-filerna (se Program.cs). iOS Safari cachar annars service workern och skalet för hårt.</summary>
public static class PwaCache
{
    public const string Immutable = "public,max-age=31536000,immutable";
    public const string Revalidate = "no-cache";

    /// <summary>Hashade byggfiler (assets/ och workbox-*.js) får cachas för alltid. Allt annat måste valideras vid varje användning.</summary>
    public static string For(string fileName, PathString path)
    {
        if (path.StartsWithSegments("/assets")) return Immutable;
        if (fileName.StartsWith("workbox-", StringComparison.Ordinal) && fileName.EndsWith(".js", StringComparison.Ordinal)) return Immutable;
        return Revalidate;   // index.html, sw.js, push-sw.js, manifest.webmanifest, ikoner
    }
}
