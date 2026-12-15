// SPDX-License-Identifier: AGPL-3.0-only
using Npgsql;

namespace Askwerk.Tests.Integration.Persistence;

/// <summary>
/// Row-level security for the app role on the tables that had none (AWK-109): the audit log, passkeys and bridge
/// pairings. Each test seeds rows as the owner, then asks as the app role with a session's organisation and person
/// set on the connection, exactly as the app does (askwerk.tenant_id, askwerk.user_id).
/// </summary>
public sealed class RowLevelSecurityTests(PostgresServer server)
{
    private static readonly Guid Acme = Guid.Parse("a0000000-0000-0000-0000-000000000001");
    private static readonly Guid Other = Guid.Parse("a0000000-0000-0000-0000-000000000002");
    private static readonly Guid Anna = Guid.Parse("b0000000-0000-0000-0000-000000000001");
    private static readonly Guid Ben = Guid.Parse("b0000000-0000-0000-0000-000000000002");
    private static readonly Guid Cleo = Guid.Parse("b0000000-0000-0000-0000-000000000003");

    [Fact]
    public async Task AuditLog_AnOrganisationReadsOnlyItsOwnChain()
    {
        var database = await SeededAsync();

        Assert.Equal(2, await CountAsync(database, "SELECT count(*) FROM audit_log", tenant: Acme, user: Anna));
        Assert.Equal(1, await CountAsync(database, "SELECT count(*) FROM audit_log", tenant: Other, user: Cleo));
        // Without an organisation nothing is read, the installation's chain included.
        Assert.Equal(0, await CountAsync(database, "SELECT count(*) FROM audit_log", tenant: null, user: Anna));
        Assert.Equal(0, await CountAsync(database, "SELECT count(*) FROM audit_log", tenant: null, user: null));
    }

    [Fact]
    public async Task AuditLog_AppendsToItsOwnOrTheInstallationsChain_NeverAnothers()
    {
        var database = await SeededAsync();

        await ExecuteAsync(database, Insert(Acme, 3), tenant: Acme, user: Anna);
        await ExecuteAsync(database, Insert(null, 2), tenant: Acme, user: Anna);
        var refused = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(database, Insert(Other, 2), tenant: Acme, user: Anna));

        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, refused.SqlState);
    }

    [Fact]
    public async Task AuditLog_TheChainHeadIsFoundWithoutReadingTheChain()
    {
        var database = await SeededAsync();

        // The writer appends to the installation's chain from an organisation's session: it learns only the last
        // sequence number and hash, through a function, not the entries.
        var head = await ScalarAsync(database, "SELECT sequence || ':' || hash FROM askwerk_audit_head(NULL)", tenant: Acme, user: Anna);
        var other = await ScalarAsync(database, $"SELECT sequence || ':' || hash FROM askwerk_audit_head('{Other}')", tenant: Acme, user: Anna);

        Assert.Equal("1:" + new string('c', 64), head);
        Assert.Equal("1:" + new string('d', 64), other);
    }

    [Fact]
    public async Task Passkeys_APersonSeesTheirOwn_AndWhetherColleaguesHaveOne()
    {
        var database = await SeededAsync();

        Assert.Equal(1, await CountAsync(database, "SELECT count(*) FROM user_passkey WHERE user_id = '" + Anna + "'", tenant: Acme, user: Anna));
        // Ben works in Acme too: the member list shows that he has a passkey.
        Assert.Equal(1, await CountAsync(database, "SELECT count(*) FROM user_passkey WHERE user_id = '" + Ben + "'", tenant: Acme, user: Anna));
        // Cleo is in another organisation.
        Assert.Equal(0, await CountAsync(database, "SELECT count(*) FROM user_passkey WHERE user_id = '" + Cleo + "'", tenant: Acme, user: Anna));
    }

    [Fact]
    public async Task Passkeys_APersonChangesOnlyTheirOwn()
    {
        var database = await SeededAsync();

        Assert.Equal(0, await ExecuteAsync(database, "UPDATE user_passkey SET name = 'x' WHERE user_id = '" + Ben + "'", tenant: Acme, user: Anna));
        Assert.Equal(0, await ExecuteAsync(database, "DELETE FROM user_passkey WHERE user_id = '" + Ben + "'", tenant: Acme, user: Anna));
        Assert.Equal(1, await ExecuteAsync(database, "UPDATE user_passkey SET name = 'x' WHERE user_id = '" + Anna + "'", tenant: Acme, user: Anna));
    }

    [Fact]
    public async Task Passkeys_BeforeSignIn_OneIsFoundByItsCredential()
    {
        var database = await SeededAsync();

        // Signing in with a passkey looks it up by credential and counts the use before anyone is signed in.
        Assert.Equal(1, await CountAsync(database, "SELECT count(*) FROM user_passkey WHERE credential_id = '\\x0c'::bytea", tenant: null, user: null));
        Assert.Equal(1, await ExecuteAsync(database, "UPDATE user_passkey SET sign_count = 2 WHERE credential_id = '\\x0c'::bytea", tenant: null, user: null));
    }

    [Fact]
    public async Task BridgePairings_AClaimedPairingBelongsToItsOrganisation()
    {
        var database = await SeededAsync();

        // Unclaimed (no organisation yet) is found by its code; claimed ones only by their organisation.
        Assert.Equal(2, await CountAsync(database, "SELECT count(*) FROM bridge_pairing", tenant: Acme, user: Anna));
        Assert.Equal(2, await CountAsync(database, "SELECT count(*) FROM bridge_pairing", tenant: Other, user: Cleo));
        Assert.Equal(0, await ExecuteAsync(database, "UPDATE bridge_pairing SET version = 'x' WHERE code = 'OTHER001'", tenant: Acme, user: Anna));
        var refused = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(database, "UPDATE bridge_pairing SET tenant_id = '" + Other + "' WHERE code = 'OPEN0001'", tenant: Acme, user: Anna));

        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, refused.SqlState);
    }

    private static string Insert(Guid? tenant, int sequence) =>
        "INSERT INTO audit_log (tenant_id, sequence, occurred_at, actor_kind, actor_id, action, entity_type, entity_id, previous_hash, hash) VALUES ("
        + (tenant is null ? "NULL" : $"'{tenant}'") + $", {sequence}, now(), 'User', 'x', 'test', 'Test', 'x', '{new string('0', 64)}', '{new string((char)('a' + sequence), 64)}')";

    private async Task<TestDatabase> SeededAsync()
    {
        var database = await TestDatabase.CreateMigratedAsync(server, TestContext.Current.CancellationToken);
        await database.ExecuteAsOwnerAsync($"""
            INSERT INTO tenant (id, name, slug, created_at) VALUES ('{Acme}', 'Acme', 'acme', now()), ('{Other}', 'Other', 'other', now());
            INSERT INTO app_user (id, email, normalized_email, display_name, security_stamp, two_factor_enabled, access_failed_count, source, created_at)
              SELECT id, n || '@test', upper(n || '@test'), n, 's', false, 0, 'local', now()
              FROM (VALUES ('{Anna}'::uuid, 'anna'), ('{Ben}'::uuid, 'ben'), ('{Cleo}'::uuid, 'cleo')) AS v(id, n);
            INSERT INTO membership (id, tenant_id, user_id, role, created_at) VALUES
              (gen_random_uuid(), '{Acme}', '{Anna}', 'owner', now()),
              (gen_random_uuid(), '{Acme}', '{Ben}', 'editor', now()),
              (gen_random_uuid(), '{Other}', '{Cleo}', 'owner', now());
            INSERT INTO user_passkey (credential_id, user_id, public_key, sign_count, transports, is_user_verified, is_backup_eligible, is_backed_up, attestation_object, client_data_json, created_at)
              VALUES ('\x0a', '{Anna}', '\x01', 0, ARRAY[]::text[], true, false, false, '\x01', '\x01', now()),
                     ('\x0b', '{Ben}', '\x01', 0, ARRAY[]::text[], true, false, false, '\x01', '\x01', now()),
                     ('\x0c', '{Cleo}', '\x01', 0, ARRAY[]::text[], true, false, false, '\x01', '\x01', now());
            INSERT INTO audit_log (tenant_id, sequence, occurred_at, actor_kind, actor_id, action, entity_type, entity_id, previous_hash, hash) VALUES
              ('{Acme}', 1, now(), 'User', 'x', 'a', 'T', 'x', '{new string('0', 64)}', '{new string('a', 64)}'),
              ('{Acme}', 2, now(), 'User', 'x', 'a', 'T', 'x', '{new string('a', 64)}', '{new string('b', 64)}'),
              (NULL, 1, now(), 'User', 'x', 'a', 'T', 'x', '{new string('0', 64)}', '{new string('c', 64)}'),
              ('{Other}', 1, now(), 'User', 'x', 'a', 'T', 'x', '{new string('0', 64)}', '{new string('d', 64)}');
            INSERT INTO bridge_pairing (id, code, secret_hash, created_at, tenant_id) VALUES
              (gen_random_uuid(), 'OPEN0001', '{new string('1', 64)}', now(), NULL),
              (gen_random_uuid(), 'ACME0001', '{new string('2', 64)}', now(), '{Acme}'),
              (gen_random_uuid(), 'OTHER001', '{new string('3', 64)}', now(), '{Other}');
            """);

        return database;
    }

    private static async Task<long> CountAsync(TestDatabase database, string sql, Guid? tenant, Guid? user) =>
        Convert.ToInt64(await ScalarAsync(database, sql, tenant, user), System.Globalization.CultureInfo.InvariantCulture);

    private static async Task<object?> ScalarAsync(TestDatabase database, string sql, Guid? tenant, Guid? user)
    {
        await using var connection = await OpenAsync(database, tenant, user);
        await using var command = new NpgsqlCommand(sql, connection);

        return await command.ExecuteScalarAsync(TestContext.Current.CancellationToken);
    }

    private static async Task<int> ExecuteAsync(TestDatabase database, string sql, Guid? tenant, Guid? user)
    {
        await using var connection = await OpenAsync(database, tenant, user);
        await using var command = new NpgsqlCommand(sql, connection);

        return await command.ExecuteNonQueryAsync(TestContext.Current.CancellationToken);
    }

    private static async Task<NpgsqlConnection> OpenAsync(TestDatabase database, Guid? tenant, Guid? user)
    {
        var connection = new NpgsqlConnection(database.AppConnectionString);
        await connection.OpenAsync(TestContext.Current.CancellationToken);
        await using var command = new NpgsqlCommand("SELECT set_config('askwerk.tenant_id', @tenant, false), set_config('askwerk.user_id', @user, false)", connection);
        command.Parameters.AddWithValue("tenant", tenant?.ToString() ?? "");
        command.Parameters.AddWithValue("user", user?.ToString() ?? "");
        await command.ExecuteNonQueryAsync(TestContext.Current.CancellationToken);

        return connection;
    }
}
