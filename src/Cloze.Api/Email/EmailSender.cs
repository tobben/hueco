using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Options;

namespace Cloze.Api.Email;

public class EmailOptions
{
    public const string Section = "Email";

    /// <summary>"log" skriver mejlet (med länken!) i loggen och är bara till för utveckling. "smtp" skickar på riktigt.</summary>
    public string Provider { get; set; } = "";
    public string From { get; set; } = "Hueco <no-reply@localhost>";
    public string SmtpHost { get; set; } = "";
    public int SmtpPort { get; set; } = 587;
    public string SmtpUser { get; set; } = "";
    public string SmtpPassword { get; set; } = "";
    public bool SmtpStartTls { get; set; } = true;

    /// <summary>
    /// Tillåt <c>log</c> i Production. Av som standard: länkar för verifiering och lösenordsåterställning är hemligheter och
    /// hamnar annars i API-loggen. Slå bara på för ett prov där du själv läser loggen.
    /// </summary>
    public bool AllowLogProviderInProduction { get; set; }

    /// <summary>
    /// Adress som får en sammanfattning när ny feedback kommit in (Email__AdminNotify). Tom = av, som standard. Högst ett mejl per timme,
    /// bara antal per sort och en länk till appen: aldrig någons text, namn eller e-postadress.
    /// </summary>
    public string AdminNotify { get; set; } = "";
}

public record EmailMessage(string To, string Subject, string Body);

public interface IEmailSender
{
    Task SendAsync(EmailMessage message, CancellationToken ct);
}

/// <summary>Skriver mejlet i loggen. Länkarna är hemligheter, så använd aldrig detta i produktion.</summary>
public sealed class LogEmailSender(ILogger<LogEmailSender> log) : IEmailSender
{
    public Task SendAsync(EmailMessage m, CancellationToken ct)
    {
        log.LogWarning("E-POST (log-läge) till {To}\nÄmne: {Subject}\n{Body}", m.To, m.Subject, m.Body);
        return Task.CompletedTask;
    }
}

public sealed class SmtpEmailSender(IOptions<EmailOptions> options) : IEmailSender
{
    public async Task SendAsync(EmailMessage m, CancellationToken ct)
    {
        var o = options.Value;
        using var client = new SmtpClient(o.SmtpHost, o.SmtpPort) { EnableSsl = o.SmtpStartTls };
        if (!string.IsNullOrEmpty(o.SmtpUser)) client.Credentials = new NetworkCredential(o.SmtpUser, o.SmtpPassword);
        using var mail = new MailMessage { From = new MailAddress(o.From), Subject = m.Subject, Body = m.Body, IsBodyHtml = false };
        mail.To.Add(m.To);
        await client.SendMailAsync(mail, ct);
    }
}

/// <summary>
/// Svenska mejltexter. Länkarna pekar på appen, som själv anropar API:t. Mejlen skickas till en adress som kan tillhöra någon annan
/// än den som skrev in den (registrering, byte av adress) och innehåller därför ALDRIG användarens visningsnamn: fritext från en
/// angripare ska inte kunna komma ut under vår avsändare. Parametern <c>name</c> finns kvar bara så att anropen är oförändrade
/// och ignoreras med avsikt.
/// </summary>
public static class EmailTemplates
{
    public static EmailMessage VerifyEmail(string to, string name, string link) => new(to, "Bekräfta din e-postadress",
        $"{Hello}\n\nBekräfta din e-postadress för Hueco genom att öppna länken:\n{link}\n\nLänken gäller i 48 timmar. Har du inte skapat ett konto kan du bortse från mejlet.");

    public static EmailMessage ResetPassword(string to, string name, string link) => new(to, "Återställ ditt lösenord",
        $"{Hello}\n\nDu (eller någon annan) har bett om att återställa lösenordet för ditt Hueco-konto. Öppna länken för att välja ett nytt:\n{link}\n\nLänken gäller i 2 timmar och kan bara användas en gång. Har du inte bett om detta kan du bortse från mejlet. Ditt lösenord ändras inte.");

    public static EmailMessage ConfirmNewEmail(string to, string name, string link) => new(to, "Bekräfta din nya e-postadress",
        $"{Hello}\n\nÖppna länken för att byta e-postadress för ditt Hueco-konto till den här:\n{link}\n\nLänken gäller i 2 timmar. Har du inte bett om bytet kan du bortse från mejlet.");

    private const string Hello = "Hej!";
}
