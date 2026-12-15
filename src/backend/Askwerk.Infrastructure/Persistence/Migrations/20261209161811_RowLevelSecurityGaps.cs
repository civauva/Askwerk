// SPDX-License-Identifier: AGPL-3.0-only
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Askwerk.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Row-level security on the three tables the app role could read whole (AWK-109, decisions.md 2026-12-09):
    /// the audit log (an organisation reads only its own chain; appends to its own or the installation's chain,
    /// finding a chain's head through askwerk_audit_head), passkeys (a signed-in person sees their own and whether
    /// colleagues in the current organisation have one; before sign-in one is found by its credential) and bridge
    /// pairings (an unclaimed pairing is found by its code; a claimed one belongs to its organisation; the bridge itself,
    /// with no organisation in its session, fetches its key by the pairing's secret). The owner role
    /// owns the tables and is not bound by the policies.
    /// </summary>
    public partial class RowLevelSecurityGaps : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
                CREATE POLICY audit_log_read ON audit_log FOR SELECT
                  USING (tenant_id::text = current_setting('askwerk.tenant_id', true));
                CREATE POLICY audit_log_append ON audit_log FOR INSERT
                  WITH CHECK (tenant_id IS NULL OR tenant_id::text = current_setting('askwerk.tenant_id', true));

                CREATE FUNCTION askwerk_audit_head(p_tenant uuid)
                  RETURNS TABLE (sequence bigint, hash character varying)
                  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
                    SELECT a.sequence, a.hash FROM audit_log a
                    WHERE a.tenant_id IS NOT DISTINCT FROM p_tenant
                    ORDER BY a.sequence DESC LIMIT 1 $$;
                REVOKE ALL ON FUNCTION askwerk_audit_head(uuid) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION askwerk_audit_head(uuid) TO askwerk_app;

                ALTER TABLE user_passkey ENABLE ROW LEVEL SECURITY;
                CREATE POLICY user_passkey_read ON user_passkey FOR SELECT
                  USING (coalesce(current_setting('askwerk.user_id', true), '') = ''
                         OR user_id::text = current_setting('askwerk.user_id', true)
                         OR EXISTS (SELECT 1 FROM membership m
                                    WHERE m.user_id = user_passkey.user_id
                                      AND m.tenant_id::text = current_setting('askwerk.tenant_id', true)));
                CREATE POLICY user_passkey_use ON user_passkey FOR UPDATE
                  USING (coalesce(current_setting('askwerk.user_id', true), '') = ''
                         OR user_id::text = current_setting('askwerk.user_id', true));
                CREATE POLICY user_passkey_add ON user_passkey FOR INSERT
                  WITH CHECK (user_id::text = current_setting('askwerk.user_id', true));
                CREATE POLICY user_passkey_remove ON user_passkey FOR DELETE
                  USING (user_id::text = current_setting('askwerk.user_id', true));

                ALTER TABLE bridge_pairing ENABLE ROW LEVEL SECURITY;
                CREATE POLICY bridge_pairing_access ON bridge_pairing
                  USING (tenant_id IS NULL
                         OR coalesce(current_setting('askwerk.tenant_id', true), '') = ''
                         OR tenant_id::text = current_setting('askwerk.tenant_id', true))
                  WITH CHECK (tenant_id IS NULL
                              OR coalesce(current_setting('askwerk.tenant_id', true), '') = ''
                              OR tenant_id::text = current_setting('askwerk.tenant_id', true));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP POLICY bridge_pairing_access ON bridge_pairing;
                ALTER TABLE bridge_pairing DISABLE ROW LEVEL SECURITY;
                DROP POLICY user_passkey_remove ON user_passkey;
                DROP POLICY user_passkey_add ON user_passkey;
                DROP POLICY user_passkey_use ON user_passkey;
                DROP POLICY user_passkey_read ON user_passkey;
                ALTER TABLE user_passkey DISABLE ROW LEVEL SECURITY;
                DROP FUNCTION askwerk_audit_head(uuid);
                DROP POLICY audit_log_append ON audit_log;
                DROP POLICY audit_log_read ON audit_log;
                ALTER TABLE audit_log DISABLE ROW LEVEL SECURITY;
                """);
        }
    }
}
