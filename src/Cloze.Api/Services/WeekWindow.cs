namespace Cloze.Api.Services;

/// <summary>
/// En vecka, måndag till söndag, i användarens tidszon (ADR 0018; samma veckogräns som <c>perWeek</c> i /stats). Gränserna är lokala midnätter
/// omräknade till UTC med <see cref="DayWindow.StartOfDayUtc"/>, så en vecka med sommartidsbyte är 167 eller 169 timmar lång och ingen svarstid
/// hamnar i fel vecka. <paramref name="Offset"/> är 0 (pågående), -1 (förra) eller -2.
/// </summary>
public sealed record WeekWindow(int Offset, DateOnly Monday, DateOnly Sunday, DateTime StartUtc, DateTime EndUtc, DateTime PrevStartUtc)
{
    public const int MinOffset = -2;

    public static bool IsValidOffset(int offset) => offset is <= 0 and >= MinOffset;

    /// <summary>Måndagen i den ISO-vecka som <paramref name="day"/> ligger i.</summary>
    public static DateOnly MondayOf(DateOnly day) => day.AddDays(-(((int)day.DayOfWeek + 6) % 7));

    public static WeekWindow For(DayWindow window, int offset)
    {
        var monday = MondayOf(window.Today).AddDays(7 * offset);
        return new WeekWindow(offset, monday, monday.AddDays(6), window.StartOfDayUtc(monday), window.StartOfDayUtc(monday.AddDays(7)), window.StartOfDayUtc(monday.AddDays(-7)));
    }
}
