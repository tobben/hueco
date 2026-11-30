using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class GrammarTracks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "GrammarTag",
                table: "Clozes",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Morph",
                table: "Clozes",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "GrammarTag",
                table: "Clozes");

            migrationBuilder.DropColumn(
                name: "Morph",
                table: "Clozes");
        }
    }
}
