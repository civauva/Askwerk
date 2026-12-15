// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Storage;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Privacy;

/// <summary>
/// Erase a person (W65, AWK-113): when someone asks to be forgotten, owners and admins find them by email or External ID
/// and erase their responses with answers and files, and on request their contact and invitations. Anonymous responses
/// cannot be found. The audit log records only how much was erased, never who.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/privacy")]
public sealed partial class PrivacyController(AskwerkDbContext context, IAuditWriter audit, IUnitOfWork unitOfWork, IFileStorage storage, TimeProvider time, ITraceContext trace, ILogger<PrivacyController> logger) : ControllerBase
{
    /// <summary>What Askwerk holds about a person: their contact, responses per survey with files, and invitations.</summary>
    /// <param name="request">Their email address or External ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>What was found; 403 for roles other than owner and admin.</returns>
    [HttpPost("erase/preview")]
    [ProducesResponseType<ErasePreview>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Preview(EraseRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!await MayEraseAsync(cancellationToken))
        {
            return Forbid();
        }

        var found = await FindAsync(request.Who, cancellationToken);
        var titles = await context.Surveys.IgnoreQueryFilters().Where(survey => found.Responses.Select(response => response.SurveyId).Contains(survey.Id)).ToDictionaryAsync(survey => survey.Id, survey => survey.Title, cancellationToken);
        var surveys = found.Responses
            .GroupBy(response => response.SurveyId)
            .Select(group => new ErasedSurvey(group.Key, titles.GetValueOrDefault(group.Key) ?? "", group.Count(), group.Sum(response => response.Files)))
            .OrderBy(survey => survey.Title, StringComparer.CurrentCultureIgnoreCase)
            .ToList();

        return Ok(new ErasePreview(found.Person, surveys, found.ParticipantIds.Count));
    }

    /// <summary>Erases what <see cref="Preview"/> finds; cannot be undone.</summary>
    /// <param name="request">Their email address or External ID, and whether their contact and invitations go too.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>How much was erased; 403 for roles other than owner and admin.</returns>
    [HttpPost("erase")]
    [ProducesResponseType<Erased>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Erase(EraseRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (!await MayEraseAsync(cancellationToken) || User.TenantId() is not { } tenantId)
        {
            return Forbid();
        }

        var found = await FindAsync(request.Who, cancellationToken);
        IReadOnlyList<string> files;
        int responses, invitations = 0, contacts = 0;

        await using (var transaction = await context.Database.BeginTransactionAsync(cancellationToken))
        {
            (responses, files) = await ResponseEraser.EraseAsync(context, [.. found.Responses.Select(response => response.Id)], cancellationToken);

            if (request.RemovePerson)
            {
                invitations = await context.Participants.Where(participant => found.ParticipantIds.Contains(participant.Id)).ExecuteDeleteAsync(cancellationToken);
                contacts = await context.Contacts.Where(contact => found.ContactIds.Contains(contact.Id)).ExecuteDeleteAsync(cancellationToken);
            }

            // Only the counts: the log must not keep what was erased.
            var diff = JsonSerializer.Serialize(new { responses, files = files.Count, invitations, contacts });
            await audit.WriteAsync(new AuditContent(time.GetUtcNow(), tenantId, AuditActorKind.User, User.UserId().ToString()!, "privacy.person-erased", "Person", "erased", diff, trace.CurrentTraceId), cancellationToken);
            await unitOfWork.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }

        ResponseEraser.DeleteFiles(storage, files, logger);

        return Ok(new Erased(responses, files.Count, invitations, contacts));
    }

    private async Task<bool> MayEraseAsync(CancellationToken cancellationToken)
    {
        var tenantId = User.TenantId();
        var userId = User.UserId();

        return tenantId is not null && await context.Memberships.AnyAsync(membership => membership.TenantId == tenantId && membership.UserId == userId && (membership.Role == TenantRole.Owner || membership.Role == TenantRole.Admin), cancellationToken);
    }

    /// <summary>
    /// Finds the person: contacts with the email address or External ID, then everything that carries any address or ID
    /// of those contacts, so one person known by both is found by either.
    /// </summary>
    private async Task<Found> FindAsync(string? who, CancellationToken cancellationToken)
    {
        var text = who?.Trim() ?? "";

        if (text.Length == 0)
        {
            return new Found(null, [], [], []);
        }

        var emails = new List<string>();
        var ids = new List<string>();

        if (text.Contains('@', StringComparison.Ordinal))
        {
            emails.Add(text.ToLowerInvariant());
        }
        else
        {
            ids.Add(text);
        }

        // Translated to lower() in PostgreSQL; the culture does not apply there.
#pragma warning disable CA1304, CA1311
        var contacts = await context.Contacts.AsNoTracking()
            .Where(contact => emails.Contains(contact.Email.ToLower()) || (contact.ExternalId != null && ids.Contains(contact.ExternalId)))
            .ToListAsync(cancellationToken);
        emails.AddRange(contacts.Where(contact => contact.Email.Length > 0).Select(contact => contact.Email.ToLowerInvariant()));
        ids.AddRange(contacts.Where(contact => !string.IsNullOrEmpty(contact.ExternalId)).Select(contact => contact.ExternalId!));
        var contactIds = contacts.Select(contact => contact.Id).ToList();
        var participants = await context.Participants.AsNoTracking()
            .Where(participant => (participant.ContactId != null && contactIds.Contains(participant.ContactId.Value)) || emails.Contains(participant.Email.ToLower()) || (participant.ExternalId != null && ids.Contains(participant.ExternalId)))
            .ToListAsync(cancellationToken);
        var participantIds = participants.Select(participant => participant.Id).ToList();
        var responses = await context.Responses.AsNoTracking()
            .Where(response => (response.ParticipantId != null && participantIds.Contains(response.ParticipantId.Value))
                || (response.RespondentEmail != null && emails.Contains(response.RespondentEmail.ToLower()))
                || (response.RespondentExternalId != null && ids.Contains(response.RespondentExternalId)))
            .Select(response => new FoundResponse(response.Id, response.SurveyId, context.ResponseFiles.Count(file => file.ResponseId == response.Id)))
            .ToListAsync(cancellationToken);
#pragma warning restore CA1304, CA1311
        var person = contacts.Select(contact => new ErasePerson(PersonName(contact.Name, contact.FirstName, contact.LastName), contact.Email, contact.ExternalId)).FirstOrDefault()
            ?? participants.Select(participant => new ErasePerson(PersonName(participant.Name, participant.FirstName, participant.LastName), participant.Email, participant.ExternalId)).FirstOrDefault();

        return new Found(person, contactIds, participantIds, responses);
    }

    private static string? PersonName(string? name, string? first, string? last) =>
        !string.IsNullOrWhiteSpace(name) ? name : string.Join(' ', new[] { first, last }.Where(part => !string.IsNullOrWhiteSpace(part))) is { Length: > 0 } joined ? joined : null;

    private sealed record Found(ErasePerson? Person, List<Guid> ContactIds, List<Guid> ParticipantIds, List<FoundResponse> Responses);

    private sealed record FoundResponse(Guid Id, Guid SurveyId, int Files);
}

/// <summary>Whom to erase.</summary>
/// <param name="Who">Their email address or External ID.</param>
/// <param name="RemovePerson">Whether their contact and their invitations to surveys go too.</param>
public sealed record EraseRequest(string? Who, bool RemovePerson = false);

/// <summary>What Askwerk holds about a person.</summary>
/// <param name="Person">Their contact, else their first invitation; null when neither was found.</param>
/// <param name="Surveys">Their responses, per survey.</param>
/// <param name="Invitations">Their invitations to surveys.</param>
public sealed record ErasePreview(ErasePerson? Person, IReadOnlyList<ErasedSurvey> Surveys, int Invitations);

/// <summary>The person as Askwerk knows them.</summary>
/// <param name="Name">Their name, if known.</param>
/// <param name="Email">Their email address.</param>
/// <param name="ExternalId">Their ID in the organisation's other system.</param>
public sealed record ErasePerson(string? Name, string Email, string? ExternalId);

/// <summary>A survey the person answered.</summary>
/// <param name="Id">The survey.</param>
/// <param name="Title">Its internal title.</param>
/// <param name="Responses">Their responses to it.</param>
/// <param name="Files">Files uploaded with them.</param>
public sealed record ErasedSurvey(Guid Id, string Title, int Responses, int Files);

/// <summary>How much was erased.</summary>
/// <param name="Responses">Responses, with their answers.</param>
/// <param name="Files">Uploaded files.</param>
/// <param name="Invitations">Invitations to surveys.</param>
/// <param name="Contacts">Contacts.</param>
public sealed record Erased(int Responses, int Files, int Invitations, int Contacts);
