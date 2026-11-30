using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// A respondent may withdraw their own unfinished response (AWK-101, privacy notice): the app may now delete a
    /// response row of its organisation; its answers go with it (the foreign key cascades).
    /// </summary>
    public partial class ResponseWithdrawal : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("GRANT DELETE ON response TO askwerk_app;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("REVOKE DELETE ON response FROM askwerk_app;");
        }
    }
}
