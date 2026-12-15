// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Backups;

/// <summary>One backup (W61, AWK-108): when, by whom, where to, how big, and whether it worked.</summary>
public sealed class BackupRecord
{
    /// <summary>Made by the schedule.</summary>
    public const string BySchedule = "schedule";

    /// <summary>Made by a person with "Back up now".</summary>
    public const string ByPerson = "person";

    /// <summary>Still being made.</summary>
    public const string StatusRunning = "running";

    /// <summary>Made and stored.</summary>
    public const string StatusDone = "done";

    /// <summary>Not made; <see cref="Error"/> says why.</summary>
    public const string StatusFailed = "failed";

    // For EF Core.
    private BackupRecord()
    {
        Trigger = BySchedule;
        Target = "server";
        Status = StatusRunning;
        FileName = "";
    }

    /// <summary>Stable id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Started (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Finished (UTC).</summary>
    public DateTimeOffset? FinishedAt { get; private set; }

    /// <summary>schedule or person.</summary>
    public string Trigger { get; private set; }

    /// <summary>The person, when made by a person.</summary>
    public Guid? ByUserId { get; private set; }

    /// <summary>server or sftp.</summary>
    public string Target { get; private set; }

    /// <summary>running, done or failed.</summary>
    public string Status { get; private set; }

    /// <summary>The archive's file name.</summary>
    public string FileName { get; private set; }

    /// <summary>Bytes, once done.</summary>
    public long? Size { get; private set; }

    /// <summary>Whether it is encrypted with the backup password.</summary>
    public bool Encrypted { get; private set; }

    /// <summary>Why it failed, as a code (e.g. sign-in-failed).</summary>
    public string? Error { get; private set; }

    /// <summary>The details of the failure, for administrators.</summary>
    public string? ErrorDetail { get; private set; }

    /// <summary>A backup that starts now.</summary>
    /// <param name="id">Its id.</param>
    /// <param name="now">Now.</param>
    /// <param name="trigger">schedule or person.</param>
    /// <param name="byUserId">The person.</param>
    /// <param name="target">server or sftp.</param>
    /// <param name="fileName">The archive's name.</param>
    /// <param name="encrypted">Whether it is encrypted.</param>
    /// <returns>The record.</returns>
    public static BackupRecord Start(Guid id, DateTimeOffset now, string trigger, Guid? byUserId, string target, string fileName, bool encrypted) =>
        new() { Id = id, CreatedAt = now, Trigger = trigger, ByUserId = byUserId, Target = target, FileName = fileName, Encrypted = encrypted, Status = StatusRunning };

    /// <summary>It is stored.</summary>
    /// <param name="size">Bytes.</param>
    /// <param name="now">Now.</param>
    public void Done(long size, DateTimeOffset now)
    {
        Status = StatusDone;
        Size = size;
        FinishedAt = now;
    }

    /// <summary>It failed.</summary>
    /// <param name="code">Why, as a code.</param>
    /// <param name="detail">The details.</param>
    /// <param name="now">Now.</param>
    public void Failed(string code, string detail, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(detail);
        Status = StatusFailed;
        Error = code;
        ErrorDetail = detail.Length > 1000 ? detail[..1000] : detail;
        FinishedAt = now;
    }
}
