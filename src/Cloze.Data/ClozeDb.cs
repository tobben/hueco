using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace Cloze.Data;

/// <summary>
/// Innehåll (<see cref="Sentence"/>, <see cref="Word"/>, <see cref="Cloze"/>) är globalt. Användardata
/// (<see cref="Card"/>, <see cref="ReviewLog"/>, <see cref="AppSettings"/>) filtreras automatiskt på den inloggade
/// användaren, så att en glömd <c>Where</c> aldrig kan läcka en annan användares data. Utan inloggad användare
/// (importen, migrationer) matchar filtret ingenting; använd <c>IgnoreQueryFilters()</c> där det behövs.
/// </summary>
public class ClozeDb(DbContextOptions<ClozeDb> options, ICurrentUser? currentUser = null) : DbContext(options)
{
    public DbSet<Course> Courses => Set<Course>();
    public DbSet<User> Users => Set<User>();
    public DbSet<UserCourse> UserCourses => Set<UserCourse>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<EmailToken> EmailTokens => Set<EmailToken>();
    public DbSet<Sentence> Sentences => Set<Sentence>();
    public DbSet<Word> Words => Set<Word>();
    public DbSet<Cloze> Clozes => Set<Cloze>();
    public DbSet<ClozeAlternative> ClozeAlternatives => Set<ClozeAlternative>();
    public DbSet<KnownForm> KnownForms => Set<KnownForm>();
    public DbSet<LemmaFrequency> LemmaFrequencies => Set<LemmaFrequency>();
    public DbSet<WordGloss> WordGlosses => Set<WordGloss>();
    public DbSet<Card> Cards => Set<Card>();
    public DbSet<ReviewLog> ReviewLogs => Set<ReviewLog>();
    public DbSet<PlacementResult> PlacementResults => Set<PlacementResult>();
    public DbSet<CardNote> CardNotes => Set<CardNote>();
    public DbSet<HiddenCloze> HiddenClozes => Set<HiddenCloze>();
    public DbSet<SentenceReport> SentenceReports => Set<SentenceReport>();
    public DbSet<Feedback> Feedbacks => Set<Feedback>();
    public DbSet<Explanation> Explanations => Set<Explanation>();
    public DbSet<LlmUsage> LlmUsages => Set<LlmUsage>();
    public DbSet<AppSettings> Settings => Set<AppSettings>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();
    public DbSet<ReminderPreference> ReminderPreferences => Set<ReminderPreference>();
    public DbSet<UserWord> UserWords => Set<UserWord>();
    public DbSet<ProgressSnapshot> ProgressSnapshots => Set<ProgressSnapshot>();

    // Läses av query-filtren och räknas om per fråga (EF behandlar det som en parameter).
    public Guid CurrentUserId => currentUser?.UserId ?? Guid.Empty;

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Course>(e =>
        {
            e.Property(x => x.Id).ValueGeneratedNever();
            e.HasData(new Course { Id = Course.SpanishFromEnglishId, Name = "Spanska från engelska", TargetLanguage = "es", SupportLanguage = "en" });
        });

        b.Entity<User>(e =>
        {
            e.HasIndex(x => x.Email).IsUnique();
            e.Property(x => x.Email).HasMaxLength(254);
            e.Property(x => x.DisplayName).HasMaxLength(80);
            e.Property(x => x.Role).HasMaxLength(20);
            // Den oövertagna användaren som äger data från tiden före konton.
            e.HasData(new User
            {
                Id = User.LegacyId,
                Email = User.LegacyEmail,
                DisplayName = "",
                Role = Roles.User,
                CreatedAt = new DateTime(2026, 11, 29, 0, 0, 0, DateTimeKind.Utc),
                ActiveCourseId = Course.SpanishFromEnglishId,
                SessionsValidFrom = new DateTime(2026, 11, 29, 0, 0, 0, DateTimeKind.Utc),
            });
        });

        b.Entity<UserCourse>(e =>
        {
            e.HasKey(x => new { x.UserId, x.CourseId });
            e.HasOne<User>().WithMany(u => u.Courses).HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Course).WithMany().HasForeignKey(x => x.CourseId);
            e.HasData(new UserCourse
            {
                UserId = User.LegacyId,
                CourseId = Course.SpanishFromEnglishId,
                EnrolledAt = new DateTime(2026, 11, 29, 0, 0, 0, DateTimeKind.Utc),
            });
        });

        b.Entity<RefreshToken>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => x.FamilyId);
            e.Property(x => x.TokenHash).HasMaxLength(64);
        });

        b.Entity<EmailToken>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => new { x.UserId, x.Purpose });
            e.Property(x => x.TokenHash).HasMaxLength(64);
            e.Property(x => x.Purpose).HasMaxLength(30);
            e.Property(x => x.NewEmail).HasMaxLength(254);
        });

        b.Entity<Sentence>(e =>
        {
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.AudioUrl).HasMaxLength(500);
            e.HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId);
            e.HasIndex(x => x.CourseId);
        });

        b.Entity<Word>(e =>
        {
            e.HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId);
            e.HasIndex(x => new { x.CourseId, x.Lemma, x.Form }).IsUnique();
            e.HasIndex(x => x.FrequencyRank);
        });

        b.Entity<Cloze>(e =>
        {
            e.HasOne(x => x.Sentence).WithMany().HasForeignKey(x => x.SentenceId);
            e.HasOne(x => x.Word).WithMany().HasForeignKey(x => x.WordId);
            e.HasIndex(x => new { x.Collection, x.Rank });
            e.HasIndex(x => new { x.SentenceId, x.Collection }).IsUnique();
            e.Property(x => x.GrammarTag).HasMaxLength(30);
            e.Property(x => x.Morph).HasMaxLength(100);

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

        b.Entity<ClozeAlternative>(e =>
        {
            e.HasKey(x => new { x.ClozeId, x.Form });
            e.HasOne<Cloze>().WithMany().HasForeignKey(x => x.ClozeId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Form).HasMaxLength(60);
            e.Property(x => x.Source).HasMaxLength(10);
        });

        b.Entity<LemmaFrequency>(e =>
        {
            e.HasKey(x => new { x.CourseId, x.Lemma });
            e.HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId);
            e.Property(x => x.Lemma).HasMaxLength(60);
            e.HasIndex(x => new { x.CourseId, x.Rank }).IsUnique();
        });

        b.Entity<WordGloss>(e =>
        {
            e.HasKey(x => new { x.CourseId, x.Form, x.Sense });
            e.HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId);
            e.Property(x => x.Form).HasMaxLength(60);
            e.Property(x => x.Lemma).HasMaxLength(60);
            e.Property(x => x.PartOfSpeech).HasMaxLength(20);
            e.Property(x => x.Gender).HasMaxLength(4);
            e.Property(x => x.Relation).HasMaxLength(60);
            // Samma portabla lagring som distraktorerna: JSON-text (Postgres och SQLite i testerna).
            var comparer = new ValueComparer<List<string>>(
                (a, c) => a != null && c != null && a.SequenceEqual(c),
                v => v.Aggregate(0, (h, s) => HashCode.Combine(h, s.GetHashCode())),
                v => v.ToList());
            e.Property(x => x.Glosses)
                .HasConversion(
                    v => JsonSerializer.Serialize(v, (JsonSerializerOptions?)null),
                    v => JsonSerializer.Deserialize<List<string>>(v, (JsonSerializerOptions?)null) ?? new List<string>())
                .Metadata.SetValueComparer(comparer);
        });

        b.Entity<KnownForm>(e =>
        {
            e.HasKey(x => new { x.CourseId, x.Form });
            e.HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId);
            e.Property(x => x.Form).HasMaxLength(60);
        });

        b.Entity<Card>(e =>
        {
            e.HasKey(x => new { x.UserId, x.ClozeId });
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Cloze).WithMany().HasForeignKey(x => x.ClozeId);
            e.HasIndex(x => new { x.UserId, x.Due });
            e.Property(x => x.Version).IsConcurrencyToken();
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<ReviewLog>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.UserId, x.ReviewedAt });
            e.HasIndex(x => new { x.UserId, x.ClientId }).IsUnique();
            e.HasIndex(x => x.ClozeId);
            e.Property(x => x.ErrorKind).HasMaxLength(16);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<CardNote>(e =>
        {
            e.HasKey(x => new { x.UserId, x.ClozeId });
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Cloze>().WithMany().HasForeignKey(x => x.ClozeId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Text).HasMaxLength(500);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<HiddenCloze>(e =>
        {
            e.HasKey(x => new { x.UserId, x.ClozeId });
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Cloze>().WithMany().HasForeignKey(x => x.ClozeId).OnDelete(DeleteBehavior.Cascade);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<SentenceReport>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Cloze>().WithMany().HasForeignKey(x => x.ClozeId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.ClozeId, x.Resolved });
            e.HasIndex(x => new { x.UserId, x.CreatedAt });
            e.Property(x => x.Reason).HasMaxLength(30);
            e.Property(x => x.Comment).HasMaxLength(300);
            // En rapport per användare, lucka och svar (skydd mot att fylla adminlistan med samma önskemål).
            e.HasIndex(x => new { x.UserId, x.ClozeId, x.Comment }).IsUnique().HasFilter("\"Reason\" = 'alternative-answer'");
        });

        b.Entity<Feedback>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.Handled, x.CreatedAt });
            e.HasIndex(x => new { x.UserId, x.CreatedAt });
            e.Property(x => x.Kind).HasMaxLength(10);
            e.Property(x => x.Message).HasMaxLength(Feedback.MaxMessageLength);
            e.Property(x => x.Context).HasMaxLength(1000);
        });

        b.Entity<Explanation>(e =>
        {
            e.HasOne<Cloze>().WithMany().HasForeignKey(x => x.ClozeId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.ClozeId, x.Language }).IsUnique();
            e.Property(x => x.Language).HasMaxLength(8);
            e.Property(x => x.Model).HasMaxLength(60);
        });

        b.Entity<LlmUsage>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.UserId, x.Kind, x.At });
            e.Property(x => x.Kind).HasMaxLength(20);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<PlacementResult>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.UserId, x.CourseId, x.TakenAt });
            e.Property(x => x.Cefr).HasMaxLength(4);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<AppSettings>(e =>
        {
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).ValueGeneratedNever();
            e.Property(x => x.WeeklyDays).HasDefaultValue(4);   // befintliga rader får veckomålet 4
            e.Property(x => x.GoalTheme).HasMaxLength(16);
            e.Property(x => x.Dialect).HasMaxLength(8);
            e.HasOne<User>().WithOne().HasForeignKey<AppSettings>(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Accents).HasMaxLength(10).HasDefaultValue("forgiving");
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<PushSubscription>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => x.Endpoint).IsUnique();   // en enhet tillhör en användare i taget
            e.HasIndex(x => x.UserId);
            e.Property(x => x.Kind).HasMaxLength(10);
            e.Property(x => x.Endpoint).HasMaxLength(2000);
            e.Property(x => x.P256dh).HasMaxLength(200);
            e.Property(x => x.Auth).HasMaxLength(100);
            e.Property(x => x.UserAgent).HasMaxLength(200);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<ReminderPreference>(e =>
        {
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).ValueGeneratedNever();
            e.HasOne<User>().WithOne().HasForeignKey<ReminderPreference>(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => x.Enabled);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<UserWord>(e =>
        {
            e.HasKey(x => new { x.UserId, x.CourseId, x.Lemma });
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId);
            e.Property(x => x.Lemma).HasMaxLength(60);
            e.Property(x => x.Form).HasMaxLength(64);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });

        b.Entity<ProgressSnapshot>(e =>
        {
            e.HasKey(x => new { x.UserId, x.CourseId, x.Date });
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Course>().WithMany().HasForeignKey(x => x.CourseId);
            e.HasQueryFilter(x => x.UserId == CurrentUserId);
        });
    }
}
