using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class MultiUser : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Words_Lemma_Form",
                table: "Words");

            migrationBuilder.DropPrimaryKey(
                name: "PK_Settings",
                table: "Settings");

            migrationBuilder.DropIndex(
                name: "IX_ReviewLogs_ClientId",
                table: "ReviewLogs");

            migrationBuilder.DropIndex(
                name: "IX_ReviewLogs_ReviewedAt",
                table: "ReviewLogs");

            migrationBuilder.DropPrimaryKey(
                name: "PK_Cards",
                table: "Cards");

            migrationBuilder.DropIndex(
                name: "IX_Cards_Due",
                table: "Cards");

            // Den befintliga inställningsraden behålls: den får UserId = den oövertagna "legacy"-användaren (se nedan).

            migrationBuilder.DropColumn(
                name: "Id",
                table: "Settings");

            migrationBuilder.AddColumn<int>(
                name: "CourseId",
                table: "Words",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<Guid>(
                name: "UserId",
                table: "Settings",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000001"));

            migrationBuilder.AddColumn<int>(
                name: "CourseId",
                table: "Sentences",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<int>(
                name: "CourseId",
                table: "ReviewLogs",
                type: "integer",
                nullable: false,
                defaultValue: 1);

            migrationBuilder.AddColumn<Guid>(
                name: "UserId",
                table: "ReviewLogs",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000001"));

            migrationBuilder.AddColumn<Guid>(
                name: "UserId",
                table: "Cards",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000001"));

            migrationBuilder.AddPrimaryKey(
                name: "PK_Settings",
                table: "Settings",
                column: "UserId");

            migrationBuilder.AddPrimaryKey(
                name: "PK_Cards",
                table: "Cards",
                columns: new[] { "UserId", "ClozeId" });

            migrationBuilder.CreateTable(
                name: "Courses",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false),
                    Name = table.Column<string>(type: "text", nullable: false),
                    TargetLanguage = table.Column<string>(type: "text", nullable: false),
                    SupportLanguage = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Courses", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Users",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Email = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    PasswordHash = table.Column<string>(type: "text", nullable: true),
                    DisplayName = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    Role = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ActiveCourseId = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Users", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "RefreshTokens",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    FamilyId = table.Column<Guid>(type: "uuid", nullable: false),
                    TokenHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UsedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    RevokedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RefreshTokens", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RefreshTokens_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "UserCourses",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    CourseId = table.Column<int>(type: "integer", nullable: false),
                    EnrolledAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UserCourses", x => new { x.UserId, x.CourseId });
                    table.ForeignKey(
                        name: "FK_UserCourses_Courses_CourseId",
                        column: x => x.CourseId,
                        principalTable: "Courses",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_UserCourses_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.InsertData(
                table: "Courses",
                columns: new[] { "Id", "Name", "SupportLanguage", "TargetLanguage" },
                values: new object[] { 1, "Spanska från engelska", "en", "es" });

            migrationBuilder.InsertData(
                table: "Users",
                columns: new[] { "Id", "ActiveCourseId", "CreatedAt", "DisplayName", "Email", "PasswordHash", "Role" },
                values: new object[] { new Guid("00000000-0000-0000-0000-000000000001"), 1, new DateTime(2026, 11, 29, 0, 0, 0, 0, DateTimeKind.Utc), "", "legacy@hueco.invalid", null, "user" });

            migrationBuilder.InsertData(
                table: "UserCourses",
                columns: new[] { "CourseId", "UserId", "EnrolledAt" },
                values: new object[] { 1, new Guid("00000000-0000-0000-0000-000000000001"), new DateTime(2026, 11, 29, 0, 0, 0, 0, DateTimeKind.Utc) });

            migrationBuilder.CreateIndex(
                name: "IX_Words_CourseId_Lemma_Form",
                table: "Words",
                columns: new[] { "CourseId", "Lemma", "Form" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Sentences_CourseId",
                table: "Sentences",
                column: "CourseId");

            migrationBuilder.CreateIndex(
                name: "IX_ReviewLogs_UserId_ClientId",
                table: "ReviewLogs",
                columns: new[] { "UserId", "ClientId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ReviewLogs_UserId_ReviewedAt",
                table: "ReviewLogs",
                columns: new[] { "UserId", "ReviewedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_Cards_ClozeId",
                table: "Cards",
                column: "ClozeId");

            migrationBuilder.CreateIndex(
                name: "IX_Cards_UserId_Due",
                table: "Cards",
                columns: new[] { "UserId", "Due" });

            migrationBuilder.CreateIndex(
                name: "IX_RefreshTokens_FamilyId",
                table: "RefreshTokens",
                column: "FamilyId");

            migrationBuilder.CreateIndex(
                name: "IX_RefreshTokens_TokenHash",
                table: "RefreshTokens",
                column: "TokenHash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_RefreshTokens_UserId",
                table: "RefreshTokens",
                column: "UserId");

            migrationBuilder.CreateIndex(
                name: "IX_UserCourses_CourseId",
                table: "UserCourses",
                column: "CourseId");

            migrationBuilder.CreateIndex(
                name: "IX_Users_Email",
                table: "Users",
                column: "Email",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_Cards_Users_UserId",
                table: "Cards",
                column: "UserId",
                principalTable: "Users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_ReviewLogs_Users_UserId",
                table: "ReviewLogs",
                column: "UserId",
                principalTable: "Users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_Sentences_Courses_CourseId",
                table: "Sentences",
                column: "CourseId",
                principalTable: "Courses",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_Settings_Users_UserId",
                table: "Settings",
                column: "UserId",
                principalTable: "Users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_Words_Courses_CourseId",
                table: "Words",
                column: "CourseId",
                principalTable: "Courses",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            // Standardvärdena ovan behövs bara för att fylla befintliga rader. Ta bort dem så att en rad som
            // glömmer UserId/CourseId avvisas i stället för att tyst hamna hos legacy-användaren.
            migrationBuilder.Sql("ALTER TABLE \"Cards\" ALTER COLUMN \"UserId\" DROP DEFAULT;");
            migrationBuilder.Sql("ALTER TABLE \"ReviewLogs\" ALTER COLUMN \"UserId\" DROP DEFAULT;");
            migrationBuilder.Sql("ALTER TABLE \"ReviewLogs\" ALTER COLUMN \"CourseId\" DROP DEFAULT;");
            migrationBuilder.Sql("ALTER TABLE \"Settings\" ALTER COLUMN \"UserId\" DROP DEFAULT;");
            migrationBuilder.Sql("ALTER TABLE \"Sentences\" ALTER COLUMN \"CourseId\" DROP DEFAULT;");
            migrationBuilder.Sql("ALTER TABLE \"Words\" ALTER COLUMN \"CourseId\" DROP DEFAULT;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Cards_Users_UserId",
                table: "Cards");

            migrationBuilder.DropForeignKey(
                name: "FK_ReviewLogs_Users_UserId",
                table: "ReviewLogs");

            migrationBuilder.DropForeignKey(
                name: "FK_Sentences_Courses_CourseId",
                table: "Sentences");

            migrationBuilder.DropForeignKey(
                name: "FK_Settings_Users_UserId",
                table: "Settings");

            migrationBuilder.DropForeignKey(
                name: "FK_Words_Courses_CourseId",
                table: "Words");

            migrationBuilder.DropTable(
                name: "RefreshTokens");

            migrationBuilder.DropTable(
                name: "UserCourses");

            migrationBuilder.DropTable(
                name: "Courses");

            migrationBuilder.DropTable(
                name: "Users");

            migrationBuilder.DropIndex(
                name: "IX_Words_CourseId_Lemma_Form",
                table: "Words");

            migrationBuilder.DropPrimaryKey(
                name: "PK_Settings",
                table: "Settings");

            migrationBuilder.DropIndex(
                name: "IX_Sentences_CourseId",
                table: "Sentences");

            migrationBuilder.DropIndex(
                name: "IX_ReviewLogs_UserId_ClientId",
                table: "ReviewLogs");

            migrationBuilder.DropIndex(
                name: "IX_ReviewLogs_UserId_ReviewedAt",
                table: "ReviewLogs");

            migrationBuilder.DropPrimaryKey(
                name: "PK_Cards",
                table: "Cards");

            migrationBuilder.DropIndex(
                name: "IX_Cards_ClozeId",
                table: "Cards");

            migrationBuilder.DropIndex(
                name: "IX_Cards_UserId_Due",
                table: "Cards");

            migrationBuilder.DropColumn(
                name: "CourseId",
                table: "Words");

            migrationBuilder.DropColumn(
                name: "UserId",
                table: "Settings");

            migrationBuilder.DropColumn(
                name: "CourseId",
                table: "Sentences");

            migrationBuilder.DropColumn(
                name: "CourseId",
                table: "ReviewLogs");

            migrationBuilder.DropColumn(
                name: "UserId",
                table: "ReviewLogs");

            migrationBuilder.DropColumn(
                name: "UserId",
                table: "Cards");

            migrationBuilder.AddColumn<int>(
                name: "Id",
                table: "Settings",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddPrimaryKey(
                name: "PK_Settings",
                table: "Settings",
                column: "Id");

            migrationBuilder.AddPrimaryKey(
                name: "PK_Cards",
                table: "Cards",
                column: "ClozeId");

            migrationBuilder.InsertData(
                table: "Settings",
                columns: new[] { "Id", "MaxReviewsPerDay", "NewPerDay", "PreferredVoice", "TargetRetention", "TimeZone" },
                values: new object[] { 1, 200, 20, "es-ES-ElviraNeural", 0.90000000000000002, "Europe/Stockholm" });

            migrationBuilder.CreateIndex(
                name: "IX_Words_Lemma_Form",
                table: "Words",
                columns: new[] { "Lemma", "Form" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ReviewLogs_ClientId",
                table: "ReviewLogs",
                column: "ClientId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ReviewLogs_ReviewedAt",
                table: "ReviewLogs",
                column: "ReviewedAt");

            migrationBuilder.CreateIndex(
                name: "IX_Cards_Due",
                table: "Cards",
                column: "Due");
        }
    }
}
