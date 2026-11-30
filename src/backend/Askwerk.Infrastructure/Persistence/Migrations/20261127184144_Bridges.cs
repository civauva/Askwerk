using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class Bridges : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "bridge",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    api_key_id = table.Column<Guid>(type: "uuid", nullable: false),
                    version = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    last_seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    report = table.Column<string>(type: "jsonb", nullable: false),
                    reported_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    created_by = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bridge", x => x.id);
                    table.ForeignKey(
                        name: "FK_bridge_api_key_api_key_id",
                        column: x => x.api_key_id,
                        principalTable: "api_key",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_bridge_tenant_tenant_id",
                        column: x => x.tenant_id,
                        principalTable: "tenant",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "bridge_pairing",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    code = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    secret_hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    version = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: true),
                    bridge_id = table.Column<Guid>(type: "uuid", nullable: true),
                    key_secret = table.Column<string>(type: "text", nullable: true),
                    fetched_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bridge_pairing", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "bridge_mapping",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    bridge_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    recipe = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    connection = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    settings = table.Column<string>(type: "jsonb", nullable: false),
                    survey_ids = table.Column<Guid[]>(type: "uuid[]", nullable: false),
                    revision = table.Column<int>(type: "integer", nullable: false),
                    positions = table.Column<string>(type: "jsonb", nullable: false),
                    paused_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    test_requested_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_run_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    last_message = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    created_by = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bridge_mapping", x => x.id);
                    table.ForeignKey(
                        name: "FK_bridge_mapping_bridge_bridge_id",
                        column: x => x.bridge_id,
                        principalTable: "bridge",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "bridge_run",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    mapping_id = table.Column<Guid>(type: "uuid", nullable: false),
                    at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    test = table.Column<bool>(type: "boolean", nullable: false),
                    written = table.Column<int>(type: "integer", nullable: false),
                    failed = table.Column<int>(type: "integer", nullable: false),
                    message = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_bridge_run", x => x.id);
                    table.ForeignKey(
                        name: "FK_bridge_run_bridge_mapping_mapping_id",
                        column: x => x.mapping_id,
                        principalTable: "bridge_mapping",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_bridge_api_key_id",
                table: "bridge",
                column: "api_key_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_bridge_tenant_id",
                table: "bridge",
                column: "tenant_id");

            migrationBuilder.CreateIndex(
                name: "IX_bridge_mapping_bridge_id",
                table: "bridge_mapping",
                column: "bridge_id");

            migrationBuilder.CreateIndex(
                name: "IX_bridge_pairing_code",
                table: "bridge_pairing",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_bridge_pairing_secret_hash",
                table: "bridge_pairing",
                column: "secret_hash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_bridge_run_mapping_id_at",
                table: "bridge_run",
                columns: new[] { "mapping_id", "at" });

            // Bridges per organisation (W50, AWK-106) with row-level security. A pairing belongs to no organisation until
            // it is paired: the bridge finds it by its secret, a person by its code.
            migrationBuilder.Sql("""
                GRANT SELECT, INSERT, UPDATE, DELETE ON bridge, bridge_mapping, bridge_run, bridge_pairing TO askwerk_app;
                ALTER TABLE bridge ENABLE ROW LEVEL SECURITY;
                ALTER TABLE bridge_mapping ENABLE ROW LEVEL SECURITY;
                ALTER TABLE bridge_run ENABLE ROW LEVEL SECURITY;
                CREATE POLICY bridge_tenant ON bridge USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                CREATE POLICY bridge_mapping_tenant ON bridge_mapping USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                CREATE POLICY bridge_run_tenant ON bridge_run USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "bridge_pairing");

            migrationBuilder.DropTable(
                name: "bridge_run");

            migrationBuilder.DropTable(
                name: "bridge_mapping");

            migrationBuilder.DropTable(
                name: "bridge");
        }
    }
}
