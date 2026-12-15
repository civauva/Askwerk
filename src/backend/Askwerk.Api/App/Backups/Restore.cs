// SPDX-License-Identifier: AGPL-3.0-only
using System.Text;
using Askwerk.Api.Configuration;
using Askwerk.Application.Backups;
using Askwerk.Application.Setup;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Backups;

/// <summary>Ends this process after a restore, so it starts again on the restored data (AWK-108).</summary>
public interface IAskwerkRestarter
{
    /// <summary>Stops Askwerk; Docker starts it again (restart: unless-stopped).</summary>
    void Restart();
}

/// <summary>Stops the host; the container's restart policy starts it again.</summary>
/// <param name="lifetime">The host.</param>
public sealed class HostRestarter(IHostApplicationLifetime lifetime) : IAskwerkRestarter
{
    /// <inheritdoc />
    public void Restart() => lifetime.StopApplication();
}

/// <summary>A backup this Askwerk will not restore, with the reason as a code.</summary>
/// <param name="code">newer or data-key-differs.</param>
/// <param name="message">The details.</param>
/// <param name="version">The Askwerk that made the backup.</param>
public sealed class RestoreRefusedException(string code, string message, string version) : Exception(message)
{
    /// <summary>The Askwerk that made the backup.</summary>
    public string Version { get; } = version;

    /// <summary>From a newer Askwerk: a migration this one does not know.</summary>
    public const string Newer = "newer";

    /// <summary>Made with another data key than the one this Askwerk will run with.</summary>
    public const string DataKeyDiffers = "data-key-differs";

    /// <summary>The code.</summary>
    public string Code { get; } = code;
}

/// <summary>How a restore goes, for the wizard's progress (W61 D).</summary>
/// <param name="State">idle, running, done or failed.</param>
/// <param name="Step">files, database or restarting while running.</param>
/// <param name="FilesDone">Files taken from the backup so far.</param>
/// <param name="FilesTotal">Files in the backup.</param>
/// <param name="Error">Why it failed, as a code.</param>
public sealed record RestoreProgress(string State, string? Step, int FilesDone, int FilesTotal, string? Error);

/// <summary>
/// Restores a backup into a fresh Askwerk (W61 B–D, AWK-108). The upload is kept in the data directory's restore
/// folder; a check reads it through (password, checksums) and refuses one from a newer Askwerk or with another data
/// key. The restore extracts the files to a staging folder, replaces the database with pg_restore, puts the files in
/// place (the old ones are kept in .before-restore) and restarts Askwerk, which then applies newer migrations.
/// </summary>
public sealed partial class RestoreRunner(AskwerkSettings askwerk, IDatabaseDumpTool dumpTool, IAskwerkRestarter restarter, ILogger<RestoreRunner> logger)
{
    /// <summary>The folder of the uploaded backup and the extracted database.</summary>
    public const string Folder = "restore";

    /// <summary>Where the files are extracted before they are put in place.</summary>
    public const string Staging = ".restore-staging";

    /// <summary>Where the files of the install a restore replaced are kept.</summary>
    public const string Before = ".before-restore";
    private const string DataKeyPart = BackupArchive.FilesPrefix + DataKey.FileName;
    private readonly Lock _gate = new();
    private RestoreProgress _progress = new("idle", null, 0, 0, null);

    /// <summary>How long the done state shows before Askwerk restarts.</summary>
    public TimeSpan RestartDelay { get; init; } = TimeSpan.FromSeconds(2);

    /// <summary>How the restore goes.</summary>
    public RestoreProgress Progress
    {
        get
        {
            lock (_gate)
            {
                return _progress;
            }
        }
    }

    private string RestoreDirectory => Path.Combine(askwerk.DataDirectory, Folder);

    /// <summary>Keeps an uploaded backup, replacing an earlier upload.</summary>
    /// <param name="content">The backup.</param>
    /// <param name="cancellationToken">Cancels the upload.</param>
    /// <returns>The token that names it.</returns>
    public async Task<string> SaveAsync(Stream content, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(RestoreDirectory);

        foreach (var old in Directory.GetFiles(RestoreDirectory))
        {
            File.Delete(old);
        }

        var token = Guid.NewGuid().ToString("N");

        await using var file = File.Create(UploadPath(token));
        await content.CopyToAsync(file, cancellationToken);

        return token;
    }

    /// <summary>Reads an uploaded backup through and checks it can be restored here.</summary>
    /// <param name="token">The upload.</param>
    /// <param name="password">The backup password.</param>
    /// <param name="cancellationToken">Cancels the check.</param>
    /// <returns>Its manifest.</returns>
    /// <exception cref="BackupArchiveException">Not a backup, the password or damage.</exception>
    /// <exception cref="RestoreRefusedException">From a newer Askwerk or with another data key.</exception>
    /// <exception cref="FileNotFoundException">No such upload.</exception>
    public async Task<BackupManifest> CheckAsync(string token, string? password, CancellationToken cancellationToken)
    {
        var dataKey = new MemoryStream();
        BackupManifest manifest;

        await using (var input = File.OpenRead(UploadPath(token)))
        {
            manifest = await BackupArchive.ReadAsync(input, password, path => path == DataKeyPart ? new KeepOpen(dataKey) : null, cancellationToken);
        }

        await RefuseAsync(manifest, dataKey, cancellationToken);

        return manifest;
    }

    /// <summary>Starts the restore in the background; false when one runs already.</summary>
    /// <param name="token">The upload, checked before.</param>
    /// <param name="password">The backup password.</param>
    /// <param name="manifest">What the check found.</param>
    /// <returns>Whether it started.</returns>
    public bool Start(string token, string? password, BackupManifest manifest)
    {
        ArgumentNullException.ThrowIfNull(manifest);

        lock (_gate)
        {
            if (_progress.State == "running")
            {
                return false;
            }

            _progress = new RestoreProgress("running", "files", 0, manifest.Counts.Files, null);
        }

        _ = Task.Run(() => RunAsync(token, password));

        return true;
    }

    /// <summary>Restores and waits for the end (bin/restore.sh); the caller restarts Askwerk.</summary>
    /// <param name="token">The upload, checked before.</param>
    /// <param name="password">The backup password.</param>
    /// <param name="manifest">What the check found.</param>
    /// <returns>How it ended.</returns>
    public async Task<RestoreProgress> RunToEndAsync(string token, string? password, BackupManifest manifest)
    {
        ArgumentNullException.ThrowIfNull(manifest);

        lock (_gate)
        {
            _progress = new RestoreProgress("running", "files", 0, manifest.Counts.Files, null);
        }

        await RunAsync(token, password, restart: false);

        return Progress;
    }

    private async Task RunAsync(string token, string? password, bool restart = true)
    {
        var staging = Path.Combine(askwerk.DataDirectory, Staging);
        var dump = Path.Combine(RestoreDirectory, BackupArchive.DatabasePart);

        try
        {
            Recreate(staging);
            var dataKey = new MemoryStream();
            BackupManifest manifest;

            await using (var input = File.OpenRead(UploadPath(token)))
            {
                manifest = await BackupArchive.ReadAsync(input, password, path => Open(path, staging, dump, dataKey), CancellationToken.None);
            }

            await RefuseAsync(manifest, dataKey, CancellationToken.None);
            Report(progress => progress with { Step = "database" });
            await dumpTool.RestoreAsync(askwerk.OwnerConnectionString, dump, CancellationToken.None);
            PutFilesInPlace(staging, keepDataKey: dataKey.Length == 0);
            File.Delete(UploadPath(token));
            File.Delete(dump);
            Report(progress => progress with { State = "done", Step = "restarting" });
            LogRestored(logger, manifest.AskwerkVersion, manifest.CreatedAt);
        }
        catch (Exception error)
        {
            LogFailed(logger, error);
            var code = error switch
            {
                BackupArchiveException archive => archive.Code,
                RestoreRefusedException refused => refused.Code,
                DatabaseDumpException => "database-restore-failed",
                _ => "failed",
            };
            Report(progress => progress with { State = "failed", Error = code });

            return;
        }
        finally
        {
            if (Directory.Exists(staging))
            {
                Directory.Delete(staging, recursive: true);
            }
        }

        if (restart)
        {
            await Task.Delay(RestartDelay);
            restarter.Restart();
        }
    }

    private Stream? Open(string path, string staging, string dump, MemoryStream dataKey)
    {
        if (path == BackupArchive.DatabasePart)
        {
            return File.Create(dump);
        }

        if (path == DataKeyPart)
        {
            // Kept in memory for the key check, then written to the staging folder with the others.
            return new Tee(new KeepOpen(dataKey), CreateStaged(path, staging));
        }

        Report(progress => progress with { FilesDone = progress.FilesDone + 1 });

        return CreateStaged(path, staging);
    }

    private static FileStream CreateStaged(string path, string staging)
    {
        var target = Path.GetFullPath(Path.Combine(staging, path[BackupArchive.FilesPrefix.Length..]));

        // IsSafePart already refused "..", absolute paths and the like; this is the last guard.
        if (!target.StartsWith(Path.GetFullPath(staging) + Path.DirectorySeparatorChar, StringComparison.Ordinal))
        {
            throw new BackupArchiveException(BackupArchiveException.Damaged, $"The part {path} lies outside the data directory.");
        }

        Directory.CreateDirectory(Path.GetDirectoryName(target)!);

        return File.Create(target);
    }

    private async Task RefuseAsync(BackupManifest manifest, MemoryStream dataKey, CancellationToken cancellationToken)
    {
        await using (var context = AskwerkDbContext.Create(askwerk.OwnerConnectionString))
        {
            if (!context.Database.GetMigrations().Contains(manifest.LastMigration, StringComparer.Ordinal))
            {
                throw new RestoreRefusedException(RestoreRefusedException.Newer, $"The backup's last migration {manifest.LastMigration} is unknown here.", manifest.AskwerkVersion);
            }
        }

        // The key Askwerk runs with after the restart: the configured one, else the backup's own, else the current file.
        var key = askwerk.DataKeyConfigured || dataKey.Length == 0 ? askwerk.DataKey : Encoding.UTF8.GetString(dataKey.ToArray()).Trim();

        if (!string.Equals(BackupArchive.Fingerprint(key), manifest.DataKeyFingerprint, StringComparison.Ordinal))
        {
            throw new RestoreRefusedException(RestoreRefusedException.DataKeyDiffers, "The backup was made with another data key.", manifest.AskwerkVersion);
        }

        await Task.CompletedTask.WaitAsync(cancellationToken);
    }

    private void PutFilesInPlace(string staging, bool keepDataKey)
    {
        var root = askwerk.DataDirectory;
        var before = Path.Combine(root, Before);
        Recreate(before);
        var kept = new HashSet<string>(StringComparer.Ordinal) { BackupMaker.Folder, Folder, Staging, Before };

        if (keepDataKey || askwerk.DataKeyConfigured)
        {
            kept.Add(DataKey.FileName);
        }

        foreach (var entry in Directory.EnumerateFileSystemEntries(root).ToList())
        {
            var name = Path.GetFileName(entry);

            if (!kept.Contains(name))
            {
                Move(entry, Path.Combine(before, name));
            }
        }

        foreach (var entry in Directory.EnumerateFileSystemEntries(staging).ToList())
        {
            var name = Path.GetFileName(entry);

            if (kept.Contains(name) && name != DataKey.FileName)
            {
                continue;
            }

            if (name == DataKey.FileName && askwerk.DataKeyConfigured)
            {
                continue;
            }

            var target = Path.Combine(root, name);

            if (File.Exists(target))
            {
                File.Delete(target);
            }

            Move(entry, target);
        }
    }

    private static void Move(string from, string to)
    {
        if (Directory.Exists(from))
        {
            Directory.Move(from, to);
        }
        else
        {
            File.Move(from, to);
        }
    }

    private static void Recreate(string directory)
    {
        if (Directory.Exists(directory))
        {
            Directory.Delete(directory, recursive: true);
        }

        Directory.CreateDirectory(directory);
    }

    private string UploadPath(string token)
    {
        if (token.Length != 32 || !token.All(char.IsAsciiHexDigitLower))
        {
            throw new FileNotFoundException("No such upload.");
        }

        return Path.Combine(RestoreDirectory, token + BackupArchive.Extension);
    }

    private void Report(Func<RestoreProgress, RestoreProgress> change)
    {
        lock (_gate)
        {
            _progress = change(_progress);
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Restored a backup made by Askwerk {Version} at {CreatedAt}; restarting.")]
    private static partial void LogRestored(ILogger logger, string version, DateTimeOffset createdAt);

    [LoggerMessage(Level = LogLevel.Error, Message = "The restore failed.")]
    private static partial void LogFailed(ILogger logger, Exception exception);

    /// <summary>A stream the reader may dispose without closing what it writes to.</summary>
    private sealed class KeepOpen(Stream inner) : Stream
    {
        public override bool CanRead => false;

        public override bool CanSeek => false;

        public override bool CanWrite => true;

        public override long Length => inner.Length;

        public override long Position { get => inner.Position; set => throw new NotSupportedException(); }

        public override void Flush() => inner.Flush();

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => inner.Write(buffer, offset, count);
    }

    /// <summary>Writes to two streams.</summary>
    private sealed class Tee(Stream first, Stream second) : Stream
    {
        public override bool CanRead => false;

        public override bool CanSeek => false;

        public override bool CanWrite => true;

        public override long Length => throw new NotSupportedException();

        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

        public override void Flush()
        {
            first.Flush();
            second.Flush();
        }

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count)
        {
            first.Write(buffer, offset, count);
            second.Write(buffer, offset, count);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                first.Dispose();
                second.Dispose();
            }

            base.Dispose(disposing);
        }
    }
}

/// <summary>
/// Restore a backup in the setup wizard (W61 B–D, AWK-108). Open to anyone, like setup, and only while this Askwerk
/// is not set up; then 404. The progress stays readable while the restore runs and until the restart.
/// </summary>
/// <param name="settings">Whether setup has run.</param>
/// <param name="runner">The restore.</param>
/// <param name="askwerk">This Askwerk's version.</param>
[ApiController]
[Route("api/app/setup/restore")]
[ApiExplorerSettings(GroupName = "app")]
[AllowAnonymous]
public sealed class RestoreController(IInstanceSettingsRepository settings, RestoreRunner runner, AskwerkSettings askwerk) : ControllerBase
{
    /// <summary>Uploads a backup as the request body; it replaces an earlier upload.</summary>
    /// <param name="cancellationToken">Cancels the upload.</param>
    /// <returns>A token for check and start; 404 once set up.</returns>
    [HttpPut("upload")]
    [DisableRequestSizeLimit]
    [ProducesResponseType<RestoreUploaded>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Upload(CancellationToken cancellationToken)
    {
        if (!await IsFreshAsync(cancellationToken))
        {
            return NotFound();
        }

        return Ok(new RestoreUploaded(await runner.SaveAsync(Request.Body, cancellationToken)));
    }

    /// <summary>Checks the uploaded backup: the password, every part, the version and the data key.</summary>
    /// <param name="request">The upload's token and the password.</param>
    /// <param name="cancellationToken">Cancels the check.</param>
    /// <returns>What is in it; 400 with a code (not-a-backup, password-required, password-wrong, damaged, newer, data-key-differs); 404.</returns>
    [HttpPost("check")]
    [ProducesResponseType<RestoreFacts>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Check(RestoreRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!await IsFreshAsync(cancellationToken))
        {
            return NotFound();
        }

        return await CheckedAsync(request, cancellationToken) switch
        {
            (BackupManifest manifest, null) => Ok(new RestoreFacts(manifest.AskwerkVersion, askwerk.Version, manifest.CreatedAt, manifest.InstanceName, manifest.Counts, manifest.Encrypted, manifest.Size)),
            (_, var refusal) => refusal!,
        };
    }

    /// <summary>Starts the restore; Askwerk restarts when it is done.</summary>
    /// <param name="request">The upload's token and the password.</param>
    /// <param name="cancellationToken">Cancels the check before the start.</param>
    /// <returns>202; 400 with a code as for check; 404; 409 while a restore runs.</returns>
    [HttpPost("start")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Start(RestoreRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!await IsFreshAsync(cancellationToken))
        {
            return NotFound();
        }

        var (manifest, refusal) = await CheckedAsync(request, cancellationToken);

        if (manifest is null)
        {
            return refusal!;
        }

        return runner.Start(request.Token!, request.Password, manifest) ? Accepted() : Conflict(new { code = "already-running" });
    }

    /// <summary>How the restore goes; readable while it runs, even once the restored data counts as set up.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The progress; 404 when no restore ran and this Askwerk is set up.</returns>
    [HttpGet("progress")]
    [ProducesResponseType<RestoreProgress>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Progress(CancellationToken cancellationToken) =>
        runner.Progress.State != "idle" || await IsFreshAsync(cancellationToken) ? Ok(runner.Progress) : NotFound();

    private async Task<(BackupManifest? Manifest, IActionResult? Refusal)> CheckedAsync(RestoreRequest request, CancellationToken cancellationToken)
    {
        try
        {
            return (await runner.CheckAsync(request.Token ?? "", request.Password, cancellationToken), null);
        }
        catch (FileNotFoundException)
        {
            return (null, BadRequest(new { code = "upload-missing" }));
        }
        catch (BackupArchiveException error)
        {
            return (null, BadRequest(new { code = error.Code }));
        }
        catch (RestoreRefusedException error)
        {
            return (null, BadRequest(new { code = error.Code, version = error.Version, thisVersion = askwerk.Version }));
        }
    }

    private async Task<bool> IsFreshAsync(CancellationToken cancellationToken) =>
        runner.Progress.State is not ("running" or "done") && await settings.FindAsync(cancellationToken) is null;
}

/// <summary>An uploaded backup.</summary>
/// <param name="Token">Names it for check and start.</param>
public sealed record RestoreUploaded(string Token);

/// <summary>Which upload, with which password.</summary>
/// <param name="Token">The upload.</param>
/// <param name="Password">The backup password; null when it has none.</param>
public sealed record RestoreRequest(string? Token, string? Password);

/// <summary>What is in a backup (W61 C).</summary>
/// <param name="AskwerkVersion">The Askwerk that made it.</param>
/// <param name="ThisVersion">This Askwerk; newer versions update the data after the restart.</param>
/// <param name="CreatedAt">When it was made.</param>
/// <param name="InstanceName">The name of the Askwerk it comes from.</param>
/// <param name="Counts">Organisations, people, surveys, responses and files.</param>
/// <param name="Encrypted">Whether it is encrypted.</param>
/// <param name="Size">The bytes of its parts.</param>
public sealed record RestoreFacts(string AskwerkVersion, string ThisVersion, DateTimeOffset CreatedAt, string InstanceName, BackupCounts Counts, bool Encrypted, long Size);
