namespace Cloze.Api.Services;

/// <summary>Dygnsgränser i användarens tidszon. "Idag" börjar vid lokal midnatt, inte UTC-midnatt.</summary>
public sealed class DayWindow
{
    private DayWindow(TimeZoneInfo zone, DateTime nowUtc)
    {
        Zone = zone;
        Today = ToLocalDate(nowUtc);
        TodayStartUtc = StartOfDayUtc(Today);
        TomorrowStartUtc = StartOfDayUtc(Today.AddDays(1));
        DayAfterTomorrowStartUtc = StartOfDayUtc(Today.AddDays(2));
    }

    public TimeZoneInfo Zone { get; }
    public DateOnly Today { get; }
    public DateTime TodayStartUtc { get; }
    public DateTime TomorrowStartUtc { get; }
    public DateTime DayAfterTomorrowStartUtc { get; }

    public static DayWindow For(string timeZoneId, DateTime nowUtc)
    {
        TimeZoneInfo zone;
        try { zone = TimeZoneInfo.FindSystemTimeZoneById(timeZoneId); }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException) { zone = TimeZoneInfo.Utc; }
        return new DayWindow(zone, nowUtc);
    }

    public static bool IsValidZone(string id)
    {
        try { TimeZoneInfo.FindSystemTimeZoneById(id); return true; }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException) { return false; }
    }

    public DateOnly ToLocalDate(DateTime utc)
    {
        var u = DateTime.SpecifyKind(utc, DateTimeKind.Utc);
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(u, Zone));
    }

    public DateTime StartOfDayUtc(DateOnly date)
    {
        var local = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        if (Zone.IsInvalidTime(local)) local = local.AddHours(1);
        return TimeZoneInfo.ConvertTimeToUtc(local, Zone);
    }
}
