// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Backups;

/// <summary>
/// The installation's backup settings (W61, AWK-108): how often, at what time, how many to keep, where to (this server
/// or SFTP) and an optional password. One row; secrets are stored encrypted by the caller.
/// </summary>
public sealed class BackupSchedule
{
    /// <summary>The one row's id.</summary>
    public const int SingleId = 1;

    /// <summary>Backups kept by default.</summary>
    public const int DefaultKeep = 14;

    /// <summary>Most backups kept.</summary>
    public const int MaxKeep = 365;

    /// <summary>Frequencies.</summary>
    public static readonly IReadOnlyList<string> Frequencies = ["off", "daily", "weekly"];

    /// <summary>Where backups go.</summary>
    public static readonly IReadOnlyList<string> Targets = ["server", "sftp"];

    // For EF Core.
    private BackupSchedule()
    {
        Frequency = "off";
        Target = "server";
    }

    /// <summary>Always <see cref="SingleId"/>.</summary>
    public int Id { get; private set; }

    /// <summary>off, daily or weekly.</summary>
    public string Frequency { get; private set; }

    /// <summary>Local time of day in the installation's time zone.</summary>
    public TimeOnly At { get; private set; }

    /// <summary>The day of a weekly backup.</summary>
    public DayOfWeek Weekday { get; private set; }

    /// <summary>How many backups are kept; older ones are deleted.</summary>
    public int Keep { get; private set; }

    /// <summary>server or sftp.</summary>
    public string Target { get; private set; }

    /// <summary>SFTP host.</summary>
    public string? SftpHost { get; private set; }

    /// <summary>SFTP port.</summary>
    public int SftpPort { get; private set; }

    /// <summary>SFTP user.</summary>
    public string? SftpUser { get; private set; }

    /// <summary>SFTP folder.</summary>
    public string? SftpFolder { get; private set; }

    /// <summary>The SFTP password or private key, encrypted.</summary>
    public string? SftpSecret { get; private set; }

    /// <summary>The SFTP server's host key, pinned on the first connection.</summary>
    public string? SftpHostKey { get; private set; }

    /// <summary>The backup password, encrypted; null for none.</summary>
    public string? Password { get; private set; }

    /// <summary>Last changed (UTC).</summary>
    public DateTimeOffset? UpdatedAt { get; private set; }

    /// <summary>Who changed it last.</summary>
    public Guid? UpdatedBy { get; private set; }

    /// <summary>No schedule, on this server, keep 14, daily at 03:00 once switched on.</summary>
    /// <returns>The default settings.</returns>
    public static BackupSchedule CreateDefault() => new() { Id = SingleId, At = new TimeOnly(3, 0), Keep = DefaultKeep, SftpPort = 22 };

    /// <summary>Changes the plain settings; a changed server, port or user forgets the pinned host key.</summary>
    /// <param name="frequency">off, daily or weekly.</param>
    /// <param name="at">Local time of day.</param>
    /// <param name="weekday">The day of a weekly backup.</param>
    /// <param name="keep">How many to keep.</param>
    /// <param name="target">server or sftp.</param>
    /// <param name="sftpHost">SFTP host.</param>
    /// <param name="sftpPort">SFTP port.</param>
    /// <param name="sftpUser">SFTP user.</param>
    /// <param name="sftpFolder">SFTP folder.</param>
    /// <param name="now">Now.</param>
    /// <param name="by">Who changes it.</param>
    public void Change(string frequency, TimeOnly at, DayOfWeek weekday, int keep, string target, string? sftpHost, int sftpPort, string? sftpUser, string? sftpFolder, DateTimeOffset now, Guid? by)
    {
        if (!string.Equals(SftpHost, sftpHost, StringComparison.OrdinalIgnoreCase) || SftpPort != sftpPort || SftpUser != sftpUser)
        {
            SftpHostKey = null;
        }

        Frequency = frequency;
        At = at;
        Weekday = weekday;
        Keep = keep;
        Target = target;
        SftpHost = sftpHost;
        SftpPort = sftpPort;
        SftpUser = sftpUser;
        SftpFolder = sftpFolder;
        UpdatedAt = now;
        UpdatedBy = by;
    }

    /// <summary>Sets the encrypted SFTP secret.</summary>
    /// <param name="encrypted">The encrypted secret.</param>
    public void SetSftpSecret(string? encrypted) => SftpSecret = encrypted;

    /// <summary>Sets the encrypted backup password; null removes it.</summary>
    /// <param name="encrypted">The encrypted password.</param>
    public void SetPassword(string? encrypted) => Password = encrypted;

    /// <summary>Pins the SFTP server's host key on the first connection.</summary>
    /// <param name="hostKey">The fingerprint.</param>
    public void PinHostKey(string hostKey) => SftpHostKey ??= hostKey;

    /// <summary>The next scheduled backup strictly after the given moment; null when the schedule is off.</summary>
    /// <param name="after">The moment (the last scheduled backup, or when the schedule was changed).</param>
    /// <param name="timeZone">The installation's time zone.</param>
    /// <returns>When it is due, in UTC.</returns>
    public DateTimeOffset? NextRun(DateTimeOffset after, TimeZoneInfo timeZone)
    {
        ArgumentNullException.ThrowIfNull(timeZone);

        if (Frequency == "off")
        {
            return null;
        }

        var local = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(after, timeZone).DateTime);

        for (var day = 0; day <= 8; day++)
        {
            var date = local.AddDays(day);

            if (Frequency == "weekly" && date.DayOfWeek != Weekday)
            {
                continue;
            }

            var wall = date.ToDateTime(At);

            // A time that does not exist on the day summer time starts moves on by the hour skipped.
            if (timeZone.IsInvalidTime(wall))
            {
                wall = wall.AddHours(1);
            }

            var utc = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(wall, timeZone), TimeSpan.Zero);

            if (utc > after)
            {
                return utc;
            }
        }

        return null;
    }
}
