using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PersonFieldsAndOwnTokens : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "contacts_on",
                table: "tenant",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "birthdate",
                table: "participant",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "city",
                table: "participant",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "customer_id",
                table: "participant",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "first_name",
                table: "participant",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "last_name",
                table: "participant",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "own_token",
                table: "participant",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "street",
                table: "participant",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "zip",
                table: "participant",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "birthdate",
                table: "contact",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "city",
                table: "contact",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "customer_id",
                table: "contact",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "first_name",
                table: "contact",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "last_name",
                table: "contact",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "street",
                table: "contact",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "zip",
                table: "contact",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_participant_survey_id_own_token",
                table: "participant",
                columns: new[] { "survey_id", "own_token" },
                unique: true,
                filter: "own_token IS NOT NULL");

            // W59: a name becomes first and last name, split at its last space; one word is a first name.
            foreach (var table in new[] { "participant", "contact" })
            {
                migrationBuilder.Sql($"""
                    UPDATE {table} SET
                      first_name = left(btrim(CASE WHEN strpos(name, ' ') > 0 THEN left(name, length(name) - strpos(reverse(name), ' ')) ELSE name END), 100),
                      last_name = CASE WHEN strpos(name, ' ') > 0 THEN left(btrim(right(name, strpos(reverse(name), ' ') - 1)), 100) END
                    WHERE name IS NOT NULL AND btrim(name) <> '';
                    """);
            }

            // W59: Contacts can be off; the partner's choice counts for its customers. A customer cannot read its
            // partner's row, so the database says which choice counts.
            // - contacts_on(): for the organisation on the connection.
            // - my_organisations_contacts(): for each of the signed-in user's organisations.
            migrationBuilder.Sql("""
                CREATE FUNCTION contacts_on() RETURNS boolean
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$
                    SELECT COALESCE((
                      SELECT CASE WHEN p.id IS NOT NULL THEN p.contacts_on ELSE c.contacts_on END
                      FROM tenant c LEFT JOIN tenant p ON p.id = c.partner_id
                      WHERE c.id::text = current_setting('askwerk.tenant_id', true)), true) $$;
                REVOKE ALL ON FUNCTION contacts_on() FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION contacts_on() TO askwerk_app;

                CREATE FUNCTION my_organisations_contacts()
                  RETURNS TABLE (tenant_id uuid, contacts_on boolean)
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$
                    SELECT DISTINCT c.id, CASE WHEN p.id IS NOT NULL THEN p.contacts_on ELSE c.contacts_on END
                    FROM membership m
                    JOIN tenant c ON c.id = m.tenant_id
                    LEFT JOIN tenant p ON p.id = c.partner_id
                    WHERE m.user_id::text = current_setting('askwerk.user_id', true) $$;
                REVOKE ALL ON FUNCTION my_organisations_contacts() FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION my_organisations_contacts() TO askwerk_app;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP FUNCTION IF EXISTS my_organisations_contacts(); DROP FUNCTION IF EXISTS contacts_on();");

            migrationBuilder.DropIndex(
                name: "IX_participant_survey_id_own_token",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "contacts_on",
                table: "tenant");

            migrationBuilder.DropColumn(
                name: "birthdate",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "city",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "customer_id",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "first_name",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "last_name",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "own_token",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "street",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "zip",
                table: "participant");

            migrationBuilder.DropColumn(
                name: "birthdate",
                table: "contact");

            migrationBuilder.DropColumn(
                name: "city",
                table: "contact");

            migrationBuilder.DropColumn(
                name: "customer_id",
                table: "contact");

            migrationBuilder.DropColumn(
                name: "first_name",
                table: "contact");

            migrationBuilder.DropColumn(
                name: "last_name",
                table: "contact");

            migrationBuilder.DropColumn(
                name: "street",
                table: "contact");

            migrationBuilder.DropColumn(
                name: "zip",
                table: "contact");
        }
    }
}
