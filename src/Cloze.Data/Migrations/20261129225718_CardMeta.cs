using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Cloze.Data.Migrations
{
    /// <inheritdoc />
    public partial class CardMeta : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "Disabled",
                table: "Clozes",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "CardNotes",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    ClozeId = table.Column<long>(type: "bigint", nullable: false),
                    Text = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CardNotes", x => new { x.UserId, x.ClozeId });
                    table.ForeignKey(
                        name: "FK_CardNotes_Clozes_ClozeId",
                        column: x => x.ClozeId,
                        principalTable: "Clozes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_CardNotes_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "HiddenClozes",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    ClozeId = table.Column<long>(type: "bigint", nullable: false),
                    HiddenAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HiddenClozes", x => new { x.UserId, x.ClozeId });
                    table.ForeignKey(
                        name: "FK_HiddenClozes_Clozes_ClozeId",
                        column: x => x.ClozeId,
                        principalTable: "Clozes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_HiddenClozes_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "SentenceReports",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    ClozeId = table.Column<long>(type: "bigint", nullable: false),
                    Reason = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    Comment = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Resolved = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SentenceReports", x => x.Id);
                    table.ForeignKey(
                        name: "FK_SentenceReports_Clozes_ClozeId",
                        column: x => x.ClozeId,
                        principalTable: "Clozes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_SentenceReports_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_CardNotes_ClozeId",
                table: "CardNotes",
                column: "ClozeId");

            migrationBuilder.CreateIndex(
                name: "IX_HiddenClozes_ClozeId",
                table: "HiddenClozes",
                column: "ClozeId");

            migrationBuilder.CreateIndex(
                name: "IX_SentenceReports_ClozeId_Resolved",
                table: "SentenceReports",
                columns: new[] { "ClozeId", "Resolved" });

            migrationBuilder.CreateIndex(
                name: "IX_SentenceReports_UserId_CreatedAt",
                table: "SentenceReports",
                columns: new[] { "UserId", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CardNotes");

            migrationBuilder.DropTable(
                name: "HiddenClozes");

            migrationBuilder.DropTable(
                name: "SentenceReports");

            migrationBuilder.DropColumn(
                name: "Disabled",
                table: "Clozes");
        }
    }
}
