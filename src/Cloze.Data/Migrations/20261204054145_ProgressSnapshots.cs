using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class ProgressSnapshots : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ProgressSnapshots",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    CourseId = table.Column<int>(type: "integer", nullable: false),
                    Date = table.Column<DateOnly>(type: "date", nullable: false),
                    KnownLemmas = table.Column<int>(type: "integer", nullable: false),
                    EstimatedVocab = table.Column<int>(type: "integer", nullable: false),
                    CoveragePct = table.Column<double>(type: "double precision", nullable: true),
                    RetentionPct = table.Column<int>(type: "integer", nullable: true),
                    StudyMinutes = table.Column<double>(type: "double precision", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ProgressSnapshots", x => new { x.UserId, x.CourseId, x.Date });
                    table.ForeignKey(
                        name: "FK_ProgressSnapshots_Courses_CourseId",
                        column: x => x.CourseId,
                        principalTable: "Courses",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_ProgressSnapshots_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ProgressSnapshots_CourseId",
                table: "ProgressSnapshots",
                column: "CourseId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ProgressSnapshots");
        }
    }
}
