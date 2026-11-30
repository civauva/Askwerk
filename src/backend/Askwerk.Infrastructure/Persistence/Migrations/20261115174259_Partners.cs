using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class Partners : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "offered",
                table: "theme",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "is_partner",
                table: "tenant",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "partner_default_theme_id",
                table: "tenant",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "partner_id",
                table: "tenant",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "partner_kits",
                table: "tenant",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "partner_themes",
                table: "tenant",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "offered",
                table: "survey_template",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "source",
                table: "membership",
                type: "character varying(16)",
                maxLength: 16,
                nullable: false,
                defaultValue: "own");

            migrationBuilder.CreateTable(
                name: "partner_access",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    customer_id = table.Column<Guid>(type: "uuid", nullable: true),
                    role = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_partner_access", x => x.id);
                    table.ForeignKey(
                        name: "FK_partner_access_app_user_user_id",
                        column: x => x.user_id,
                        principalTable: "app_user",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_partner_access_tenant_customer_id",
                        column: x => x.customer_id,
                        principalTable: "tenant",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_partner_access_tenant_tenant_id",
                        column: x => x.tenant_id,
                        principalTable: "tenant",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_tenant_partner_id",
                table: "tenant",
                column: "partner_id");

            migrationBuilder.CreateIndex(
                name: "IX_partner_access_customer_id",
                table: "partner_access",
                column: "customer_id");

            migrationBuilder.CreateIndex(
                name: "IX_partner_access_tenant_id_user_id_customer_id",
                table: "partner_access",
                columns: new[] { "tenant_id", "user_id", "customer_id" },
                unique: true)
                .Annotation("Npgsql:NullsDistinct", false);

            migrationBuilder.CreateIndex(
                name: "IX_partner_access_user_id",
                table: "partner_access",
                column: "user_id");

            migrationBuilder.AddForeignKey(
                name: "FK_tenant_tenant_partner_id",
                table: "tenant",
                column: "partner_id",
                principalTable: "tenant",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            // Partners (W52, AWK-85). Each customer stays its own organisation: no policy on survey, response, theme or
            // any other data table changes. What crosses the boundary is narrow and read-only:
            // - partner_access: the partner's rules for its team, kept in the partner like any of its rows.
            // - membership.source = 'partner': the partner's team in a customer, as ordinary memberships, so switching into
            //   the customer and every policy work as for its own people. The app role may never write such rows; only
            //   Askwerk's partner sync, through the database owner, does (restrictive policies below).
            // - partner_themes() and partner_kits(): the current organisation's partner's offered themes and kits, read-only.
            // - partners_of_my_organisations(): the partner's name for the signed-in user's organisations.
            migrationBuilder.Sql("""
                GRANT SELECT, INSERT, UPDATE, DELETE ON partner_access TO askwerk_app;
                GRANT UPDATE (offered) ON survey_template TO askwerk_app;
                ALTER TABLE partner_access ENABLE ROW LEVEL SECURITY;
                CREATE POLICY partner_access_tenant ON partner_access
                  USING (tenant_id::text = current_setting('askwerk.tenant_id', true));

                CREATE POLICY membership_partner_insert ON membership AS RESTRICTIVE FOR INSERT WITH CHECK (source = 'own');
                CREATE POLICY membership_partner_update ON membership AS RESTRICTIVE FOR UPDATE USING (source = 'own');
                CREATE POLICY membership_partner_delete ON membership AS RESTRICTIVE FOR DELETE USING (source = 'own');

                CREATE FUNCTION partner_themes()
                  RETURNS TABLE (id uuid, name text, tokens jsonb, offered boolean, is_default boolean, partner_name text, updated_at timestamptz)
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$
                    SELECT t.id, t.name::text, t.tokens, t.offered, COALESCE(t.id = c.partner_default_theme_id, false), p.name::text, t.updated_at
                    FROM tenant c
                    JOIN tenant p ON p.id = c.partner_id AND p.is_partner
                    JOIN theme t ON t.tenant_id = p.id
                    WHERE c.id::text = current_setting('askwerk.tenant_id', true)
                      AND c.partner_themes
                      AND (t.offered OR t.id = c.partner_default_theme_id) $$;
                REVOKE ALL ON FUNCTION partner_themes() FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION partner_themes() TO askwerk_app;

                CREATE FUNCTION partner_kits()
                  RETURNS TABLE (id uuid, name text, definition jsonb, theme_id uuid, created_at timestamptz, changed_at timestamptz, partner_name text)
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$
                    SELECT k.id, k.name::text, COALESCE(d.definition, k.definition), s.theme_id, k.created_at, COALESCE(s.updated_at, k.created_at), p.name::text
                    FROM tenant c
                    JOIN tenant p ON p.id = c.partner_id AND p.is_partner
                    JOIN survey_template k ON k.tenant_id = p.id AND k.offered
                    LEFT JOIN survey s ON s.id = k.survey_id AND s.deleted_at IS NULL
                    LEFT JOIN survey_version d ON d.survey_id = s.id AND d.state = 'draft'
                    WHERE c.id::text = current_setting('askwerk.tenant_id', true)
                      AND c.partner_kits $$;
                REVOKE ALL ON FUNCTION partner_kits() FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION partner_kits() TO askwerk_app;

                CREATE FUNCTION partners_of_my_organisations()
                  RETURNS TABLE (tenant_id uuid, partner_id uuid, partner_name text)
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$
                    SELECT c.id, p.id, p.name::text
                    FROM membership m
                    JOIN tenant c ON c.id = m.tenant_id
                    JOIN tenant p ON p.id = c.partner_id
                    WHERE m.user_id::text = current_setting('askwerk.user_id', true) $$;
                REVOKE ALL ON FUNCTION partners_of_my_organisations() FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION partners_of_my_organisations() TO askwerk_app;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP FUNCTION IF EXISTS partners_of_my_organisations();
                DROP FUNCTION IF EXISTS partner_kits();
                DROP FUNCTION IF EXISTS partner_themes();
                DROP POLICY IF EXISTS membership_partner_insert ON membership;
                DROP POLICY IF EXISTS membership_partner_update ON membership;
                DROP POLICY IF EXISTS membership_partner_delete ON membership;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_tenant_tenant_partner_id",
                table: "tenant");

            migrationBuilder.DropTable(
                name: "partner_access");

            migrationBuilder.DropIndex(
                name: "IX_tenant_partner_id",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "offered",
                table: "theme");

            migrationBuilder.DropColumn(
                name: "is_partner",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "partner_default_theme_id",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "partner_id",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "partner_kits",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "partner_themes",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "offered",
                table: "survey_template");

            migrationBuilder.DropColumn(
                name: "source",
                table: "membership");
        }
    }
}
