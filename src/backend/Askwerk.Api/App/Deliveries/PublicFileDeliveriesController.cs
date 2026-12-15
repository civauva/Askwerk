// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Identity;
using Askwerk.Api.Integrations;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Integrations;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Deliveries;

/// <summary>
/// Public API: lists of people for a Fetch people delivery (AWK-127). A lead system that makes a CSV sends it here
/// instead of to an SFTP folder; Askwerk reads it with the columns set on the delivery and invites the people into its
/// survey, as the delivery says.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = PublicApi.Group)]
[Route("api/v1/file-deliveries")]
[Produces("application/json")]
public sealed class PublicFileDeliveriesController(
    AskwerkDbContext context,
    IAuditWriter audit,
    IUnitOfWork unitOfWork,
    TimeProvider time,
    ITraceContext trace) : ControllerBase
{
    /// <summary>Lists the organisation's Fetch people deliveries, to find the one to upload to.</summary>
    /// <remarks>Scope participants:write.</remarks>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The deliveries, by name.</returns>
    /// <response code="200">The deliveries.</response>
    /// <response code="401">unauthorized: no valid API key or token.</response>
    /// <response code="403">scope-missing: it lacks participants:write.</response>
    [HttpGet]
    [Authorize(Policy = PublicApi.ParticipantsWrite)]
    [ProducesResponseType<IReadOnlyList<PublicPeopleDelivery>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        var deliveries = await context.FileDeliveries.AsNoTracking()
            .Where(row => row.Kind == FileDeliveryKinds.People)
            .OrderBy(row => row.Name)
            .Select(row => new PublicPeopleDelivery(row.Id, row.Name, row.SurveyId, row.SendInvitations))
            .ToListAsync(cancellationToken);

        return Ok(deliveries);
    }

    /// <summary>Sends a list of people to a Fetch people delivery: read with its columns and invited into its survey.</summary>
    /// <remarks>
    /// Scope participants:write. multipart/form-data with the field file: CSV (UTF-8 or Windows-1252, ";" or ",") or
    /// Excel, at most 10 MB, a header row first. The same list as one fetched from the delivery's SFTP folder: people are
    /// matched by External ID within the customer number, then email; known people keep their link. The run shows in
    /// the delivery's activity.
    /// </remarks>
    /// <param name="id">The delivery.</param>
    /// <param name="file">The list.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>What it did.</returns>
    /// <response code="200">What it did: status ok or warning, people invited or updated, and the run's message.</response>
    /// <response code="400">file-required, file-too-large, file-type (not .csv, .txt or .xlsx) or not-a-list (no email or External ID column).</response>
    /// <response code="401">unauthorized: no valid API key or token.</response>
    /// <response code="403">scope-missing: it lacks participants:write.</response>
    /// <response code="404">delivery-not-found.</response>
    /// <response code="409">not-people-in (another kind of delivery), paused or not-published (its survey takes no answers yet).</response>
    [HttpPost("{id:guid}/lists")]
    [Authorize(Policy = PublicApi.ParticipantsWrite)]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(PeopleUploads.MaxBytes + 64 * 1024)]
    [ProducesResponseType<PeopleUploadResult>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict, "application/problem+json")]
    public async Task<IActionResult> Upload(Guid id, IFormFile? file, CancellationToken cancellationToken)
    {
        if (await context.FileDeliveries.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } delivery)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "delivery-not-found");
        }

        var now = time.GetUtcNow();
        var (result, problem, status) = await PeopleUploads.UploadAsync(context, delivery, file, now, cancellationToken);

        if (result is null)
        {
            return PublicApi.Problem(HttpContext, status, problem!);
        }

        var (kind, actor) = User.OAuthClientId() is { } clientId ? (AuditActorKind.OAuthClient, clientId.ToString()) : (AuditActorKind.ApiKey, User.ApiKeyId()!.Value.ToString());
        await audit.WriteAsync(new AuditContent(now, delivery.TenantId, kind, actor, "file-delivery.list-uploaded", "FileDelivery", delivery.Id.ToString(), $"{file!.FileName}: {result.Message}", trace.CurrentTraceId), cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok(result);
    }
}

/// <summary>A Fetch people delivery, to upload lists to.</summary>
/// <param name="Id">Its id.</param>
/// <param name="Name">Its name.</param>
/// <param name="SurveyId">The survey people are invited into.</param>
/// <param name="SendInvitations">Whether people with an address get an invitation email; otherwise a link only.</param>
public sealed record PublicPeopleDelivery(Guid Id, string Name, Guid SurveyId, bool SendInvitations);
