// SPDX-License-Identifier: AGPL-3.0-only
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Privacy (W65, AWK-113): how long an organisation keeps responses, and whether an invited person finished an
    /// anonymous survey (only that, never which response).
    /// </summary>
    public partial class Privacy : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "keep_responses_months",
                table: "tenant",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "answered",
                table: "participant",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "keep_responses_months",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "answered",
                table: "participant");
        }
    }
}
