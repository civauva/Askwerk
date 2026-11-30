using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class SurveyDemos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "is_demo",
                table: "survey",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "show_demos",
                table: "app_user",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            // Existing demos are marked on the next start, by their ids (W48, AWK-78); everyone keeps seeing them until they switch them off.
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "is_demo",
                table: "survey");

            migrationBuilder.DropColumn(
                name: "show_demos",
                table: "app_user");
        }
    }
}
