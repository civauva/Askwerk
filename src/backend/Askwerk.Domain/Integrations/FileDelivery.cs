// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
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

/// <summary>The file personal links come in (AWK-111, W63).</summary>
public static class LinksFiles
{
    /// <summary>A ZIP with links.csv and one QR code per person.</summary>
    public const string Zip = "zip";

    /// <summary>One CSV with the chosen columns.</summary>
    public const string Csv = "csv";

    /// <summary>Every file type.</summary>
    public static readonly IReadOnlyList<string> All = [Zip, Csv];

    /// <summary>The separators a CSV can have, as stored; ";" opens directly in a German Excel, "\t" is a tab.</summary>
    public static readonly IReadOnlyList<string> Separators = [";", ",", "\t"];
}

/// <summary>What a column of the personal-links CSV shows (AWK-111, W63).</summary>
public static class LinkColumnSources
{
    /// <summary>The person's id in the other system.</summary>
    public const string ExternalId = "externalId";

    /// <summary>First name.</summary>
    public const string FirstName = "firstName";

    /// <summary>Last name.</summary>
    public const string LastName = "lastName";

    /// <summary>The name as one text.</summary>
    public const string Name = "name";

    /// <summary>Email address.</summary>
    public const string Email = "email";

    /// <summary>Language.</summary>
    public const string Language = "language";

    /// <summary>The personal link.</summary>
    public const string Link = "link";

    /// <summary>The code in the link.</summary>
    public const string Token = "token";

    /// <summary>A field of the person: field:&lt;name&gt;.</summary>
    public const string FieldPrefix = "field:";

    /// <summary>Every source but fields.</summary>
    public static readonly IReadOnlyList<string> All = [ExternalId, FirstName, LastName, Name, Email, Language, Link, Token];

    /// <summary>Whether a source is known.</summary>
    /// <param name="source">The source.</param>
    /// <returns>True when it is.</returns>
    public static bool Known(string? source) =>
        source is not null && (All.Contains(source) || (source.StartsWith(FieldPrefix, StringComparison.Ordinal) && source.Length > FieldPrefix.Length && source.Length <= 100));
}

/// <summary>A column of the personal-links CSV.</summary>
/// <param name="Source">What it shows (<see cref="LinkColumnSources"/>).</param>
/// <param name="Heading">Its heading in the file.</param>
public sealed record LinkColumn(string Source, string Heading);

/// <summary>What a column of a fetched people list holds (AWK-127): the roles a list's guess can give.</summary>
public static class PeopleColumnRoles
{
    /// <summary>A field of the person, under the column's own name or a chosen one.</summary>
    public const string Field = "field";

    /// <summary>Not read.</summary>
    public const string Skip = "skip";

    /// <summary>Every role.</summary>
    public static readonly IReadOnlyList<string> All =
        ["email", "name", "firstName", "lastName", "language", "birthdate", "street", "zip", "city", "externalId", "customerId", "token", Field, Skip];
}

/// <summary>
/// How a column of a fetched people list is read (AWK-127), where Askwerk's guess from the header is not enough.
/// </summary>
/// <param name="Header">The column's header, as the file names it (case is ignored).</param>
/// <param name="Role">What it holds (<see cref="PeopleColumnRoles"/>).</param>
/// <param name="Field">For a field: its name; the header when empty.</param>
public sealed record PeopleColumn(string Header, string Role, string? Field = null);

/// <summary>Where a file delivery puts or fetches its files.</summary>
public static class FileDeliveryTargets
{
    /// <summary>An SFTP server's folder.</summary>
    public const string Sftp = "sftp";

    /// <summary>An email address; out only.</summary>
    public const string Email = "email";

    /// <summary>Lists uploaded in the browser or by API (AWK-127); people in only, never planned.</summary>
    public const string Upload = "upload";

    /// <summary>Every target.</summary>
    public static readonly IReadOnlyList<string> All = [Sftp, Email, Upload];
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

    /// <summary>Most columns in a personal-links CSV.</summary>
    public const int MaxLinkColumns = 30;

    /// <summary>Most columns set for a fetched people list.</summary>
    public const int MaxPeopleColumns = 60;

    private static readonly IReadOnlyList<LinkColumn> DefaultLinkColumns =
        [new(LinkColumnSources.ExternalId, "external_id"), new(LinkColumnSources.Name, "name"), new(LinkColumnSources.Email, "email"), new(LinkColumnSources.Link, "link")];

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

    /// <summary>Gets the file personal links come in (<see cref="LinksFiles"/>); null for other kinds.</summary>
    public string? LinksFile { get; private set; }

    /// <summary>Gets the chosen columns of a personal-links CSV, as JSON; null otherwise.</summary>
    public string? LinkColumnsJson { get; private set; }

    /// <summary>Gets the chosen columns of a personal-links CSV, in order; empty otherwise.</summary>
    public IReadOnlyList<LinkColumn> LinkColumns =>
        LinkColumnsJson is null ? [] : JsonSerializer.Deserialize<List<LinkColumn>>(LinkColumnsJson, JsonSerializerOptions.Web) ?? [];

    /// <summary>Gets the columns of a fetched people list set by hand (AWK-127), as JSON; null otherwise.</summary>
    public string? PeopleColumnsJson { get; private set; }

    /// <summary>Gets the columns of a fetched people list set by hand (AWK-127); every other column is guessed.</summary>
    public IReadOnlyList<PeopleColumn> PeopleColumns =>
        PeopleColumnsJson is null ? [] : JsonSerializer.Deserialize<List<PeopleColumn>>(PeopleColumnsJson, JsonSerializerOptions.Web) ?? [];

    /// <summary>Gets the CSV's separator: ";", "," or "\t" for a tab; null unless personal links come as a CSV.</summary>
    public string? Separator { get; private set; }

    /// <summary>Gets whether the CSV starts with a heading row.</summary>
    public bool HeadingRow { get; private set; } = true;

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

        // People come from an SFTP folder or by upload (AWK-127); everything else goes to SFTP or email.
        var allowed = settings.Kind == FileDeliveryKinds.People ? [FileDeliveryTargets.Sftp, FileDeliveryTargets.Upload] : new[] { FileDeliveryTargets.Sftp, FileDeliveryTargets.Email };

        if (!allowed.Contains(settings.Target))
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
        else if (settings.Target == FileDeliveryTargets.Email && (string.IsNullOrWhiteSpace(settings.EmailTo) || !settings.EmailTo.Contains('@', StringComparison.Ordinal) || settings.EmailTo.Trim().Length > 254))
        {
            throw new DomainValidationException("emailTo", "email-invalid");
        }

        var links = settings.Kind == FileDeliveryKinds.Links;
        var linksFile = links ? settings.LinksFile ?? LinksFiles.Zip : null;

        if (links && !LinksFiles.All.Contains(linksFile!))
        {
            throw new DomainValidationException("linksFile", "links-file-invalid");
        }

        var csv = linksFile == LinksFiles.Csv;
        var columns = csv ? Columns(settings.LinkColumns) : null;
        var separator = csv ? settings.Separator ?? ";" : null;
        var peopleColumns = settings.Kind == FileDeliveryKinds.People ? PeopleColumnsOf(settings.PeopleColumns) : [];

        if (csv && !LinksFiles.Separators.Contains(separator!))
        {
            throw new DomainValidationException("separator", "separator-invalid");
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
        LinksFile = linksFile;
        LinkColumnsJson = columns is null ? null : JsonSerializer.Serialize(columns, JsonSerializerOptions.Web);
        Separator = separator;
        PeopleColumnsJson = peopleColumns.Count == 0 ? null : JsonSerializer.Serialize(peopleColumns, JsonSerializerOptions.Web);
        HeadingRow = !csv || settings.HeadingRow;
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

    private static List<PeopleColumn> PeopleColumnsOf(IReadOnlyList<PeopleColumn>? chosen)
    {
        if (chosen is null || chosen.Count == 0)
        {
            return [];
        }

        if (chosen.Count > MaxPeopleColumns)
        {
            throw new DomainValidationException("peopleColumns", "too-many-columns");
        }

        var columns = new List<PeopleColumn>();

        foreach (var column in chosen)
        {
            var header = column?.Header?.Trim() ?? "";
            var field = column?.Field?.Trim() is { Length: > 0 } name ? name : null;

            if (header.Length is 0 or > 200)
            {
                throw new DomainValidationException("peopleColumns", "header-invalid");
            }

            if (!PeopleColumnRoles.All.Contains(column!.Role) || field?.Length > 100)
            {
                throw new DomainValidationException("peopleColumns", "column-invalid");
            }

            if (columns.Any(each => string.Equals(each.Header, header, StringComparison.OrdinalIgnoreCase)))
            {
                throw new DomainValidationException("peopleColumns", "header-duplicate");
            }

            // Each role but field and skip is one column's.
            if (column.Role is not (PeopleColumnRoles.Field or PeopleColumnRoles.Skip) && columns.Any(each => each.Role == column.Role))
            {
                throw new DomainValidationException("peopleColumns", "role-duplicate");
            }

            columns.Add(new PeopleColumn(header, column.Role, column.Role == PeopleColumnRoles.Field ? field : null));
        }

        return columns;
    }

    private static List<LinkColumn> Columns(IReadOnlyList<LinkColumn>? chosen)
    {
        if (chosen is null || chosen.Count == 0)
        {
            return [.. DefaultLinkColumns];
        }

        if (chosen.Count > MaxLinkColumns)
        {
            throw new DomainValidationException("linkColumns", "too-many-columns");
        }

        var columns = new List<LinkColumn>();

        foreach (var column in chosen)
        {
            if (!LinkColumnSources.Known(column?.Source))
            {
                throw new DomainValidationException("linkColumns", "column-invalid");
            }

            var heading = column!.Heading?.Trim() ?? "";

            if (heading.Length is 0 or > 100)
            {
                throw new DomainValidationException("linkColumns", "heading-invalid");
            }

            if (columns.Any(each => string.Equals(each.Heading, heading, StringComparison.OrdinalIgnoreCase)))
            {
                throw new DomainValidationException("linkColumns", "heading-duplicate");
            }

            columns.Add(new LinkColumn(column.Source, heading));
        }

        return columns;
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
/// <param name="LinksFile">Personal links: zip (default) or csv.</param>
/// <param name="LinkColumns">Personal links as CSV: the columns in order; the ZIP list's when empty.</param>
/// <param name="Separator">Personal links as CSV: ";" (default), "," or "\t".</param>
/// <param name="HeadingRow">Personal links as CSV: whether a heading row comes first.</param>
/// <param name="PeopleColumns">People in: columns read as set here, not as guessed from the header (AWK-127).</param>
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
    TimeOnly? DailyAt,
    string? LinksFile = null,
    IReadOnlyList<LinkColumn>? LinkColumns = null,
    string? Separator = null,
    bool HeadingRow = true,
    IReadOnlyList<PeopleColumn>? PeopleColumns = null);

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
