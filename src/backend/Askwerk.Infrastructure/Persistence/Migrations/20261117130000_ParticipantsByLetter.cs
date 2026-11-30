using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ParticipantsByLetter : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_participant_survey_id_email",
                table: "participant");

            migrationBuilder.CreateIndex(
                name: "IX_participant_survey_id_email",
                table: "participant",
                columns: new[] { "survey_id", "email" },
                unique: true,
                filter: "email <> ''");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_participant_survey_id_email",
                table: "participant");

            migrationBuilder.CreateIndex(
                name: "IX_participant_survey_id_email",
                table: "participant",
                columns: new[] { "survey_id", "email" },
                unique: true);
        }
    }
}
