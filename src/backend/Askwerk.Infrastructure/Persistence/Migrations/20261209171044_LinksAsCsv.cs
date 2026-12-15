using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>Personal links as a CSV with chosen columns (AWK-111, W63): file type, columns, separator, heading row.</summary>
    public partial class LinksAsCsv : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "heading_row",
                table: "file_delivery",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<string>(
                name: "link_columns",
                table: "file_delivery",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "links_file",
                table: "file_delivery",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "separator",
                table: "file_delivery",
                type: "character varying(2)",
                maxLength: 2,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "heading_row",
                table: "file_delivery");

            migrationBuilder.DropColumn(
                name: "link_columns",
                table: "file_delivery");

            migrationBuilder.DropColumn(
                name: "links_file",
                table: "file_delivery");

            migrationBuilder.DropColumn(
                name: "separator",
                table: "file_delivery");
        }
    }
}
