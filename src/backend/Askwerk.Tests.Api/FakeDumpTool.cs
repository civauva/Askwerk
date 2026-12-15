// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Application.Backups;
using Npgsql;

namespace Askwerk.Tests.Api;

/// <summary>Stands in for pg_dump and pg_restore (AWK-108): writes a marker with the database's name, remembers restores.</summary>
internal sealed class FakeDumpTool : IDatabaseDumpTool
{
    public const string Marker = "FAKE-PG-DUMP ";

    /// <summary>The dumps loaded, as their text.</summary>
    public List<string> Restored { get; } = [];

    public Task DumpAsync(string ownerConnectionString, string file, CancellationToken cancellationToken) =>
        File.WriteAllTextAsync(file, Marker + new NpgsqlConnectionStringBuilder(ownerConnectionString).Database, cancellationToken);

    public async Task RestoreAsync(string ownerConnectionString, string file, CancellationToken cancellationToken)
    {
        var text = await File.ReadAllTextAsync(file, cancellationToken);

        lock (Restored)
        {
            Restored.Add(text);
        }
    }
}
