using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class KitThemes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "made_from_template",
                table: "survey",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_survey_made_from_template",
                table: "survey",
                column: "made_from_template",
                filter: "made_from_template IS NOT NULL");

            // W49c (AWK-82): a kit has no look of its own any more; it picks one of the organisation's themes. A kit
            // whose editing survey had its own look gets a theme named after the kit with that look, so nothing looks
            // different after the update. A name already taken gets a number, as in Themes.
            migrationBuilder.Sql("""
                DO $$
                DECLARE
                    kit record;
                    base text;
                    candidate text;
                    number int;
                    made uuid;
                BEGIN
                    FOR kit IN
                        SELECT template.tenant_id, template.name, survey.id AS survey_id, survey.look, survey.created_by
                        FROM survey_template template
                        JOIN survey ON survey.id = template.survey_id
                        WHERE survey.look IS NOT NULL
                        ORDER BY template.created_at
                    LOOP
                        base := left(kit.name, 90);
                        candidate := base;
                        number := 2;

                        WHILE EXISTS (SELECT 1 FROM theme WHERE tenant_id = kit.tenant_id AND name = candidate) LOOP
                            candidate := base || ' ' || number;
                            number := number + 1;
                        END LOOP;

                        made := gen_random_uuid();
                        INSERT INTO theme (id, tenant_id, name, tokens, is_default, created_by, created_at, updated_at)
                        VALUES (made, kit.tenant_id, candidate, kit.look, false, kit.created_by, now(), now());
                        UPDATE survey SET theme_id = made, look = NULL, look_base = NULL WHERE id = kit.survey_id;
                    END LOOP;
                END $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // The themes made from kits' looks stay: they are ordinary themes now, and the kits use them.
            migrationBuilder.DropIndex(
                name: "IX_survey_made_from_template",
                table: "survey");

            migrationBuilder.DropColumn(
                name: "made_from_template",
                table: "survey");
        }
    }
}
