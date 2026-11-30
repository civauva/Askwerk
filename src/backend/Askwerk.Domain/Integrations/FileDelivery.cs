// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Identity;
namespace Askwerk.Domain.Integrations;

/// <summary>What a file delivery moves (W49, AWK-105).</summary>
public static class FileDeliveryKinds
{
    /// <summary>Answers out: a CSV or Excel file of the responses.</summary>
    public const string Answers = "answers";

    /// <summary>Personal links out: each invited person's link and a QR code, for letters.</summary>
    public const string Links = "links";

    /// <summary>People in: CSV or Excel lists fetched from an SFTP folder become participants.</summary>
    public const string People = "people";

    /// <summary>Every kind, in the screen's order.</summary>
    public static readonly IReadOnlyList<string> All = [Answers, Links, People];
}

/// <summary>Where a file delivery puts or fetches its files.</summary>
public static class FileDeliveryTargets
{
    /// <summary>An SFTP server's folder.</summary>
    public const string Sftp = "sftp";

    /// <summary>An email address; out only.</summary>
    public const string Email = "email";

    /// <summary>Every target.</summary>
    public static readonly IReadOnlyList<string> All = [Sftp, Email];
}

/// <summary>When a file delivery runs.</summary>
public static class FileDeliverySchedules
{
    /// <summary>Every hour, on the hour.</summary>
    public const string Hourly = "hourly";

    /// <summary>Every day at a set time, in the instance's time zone.</summary>
    public const string Daily = "daily";

    /// <summary>Soon after something new: every few minutes, and only when there is something to deliver.</summary>
    public const string Soon = "soon";

    /// <summary>Every schedule.</summary>
    public static readonly IReadOnlyList<string> All = [Hourly, Daily, Soon];

    /// <summary>How often "soon" looks.</summary>
    public static readonly TimeSpan SoonEvery = TimeSpan.FromMinutes(5);
}

/// <summary>
/// A file delivery (W49, AWK-105): Askwerk makes a file and delivers it, or fetches one, on a schedule. The first of
/// the three ways to connect a lead system that has no API. Each change gets a new revision, so a planned run of an
/// older revision ends its chain.
/// </summary>
public sealed class FileDelivery
{
    /// <summary>Most file deliveries per organisation.</summary>
    public const int MaxPerOrganisation = 20;

    // For EF Core.
    private FileDelivery()
    {
        Name = "";
        Kind = FileDeliveryKinds.Answers;
        Format = "csv";
        Target = FileDeliveryTargets.Sftp;
        Schedule = FileDeliverySchedules.Daily;
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets what the organisation calls it.</summary>
    public string Name { get; private set; }

    /// <summary>Gets what it moves (<see cref="FileDeliveryKinds"/>).</summary>
    public string Kind { get; private set; }

    /// <summary>Gets the survey.</summary>
    public Guid SurveyId { get; private set; }

    /// <summary>Gets the file format: csv or excel.</summary>
    public string Format { get; private set; }

    /// <summary>Gets the layout of answers: wide (one row per response) or long (one row per answer).</summary>
    public string? Layout { get; private set; }

    /// <summary>Gets what answers show: labels, codes or both.</summary>
    public string? Values { get; private set; }

    /// <summary>Gets the language of labels; the survey's default when empty.</summary>
    public string? Language { get; private set; }

    /// <summary>Gets whether people fetched in get an invitation email (people in); otherwise a link only.</summary>
    public bool SendInvitations { get; private set; }

    /// <summary>Gets where the files go (<see cref="FileDeliveryTargets"/>).</summary>
    public string Target { get; private set; }

    /// <summary>Gets the SFTP server's host name.</summary>
    public string? SftpHost { get; private set; }

    /// <summary>Gets the SFTP port.</summary>
    public int SftpPort { get; private set; } = 22;

    /// <summary>Gets the SFTP user name.</summary>
    public string? SftpUser { get; private set; }

    /// <summary>Gets the SFTP folder.</summary>
    public string? SftpFolder { get; private set; }

    /// <summary>Gets the SFTP password or private key, encrypted at rest.</summary>
    public string? SftpSecret { get; private set; }

    /// <summary>Gets the server's host key fingerprint, pinned on the first connection (SHA-256, base64).</summary>
    public string? SftpHostKey { get; private set; }

    /// <summary>Gets the email address (email target).</summary>
    public string? EmailTo { get; private set; }

    /// <summary>Gets when it runs (<see cref="FileDeliverySchedules"/>).</summary>
    public string Schedule { get; private set; }

    /// <summary>Gets the time of day for a daily run.</summary>
    public TimeOnly? DailyAt { get; private set; }

    /// <summary>Gets up to when the last run delivered (answers: completed; links: invited), UTC.</summary>
    public DateTimeOffset? DeliveredUntil { get; private set; }

    /// <summary>Gets the revision: every change counts it up.</summary>
    public int Revision { get; private set; }

    /// <summary>Gets when it was paused; null while it works.</summary>
    public DateTimeOffset? PausedAt { get; private set; }

    /// <summary>Gets when it last ran (UTC).</summary>
    public DateTimeOffset? LastRunAt { get; private set; }

    /// <summary>Gets how the last run went: ok, nothing, warning or failed.</summary>
    public string? LastStatus { get; private set; }

    /// <summary>Gets what the last run did, in words.</summary>
    public string? LastMessage { get; private set; }

    /// <summary>Gets who created it.</summary>
    public Guid CreatedBy { get; private set; }

    /// <summary>Gets when it was created (UTC).</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>Creates a file delivery.</summary>
    /// <param name="id">New id.</param>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="settings">What, where and when.</param>
    /// <param name="createdBy">Who creates it.</param>
    /// <param name="now">Creation time.</param>
    /// <returns>The delivery.</returns>
    public static FileDelivery Create(Guid id, Guid tenantId, FileDeliverySettings settings, Guid createdBy, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(settings);
        var delivery = new FileDelivery { Id = id, TenantId = tenantId, CreatedBy = createdBy, CreatedAt = now };
        delivery.Change(settings);

        return delivery;
    }

    /// <summary>Changes what, where and when; plans start again from a new revision.</summary>
    /// <param name="settings">The settings.</param>
    public void Change(FileDeliverySettings settings)
    {
        ArgumentNullException.ThrowIfNull(settings);

        if (string.IsNullOrWhiteSpace(settings.Name))
        {
            throw new DomainValidationException("name", "name-required");
        }

        if (settings.Name.Trim().Length > 100)
        {
            throw new DomainValidationException("name", "name-too-long");
        }

        if (!FileDeliveryKinds.All.Contains(settings.Kind))
        {
            throw new DomainValidationException("kind", "kind-invalid");
        }

        if (settings.Format is not ("csv" or "excel"))
        {
            throw new DomainValidationException("format", "format-invalid");
        }

        if (!FileDeliveryTargets.All.Contains(settings.Target) || (settings.Kind == FileDeliveryKinds.People && settings.Target != FileDeliveryTargets.Sftp))
        {
            throw new DomainValidationException("target", "target-invalid");
        }

        if (!FileDeliverySchedules.All.Contains(settings.Schedule))
        {
            throw new DomainValidationException("schedule", "schedule-invalid");
        }

        if (settings.Schedule == FileDeliverySchedules.Daily && settings.DailyAt is null)
        {
            throw new DomainValidationException("dailyAt", "time-required");
        }

        if (settings.Target == FileDeliveryTargets.Sftp)
        {
            if (string.IsNullOrWhiteSpace(settings.SftpHost) || settings.SftpHost.Trim().Length > 253 || settings.SftpHost.Contains(' ', StringComparison.Ordinal))
            {
                throw new DomainValidationException("sftpHost", "host-invalid");
            }

            if (settings.SftpPort is < 1 or > 65535)
            {
                throw new DomainValidationException("sftpPort", "port-invalid");
            }

            if (string.IsNullOrWhiteSpace(settings.SftpUser))
            {
                throw new DomainValidationException("sftpUser", "user-required");
            }
        }
        else if (string.IsNullOrWhiteSpace(settings.EmailTo) || !settings.EmailTo.Contains('@', StringComparison.Ordinal) || settings.EmailTo.Trim().Length > 254)
        {
            throw new DomainValidationException("emailTo", "email-invalid");
        }

        var host = settings.SftpHost?.Trim().ToLowerInvariant();

        // A different server is a different server: its key is pinned again.
        if (host != SftpHost || settings.SftpPort != SftpPort)
        {
            SftpHostKey = null;
        }

        Name = settings.Name.Trim();
        Kind = settings.Kind;
        SurveyId = settings.SurveyId;
        // Personal links always come as a ZIP: the list as CSV and one QR code per person.
        Format = settings.Kind == FileDeliveryKinds.Links ? "csv" : settings.Format;
        Layout = settings.Layout is "long" ? "long" : "wide";
        Values = settings.Values is "codes" or "both" ? settings.Values : "labels";
        Language = string.IsNullOrWhiteSpace(settings.Language) ? null : settings.Language.Trim();
        SendInvitations = settings.Kind == FileDeliveryKinds.People && settings.SendInvitations;
        Target = settings.Target;
        SftpHost = settings.Target == FileDeliveryTargets.Sftp ? host : null;
        SftpPort = settings.SftpPort;
        SftpUser = settings.Target == FileDeliveryTargets.Sftp ? settings.SftpUser!.Trim() : null;
        SftpFolder = settings.Target == FileDeliveryTargets.Sftp ? Folder(settings.SftpFolder) : null;
        EmailTo = settings.Target == FileDeliveryTargets.Email ? settings.EmailTo!.Trim() : null;
        Schedule = settings.Schedule;
        DailyAt = settings.Schedule == FileDeliverySchedules.Daily ? settings.DailyAt : null;
        Revision++;
    }

    /// <summary>Sets the SFTP password or private key, already encrypted.</summary>
    /// <param name="protectedSecret">The encrypted secret; null removes it.</param>
    public void SetSecret(string? protectedSecret) => SftpSecret = protectedSecret;

    /// <summary>Pins the SFTP server's host key on the first connection.</summary>
    /// <param name="fingerprint">SHA-256 fingerprint, base64.</param>
    public void PinHostKey(string fingerprint) => SftpHostKey ??= fingerprint;

    /// <summary>Forgets the pinned host key, after the server's key changed on purpose.</summary>
    public void ForgetHostKey() => SftpHostKey = null;

    /// <summary>Pauses it, or lets it run again; either way plans start again.</summary>
    /// <param name="paused">Whether it is paused.</param>
    /// <param name="now">Now.</param>
    public void Pause(bool paused, DateTimeOffset now)
    {
        PausedAt = paused ? PausedAt ?? now : null;
        Revision++;
    }

    /// <summary>Records a run.</summary>
    /// <param name="status">ok, nothing, warning or failed.</param>
    /// <param name="message">What it did.</param>
    /// <param name="deliveredUntil">The new position, when the run moved it.</param>
    /// <param name="now">Now.</param>
    public void Ran(string status, string message, DateTimeOffset? deliveredUntil, DateTimeOffset now)
    {
        LastRunAt = now;
        LastStatus = status;
        LastMessage = message.Length > 500 ? message[..500] : message;

        if (deliveredUntil is not null)
        {
            DeliveredUntil = deliveredUntil;
        }
    }

    /// <summary>The next planned run after a time.</summary>
    /// <param name="after">After this time (UTC).</param>
    /// <param name="timeZone">The instance's time zone, for daily runs.</param>
    /// <returns>The time (UTC).</returns>
    public DateTimeOffset NextRun(DateTimeOffset after, TimeZoneInfo timeZone)
    {
        ArgumentNullException.ThrowIfNull(timeZone);

        switch (Schedule)
        {
            case FileDeliverySchedules.Hourly:
                var hour = new DateTimeOffset(after.UtcDateTime.Date.AddHours(after.UtcDateTime.Hour), TimeSpan.Zero);
                return hour.AddHours(1);
            case FileDeliverySchedules.Daily:
                var local = TimeZoneInfo.ConvertTime(after, timeZone);
                var at = DailyAt ?? new TimeOnly(6, 0);

                for (var day = 0; day < 3; day++)
                {
                    var date = local.Date.AddDays(day) + at.ToTimeSpan();
                    var candidate = new DateTimeOffset(date, timeZone.GetUtcOffset(date));

                    if (candidate > after)
                    {
                        return candidate.ToUniversalTime();
                    }
                }

                return after.AddDays(1);
            default:
                return after + FileDeliverySchedules.SoonEvery;
        }
    }

    private static string Folder(string? folder)
    {
        var clean = (folder ?? "").Trim().Replace('\\', '/');

        if (clean.Length == 0)
        {
            return "/";
        }

        if (clean.Contains("..", StringComparison.Ordinal) || clean.Length > 500)
        {
            throw new DomainValidationException("sftpFolder", "folder-invalid");
        }

        return clean;
    }
}

/// <summary>What, where and when for a file delivery.</summary>
/// <param name="Name">What the organisation calls it.</param>
/// <param name="Kind">answers, links or people.</param>
/// <param name="SurveyId">The survey.</param>
/// <param name="Format">csv or excel.</param>
/// <param name="Layout">wide or long (answers).</param>
/// <param name="Values">labels, codes or both (answers).</param>
/// <param name="Language">The language of labels.</param>
/// <param name="SendInvitations">People in: send an invitation email; otherwise a link only.</param>
/// <param name="Target">sftp or email.</param>
/// <param name="SftpHost">SFTP host.</param>
/// <param name="SftpPort">SFTP port.</param>
/// <param name="SftpUser">SFTP user.</param>
/// <param name="SftpFolder">SFTP folder.</param>
/// <param name="EmailTo">Email address.</param>
/// <param name="Schedule">hourly, daily or soon.</param>
/// <param name="DailyAt">Time of day for daily.</param>
public sealed record FileDeliverySettings(
    string Name,
    string Kind,
    Guid SurveyId,
    string Format,
    string? Layout,
    string? Values,
    string? Language,
    bool SendInvitations,
    string Target,
    string? SftpHost,
    int SftpPort,
    string? SftpUser,
    string? SftpFolder,
    string? EmailTo,
    string Schedule,
    TimeOnly? DailyAt);

/// <summary>One run of a file delivery, for its activity list.</summary>
public sealed class FileDeliveryRun
{
    /// <summary>Runs kept per delivery.</summary>
    public const int Kept = 50;

    // For EF Core.
    private FileDeliveryRun()
    {
        Status = "";
        Message = "";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets the delivery.</summary>
    public Guid DeliveryId { get; private set; }

    /// <summary>Gets when it ran (UTC).</summary>
    public DateTimeOffset At { get; private set; }

    /// <summary>Gets how it went: ok, nothing, warning or failed.</summary>
    public string Status { get; private set; }

    /// <summary>Gets whether it was a test.</summary>
    public bool Test { get; private set; }

    /// <summary>Gets the rows or people it moved.</summary>
    public int Rows { get; private set; }

    /// <summary>Gets the file it made or fetched.</summary>
    public string? FileName { get; private set; }

    /// <summary>Gets what it did, in words.</summary>
    public string Message { get; private set; }

    /// <summary>Records a run.</summary>
    /// <param name="id">New id.</param>
    /// <param name="delivery">The delivery.</param>
    /// <param name="status">ok, nothing, warning or failed.</param>
    /// <param name="test">Whether it was a test.</param>
    /// <param name="rows">Rows or people moved.</param>
    /// <param name="fileName">The file.</param>
    /// <param name="message">What it did.</param>
    /// <param name="now">Now.</param>
    /// <returns>The run.</returns>
    public static FileDeliveryRun Record(Guid id, FileDelivery delivery, string status, bool test, int rows, string? fileName, string message, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(delivery);
        ArgumentNullException.ThrowIfNull(message);

        return new FileDeliveryRun { Id = id, TenantId = delivery.TenantId, DeliveryId = delivery.Id, At = now, Status = status, Test = test, Rows = rows, FileName = fileName, Message = message.Length > 500 ? message[..500] : message };
    }
}
