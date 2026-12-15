// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Application.Backups;

/// <summary>Dumps and restores the database (pg_dump and pg_restore in the image, AWK-108); the edge tests replace.</summary>
public interface IDatabaseDumpTool
{
    /// <summary>Writes the whole database to a file in pg_dump's custom format.</summary>
    /// <param name="ownerConnectionString">The database owner's connection string.</param>
    /// <param name="file">The file to write.</param>
    /// <param name="cancellationToken">Cancels the dump.</param>
    /// <returns>When the file is complete.</returns>
    Task DumpAsync(string ownerConnectionString, string file, CancellationToken cancellationToken);

    /// <summary>Loads a dump into an empty public schema.</summary>
    /// <param name="ownerConnectionString">The database owner's connection string.</param>
    /// <param name="file">The dump.</param>
    /// <param name="cancellationToken">Cancels the restore.</param>
    /// <returns>When the database holds the dump.</returns>
    Task RestoreAsync(string ownerConnectionString, string file, CancellationToken cancellationToken);
}

/// <summary>pg_dump or pg_restore failed; the message is what it printed.</summary>
/// <param name="message">The tool's error output.</param>
public sealed class DatabaseDumpException(string message) : Exception(message);
