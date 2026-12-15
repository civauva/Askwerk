// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.App.Deliveries;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Application.Deliveries;
using Askwerk.Application.Setup;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Backups;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Backups;

/// <summary>
/// Administration → This Askwerk → Backups (W61, AWK-108). Installation administrators only; everyone else gets 403.
/// Settings and backups are read and written with the owner's connection: the app role has no rights on them.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/installation/backups")]
public sealed class BackupsController(
    AskwerkDbContext context,
    AskwerkSettings askwerk,
    BackupMaker maker,
    BackupService service,
    ISftpTransfer sftp,
    ISecretProtector secrets,
    TimeProvider time,
    ITraceContext trace) : ControllerBase
{
    /// <summary>The settings, the next scheduled backup and every backup, newest first.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page; 403.</returns>
    [HttpGet]
    [ProducesResponseType<BackupsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var schedule = await BackupMaker.ScheduleAsync(owner, cancellationToken);
        var instance = await owner.InstanceSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        var records = await owner.Backups.AsNoTracking().OrderByDescending(row => row.CreatedAt).ToListAsync(cancellationToken);
        var people = await owner.Users.AsNoTracking().Where(user => records.Select(row => row.ByUserId).Contains(user.Id)).ToDictionaryAsync(user => user.Id, user => user.DisplayName, cancellationToken);
        var lastScheduled = records.Where(row => row.Trigger == BackupRecord.BySchedule).Select(row => (DateTimeOffset?)row.CreatedAt).FirstOrDefault();
        var from = new[] { lastScheduled, schedule.UpdatedAt, time.GetUtcNow() }.Max()!.Value;

        return Ok(new BackupsResponse(
            new BackupScheduleResponse(schedule.Frequency, schedule.At.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture), (int)schedule.Weekday, schedule.Keep, schedule.Target, schedule.SftpHost, schedule.SftpPort, schedule.SftpUser, schedule.SftpFolder, schedule.SftpSecret is not null, schedule.Password is not null),
            schedule.NextRun(from, FileDeliveryPlans.TimeZone(instance?.TimeZone)),
            [.. records.Select(row => new BackupItem(row.Id, row.CreatedAt, row.FinishedAt, row.Size, row.Target, row.Trigger, row.ByUserId is { } user ? people.GetValueOrDefault(user) : null, row.Status, row.Error, row.Encrypted, row.FileName))]));
    }

    /// <summary>Saves the settings. A null SFTP secret or password keeps the stored one; an empty password removes it.</summary>
    /// <param name="request">The settings.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 at the field; 403.</returns>
    [HttpPut("schedule")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> ChangeSchedule(ChangeBackupScheduleRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var schedule = await BackupMaker.ScheduleAsync(owner, cancellationToken);
        var frequency = request.Frequency ?? "";
        var target = request.Target ?? "";
        var host = request.SftpHost?.Trim() ?? "";
        var user = request.SftpUser?.Trim() ?? "";
        var folder = string.IsNullOrWhiteSpace(request.SftpFolder) ? "/" : request.SftpFolder.Trim();
        var port = request.SftpPort ?? 22;

        if (!BackupSchedule.Frequencies.Contains(frequency))
        {
            ModelState.AddModelError("frequency", "frequency-invalid");
        }

        if (!TimeOnly.TryParseExact(request.At ?? "", "HH:mm", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var at))
        {
            ModelState.AddModelError("at", "time-invalid");
        }

        if (request.Weekday is < 0 or > 6)
        {
            ModelState.AddModelError("weekday", "weekday-invalid");
        }

        if (request.Keep is not { } keep || keep < 1 || keep > BackupSchedule.MaxKeep)
        {
            ModelState.AddModelError("keep", "keep-invalid");
            keep = BackupSchedule.DefaultKeep;
        }

        if (!BackupSchedule.Targets.Contains(target))
        {
            ModelState.AddModelError("target", "target-invalid");
        }

        if (target == "sftp")
        {
            if (host.Length is 0 or > 253)
            {
                ModelState.AddModelError("sftpHost", "host-required");
            }

            if (user.Length is 0 or > 100)
            {
                ModelState.AddModelError("sftpUser", "user-required");
            }

            if (port is < 1 or > 65535)
            {
                ModelState.AddModelError("sftpPort", "port-invalid");
            }

            if (string.IsNullOrEmpty(request.SftpSecret) && schedule.SftpSecret is null)
            {
                ModelState.AddModelError("sftpSecret", "secret-required");
            }
        }

        if (request.Password is { Length: > 0 and < 8 })
        {
            ModelState.AddModelError("password", "password-too-short");
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        var sftpChanged = target == "sftp";
        schedule.Change(frequency, at, (DayOfWeek)(request.Weekday ?? 0), keep, target, sftpChanged ? host : schedule.SftpHost, sftpChanged ? port : schedule.SftpPort, sftpChanged ? user : schedule.SftpUser, sftpChanged ? folder : schedule.SftpFolder, time.GetUtcNow(), User.UserId());

        if (sftpChanged && !string.IsNullOrEmpty(request.SftpSecret))
        {
            schedule.SetSftpSecret(secrets.Protect(request.SftpSecret));
        }

        var passwordChanged = request.Password is not null;

        if (passwordChanged)
        {
            schedule.SetPassword(request.Password!.Length == 0 ? null : secrets.Protect(request.Password));
        }

        var diff = JsonSerializer.Serialize(new { frequency, at = schedule.At.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture), weekday = schedule.Weekday.ToString(), keep, target, schedule.SftpHost, schedule.SftpPort, schedule.SftpUser, schedule.SftpFolder, sftpSecretChanged = !string.IsNullOrEmpty(request.SftpSecret), passwordChanged, hasPassword = schedule.Password is not null }, JsonSerializerOptions.Web);
        await new EfAuditWriter(owner).WriteAsync(new AuditContent(time.GetUtcNow(), null, AuditActorKind.User, User.UserId().ToString(), "backup.schedule-changed", "BackupSchedule", BackupSchedule.SingleId.ToString(System.Globalization.CultureInfo.InvariantCulture), diff, trace.CurrentTraceId), cancellationToken);
        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Starts a backup now; it runs in the background and shows as running in the list.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>202 with the backup's id; 409 while one is running; 403.</returns>
    [HttpPost("now")]
    [ProducesResponseType<BackupStarted>(StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Now(CancellationToken cancellationToken)
    {
        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        if (await maker.StartAsync(BackupRecord.ByPerson, User.UserId(), cancellationToken) is not { } id)
        {
            return Conflict(new { code = "already-running" });
        }

        service.Run(id);

        return Accepted(new BackupStarted(id));
    }

    /// <summary>Tries the SFTP server with the given details (the stored secret when none is given): writes and deletes a small file.</summary>
    /// <param name="request">Server, user, folder, secret.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204 when a file can be written to and deleted from the folder; 400 with a code; 403.</returns>
    [HttpPost("test-sftp")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> TestSftp(ChangeBackupScheduleRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var schedule = await BackupMaker.ScheduleAsync(owner, cancellationToken);
        var secret = string.IsNullOrEmpty(request.SftpSecret) ? (schedule.SftpSecret is null ? null : secrets.Unprotect(schedule.SftpSecret)) : request.SftpSecret;
        var host = request.SftpHost?.Trim() ?? "";
        var place = new SftpPlace(host, request.SftpPort ?? 22, request.SftpUser?.Trim() ?? "", secret, string.IsNullOrWhiteSpace(request.SftpFolder) ? "/" : request.SftpFolder.Trim(), string.Equals(host, schedule.SftpHost, StringComparison.OrdinalIgnoreCase) ? schedule.SftpHostKey : null);

        try
        {
            // Writes and deletes a small file, so "folder writable" is true, not only "folder readable".
            const string probe = ".askwerk-backup-test";
            using var content = new MemoryStream("Askwerk backup test"u8.ToArray());
            await sftp.UploadAsync(place, probe, content, cancellationToken);
            await sftp.DeleteAsync(place, probe, cancellationToken);
        }
        catch (SftpTransferException error)
        {
            return BadRequest(new { code = error.Code });
        }

        return NoContent();
    }

    /// <summary>Downloads a backup; the download is in the audit log.</summary>
    /// <param name="id">The backup.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The archive; 404; 403.</returns>
    [HttpGet("{id:guid}/download")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Download(Guid id, CancellationToken cancellationToken)
    {
        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var record = await owner.Backups.AsNoTracking().FirstOrDefaultAsync(row => row.Id == id && row.Status == BackupRecord.StatusDone, cancellationToken);

        if (record is null)
        {
            return NotFound();
        }

        await new EfAuditWriter(owner).WriteAsync(new AuditContent(time.GetUtcNow(), null, AuditActorKind.User, User.UserId().ToString(), "backup.downloaded", "Backup", id.ToString(), JsonSerializer.Serialize(new { record.FileName }, JsonSerializerOptions.Web), trace.CurrentTraceId), cancellationToken);
        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);

        // Streamed straight into the response; a backup can be larger than memory.
        Response.ContentType = "application/octet-stream";
        Response.Headers.ContentDisposition = new System.Net.Mime.ContentDisposition { FileName = record.FileName }.ToString();

        if (record.Size is { } size)
        {
            Response.ContentLength = size;
        }

        await maker.CopyToAsync(record, Response.Body, cancellationToken);

        return new EmptyResult();
    }

    /// <summary>Deletes a backup, here or on the SFTP server.</summary>
    /// <param name="id">The backup.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 404; 409 while it runs; 400 when the SFTP server refuses; 403.</returns>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var record = await owner.Backups.FirstOrDefaultAsync(row => row.Id == id, cancellationToken);

        if (record is null)
        {
            return NotFound();
        }

        if (record.Status == BackupRecord.StatusRunning)
        {
            return Conflict(new { code = "running" });
        }

        try
        {
            await maker.DeleteFileAsync(record, await BackupMaker.ScheduleAsync(owner, cancellationToken), cancellationToken);
        }
        catch (SftpTransferException error)
        {
            return BadRequest(new { code = error.Code });
        }

        owner.Backups.Remove(record);
        await new EfAuditWriter(owner).WriteAsync(new AuditContent(time.GetUtcNow(), null, AuditActorKind.User, User.UserId().ToString(), "backup.deleted", "Backup", id.ToString(), JsonSerializer.Serialize(new { record.FileName, record.Target }, JsonSerializerOptions.Web), trace.CurrentTraceId), cancellationToken);
        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    private async Task<bool> IsAdminAsync(CancellationToken cancellationToken)
    {
        var userId = User.UserId();

        return userId is not null && await context.Users.AnyAsync(user => user.Id == userId && user.IsInstallationAdmin && user.DeactivatedAt == null, cancellationToken);
    }
}

/// <summary>The Backups page (W61).</summary>
/// <param name="Schedule">The settings, without secrets.</param>
/// <param name="Next">The next scheduled backup; null when off.</param>
/// <param name="Items">Every backup, newest first.</param>
public sealed record BackupsResponse(BackupScheduleResponse Schedule, DateTimeOffset? Next, IReadOnlyList<BackupItem> Items);

/// <summary>The backup settings, without secrets.</summary>
/// <param name="Frequency">off, daily or weekly.</param>
/// <param name="At">HH:mm in the installation's time zone.</param>
/// <param name="Weekday">0 (Sunday) to 6, for weekly.</param>
/// <param name="Keep">How many are kept.</param>
/// <param name="Target">server or sftp.</param>
/// <param name="SftpHost">SFTP host.</param>
/// <param name="SftpPort">SFTP port.</param>
/// <param name="SftpUser">SFTP user.</param>
/// <param name="SftpFolder">SFTP folder.</param>
/// <param name="HasSftpSecret">Whether an SFTP password or key is stored.</param>
/// <param name="HasPassword">Whether backups are encrypted with a password.</param>
public sealed record BackupScheduleResponse(string Frequency, string At, int Weekday, int Keep, string Target, string? SftpHost, int SftpPort, string? SftpUser, string? SftpFolder, bool HasSftpSecret, bool HasPassword);

/// <summary>One backup in the list.</summary>
/// <param name="Id">Its id.</param>
/// <param name="CreatedAt">Started.</param>
/// <param name="FinishedAt">Finished.</param>
/// <param name="Size">Bytes, once done.</param>
/// <param name="Target">server or sftp.</param>
/// <param name="By">schedule or person.</param>
/// <param name="ByName">The person's name.</param>
/// <param name="Status">running, done or failed.</param>
/// <param name="Error">Why it failed, as a code.</param>
/// <param name="Encrypted">Whether it is encrypted.</param>
/// <param name="FileName">The archive's name.</param>
public sealed record BackupItem(Guid Id, DateTimeOffset CreatedAt, DateTimeOffset? FinishedAt, long? Size, string Target, string By, string? ByName, string Status, string? Error, bool Encrypted, string FileName);

/// <summary>A started backup.</summary>
/// <param name="Id">Its id.</param>
public sealed record BackupStarted(Guid Id);

/// <summary>The backup settings to save, or the SFTP details to test.</summary>
/// <param name="Frequency">off, daily or weekly.</param>
/// <param name="At">HH:mm.</param>
/// <param name="Weekday">0 (Sunday) to 6.</param>
/// <param name="Keep">1 to 365.</param>
/// <param name="Target">server or sftp.</param>
/// <param name="SftpHost">SFTP host.</param>
/// <param name="SftpPort">SFTP port.</param>
/// <param name="SftpUser">SFTP user.</param>
/// <param name="SftpFolder">SFTP folder.</param>
/// <param name="SftpSecret">A new SFTP password or private key; null keeps the stored one.</param>
/// <param name="Password">A new backup password (at least 8 characters); null keeps it, empty removes it.</param>
public sealed record ChangeBackupScheduleRequest(string? Frequency, string? At, int? Weekday, int? Keep, string? Target, string? SftpHost, int? SftpPort, string? SftpUser, string? SftpFolder, string? SftpSecret, string? Password);
