using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class ForgivingGrading : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Accents",
                table: "Settings",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "forgiving");

            migrationBuilder.CreateTable(
                name: "ClozeAlternatives",
                columns: table => new
                {
                    ClozeId = table.Column<long>(type: "bigint", nullable: false),
                    Form = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    Source = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ClozeAlternatives", x => new { x.ClozeId, x.Form });
                    table.ForeignKey(
                        name: "FK_ClozeAlternatives_Clozes_ClozeId",
                        column: x => x.ClozeId,
                        principalTable: "Clozes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "KnownForms",
                columns: table => new
                {
                    CourseId = table.Column<int>(type: "integer", nullable: false),
                    Form = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_KnownForms", x => new { x.CourseId, x.Form });
                    table.ForeignKey(
                        name: "FK_KnownForms_Courses_CourseId",
                        column: x => x.CourseId,
                        principalTable: "Courses",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_SentenceReports_UserId_ClozeId_Comment",
                table: "SentenceReports",
                columns: new[] { "UserId", "ClozeId", "Comment" },
                unique: true,
                filter: "\"Reason\" = 'alternative-answer'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ClozeAlternatives");

            migrationBuilder.DropTable(
                name: "KnownForms");

            migrationBuilder.DropIndex(
                name: "IX_SentenceReports_UserId_ClozeId_Comment",
                table: "SentenceReports");

            migrationBuilder.DropColumn(
                name: "Accents",
                table: "Settings");
        }
    }
}
