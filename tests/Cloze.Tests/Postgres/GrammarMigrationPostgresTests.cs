using Cloze.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Xunit;

namespace Cloze.Tests.Postgres;

/// <summary>
/// Migreringen GrammarTracks (ADR 0011) mot en riktig Postgres: två nullable kolumner utan default, så att befintliga rader fungerar oförändrade,
/// och det unika indexet (mening, samling) låter en mening ligga i en frekvenssamling och i en grammatiksamling.
/// </summary>
public class GrammarMigrationPostgresTests
{
    [SkippableFact]
    public async Task Existing_clozes_get_null_tag_and_morph_and_keep_working_after_the_migration()
    {
        Skip.If(PgDatabase.Admin is null, "HUECO_TEST_PG är inte satt");
        using var pg = new PgDatabase();
        var options = new DbContextOptionsBuilder<ClozeDb>().UseNpgsql(pg.ConnectionString).Options;

        // 1. Schemat som det var före grammatikspåren, med en lucka och ett kort.
        await using (var db = new ClozeDb(options))
            await db.GetService<IMigrator>().MigrateAsync("WeeklyDays");
        PgDatabase.Exec(pg.ConnectionString, """
            INSERT INTO "Sentences" ("Id","Text","Translation","TranslationId","AuthorEs","AuthorEn","License","QualityScore","AudioUrl","Voice","CourseId")
              VALUES (1001,'Ayer él entró en casa.','Yesterday he came home.',5001,'a','b','CC BY 2.0 FR',3,NULL,NULL,1);
            INSERT INTO "Words" ("Id","Lemma","Form","FrequencyRank","PartOfSpeech","CourseId") VALUES (1,'casa','casa',300,'NOUN',1);
            INSERT INTO "Clozes" ("Id","SentenceId","WordId","TokenIndex","CharStart","CharLength","Answer","Distractors","Collection","Rank","Disabled")
              VALUES (1,1001,1,4,17,4,'casa','["mesa","silla","puerta"]','top-1000',300,false);
            """);

        // 2. Migrera till senaste schemat.
        await using (var db = new ClozeDb(options))
            await db.Database.MigrateAsync();

        // 3. Raden finns kvar och de nya kolumnerna är null; inga tysta standardvärden.
        await using (var db = new ClozeDb(options))
        {
            var cloze = await db.Clozes.SingleAsync();
            Assert.Equal("casa", cloze.Answer);
            Assert.Null(cloze.GrammarTag);
            Assert.Null(cloze.Morph);
        }
        var defaults = await new NpgsqlCommandRunner(pg.ConnectionString).ScalarAsync(
            """SELECT count(*) FROM information_schema.columns WHERE table_name = 'Clozes' AND column_name IN ('GrammarTag','Morph') AND (column_default IS NOT NULL OR is_nullable = 'NO')""");
        Assert.Equal(0L, defaults);

        // 4. Samma mening i en grammatiksamling, men inte två gånger i samma samling.
        await using (var db = new ClozeDb(options))
        {
            db.Words.Add(new Word { Id = 2, Lemma = "entrar", Form = "entró", FrequencyRank = 300, PartOfSpeech = "VERB" });
            await db.SaveChangesAsync();
            // Raden ovan lades in med ett eget id, så sekvensen har inte flyttats: ge nya rader egna id.
            db.Clozes.Add(new Cloze.Data.Cloze
            {
                Id = 2, SentenceId = 1001, WordId = 2, TokenIndex = 2, CharStart = 9, CharLength = 5, Answer = "entró", Distractors = ["entraba", "entra", "entrará"],
                Collection = "gram-preteritum", Rank = 1200, GrammarTag = "preteritum", Morph = "Mood=Ind|Tense=Past|Person=3|Number=Sing",
            });
            await db.SaveChangesAsync();
            Assert.Equal(2, await db.Clozes.CountAsync());
        }
        await using (var db = new ClozeDb(options))
        {
            db.Clozes.Add(new Cloze.Data.Cloze { Id = 3, SentenceId = 1001, WordId = 2, Answer = "entró", Collection = "gram-preteritum", GrammarTag = "preteritum" });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }
    }
}
