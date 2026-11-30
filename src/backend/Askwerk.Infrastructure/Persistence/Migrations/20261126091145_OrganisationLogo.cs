using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// The organisation's logo (AWK-102): an uploaded image of the organisation. organisation_logo() gives its file to
    /// members of that organisation only, so the organisation menu can show each of the user's organisations with its
    /// own logo while files stay readable only in their own organisation.
    /// </summary>
    public partial class OrganisationLogo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "logo_asset_id",
                table: "tenant",
                type: "uuid",
                nullable: true);

            migrationBuilder.Sql("""
                CREATE FUNCTION organisation_logo(org uuid)
                  RETURNS TABLE (storage_key text, content_type text)
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$
                    SELECT a.storage_key::text, a.content_type::text
                    FROM tenant t
                    JOIN asset a ON a.id = t.logo_asset_id AND a.tenant_id = t.id
                    WHERE t.id = org
                      AND EXISTS (SELECT 1 FROM membership m
                                  WHERE m.tenant_id = t.id
                                    AND m.user_id::text = current_setting('askwerk.user_id', true)) $$;
                REVOKE ALL ON FUNCTION organisation_logo(uuid) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION organisation_logo(uuid) TO askwerk_app;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP FUNCTION IF EXISTS organisation_logo(uuid);");

            migrationBuilder.DropColumn(
                name: "logo_asset_id",
                table: "tenant");
        }
    }
}
