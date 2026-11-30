using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class FileDeliveries : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "file_delivery",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    kind = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    survey_id = table.Column<Guid>(type: "uuid", nullable: false),
                    format = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    layout = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    values = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    language = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    send_invitations = table.Column<bool>(type: "boolean", nullable: false),
                    target = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    sftp_host = table.Column<string>(type: "character varying(253)", maxLength: 253, nullable: true),
                    sftp_port = table.Column<int>(type: "integer", nullable: false),
                    sftp_user = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    sftp_folder = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    sftp_secret = table.Column<string>(type: "text", nullable: true),
                    sftp_host_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    email_to = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: true),
                    schedule = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    daily_at = table.Column<TimeOnly>(type: "time without time zone", nullable: true),
                    delivered_until = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    revision = table.Column<int>(type: "integer", nullable: false),
                    paused_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_run_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    last_message = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    created_by = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_file_delivery", x => x.id);
                    table.ForeignKey(
                        name: "FK_file_delivery_survey_survey_id",
                        column: x => x.survey_id,
                        principalTable: "survey",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_file_delivery_tenant_tenant_id",
                        column: x => x.tenant_id,
                        principalTable: "tenant",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "file_delivery_run",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    delivery_id = table.Column<Guid>(type: "uuid", nullable: false),
                    at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    test = table.Column<bool>(type: "boolean", nullable: false),
                    rows = table.Column<int>(type: "integer", nullable: false),
                    file_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    message = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_file_delivery_run", x => x.id);
                    table.ForeignKey(
                        name: "FK_file_delivery_run_file_delivery_delivery_id",
                        column: x => x.delivery_id,
                        principalTable: "file_delivery",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_file_delivery_survey_id",
                table: "file_delivery",
                column: "survey_id");

            migrationBuilder.CreateIndex(
                name: "IX_file_delivery_tenant_id",
                table: "file_delivery",
                column: "tenant_id");

            migrationBuilder.CreateIndex(
                name: "IX_file_delivery_run_delivery_id_at",
                table: "file_delivery_run",
                columns: new[] { "delivery_id", "at" });

            // File deliveries per organisation (W49, AWK-105) with row-level security.
            migrationBuilder.Sql("""
                GRANT SELECT, INSERT, UPDATE, DELETE ON file_delivery TO askwerk_app;
                GRANT SELECT, INSERT, UPDATE, DELETE ON file_delivery_run TO askwerk_app;
                ALTER TABLE file_delivery ENABLE ROW LEVEL SECURITY;
                ALTER TABLE file_delivery_run ENABLE ROW LEVEL SECURITY;
                CREATE POLICY file_delivery_tenant ON file_delivery USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                CREATE POLICY file_delivery_run_tenant ON file_delivery_run USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "file_delivery_run");

            migrationBuilder.DropTable(
                name: "file_delivery");
        }
    }
}
