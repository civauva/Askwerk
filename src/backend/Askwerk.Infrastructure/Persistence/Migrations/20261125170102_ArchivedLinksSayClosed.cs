using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// An archived survey's link answers like a closed one (AWK-100): the runner learns its organisation and says
    /// "This survey has closed" instead of "Survey not found". It still takes no answers; a survey archived before it was ever published stays unknown.
    /// </summary>
    public partial class ArchivedLinksSayClosed : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                CREATE OR REPLACE FUNCTION run_survey_tenant(candidate uuid) RETURNS uuid
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$ SELECT tenant_id FROM survey WHERE id = candidate AND deleted_at IS NULL AND (status IN ('published', 'closed') OR (status = 'archived' AND published_version IS NOT NULL)) $$;
                CREATE OR REPLACE FUNCTION run_survey_id(candidate text) RETURNS uuid
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$ SELECT id FROM survey WHERE code = candidate AND deleted_at IS NULL AND (status IN ('published', 'closed') OR (status = 'archived' AND published_version IS NOT NULL)) $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                CREATE OR REPLACE FUNCTION run_survey_tenant(candidate uuid) RETURNS uuid
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$ SELECT tenant_id FROM survey WHERE id = candidate AND deleted_at IS NULL AND status IN ('published', 'closed') $$;
                CREATE OR REPLACE FUNCTION run_survey_id(candidate text) RETURNS uuid
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
                  AS $$ SELECT id FROM survey WHERE code = candidate AND deleted_at IS NULL AND status IN ('published', 'closed') $$;
                """);
        }
    }
}
