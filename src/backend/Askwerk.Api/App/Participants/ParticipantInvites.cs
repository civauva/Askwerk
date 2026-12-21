// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.App.Jobs;
using Askwerk.Api.Integrations;
using Askwerk.Application.Participants;
using Askwerk.Domain.Participants;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Participants;

/// <summary>What an invite call did.</summary>
/// <param name="Invitation">The new invitation, when anyone was added.</param>
/// <param name="Added">New people.</param>
/// <param name="Results">The invited and updated people, in the list's order.</param>
/// <param name="Updated">Known people with new details.</param>
/// <param name="Refused">Each person left out, with why: email-invalid, unsubscribed, name-required, token-invalid or token-taken.</param>
internal sealed record InviteOutcome(Invitation? Invitation, List<Participant> Added, List<Participant> Results, int Updated, List<PublicRefusedPerson> Refused)
{
    /// <summary>How many were left out.</summary>
    public int Skipped => Refused.Count;
}

/// <summary>
/// Adds or updates a survey's participants from another system's list (W36): the Public API and file deliveries
/// (W49, AWK-105) share it. Each person is matched by External ID, then email; known people keep their link. Someone
/// with an External ID and no address is invited by letter (AWK-77): a personal link, never an email. The caller saves.
/// </summary>
internal static class ParticipantInvites
{
    /// <summary>Adds or updates the people.</summary>
    /// <param name="context">A context in the survey's organisation.</param>
    /// <param name="survey">The survey; published.</param>
    /// <param name="people">The people.</param>
    /// <param name="send">Whether new people get an invitation email.</param>
    /// <param name="sendAt">When to send.</param>
    /// <param name="deadline">"Answer by".</param>
    /// <param name="reminder">One reminder before the deadline.</param>
    /// <param name="createdBy">Who invites.</param>
    /// <param name="byExternalId">Match by External ID first (otherwise email only).</param>
    /// <param name="now">Now.</param>
    /// <param name="cancellationToken">Cancels the queries.</param>
    /// <returns>What it did.</returns>
    public static async Task<InviteOutcome> InviteAsync(
        AskwerkDbContext context,
        Survey survey,
        IEnumerable<PublicPerson> people,
        bool send,
        DateTimeOffset? sendAt,
        DateOnly? deadline,
        bool reminder,
        Guid createdBy,
        bool byExternalId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var existing = await context.Participants.Where(row => row.SurveyId == survey.Id).ToListAsync(cancellationToken);
        var unsubscribed = (await context.Unsubscribes.Select(row => row.Email).ToListAsync(cancellationToken)).ToHashSet(StringComparer.Ordinal);
        var invitation = Invitation.Create(Guid.CreateVersion7(now), survey.TenantId, survey.Id, send, sendAt, deadline, reminder, null, createdBy, now);
        var added = new List<Participant>();
        var results = new List<Participant>();
        var refused = new List<PublicRefusedPerson>();
        var updated = 0;

        foreach (var (person, index) in people.Select((person, index) => (person, index)))
        {
            var details = new ParticipantInput(person.Email?.Trim().ToLowerInvariant(), person.Name, person.Language, string.IsNullOrWhiteSpace(person.ExternalId) ? null : person.ExternalId.Trim(), person.Fields, person.FirstName, person.LastName, person.Birthdate?.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), person.Street, person.Zip, person.City, person.CustomerId).Details();
            var token = string.IsNullOrWhiteSpace(person.Token) ? null : person.Token.Trim();
            void Refuse(string code) => refused.Add(new PublicRefusedPerson(index, person.Email, code));

            // Someone for a printed letter (AWK-77) has an External ID and no address: a personal link, never an email.
            var letter = details.Email.Length == 0 && details.ExternalId is not null;

            if (!letter && !ParticipantList.IsAddress(details.Email))
            {
                Refuse("email-invalid");
                continue;
            }

            var known = (details.ExternalId is { } id && (byExternalId || letter) ? PersonKey.Find(existing, id, details.CustomerId, row => row.ExternalId, row => row.CustomerId) : null) ?? (letter ? null : existing.Find(row => row.Email == details.Email));

            if (known is not null)
            {
                // A known person keeps their link; a token sent for them is not used. Someone by letter (AWK-77) keeps
                // the address they have.
                var merged = details.Or(known.Details(), person.Fields ?? PersonDetails.ReadFields(known.Fields));
                known.Change(letter ? new PersonDetails(known.Email, null, merged.Language, merged.ExternalId, merged.Fields, merged.FirstName, merged.LastName, merged.Birthdate, merged.Street, merged.Zip, merged.City, merged.CustomerId) : merged);
                updated += results.Contains(known) ? 0 : 1;
                results.Add(known);
            }
            else if (unsubscribed.Contains(details.Email))
            {
                Refuse("unsubscribed");
            }
            else if (!details.HasNames)
            {
                Refuse("name-required");
            }
            else if (token is not null && !Participant.IsOwnToken(token))
            {
                Refuse("token-invalid");
            }
            else if (token is not null && existing.Any(row => row.OwnToken == token))
            {
                Refuse("token-taken");
            }
            else
            {
                var participant = Participant.Add(Guid.CreateVersion7(now), survey.TenantId, survey.Id, invitation.Id, details, null, now, token);
                context.Participants.Add(participant);
                existing.Add(participant);
                added.Add(participant);
                results.Add(participant);
            }
        }

        if (added.Count == 0)
        {
            return new InviteOutcome(null, added, results, updated, refused);
        }

        // Systems that copy people learn of each new one (AWK-138): ids only, never the link.
        await WebhookService.RaiseEachAsync(context, survey.TenantId, "participant.created", [.. added.Select(person => (object)new { surveyId = survey.Id, participantId = person.Id, externalId = person.ExternalId })], now, cancellationToken, survey.Id);

        context.Invitations.Add(invitation);

        if (send)
        {
            JobRunner.Enqueue(context, survey.TenantId, ParticipantsController.SendInvitations, new SendInvitationsPayload(invitation.Id), invitation.SendAt, now);

            if (invitation.RemindAt is { } remindAt)
            {
                JobRunner.Enqueue(context, survey.TenantId, ParticipantsController.SendReminders, new SendRemindersPayload(survey.Id, invitation.Id), remindAt, now);
            }
        }

        return new InviteOutcome(invitation, added, results, updated, refused);
    }
}
