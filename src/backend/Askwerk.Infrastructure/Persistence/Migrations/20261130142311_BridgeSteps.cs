using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class BridgeSteps : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "version",
                table: "bridge_run",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "replay_requested_at",
                table: "bridge_mapping",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "version",
                table: "bridge_mapping",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.CreateTable(
                name: "bridge_mapping_version",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    mapping_id = table.Column<Guid>(type: "uuid", nullable: false),
                    number = table.Column<int>(type: "integer", nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    connection = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    settings = table.Column<string>(type: "jsonb", nullable: false),
                    survey_ids = table.Column<Guid[]>(type: "uuid[]", nullable: false),
                    note = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    saved_by = table.Column<Guid>(type: "uuid", nullable: false),
                    saved_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bridge_mapping_version", x => x.id);
                    table.ForeignKey(
                        name: "FK_bridge_mapping_version_bridge_mapping_mapping_id",
                        column: x => x.mapping_id,
                        principalTable: "bridge_mapping",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "bridge_recipe",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    settings = table.Column<string>(type: "jsonb", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bridge_recipe", x => x.id);
                    table.ForeignKey(
                        name: "FK_bridge_recipe_tenant_tenant_id",
                        column: x => x.tenant_id,
                        principalTable: "tenant",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "bridge_write",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    mapping_id = table.Column<Guid>(type: "uuid", nullable: false),
                    response_id = table.Column<Guid>(type: "uuid", nullable: false),
                    survey_id = table.Column<Guid>(type: "uuid", nullable: false),
                    status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    message = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    rows = table.Column<int>(type: "integer", nullable: false),
                    keys = table.Column<string>(type: "jsonb", nullable: false),
                    version = table.Column<int>(type: "integer", nullable: false),
                    at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bridge_write", x => x.id);
                    table.ForeignKey(
                        name: "FK_bridge_write_bridge_mapping_mapping_id",
                        column: x => x.mapping_id,
                        principalTable: "bridge_mapping",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_bridge_mapping_version_mapping_id_number",
                table: "bridge_mapping_version",
                columns: new[] { "mapping_id", "number" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_bridge_recipe_tenant_id",
                table: "bridge_recipe",
                column: "tenant_id");

            migrationBuilder.CreateIndex(
                name: "IX_bridge_write_mapping_id_response_id",
                table: "bridge_write",
                columns: new[] { "mapping_id", "response_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_bridge_write_mapping_id_status_at",
                table: "bridge_write",
                columns: new[] { "mapping_id", "status", "at" });

            // The bridge step editor (W51, AWK-107) per organisation, with row-level security. Mappings saved before
            // count as version 1.
            migrationBuilder.Sql("""
                UPDATE bridge_mapping SET version = 1 WHERE version = 0;
                GRANT SELECT, INSERT, UPDATE, DELETE ON bridge_mapping_version, bridge_write, bridge_recipe TO askwerk_app;
                ALTER TABLE bridge_mapping_version ENABLE ROW LEVEL SECURITY;
                ALTER TABLE bridge_write ENABLE ROW LEVEL SECURITY;
                ALTER TABLE bridge_recipe ENABLE ROW LEVEL SECURITY;
                CREATE POLICY bridge_mapping_version_tenant ON bridge_mapping_version USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                CREATE POLICY bridge_write_tenant ON bridge_write USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                CREATE POLICY bridge_recipe_tenant ON bridge_recipe USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "bridge_mapping_version");

            migrationBuilder.DropTable(
                name: "bridge_recipe");

            migrationBuilder.DropTable(
                name: "bridge_write");

            migrationBuilder.DropColumn(
                name: "version",
                table: "bridge_run");

            migrationBuilder.DropColumn(
                name: "replay_requested_at",
                table: "bridge_mapping");

            migrationBuilder.DropColumn(
                name: "version",
                table: "bridge_mapping");
        }
    }
}
