// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using Askwerk.Api.App.Exports;
using Askwerk.Api.App.Jobs;
using Askwerk.Api.App.Participants;
using Askwerk.Api.App.Results;
using Askwerk.Api.App.Surveys;
using Askwerk.Api.Identity;
using Askwerk.Application.Deliveries;
using Askwerk.Application.Email;
using Askwerk.Application.Exports;
using Askwerk.Application.Participants;
using Askwerk.Application.Setup;
using Askwerk.Domain.Integrations;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Pdf;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Deliveries;

/// <summary>A run of a file delivery.</summary>
/// <param name="DeliveryId">The delivery.</param>
/// <param name="Revision">The revision that planned it; a planned run of an older revision ends its chain.</param>
/// <param name="Manual">Started by hand ("Send now", "Send a test file"): runs whatever the revision, plans nothing.</param>
/// <param name="Test">A test: sends a sample and moves nothing on; people in only looks.</param>
public sealed record FileDeliveryPayload(Guid DeliveryId, int Revision, bool Manual = false, bool Test = false);

/// <summary>What a run did.</summary>
/// <param name="Status">ok, nothing, warning or failed.</param>
/// <param name="Rows">Rows or people moved.</param>
/// <param name="FileName">The file.</param>
/// <param name="Message">In words.</param>
/// <param name="DeliveredUntil">The new position, when it moved.</param>
internal sealed record DeliveryOutcome(string Status, int Rows, string? FileName, string Message, DateTimeOffset? DeliveredUntil = null);

/// <summary>Plans file delivery runs (W49, AWK-105).</summary>
public static class FileDeliveryPlans
{
    /// <summary>The job kind.</summary>
    public const string JobKind = "file-delivery";

    /// <summary>Most files people in reads per run.</summary>
    public const int FilesPerRun = 20;

    /// <summary>Plans the next run of the current revision, unless the delivery is paused.</summary>
    /// <param name="context">A context in the delivery's organisation.</param>
    /// <param name="delivery">The delivery.</param>
    /// <param name="timeZone">The instance's time zone.</param>
    /// <param name="now">Now.</param>
    public static void Plan(AskwerkDbContext context, FileDelivery delivery, TimeZoneInfo timeZone, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(delivery);

        if (delivery.PausedAt is null)
        {
            JobRunner.Enqueue(context, delivery.TenantId, JobKind, new FileDeliveryPayload(delivery.Id, delivery.Revision), delivery.NextRun(now, timeZone), now);
        }
    }

    /// <summary>The instance's time zone; UTC when it is unknown.</summary>
    /// <param name="id">An IANA time zone, e.g. Europe/Vienna.</param>
    /// <returns>The time zone.</returns>
    public static TimeZoneInfo TimeZone(string? id)
    {
        try
        {
            return string.IsNullOrWhiteSpace(id) ? TimeZoneInfo.Utc : TimeZoneInfo.FindSystemTimeZoneById(id);
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.Utc;
        }
    }
}

/// <summary>
/// Runs a file delivery (W49, AWK-105). Answers out writes the responses completed since the last run as CSV or
/// Excel; personal links out writes a ZIP with the list and a QR code per person; people in fetches lists from SFTP,
/// invites the people in them and moves each file to done or failed. Every run is recorded; a failure is recorded too
/// and the next planned run tries again, so a broken server never makes a storm of retries.
/// </summary>
public sealed partial class FileDeliveryJob(
    AskwerkDbContext context,
    ExportWriter writer,
    ISftpTransfer sftp,
    EmailSettingsProvider email,
    IEmailSender sender,
    ISecretProtector secrets,
    IInstanceSettingsRepository settings,
    TimeProvider time,
    ILogger<FileDeliveryJob> logger) : IJobHandler
{
    /// <summary>Largest file sent by email; bigger ones belong on SFTP.</summary>
    public const long MaxEmailBytes = 20 * 1024 * 1024;

    /// <inheritdoc />
    public string Kind => FileDeliveryPlans.JobKind;

    /// <inheritdoc />
    public async Task RunAsync(string payload, CancellationToken cancellationToken)
    {
        var work = JsonSerializer.Deserialize<FileDeliveryPayload>(payload, JsonSerializerOptions.Web)!;
        var delivery = await context.FileDeliveries.FirstOrDefaultAsync(row => row.Id == work.DeliveryId, cancellationToken);

        // Deleted, changed since or paused: this chain ends.
        if (delivery is null || (!work.Manual && (delivery.Revision != work.Revision || delivery.PausedAt is not null)))
        {
            return;
        }

        var instance = await settings.FindAsync(cancellationToken);
        var timeZone = FileDeliveryPlans.TimeZone(instance?.TimeZone);
        var now = time.GetUtcNow();
        var survey = await context.Surveys.FirstOrDefaultAsync(row => row.Id == delivery.SurveyId && row.DeletedAt == null, cancellationToken);
        DeliveryOutcome outcome;

        try
        {
            outcome = survey is null
                ? new DeliveryOutcome("failed", 0, null, "The survey was deleted.")
                : delivery.Kind switch
                {
                    FileDeliveryKinds.Answers => await AnswersAsync(delivery, survey, work.Test, timeZone, now, cancellationToken),
                    FileDeliveryKinds.Links => await LinksAsync(delivery, survey, work.Test, instance?.BaseAddress ?? "", timeZone, now, cancellationToken),
                    _ => await PeopleAsync(delivery, survey, work.Test, now, cancellationToken),
                };
        }
        catch (SftpTransferException failed)
        {
            outcome = new DeliveryOutcome("failed", 0, null, SftpMessage(failed));
        }
        catch (EmailRejectedException rejected)
        {
            outcome = new DeliveryOutcome("failed", 0, null, "The mail server refused the address: " + rejected.Message);
        }
        catch (DeliveryRefusedException refused)
        {
            outcome = new DeliveryOutcome("failed", 0, null, refused.Message);
        }
        catch (ExportTooLargeException)
        {
            outcome = new DeliveryOutcome("failed", 0, null, "Too many rows for Excel; choose CSV.");
        }
        catch (Exception unexpected) when (unexpected is not OperationCanceledException)
        {
            // Anything else shows as a failed run too, never as a quiet retry; the log has the details.
            LogFailed(unexpected, delivery.Id);
            outcome = new DeliveryOutcome("failed", 0, null, "The delivery failed: " + unexpected.Message);
        }

        delivery.Ran(work.Test ? (outcome.Status == "failed" ? "failed" : "ok") : outcome.Status, (work.Test ? "Test: " : "") + outcome.Message, work.Test ? null : outcome.DeliveredUntil, now);
        context.FileDeliveryRuns.Add(FileDeliveryRun.Record(Guid.CreateVersion7(now), delivery, outcome.Status, work.Test, outcome.Rows, outcome.FileName, outcome.Message, now));
        await TrimRunsAsync(delivery.Id, cancellationToken);

        if (!work.Manual)
        {
            FileDeliveryPlans.Plan(context, delivery, timeZone, now);
        }

        await context.SaveChangesAsync(cancellationToken);
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "File delivery {DeliveryId} failed.")]
    private partial void LogFailed(Exception exception, Guid deliveryId);

    /// <summary>The CSV list of a links delivery, for tests and the documentation's example.</summary>
    /// <param name="rows">External ID, name, email, link and QR file per person.</param>
    /// <returns>UTF-8 CSV with a byte order mark, so Excel reads umlauts.</returns>
    internal static byte[] LinksCsv(IEnumerable<(string? ExternalId, string? Name, string? Email, string Link, string QrFile)> rows)
    {
        var csv = new StringBuilder("external_id,name,email,link,qr_file\r\n");

        foreach (var row in rows)
        {
            csv.Append(Field(row.ExternalId)).Append(',').Append(Field(row.Name)).Append(',').Append(Field(row.Email)).Append(',').Append(Field(row.Link)).Append(',').Append(Field(row.QrFile)).Append("\r\n");
        }

        return [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(csv.ToString())];
    }

    private async Task<DeliveryOutcome> AnswersAsync(FileDelivery delivery, Survey survey, bool test, TimeZoneInfo timeZone, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (survey.PublishedVersion is null)
        {
            return new DeliveryOutcome("failed", 0, null, "The survey is not published yet.");
        }

        var exporter = writer.ExporterOf(delivery.Format) ?? throw new DeliveryRefusedException("Unknown format.");
        var request = new ExportRequest(delivery.Format, delivery.Layout, delivery.Values, "complete", Language: delivery.Language);
        using var file = new MemoryStream();
        var rows = 0;
        var after = delivery.DeliveredUntil ?? DateTimeOffset.UnixEpoch;

        // A test sends every completed response and moves nothing on; a run sends what was completed since the last one.
        var name = await writer.WriteAsync(survey, exporter, request, now, file, written => { rows = written; return Task.CompletedTask; }, cancellationToken, test ? null : (after, now));

        if (rows == 0 && !test)
        {
            return new DeliveryOutcome("nothing", 0, null, "No new answers.", now);
        }

        var fileName = Stamped(name, timeZone, now);
        await DeliverAsync(delivery, fileName, exporter.ContentType, file.ToArray(), $"{survey.Title}: {rows} answers", cancellationToken);

        return new DeliveryOutcome("ok", rows, fileName, $"{rows} answers in {fileName}.", now);
    }

    private async Task<DeliveryOutcome> LinksAsync(FileDelivery delivery, Survey survey, bool test, string baseAddress, TimeZoneInfo timeZone, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var since = delivery.DeliveredUntil ?? DateTimeOffset.UnixEpoch;
        var people = await context.Participants.AsNoTracking()
            .Where(row => row.SurveyId == survey.Id && (test || (row.CreatedAt > since && row.CreatedAt <= now)))
            .OrderBy(row => row.CreatedAt).ThenBy(row => row.ExternalId).ThenBy(row => row.Id)
            .ToListAsync(cancellationToken);

        if (people.Count == 0 && !test)
        {
            return new DeliveryOutcome("nothing", 0, null, "No new people.", now);
        }

        var links = await SurveyLinks.OfAsync(context, baseAddress, survey, cancellationToken);
        var hosts = await context.Invitations.AsNoTracking().Where(row => row.SurveyId == survey.Id).ToDictionaryAsync(row => row.Id, row => row.Host, cancellationToken);
        using var zip = new MemoryStream();
        var rows = new List<(string?, string?, string?, string, string)>();

        using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, leaveOpen: true))
        {
            var number = 0;

            foreach (var person in people)
            {
                var link = ParticipantsController.PersonalLink(links, hosts.GetValueOrDefault(person.InvitationId), person.Token);
                var qr = $"qr/{++number:0000}-{Slug(person.ExternalId ?? person.Id.ToString("N")[..8])}.png";
                rows.Add((person.ExternalId, person.Name, person.Email.Length == 0 ? null : person.Email, link, qr));
                var entry = archive.CreateEntry(qr, CompressionLevel.Fastest);
                await using var image = await entry.OpenAsync(cancellationToken);
                await image.WriteAsync(QrCode.Png(link), cancellationToken);
            }

            var list = archive.CreateEntry("links.csv", CompressionLevel.Optimal);
            await using var csv = await list.OpenAsync(cancellationToken);
            await csv.WriteAsync(LinksCsv(rows), cancellationToken);
        }

        var fileName = Stamped(SlugOf(survey.Title) + "-links.zip", timeZone, now);
        await DeliverAsync(delivery, fileName, "application/zip", zip.ToArray(), $"{survey.Title}: {people.Count} personal links", cancellationToken);

        return new DeliveryOutcome("ok", people.Count, fileName, $"{people.Count} personal links in {fileName}.", people.Count == 0 ? now : people[^1].CreatedAt);
    }

    private async Task<DeliveryOutcome> PeopleAsync(FileDelivery delivery, Survey survey, bool test, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var place = Place(delivery);
        var (all, hostKey) = await sftp.ListAsync(place, cancellationToken);
        delivery.PinHostKey(hostKey);
        var files = all.Where(file => file.Name.EndsWith(".csv", StringComparison.OrdinalIgnoreCase) || file.Name.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase)).Take(FileDeliveryPlans.FilesPerRun).ToList();

        if (test)
        {
            return new DeliveryOutcome("ok", 0, null, files.Count == 0 ? "The folder is reachable; no lists are waiting." : $"The folder is reachable; {files.Count} lists waiting: {string.Join(", ", files.Select(file => file.Name))}.");
        }

        if (files.Count == 0)
        {
            return new DeliveryOutcome("nothing", 0, null, "No new lists.");
        }

        if (survey.PublishedVersion is null)
        {
            return new DeliveryOutcome("failed", 0, null, "The survey is not published yet; the lists wait.");
        }

        var invited = 0;
        var skipped = 0;
        var failed = new List<string>();

        foreach (var file in files)
        {
            var people = Read(file.Name, await sftp.DownloadAsync(place, file.Name, cancellationToken));

            if (people is null)
            {
                failed.Add(file.Name);
                await sftp.MoveAsync(place, file.Name, "failed", cancellationToken);
                continue;
            }

            var outcome = await ParticipantInvites.InviteAsync(context, survey, people, delivery.SendInvitations, null, null, reminder: true, delivery.CreatedBy, byExternalId: true, now, cancellationToken);
            await context.SaveChangesAsync(cancellationToken);
            invited += outcome.Added.Count + outcome.Updated;
            skipped += outcome.Skipped;
            await sftp.MoveAsync(place, file.Name, "done", cancellationToken);
        }

        var status = failed.Count > 0 || skipped > 0 ? "warning" : "ok";
        var message = $"{invited} people from {files.Count - failed.Count} lists."
            + (skipped > 0 ? $" {skipped} lines not read (no email or External ID)." : "")
            + (failed.Count > 0 ? $" Not a list, moved to failed: {string.Join(", ", failed)}." : "");

        return new DeliveryOutcome(status, invited, files.Count == 1 ? files[0].Name : null, message);
    }

    // A table's people, by the same guesses as the import dialog; null when it is not a list of people.
    private static List<PublicPerson>? Read(string fileName, byte[] content)
    {
        IReadOnlyList<IReadOnlyList<string>> rows;

        try
        {
            rows = ParticipantList.ReadTable(fileName, content);
        }
        catch (Exception exception) when (exception is InvalidDataException or FormatException or IOException or System.Xml.XmlException)
        {
            return null;
        }

        if (rows.Count < 2)
        {
            return rows.Count == 1 ? [] : null;
        }

        var used = new HashSet<string>(StringComparer.Ordinal);
        var guesses = rows[0].Select(ParticipantList.Guess).Select(guess => guess == "field" || used.Add(guess) ? guess : "field").ToList();

        if (!guesses.Contains("email") && !guesses.Contains("externalId"))
        {
            return null;
        }

        string? Cell(IReadOnlyList<string> row, string guess)
        {
            var index = guesses.IndexOf(guess);

            return index >= 0 && index < row.Count && row[index].Trim().Length > 0 ? row[index].Trim() : null;
        }

        return [.. rows.Skip(1).Select(row =>
        {
            var name = Cell(row, "name") ?? string.Join(' ', new[] { Cell(row, "firstName"), Cell(row, "lastName") }.Where(part => part is not null));
            var fields = guesses.Select((guess, index) => (guess, index)).Where(column => column.guess == "field" && column.index < row.Count && row[column.index].Length > 0)
                .ToDictionary(column => rows[0][column.index], column => row[column.index]);

            return new PublicPerson(Cell(row, "email"), name.Length == 0 ? null : name, Cell(row, "language"), Cell(row, "externalId"), fields.Count == 0 ? null : fields);
        })];
    }

    private async Task DeliverAsync(FileDelivery delivery, string fileName, string contentType, byte[] content, string subject, CancellationToken cancellationToken)
    {
        if (delivery.Target == FileDeliveryTargets.Sftp)
        {
            delivery.PinHostKey(await sftp.UploadAsync(Place(delivery), fileName, new MemoryStream(content), cancellationToken));

            return;
        }

        if (content.LongLength > MaxEmailBytes)
        {
            throw new DeliveryRefusedException("The file is too large for email (over 20 MB); deliver it by SFTP.");
        }

        var smtp = await email.FindAsync(cancellationToken) ?? throw new DeliveryRefusedException("Email is not set up for this installation.");
        await sender.SendAsync(
            smtp.Smtp,
            new EmailMessage(delivery.EmailTo!, subject, $"{delivery.Name}\n\nThe file is attached: {fileName}.\n", null, [new EmailAttachment(fileName, contentType, content)]),
            cancellationToken);
    }

    private SftpPlace Place(FileDelivery delivery) =>
        new(delivery.SftpHost!, delivery.SftpPort, delivery.SftpUser!, delivery.SftpSecret is { } secret ? secrets.Unprotect(secret) : null, delivery.SftpFolder ?? "/", delivery.SftpHostKey);

    private async Task TrimRunsAsync(Guid deliveryId, CancellationToken cancellationToken)
    {
        var old = await context.FileDeliveryRuns.Where(row => row.DeliveryId == deliveryId).OrderByDescending(row => row.At).Skip(FileDeliveryRun.Kept - 1).ToListAsync(cancellationToken);
        context.FileDeliveryRuns.RemoveRange(old);
    }

    private static string SftpMessage(SftpTransferException failed) => failed.Code switch
    {
        "host-key-changed" => "The SFTP server's key changed since the first connection. Nothing was sent. If the server was replaced on purpose, choose \"Trust the new key\".",
        "sign-in-failed" => "The SFTP server refused the user name, password or key.",
        "host-unreachable" => "The SFTP server could not be reached.",
        "folder-missing" => "The folder does not exist on the SFTP server.",
        "not-allowed" => "The SFTP user may not write to or read from the folder.",
        _ => "SFTP failed: " + failed.Message,
    };

    // "results.csv" at 06:00 → "results-20261127-060000.csv", in the instance's time; seconds keep two runs in a minute apart.
    private static string Stamped(string fileName, TimeZoneInfo timeZone, DateTimeOffset now)
    {
        var local = TimeZoneInfo.ConvertTime(now, timeZone);
        var extension = Path.GetExtension(fileName);

        return Path.GetFileNameWithoutExtension(fileName) + "-" + local.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + extension;
    }

    private static string SlugOf(string title)
    {
        var slug = Slug(title);

        return slug.Length == 0 ? "survey" : slug;
    }

    private static string Slug(string text)
    {
        var slug = new StringBuilder();

        foreach (var character in text.ToLowerInvariant())
        {
            if (char.IsAsciiLetterOrDigit(character))
            {
                slug.Append(character);
            }
            else if (slug.Length > 0 && slug[^1] != '-')
            {
                slug.Append('-');
            }
        }

        var clean = slug.ToString().Trim('-');

        return clean[..Math.Min(clean.Length, 60)];
    }

    private static string Field(string? text) =>
        text is null ? "" : text.AsSpan().IndexOfAny(",\"\r\n") >= 0 ? "\"" + text.Replace("\"", "\"\"", StringComparison.Ordinal) + "\"" : text;
}

/// <summary>A delivery that cannot run as set up, with the reason in words.</summary>
/// <param name="message">The reason.</param>
public sealed class DeliveryRefusedException(string message) : Exception(message);
