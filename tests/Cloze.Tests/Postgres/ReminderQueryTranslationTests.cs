using Cloze.Api.Push;
using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>
/// Utskicket provas mot SQLite, men produktion kör Postgres. Det här provet kräver ingen databas: det låter Npgsql översätta frågorna till SQL
/// (kastar om något inte går att översätta) och kontrollerar att de nödvändiga villkoren finns med.
/// </summary>
public class ReminderQueryTranslationTests
{
    private static ClozeDb Db() => new(new DbContextOptionsBuilder<ClozeDb>().UseNpgsql("Host=localhost;Database=x;Username=x;Password=x").Options);

    [Fact]
    public void The_candidate_and_due_card_queries_translate_to_postgres_sql()
    {
        using var db = Db();
        var candidates = ReminderDispatcher.CandidateQuery(db).ToQueryString();
        Assert.Contains("\"Enabled\"", candidates);
        Assert.Contains("\"EmailVerifiedAt\" IS NOT NULL", candidates);
        Assert.Contains("\"PushSubscriptions\"", candidates);
        Assert.Contains("COALESCE", candidates);

        var due = ReminderDispatcher.DueCards(db, Guid.NewGuid(), DateTime.UtcNow, 1).Take(200).ToQueryString();
        Assert.Contains("\"Due\" <=", due);
        Assert.Contains("\"HiddenClozes\"", due);
        Assert.Contains("\"Disabled\"", due);
        Assert.Contains("\"RetiredAt\" IS NULL", due);
    }
}
