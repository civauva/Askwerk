// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Configuration;
using Askwerk.Application.Backups;
using Askwerk.Infrastructure.Backups;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace Askwerk.Api.App.Backups;

/// <summary>
/// The backup and restore of bin/backup.sh and bin/restore.sh (AWK-108), run inside the container as
/// <c>dotnet Askwerk.Api.dll backup|restore</c>: the same archive and checks as the Backups page and the setup wizard,
/// for cron and for an install that does not start. The archive goes to stdout and comes from stdin, so the scripts
/// keep it on the host. The password is ASKWERK_BACKUP_PASSWORD; without it a backup is not encrypted.
/// </summary>
public static class BackupCommand
{
    /// <summary>The environment variable with the backup password.</summary>
    public const string PasswordVariable = "ASKWERK_BACKUP_PASSWORD";

    /// <summary>Whether the arguments ask for a backup or a restore instead of the server.</summary>
    /// <param name="args">The command line.</param>
    /// <returns>True for backup or restore.</returns>
    public static bool Handles(string[] args) => args is ["backup", ..] or ["restore", ..];

    /// <summary>Runs the command.</summary>
    /// <param name="args">backup, or restore [--yes].</param>
    /// <returns>The exit code: 0 done, 1 failed, 2 refused or wrong use.</returns>
    public static async Task<int> RunAsync(string[] args)
    {
        ArgumentNullException.ThrowIfNull(args);
        var configuration = new ConfigurationBuilder().AddEnvironmentVariables().Build();
        var askwerk = AskwerkSettings.From(configuration);
        var dumpTool = new PgDumpTool(configuration["ASKWERK_PG_BIN"]);
        var password = configuration[PasswordVariable] is { Length: > 0 } given ? given : null;

        try
        {
            return args[0] == "backup"
                ? await BackupAsync(askwerk, dumpTool, password)
                : await RestoreAsync(askwerk, dumpTool, password, replace: args.Contains("--yes"));
        }
        catch (BackupArchiveException error)
        {
            await Console.Error.WriteLineAsync($"askwerk: refused ({error.Code}): {error.Message}");
            return 2;
        }
        catch (RestoreRefusedException error)
        {
            await Console.Error.WriteLineAsync($"askwerk: refused ({error.Code}): {error.Message}");
            return 2;
        }
        catch (Exception error) when (error is DatabaseDumpException or IOException or Npgsql.NpgsqlException)
        {
            await Console.Error.WriteLineAsync($"askwerk: failed: {error.Message}");
            return 1;
        }
    }

    private static async Task<int> BackupAsync(AskwerkSettings askwerk, PgDumpTool dumpTool, string? password)
    {
        var work = Path.Combine(askwerk.DataDirectory, BackupMaker.Folder, ".work-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(work);

        try
        {
            var dump = Path.Combine(work, BackupArchive.DatabasePart);
            await dumpTool.DumpAsync(askwerk.OwnerConnectionString, dump, CancellationToken.None);
            var files = BackupMaker.DataFiles(askwerk.DataDirectory);
            BackupFacts facts;

            await using (var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString))
            {
                facts = await BackupMaker.FactsAsync(askwerk, owner, files.Count, DateTimeOffset.UtcNow, CancellationToken.None);
            }

            await using var output = Console.OpenStandardOutput();
            var manifest = await BackupArchive.WriteAsync(output, facts, dump, askwerk.DataDirectory, files, password, CancellationToken.None);
            await Console.Error.WriteLineAsync($"askwerk: backup of {manifest.InstanceName} ({manifest.Counts.Organisations} organisations, {manifest.Counts.Files} files){(password is null ? ", not encrypted" : ", encrypted")}.");

            return 0;
        }
        finally
        {
            Directory.Delete(work, recursive: true);
        }
    }

    private static async Task<int> RestoreAsync(AskwerkSettings askwerk, PgDumpTool dumpTool, string? password, bool replace)
    {
        // The role, the schema and the migrations as on a first start, so the dump's grants and checks find them.
        await DatabaseBootstrapper.EnsureReadyAsync(askwerk.OwnerConnectionString, askwerk.DataKey, CancellationToken.None);

        await using (var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString))
        {
            if (!replace && await owner.InstanceSettings.AnyAsync())
            {
                await Console.Error.WriteLineAsync("askwerk: this Askwerk is set up. Restoring replaces everything in it; run again with --yes to do that.");
                return 2;
            }
        }

        var runner = new RestoreRunner(askwerk, dumpTool, new NoRestart(), NullLogger<RestoreRunner>.Instance);
        string token;

        await using (var input = Console.OpenStandardInput())
        {
            token = await runner.SaveAsync(input, CancellationToken.None);
        }

        var manifest = await runner.CheckAsync(token, password, CancellationToken.None);
        await Console.Error.WriteLineAsync($"askwerk: restoring the backup of {manifest.InstanceName}, made {manifest.CreatedAt:yyyy-MM-dd HH:mm} UTC by Askwerk {manifest.AskwerkVersion}.");
        var end = await runner.RunToEndAsync(token, password, manifest);

        if (end.State != "done")
        {
            await Console.Error.WriteLineAsync($"askwerk: the restore failed ({end.Error}).");
            return 1;
        }

        await Console.Error.WriteLineAsync("askwerk: restored. Start Askwerk; it updates the data to this version if needed.");

        return 0;
    }

    private sealed class NoRestart : IAskwerkRestarter
    {
        public void Restart()
        {
        }
    }
}
