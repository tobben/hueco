using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class WordGlossesAndCoverage : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "FrequencyCount",
                table: "Words",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.CreateTable(
                name: "LemmaFrequencies",
                columns: table => new
                {
                    CourseId = table.Column<int>(type: "integer", nullable: false),
                    Lemma = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    Rank = table.Column<int>(type: "integer", nullable: false),
                    Count = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LemmaFrequencies", x => new { x.CourseId, x.Lemma });
                    table.ForeignKey(
                        name: "FK_LemmaFrequencies_Courses_CourseId",
                        column: x => x.CourseId,
                        principalTable: "Courses",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "WordGlosses",
                columns: table => new
                {
                    CourseId = table.Column<int>(type: "integer", nullable: false),
                    Form = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    Sense = table.Column<int>(type: "integer", nullable: false),
                    Lemma = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    PartOfSpeech = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Gender = table.Column<string>(type: "character varying(4)", maxLength: 4, nullable: true),
                    Glosses = table.Column<string>(type: "text", nullable: false),
                    Relation = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: true),
                    Rank = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WordGlosses", x => new { x.CourseId, x.Form, x.Sense });
                    table.ForeignKey(
                        name: "FK_WordGlosses_Courses_CourseId",
                        column: x => x.CourseId,
                        principalTable: "Courses",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_LemmaFrequencies_CourseId_Rank",
                table: "LemmaFrequencies",
                columns: new[] { "CourseId", "Rank" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "LemmaFrequencies");

            migrationBuilder.DropTable(
                name: "WordGlosses");

            migrationBuilder.DropColumn(
                name: "FrequencyCount",
                table: "Words");
        }
    }
}
