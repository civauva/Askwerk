// SPDX-License-Identifier: AGPL-3.0-only
using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Results overviews kept ready (AWK-122): one row per survey and status with its aggregates, so the overview of a
    /// survey with 1 M responses opens at once. An organisation reads and writes only its own.
    /// </summary>
    public partial class ResultsSummary : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "results_summary",
                columns: table => new
                {
                    survey_id = table.Column<Guid>(type: "uuid", nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    version = table.Column<int>(type: "integer", nullable: false),
                    change_seq = table.Column<long>(type: "bigint", nullable: false),
                    responses = table.Column<int>(type: "integer", nullable: false),
                    computed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    seconds = table.Column<double>(type: "double precision", nullable: false),
                    payload = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_results_summary", x => new { x.survey_id, x.status });
                    table.ForeignKey(
                        name: "FK_results_summary_survey_survey_id",
                        column: x => x.survey_id,
                        principalTable: "survey",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });
            migrationBuilder.Sql("""
                GRANT SELECT, INSERT, UPDATE, DELETE ON results_summary TO askwerk_app;
                ALTER TABLE results_summary ENABLE ROW LEVEL SECURITY;
                CREATE POLICY results_summary_tenant ON results_summary
                  USING (tenant_id::text = current_setting('askwerk.tenant_id', true))
                  WITH CHECK (tenant_id::text = current_setting('askwerk.tenant_id', true));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "results_summary");
        }
    }
}
