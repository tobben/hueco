using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class ClozeRetired : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "RetiredAt",
                table: "Clozes",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "RetiredAt",
                table: "Clozes");
        }
    }
}
