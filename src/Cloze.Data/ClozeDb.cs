using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace Cloze.Data;

public class ClozeDb(DbContextOptions<ClozeDb> options) : DbContext(options)
{
    public DbSet<Sentence> Sentences => Set<Sentence>();
    public DbSet<Word> Words => Set<Word>();
    public DbSet<Cloze> Clozes => Set<Cloze>();
    public DbSet<Card> Cards => Set<Card>();
    public DbSet<ReviewLog> ReviewLogs => Set<ReviewLog>();
    public DbSet<AppSettings> Settings => Set<AppSettings>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Sentence>(e =>
        {
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.AudioUrl).HasMaxLength(500);
        });

        b.Entity<Word>(e =>
        {
            e.HasIndex(x => new { x.Lemma, x.Form }).IsUnique();
            e.HasIndex(x => x.FrequencyRank);
        });

        b.Entity<Cloze>(e =>
        {
            e.HasOne(x => x.Sentence).WithMany().HasForeignKey(x => x.SentenceId);
            e.HasOne(x => x.Word).WithMany().HasForeignKey(x => x.WordId);
            e.HasIndex(x => new { x.Collection, x.Rank });
            e.HasIndex(x => new { x.SentenceId, x.Collection }).IsUnique();

            // Portabel (Postgres och Sqlite i testerna): distraktorerna lagras som JSON-text.
            var comparer = new ValueComparer<List<string>>(
                (a, c) => a != null && c != null && a.SequenceEqual(c),
                v => v.Aggregate(0, (h, s) => HashCode.Combine(h, s.GetHashCode())),
                v => v.ToList());
            e.Property(x => x.Distractors)
                .HasConversion(
                    v => JsonSerializer.Serialize(v, (JsonSerializerOptions?)null),
                    v => JsonSerializer.Deserialize<List<string>>(v, (JsonSerializerOptions?)null) ?? new List<string>())
                .Metadata.SetValueComparer(comparer);
        });

        b.Entity<Card>(e =>
        {
            e.HasKey(x => x.ClozeId);
            e.HasOne(x => x.Cloze).WithOne().HasForeignKey<Card>(x => x.ClozeId);
            e.HasIndex(x => x.Due);
        });

        b.Entity<ReviewLog>(e =>
        {
            e.HasIndex(x => x.ReviewedAt);
            e.HasIndex(x => x.ClientId).IsUnique();
            e.HasIndex(x => x.ClozeId);
        });

        b.Entity<AppSettings>(e =>
        {
            e.Property(x => x.Id).ValueGeneratedNever();
            e.HasData(new AppSettings());
        });
    }
}
