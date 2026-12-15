using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Backups from the app (W61, AWK-108): the settings (one row) and the backups made. Instance tables, so no
    /// tenant and no row-level security; askwerk_app gets no rights on them, since the settings hold the SFTP secret
    /// and the backup password: only the owner's connection reads and writes them.
    /// </summary>
    public partial class Backups : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "backup",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    finished_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    trigger = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    target = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    file_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    size = table.Column<long>(type: "bigint", nullable: true),
                    encrypted = table.Column<bool>(type: "boolean", nullable: false),
                    error = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    error_detail = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_backup", x => x.id);
                    table.ForeignKey(
                        name: "FK_backup_app_user_by_user_id",
                        column: x => x.by_user_id,
                        principalTable: "app_user",
                        principalColumn: "id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "backup_schedule",
                columns: table => new
                {
                    id = table.Column<int>(type: "integer", nullable: false),
                    frequency = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    at = table.Column<TimeOnly>(type: "time without time zone", nullable: false),
                    weekday = table.Column<int>(type: "integer", nullable: false),
                    keep = table.Column<int>(type: "integer", nullable: false),
                    target = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    sftp_host = table.Column<string>(type: "character varying(253)", maxLength: 253, nullable: true),
                    sftp_port = table.Column<int>(type: "integer", nullable: false),
                    sftp_user = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    sftp_folder = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    sftp_secret = table.Column<string>(type: "text", nullable: true),
                    sftp_host_key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    password = table.Column<string>(type: "text", nullable: true),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_backup_schedule", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_backup_by_user_id",
                table: "backup",
                column: "by_user_id");

            migrationBuilder.CreateIndex(
                name: "IX_backup_created_at",
                table: "backup",
                column: "created_at");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "backup");

            migrationBuilder.DropTable(
                name: "backup_schedule");
        }
    }
}
