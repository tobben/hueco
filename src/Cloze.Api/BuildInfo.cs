using System.Globalization;
using System.Reflection;

namespace Cloze.Api;

/// <summary>Byggtiden (UTC) som bakades in i assemblyn vid bygget (se Cloze.Api.csproj). Visas på Om-sidan.</summary>
public static class BuildInfo
{
    public static string? BuildTimeUtc { get; } = Read(typeof(BuildInfo).Assembly);

    /// <summary>Returnerar bara ett giltigt tidsstämpelvärde i normaliserat format, aldrig råtext från metadata.</summary>
    internal static string? Read(Assembly assembly)
    {
        var raw = assembly.GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "BuildTimeUtc")?.Value;
        return DateTimeOffset.TryParse(raw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var t)
            ? t.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture)
            : null;
    }
}
