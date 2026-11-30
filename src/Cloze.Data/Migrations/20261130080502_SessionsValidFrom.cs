using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class SessionsValidFrom : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "SessionsValidFrom",
                table: "Users",
                type: "timestamp with time zone",
                nullable: false,
                // Befintliga rader får ett datum långt före alla utfärdade tokens (gamla access-tokens utan iat avvisas ändå, och klienten förnyar med sin refresh-token).
                defaultValue: new DateTime(2026, 11, 29, 0, 0, 0, 0, DateTimeKind.Utc));

            migrationBuilder.UpdateData(
                table: "Users",
                keyColumn: "Id",
                keyValue: new Guid("00000000-0000-0000-0000-000000000001"),
                column: "SessionsValidFrom",
                value: new DateTime(2026, 11, 29, 0, 0, 0, 0, DateTimeKind.Utc));
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SessionsValidFrom",
                table: "Users");
        }
    }
}
