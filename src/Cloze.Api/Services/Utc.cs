namespace Cloze.Api.Services;

internal static class Utc
{
    /// <summary>Databasen kan lämna tillbaka Unspecified; ge alltid ut UTC så att JSON får ett Z.</summary>
    public static DateTime Of(DateTime d) => DateTime.SpecifyKind(d, DateTimeKind.Utc);
}
