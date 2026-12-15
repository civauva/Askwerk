// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Integrations;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Deliveries;

/// <summary>What an uploaded list did (AWK-127), as its run says it.</summary>
/// <param name="Status">ok or warning (some lines not read).</param>
/// <param name="People">People invited or updated.</param>
/// <param name="Message">What the run says, e.g. 2 people from 1 list. 1 line not read (no name).</param>
public sealed record PeopleUploadResult(string Status, int People, string Message);

/// <summary>
/// A list of people uploaded to a Fetch people delivery (AWK-127), in the browser or by API: read with the delivery's
/// columns and invited into its survey as it says, exactly like a list fetched from its SFTP folder, and shown in its
/// activity.
/// </summary>
internal static class PeopleUploads
{
    /// <summary>The largest list, 10 MB.</summary>
    public const int MaxBytes = 10 * 1024 * 1024;

    /// <summary>Reads and invites one list.</summary>
    /// <param name="context">A context in the delivery's organisation.</param>
    /// <param name="delivery">The delivery.</param>
    /// <param name="file">The list, CSV or Excel.</param>
    /// <param name="now">Now.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>The result, or a problem code with its status: not-people-in, paused or not-published (409); file-required, file-too-large, file-type or not-a-list (400).</returns>
    public static async Task<(PeopleUploadResult? Result, string? Problem, int Status)> UploadAsync(AskwerkDbContext context, FileDelivery delivery, IFormFile? file, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(delivery);

        if (delivery.Kind != FileDeliveryKinds.People)
        {
            return (null, "not-people-in", StatusCodes.Status409Conflict);
        }

        if (delivery.PausedAt is not null)
        {
            return (null, "paused", StatusCodes.Status409Conflict);
        }

        if (file is null || file.Length == 0)
        {
            return (null, "file-required", StatusCodes.Status400BadRequest);
        }

        if (file.Length > MaxBytes)
        {
            return (null, "file-too-large", StatusCodes.Status400BadRequest);
        }

        var name = Path.GetFileName(file.FileName);

        if (!name.EndsWith(".csv", StringComparison.OrdinalIgnoreCase) && !name.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) && !name.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase))
        {
            return (null, "file-type", StatusCodes.Status400BadRequest);
        }

        var survey = await context.Surveys.FirstOrDefaultAsync(row => row.Id == delivery.SurveyId && row.DeletedAt == null, cancellationToken);

        if (survey?.PublishedVersion is null)
        {
            return (null, "not-published", StatusCodes.Status409Conflict);
        }

        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, cancellationToken);

        if (await FileDeliveryJob.InviteListAsync(context, delivery, survey, name, buffer.ToArray(), now, cancellationToken) is not { } read)
        {
            return (null, "not-a-list", StatusCodes.Status400BadRequest);
        }

        var status = read.Refused.Count > 0 ? "warning" : "ok";
        var message = FileDeliveryJob.PeopleMessage(read.Invited, 1, read.Refused);
        delivery.Ran(status, $"Uploaded {name}: {message}", null, now);
        context.FileDeliveryRuns.Add(FileDeliveryRun.Record(Guid.CreateVersion7(now), delivery, status, false, read.Invited, name, message, now));
        var old = await context.FileDeliveryRuns.Where(row => row.DeliveryId == delivery.Id).OrderByDescending(row => row.At).Skip(FileDeliveryRun.Kept - 1).ToListAsync(cancellationToken);
        context.FileDeliveryRuns.RemoveRange(old);

        return (new PeopleUploadResult(status, read.Invited, message), null, StatusCodes.Status200OK);
    }
}
