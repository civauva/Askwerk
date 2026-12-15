// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using System.Threading.Channels;
using Askwerk.Api.App.Deliveries;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Api.Startup;
using Askwerk.Application.Backups;
using Askwerk.Application.Deliveries;
using Askwerk.Application.Email;
using Askwerk.Application.Setup;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Backups;
using Askwerk.Domain.Identity;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Backups;

/// <summary>
/// Makes backups (W61, AWK-108): dumps the database, collects the data directory's files (all but the backups
/// folder), writes the archive to this server or to SFTP, keeps the last N and records and audits each one. A failed
/// backup says why and the installation administrators get an email. Runs with the owner's connection.
/// </summary>
public sealed partial class BackupMaker(
    AskwerkSettings askwerk,
    IDatabaseDumpTool dumpTool,
    ISftpTransfer sftp,
    ISecretProtector secrets,
    EmailSettingsProvider email,
    IEmailSender sender,
    TimeProvider time,
    ILogger<BackupMaker> logger)
{
    /// <summary>The folder in the data directory that holds backups on this server; never itself backed up.</summary>
    public const string Folder = "backups";

    /// <summary>The backups folder.</summary>
    public string Directory => Path.Combine(askwerk.DataDirectory, Folder);

    /// <summary>Starts a backup record; null when one is already running.</summary>
    /// <param name="trigger">schedule or person.</param>
    /// <param name="userId">The person.</param>
    /// <param name="cancellationToken">Cancels the start.</param>
    /// <returns>The record's id.</returns>
    public async Task<Guid?> StartAsync(string trigger, Guid? userId, CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        if (await owner.Backups.AnyAsync(row => row.Status == BackupRecord.StatusRunning, cancellationToken))
        {
            return null;
        }

        var schedule = await ScheduleAsync(owner, cancellationToken);
        var instance = await owner.InstanceSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        var now = time.GetUtcNow();
        var id = Guid.CreateVersion7(now);

        // The id's last characters keep two backups of the same second apart.
        var name = $"askwerk-{Slug(instance?.Name)}-{TimeZoneInfo.ConvertTime(now, FileDeliveryPlans.TimeZone(instance?.TimeZone)):yyyyMMdd-HHmmss}-{id.ToString("N")[^6..]}{BackupArchive.Extension}";
        var record = BackupRecord.Start(id, now, trigger, userId, schedule.Target, name, schedule.Password is not null);
        owner.Backups.Add(record);
        await owner.SaveChangesAsync(cancellationToken);

        return record.Id;
    }

    /// <summary>Makes the backup of a started record.</summary>
    /// <param name="id">The record.</param>
    /// <param name="cancellationToken">Cancels the backup; it is then recorded as failed.</param>
    /// <returns>When done.</returns>
    public async Task RunAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var record = await owner.Backups.SingleAsync(row => row.Id == id, cancellationToken);
        var schedule = await ScheduleAsync(owner, cancellationToken);
        var work = Path.Combine(Directory, ".work-" + id.ToString("N"));
        var local = Path.Combine(Directory, record.FileName);

        try
        {
            System.IO.Directory.CreateDirectory(work);
            var dump = Path.Combine(work, BackupArchive.DatabasePart);
            await dumpTool.DumpAsync(askwerk.OwnerConnectionString, dump, cancellationToken);
            var files = DataFiles(askwerk.DataDirectory);
            var facts = await FactsAsync(askwerk, owner, files.Count, time.GetUtcNow(), cancellationToken);
            var password = schedule.Password is null ? null : secrets.Unprotect(schedule.Password);
            var archive = record.Target == "sftp" ? Path.Combine(work, record.FileName) : local + ".part";

            await using (var output = File.Create(archive))
            {
                await BackupArchive.WriteAsync(output, facts, dump, askwerk.DataDirectory, files, password, cancellationToken);
            }

            var size = new FileInfo(archive).Length;

            if (record.Target == "sftp")
            {
                await using var read = File.OpenRead(archive);
                var hostKey = await sftp.UploadAsync(Place(schedule), record.FileName, read, cancellationToken);
                schedule.PinHostKey(hostKey);
            }
            else
            {
                File.Move(archive, local, overwrite: true);
            }

            record.Done(size, time.GetUtcNow());
            await new EfAuditWriter(owner).WriteAsync(Audit(record, "backup.made", new { record.FileName, record.Target, size, record.Encrypted }, time.GetUtcNow()), cancellationToken);
            await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);
            await KeepLastAsync(owner, schedule, cancellationToken);
        }
        catch (Exception error) when (error is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
        {
            LogFailed(logger, record.Id, error);
            TryDelete(local + ".part");
            var code = Code(error);
            record.Failed(code, error.Message, time.GetUtcNow());
            await new EfAuditWriter(owner).WriteAsync(Audit(record, "backup.failed", new { record.Target, error = code }, time.GetUtcNow()), CancellationToken.None);
            await new EfUnitOfWork(owner).SaveChangesAsync(CancellationToken.None);
            await TellAdministratorsAsync(owner, code, CancellationToken.None);
        }
        finally
        {
            if (System.IO.Directory.Exists(work))
            {
                System.IO.Directory.Delete(work, recursive: true);
            }
        }
    }

    /// <summary>Marks backups left running by a stopped Askwerk as failed.</summary>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>When done.</returns>
    public async Task FailInterruptedAsync(CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        foreach (var record in await owner.Backups.Where(row => row.Status == BackupRecord.StatusRunning).ToListAsync(cancellationToken))
        {
            record.Failed("interrupted", "Askwerk stopped while the backup was being made.", time.GetUtcNow());
        }

        await owner.SaveChangesAsync(cancellationToken);
    }

    /// <summary>Copies a backup into a stream, from this server or the SFTP server.</summary>
    /// <param name="record">The backup.</param>
    /// <param name="target">Where it goes.</param>
    /// <param name="cancellationToken">Cancels the copy.</param>
    /// <returns>When copied.</returns>
    public async Task CopyToAsync(BackupRecord record, Stream target, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(record);

        if (record.Target == "sftp")
        {
            await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
            await sftp.DownloadToAsync(Place(await ScheduleAsync(owner, cancellationToken)), record.FileName, target, cancellationToken);
            return;
        }

        await using var read = File.OpenRead(Path.Combine(Directory, record.FileName));
        await read.CopyToAsync(target, cancellationToken);
    }

    /// <summary>Deletes a backup's file, here or on the SFTP server.</summary>
    /// <param name="record">The backup.</param>
    /// <param name="schedule">The settings, for the SFTP server.</param>
    /// <param name="cancellationToken">Cancels the deletion.</param>
    /// <returns>When deleted.</returns>
    public async Task DeleteFileAsync(BackupRecord record, BackupSchedule schedule, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(record);
        ArgumentNullException.ThrowIfNull(schedule);

        if (record.Status != BackupRecord.StatusDone)
        {
            return;
        }

        if (record.Target == "sftp")
        {
            await sftp.DeleteAsync(Place(schedule), record.FileName, cancellationToken);
        }
        else
        {
            TryDelete(Path.Combine(Directory, record.FileName));
        }
    }

    /// <summary>The settings, or the defaults when none are stored yet (tracked, so changes can be saved).</summary>
    /// <param name="owner">An owner context.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The settings.</returns>
    public static async Task<BackupSchedule> ScheduleAsync(AskwerkDbContext owner, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(owner);
        var schedule = await owner.BackupSchedules.FirstOrDefaultAsync(cancellationToken);

        if (schedule is null)
        {
            schedule = BackupSchedule.CreateDefault();
            owner.BackupSchedules.Add(schedule);
        }

        return schedule;
    }

    /// <summary>The SFTP server and folder of the settings, with the secret decrypted.</summary>
    /// <param name="schedule">The settings.</param>
    /// <returns>The place.</returns>
    public SftpPlace Place(BackupSchedule schedule)
    {
        ArgumentNullException.ThrowIfNull(schedule);

        return new SftpPlace(schedule.SftpHost ?? "", schedule.SftpPort, schedule.SftpUser ?? "", schedule.SftpSecret is null ? null : secrets.Unprotect(schedule.SftpSecret), schedule.SftpFolder ?? "/", schedule.SftpHostKey);
    }

    private async Task KeepLastAsync(AskwerkDbContext owner, BackupSchedule schedule, CancellationToken cancellationToken)
    {
        var all = await owner.Backups.OrderByDescending(row => row.CreatedAt).ToListAsync(cancellationToken);
        var kept = all.Where(row => row.Status == BackupRecord.StatusDone).Take(schedule.Keep).ToList();

        if (kept.Count < schedule.Keep)
        {
            return;
        }

        var oldest = kept[^1].CreatedAt;

        foreach (var record in all.Where(row => row.CreatedAt < oldest))
        {
            try
            {
                await DeleteFileAsync(record, schedule, cancellationToken);
                owner.Backups.Remove(record);
            }
            catch (Exception error) when (error is SftpTransferException or IOException)
            {
                LogNotDeleted(logger, record.Id, error);
            }
        }

        await owner.SaveChangesAsync(cancellationToken);
    }

    /// <summary>The folders of the data directory a backup leaves out: backups, and what a restore uses.</summary>
    public static readonly IReadOnlyList<string> LeftOut = [Folder, RestoreRunner.Folder, RestoreRunner.Staging, RestoreRunner.Before];

    /// <summary>Every file of the data directory a backup holds, as paths with '/', in order.</summary>
    /// <param name="root">The data directory.</param>
    /// <returns>The paths.</returns>
    public static List<string> DataFiles(string root) =>
        [.. System.IO.Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories)
            .Select(file => Path.GetRelativePath(root, file).Replace(Path.DirectorySeparatorChar, '/'))
            .Where(file => !LeftOut.Any(folder => file.StartsWith(folder + "/", StringComparison.Ordinal)))
            .Order(StringComparer.Ordinal)];

    /// <summary>What a backup says about itself: versions, counts and the data key's fingerprint.</summary>
    /// <param name="askwerk">This Askwerk.</param>
    /// <param name="owner">An owner context.</param>
    /// <param name="files">How many files it holds.</param>
    /// <param name="now">Now.</param>
    /// <param name="cancellationToken">Cancels the reading.</param>
    /// <returns>The facts.</returns>
    public static async Task<BackupFacts> FactsAsync(AskwerkSettings askwerk, AskwerkDbContext owner, int files, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(askwerk);
        ArgumentNullException.ThrowIfNull(owner);
        var instance = await owner.InstanceSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        var migrations = await owner.Database.GetAppliedMigrationsAsync(cancellationToken);
        var counts = new BackupCounts(
            await owner.Tenants.CountAsync(row => row.Status != TenantStatus.Deleted, cancellationToken),
            await owner.Users.CountAsync(cancellationToken),
            await owner.Surveys.CountAsync(cancellationToken),
            await owner.Responses.CountAsync(cancellationToken),
            files);

        return new BackupFacts(askwerk.Version, migrations.Last(), now, instance?.Name ?? "Askwerk", counts, BackupArchive.Fingerprint(askwerk.DataKey));
    }

    private async Task TellAdministratorsAsync(AskwerkDbContext owner, string code, CancellationToken cancellationToken)
    {
        try
        {
            if (await email.FindAsync(cancellationToken) is not { } mail)
            {
                return;
            }

            var link = mail.BaseAddress.TrimEnd('/') + "/installation/backups";
            var reason = Reason(code, mail.Language);

            foreach (var admin in await owner.Users.Where(user => user.IsInstallationAdmin && user.DeactivatedAt == null).Select(user => user.Email).ToListAsync(cancellationToken))
            {
                await sender.SendAsync(mail.Smtp, EmailTexts.BackupFailed(admin, reason, link, mail.Language, EmailTexts.Product(mail.Smtp)), cancellationToken);
            }
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            LogNotTold(logger, error);
        }
    }

    private static AuditContent Audit(BackupRecord record, string action, object diff, DateTimeOffset now) => new(
        now,
        null,
        record.ByUserId is null ? AuditActorKind.Job : AuditActorKind.User,
        record.ByUserId?.ToString() ?? "backup-schedule",
        action,
        "Backup",
        record.Id.ToString(),
        JsonSerializer.Serialize(diff, JsonSerializerOptions.Web),
        null);

    private static string Code(Exception error) => error switch
    {
        SftpTransferException sftpError => sftpError.Code,
        DatabaseDumpException => "database-dump-failed",
        System.ComponentModel.Win32Exception => "database-dump-failed",
        IOException => "disk",
        OperationCanceledException => "interrupted",
        _ => "failed",
    };

    /// <summary>A failure's reason in words, for the email.</summary>
    /// <param name="code">The code.</param>
    /// <param name="language">de or en.</param>
    /// <returns>The reason.</returns>
    public static string Reason(string code, string language)
    {
        var german = language.StartsWith("de", StringComparison.OrdinalIgnoreCase);

        return code switch
        {
            "sign-in-failed" => german ? "Der SFTP-Server hat die Anmeldung abgelehnt." : "The SFTP server refused the sign-in.",
            "host-unreachable" => german ? "Der SFTP-Server ist nicht erreichbar." : "The SFTP server cannot be reached.",
            "host-key-changed" => german ? "Der Schlüssel des SFTP-Servers hat sich geändert." : "The SFTP server's key has changed.",
            "folder-missing" => german ? "Den Ordner gibt es auf dem SFTP-Server nicht." : "The folder does not exist on the SFTP server.",
            "not-allowed" => german ? "Der SFTP-Server erlaubt das Schreiben in den Ordner nicht." : "The SFTP server does not allow writing to the folder.",
            "database-dump-failed" => german ? "Die Datenbank konnte nicht gesichert werden." : "The database could not be backed up.",
            "disk" => german ? "Auf dem Server ist nicht genug Platz." : "There is not enough space on the server.",
            "interrupted" => german ? "Askwerk wurde während der Sicherung beendet." : "Askwerk stopped during the backup.",
            _ => german ? "Ein unerwarteter Fehler ist aufgetreten." : "An unexpected error occurred.",
        };
    }

    private static string Slug(string? name)
    {
        var slug = new string([.. (name ?? "askwerk").ToLowerInvariant().Select(character => char.IsAsciiLetterOrDigit(character) ? character : '-')]).Trim('-');

        while (slug.Contains("--", StringComparison.Ordinal))
        {
            slug = slug.Replace("--", "-", StringComparison.Ordinal);
        }

        return slug.Length == 0 ? "askwerk" : slug.Length > 40 ? slug[..40].TrimEnd('-') : slug;
    }

    private static void TryDelete(string file)
    {
        if (File.Exists(file))
        {
            File.Delete(file);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Backup {BackupId} failed.")]
    private static partial void LogFailed(ILogger logger, Guid backupId, Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "The old backup {BackupId} could not be deleted; it is tried again after the next backup.")]
    private static partial void LogNotDeleted(ILogger logger, Guid backupId, Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "The installation administrators could not be told that a backup failed.")]
    private static partial void LogNotTold(ILogger logger, Exception exception);
}

/// <summary>
/// Runs backups one at a time (W61, AWK-108): those asked for with "Back up now" at once, and the scheduled ones when
/// they are due (checked every 30 seconds). A backup left running when Askwerk stopped is marked as failed on start.
/// </summary>
public sealed partial class BackupService(IServiceScopeFactory scopes, AskwerkSettings askwerk, DatabaseState state, TimeProvider time, ILogger<BackupService> logger) : BackgroundService
{
    private static readonly TimeSpan Every = TimeSpan.FromSeconds(30);
    private readonly Channel<Guid> asked = Channel.CreateUnbounded<Guid>();

    /// <summary>Runs a started backup as soon as possible.</summary>
    /// <param name="id">The record.</param>
    public void Run(Guid id) => asked.Writer.TryWrite(id);

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!state.IsReady)
        {
            await Task.Delay(TimeSpan.FromMilliseconds(200), time, stoppingToken);
        }

        await using (var scope = scopes.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<BackupMaker>().FailInterruptedAsync(stoppingToken);
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            using var tick = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
            tick.CancelAfter(Every);
            Guid? id = null;

            try
            {
                id = await asked.Reader.ReadAsync(tick.Token);
            }
            catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested)
            {
                id = await DueAsync(stoppingToken);
            }

            if (id is { } due)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    var started = time.GetUtcNow();
                    await scope.ServiceProvider.GetRequiredService<BackupMaker>().RunAsync(due, stoppingToken);
                    scope.ServiceProvider.GetRequiredService<Askwerk.Api.App.Diagnostics.AskwerkMetrics>().WorkDone("backup-schedule", time.GetUtcNow() - started);
                }
                catch (Exception exception) when (exception is not OperationCanceledException)
                {
                    LogFailed(logger, exception);
                    scopes.CreateScope().ServiceProvider.GetRequiredService<Askwerk.Api.App.Diagnostics.AskwerkMetrics>().WorkFailed("backup-schedule", exception.Message);
                }
            }
        }
    }

    private async Task<Guid?> DueAsync(CancellationToken cancellationToken)
    {
        try
        {
            await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
            var schedule = await owner.BackupSchedules.AsNoTracking().FirstOrDefaultAsync(cancellationToken);

            if (schedule is null || schedule.Frequency == "off")
            {
                return null;
            }

            var instance = await owner.InstanceSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
            var last = await owner.Backups.Where(row => row.Trigger == BackupRecord.BySchedule).MaxAsync(row => (DateTimeOffset?)row.CreatedAt, cancellationToken);
            var from = new[] { last, schedule.UpdatedAt }.Max() ?? time.GetUtcNow();
            var next = schedule.NextRun(from, FileDeliveryPlans.TimeZone(instance?.TimeZone));

            if (next is not { } when || when > time.GetUtcNow())
            {
                return null;
            }

            await using var scope = scopes.CreateAsyncScope();

            return await scope.ServiceProvider.GetRequiredService<BackupMaker>().StartAsync(BackupRecord.BySchedule, null, cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            LogFailed(logger, exception);
            return null;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "A backup round failed; the next check is in 30 seconds.")]
    private static partial void LogFailed(ILogger logger, Exception exception);
}
