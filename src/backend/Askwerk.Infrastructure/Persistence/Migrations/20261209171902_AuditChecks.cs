// SPDX-License-Identifier: AGPL-3.0-only
using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// The last integrity check of each audit chain (W64, AWK-112). An organisation reads and records only its own
    /// chain's check; the installation's (no tenant) is written by the owner role, which the policy does not bind.
    /// </summary>
    public partial class AuditChecks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "audit_check",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: true),
                    checked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    entries = table.Column<int>(type: "integer", nullable: false),
                    broken_at = table.Column<long>(type: "bigint", nullable: true),
                    told_about = table.Column<long>(type: "bigint", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_audit_check", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_audit_check_tenant_id",
                table: "audit_check",
                column: "tenant_id",
                unique: true)
                .Annotation("Npgsql:NullsDistinct", false);
            migrationBuilder.Sql("""
                GRANT SELECT, INSERT, UPDATE ON audit_check TO askwerk_app;
                ALTER TABLE audit_check ENABLE ROW LEVEL SECURITY;
                CREATE POLICY audit_check_own ON audit_check
                  USING (tenant_id::text = current_setting('askwerk.tenant_id', true))
                  WITH CHECK (tenant_id::text = current_setting('askwerk.tenant_id', true));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "audit_check");
        }
    }
}
