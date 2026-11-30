using System.Text.Json;
using Cloze.Api.Services;

namespace Cloze.Api.Push;

public enum ReminderDecision
{
    /// <summary>Tiden har passerat och inget talar emot: skicka.</summary>
    Send,
    /// <summary>Användarens tid har inte kommit (lokal tid).</summary>
    NotYet,
    /// <summary>Tiden passerade för länge sedan (servern låg nere): hellre ingen påminnelse än en sen.</summary>
    TooLate,
    /// <summary>Tyst läge: <c>PausedUntil</c> är i dag eller senare.</summary>
    Paused,
    /// <summary>Dagens påminnelse är redan avgjord (skickad eller avstyrd).</summary>
    AlreadyHandledToday,
}

/// <summary>
/// Schemaläggningsreglerna (ADR 0013) som ren funktion av tid, tidszon och användarens val, så att tidszon och sommartid kan provas utan databas.
/// Sommartid sköts av tidszonen: en lokal tid som inte finns (vårens hopp) skickas vid första minuten efter hoppet, en som finns två gånger
/// (höstens) skickas bara en gång, tack vare <c>LastSentOn</c>.
/// </summary>
public static class ReminderRules
{
    /// <summary>Hur länge efter vald tid en påminnelse ännu får skickas (efter ett driftstopp). Därefter hoppas dagen över.</summary>
    public const int CatchUpMinutes = 180;

    public static ReminderDecision Evaluate(DateTime nowUtc, string timeZoneId, int localMinute, DateOnly? pausedUntil, DateOnly? lastSentOn, out DateOnly today)
    {
        var window = DayWindow.For(timeZoneId, nowUtc);
        today = window.Today;
        if (lastSentOn == today) return ReminderDecision.AlreadyHandledToday;
        if (pausedUntil is { } p && p >= today) return ReminderDecision.Paused;
        var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc), window.Zone);
        var minute = local.Hour * 60 + local.Minute;
        if (minute < localMinute) return ReminderDecision.NotYet;
        if (minute >= localMinute + CatchUpMinutes) return ReminderDecision.TooLate;
        return ReminderDecision.Send;
    }
}

/// <summary>Meddelandet i notisen: vänligt, kort, svenska. Bara antalet förfallna kort, inget som identifierar användaren. Nyttolasten krypteras ändå end-to-end.</summary>
public static class ReminderMessage
{
    public const string Title = "Hueco";

    public static string Body(int due, DateOnly today)
    {
        if (due <= 0)
        {
            string[] none = ["Dags för dagens spanska. Ta en kort runda?", "En liten runda spanska i dag? Det tar bara några minuter.", "Hola! Dags för lite spanska."];
            return none[today.DayNumber % none.Length];
        }
        var cards = due == 1 ? "1 kort väntar" : $"{due} kort väntar";
        string[] some = [$"{cards} på repetition. Ta en kort runda?", $"{cards} på dig. Dags för dagens spanska!", $"Dags att repetera: {cards}."];
        return some[today.DayNumber % some.Length];
    }

    /// <summary>JSON som service workern (<c>push-sw.js</c>) visar. <c>url</c> är en sökväg i appen: Hem, där rundan startas med ett tryck.</summary>
    public static byte[] Payload(int due, DateOnly today) =>
        JsonSerializer.SerializeToUtf8Bytes(new { title = Title, body = Body(due, today), url = "/" });
}
