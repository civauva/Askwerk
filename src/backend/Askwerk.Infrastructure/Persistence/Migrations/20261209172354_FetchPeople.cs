using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>Fetch people (W62, AWK-111): Run now and the last real run on a bridge mapping, and what a people run counted.</summary>
    public partial class FetchPeople : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "people",
                table: "bridge_run",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "last_real_run_at",
                table: "bridge_mapping",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "run_requested_at",
                table: "bridge_mapping",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "people",
                table: "bridge_run");

            migrationBuilder.DropColumn(
                name: "last_real_run_at",
                table: "bridge_mapping");

            migrationBuilder.DropColumn(
                name: "run_requested_at",
                table: "bridge_mapping");
        }
    }
}
