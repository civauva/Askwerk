using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>A survey created through the Public API keeps its caller and Idempotency-Key (AWK-125).</summary>
    public partial class SurveyIdempotencyKey : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "idempotency_key",
                table: "survey",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_survey_tenant_id_idempotency_key",
                table: "survey",
                columns: new[] { "tenant_id", "idempotency_key" },
                filter: "idempotency_key IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_survey_tenant_id_idempotency_key",
                table: "survey");

            migrationBuilder.DropColumn(
                name: "idempotency_key",
                table: "survey");
        }
    }
}
