// SPDX-License-Identifier: AGPL-3.0-only
using System.Diagnostics;
using Askwerk.Application.Backups;
using Npgsql;

namespace Askwerk.Infrastructure.Backups;

/// <summary>
/// Runs pg_dump and pg_restore (AWK-108). In the image they live in /opt/pgclient/bin with their libraries in
/// /opt/pgclient/lib (ASKWERK_PG_BIN); elsewhere they are taken from the PATH. The connection goes through the
/// PG* environment variables, so the password never shows on a command line.
/// </summary>
/// <param name="binDirectory">ASKWERK_PG_BIN; null to use the PATH.</param>
public sealed class PgDumpTool(string? binDirectory) : IDatabaseDumpTool
{
    /// <inheritdoc />
    public Task DumpAsync(string ownerConnectionString, string file, CancellationToken cancellationToken) =>
        RunAsync("pg_dump", ownerConnectionString, ["--format=custom", "--no-owner", "--file", file], cancellationToken);

    /// <summary>
    /// Replaces the database with the dump: schema public is dropped and created again first, so tables of newer
    /// migrations go too and the restored migration history is the truth; the next start migrates onwards.
    /// </summary>
    /// <param name="ownerConnectionString">The owner's connection.</param>
    /// <param name="file">The dump.</param>
    /// <param name="cancellationToken">Cancels the restore.</param>
    /// <returns>When restored.</returns>
    public async Task RestoreAsync(string ownerConnectionString, string file, CancellationToken cancellationToken)
    {
        await using (var connection = new NpgsqlConnection(ownerConnectionString))
        {
            await connection.OpenAsync(cancellationToken);
            await using var command = new NpgsqlCommand($"DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT USAGE ON SCHEMA public TO {Askwerk.Infrastructure.Persistence.DatabaseBootstrapper.AppRole};", connection);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        await RunAsync("pg_restore", ownerConnectionString, ["--no-owner", "--exit-on-error", "--single-transaction", "--dbname", new NpgsqlConnectionStringBuilder(ownerConnectionString).Database ?? "", file], cancellationToken);
    }

    private async Task RunAsync(string tool, string ownerConnectionString, IReadOnlyList<string> arguments, CancellationToken cancellationToken)
    {
        var connection = new NpgsqlConnectionStringBuilder(ownerConnectionString);
        var start = new ProcessStartInfo(string.IsNullOrEmpty(binDirectory) ? tool : Path.Combine(binDirectory, tool))
        {
            RedirectStandardError = true,
            RedirectStandardOutput = true,
            UseShellExecute = false,
        };

        foreach (var argument in arguments)
        {
            start.ArgumentList.Add(argument);
        }

        start.Environment["PGHOST"] = connection.Host;
        start.Environment["PGPORT"] = connection.Port.ToString(System.Globalization.CultureInfo.InvariantCulture);
        start.Environment["PGDATABASE"] = connection.Database;
        start.Environment["PGUSER"] = connection.Username;
        start.Environment["PGPASSWORD"] = connection.Password;
        start.Environment["PGCONNECT_TIMEOUT"] = "15";

        if (!string.IsNullOrEmpty(binDirectory) && Directory.Exists(Path.Combine(binDirectory, "..", "lib")))
        {
            start.Environment["LD_LIBRARY_PATH"] = Path.GetFullPath(Path.Combine(binDirectory, "..", "lib"));
        }

        using var process = Process.Start(start) ?? throw new DatabaseDumpException($"{tool} did not start.");
        var errors = process.StandardError.ReadToEndAsync(cancellationToken);
        var output = process.StandardOutput.ReadToEndAsync(cancellationToken);

        try
        {
            await process.WaitForExitAsync(cancellationToken);
        }
        catch (OperationCanceledException)
        {
            process.Kill(entireProcessTree: true);
            throw;
        }

        var message = (await errors).Trim();
        await output;

        if (process.ExitCode != 0)
        {
            throw new DatabaseDumpException(message.Length > 0 ? message : $"{tool} ended with exit code {process.ExitCode}.");
        }
    }
}
