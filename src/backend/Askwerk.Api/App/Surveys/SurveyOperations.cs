// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Surveys;

/// <summary>Who changes a survey: a person in the designer, or an API key or OAuth client and the person behind it.</summary>
/// <param name="Kind">The audit log's actor kind.</param>
/// <param name="Id">The user, key or client.</param>
/// <param name="UserId">The person: the user, or who made the key or client.</param>
public sealed record SurveyActor(AuditActorKind Kind, string Id, Guid UserId);

/// <summary>What publishing gave: the version, or why not.</summary>
/// <param name="Version">The published version's number.</param>
/// <param name="Refusal">template-not-publishable or publish-checks-failed; null when published.</param>
/// <param name="Issues">The publish checks' findings that block it.</param>
public sealed record PublishOutcome(int? Version, string? Refusal, IReadOnlyList<PublishIssue> Issues);

/// <summary>
/// Publishing and closing a survey, once for the App API and the Public API (AWK-125): the checks, the audit entry
/// and the webhook. The callers decide who may do it.
/// </summary>
public sealed class SurveyOperations(AskwerkDbContext context, IAuditWriter audit, IUnitOfWork unitOfWork, TimeProvider time, ITraceContext trace)
{
    /// <summary>A version's ETag (AWK-125): its number and its last save, e.g. "3-1765383600000".</summary>
    /// <param name="version">The version.</param>
    /// <returns>The quoted ETag.</returns>
    public static string ETagOf(SurveyVersion version)
    {
        ArgumentNullException.ThrowIfNull(version);

        return $"\"{version.Number}-{version.UpdatedAt.ToUnixTimeMilliseconds()}\"";
    }

    /// <summary>The survey's draft.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The draft.</returns>
    public Task<SurveyVersion> DraftOfAsync(Guid surveyId, CancellationToken cancellationToken) =>
        context.SurveyVersions.SingleAsync(version => version.SurveyId == surveyId && version.State == SurveyVersionState.Draft, cancellationToken);

    /// <summary>Publishes the draft after the publish checks (M3); renames become variable mappings.</summary>
    /// <param name="survey">The survey.</param>
    /// <param name="actor">Who publishes.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The version, or the refusal with its findings.</returns>
    public async Task<PublishOutcome> PublishAsync(Survey survey, SurveyActor actor, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(survey);
        ArgumentNullException.ThrowIfNull(actor);

        // A template is used, never published (W32).
        if (await context.SurveyTemplates.AnyAsync(template => template.SurveyId == survey.Id, cancellationToken))
        {
            return new PublishOutcome(null, "template-not-publishable", []);
        }

        var draft = await DraftOfAsync(survey.Id, cancellationToken);
        var definition = draft.ReadDefinition();
        var previous = survey.PublishedVersion is null
            ? null
            : (await context.SurveyVersions.FirstOrDefaultAsync(version => version.SurveyId == survey.Id && version.Number == survey.PublishedVersion, cancellationToken))?.ReadDefinition();
        var issues = DefinitionChecks.Check(definition, previous);

        if (issues.Any(issue => issue.Severity == IssueSeverity.Error))
        {
            return new PublishOutcome(
                null,
                "publish-checks-failed",
                [.. issues.Select(issue => new PublishIssue(issue.Code, issue.Severity.ToString().ToLowerInvariant(), issue.Path, issue.Language))]);
        }

        var now = time.GetUtcNow();

        if (previous is not null)
        {
            context.VariableMappings.AddRange(DefinitionChecks.VariableRenames(previous, definition)
                .Select(rename => new VariableMapping(Guid.CreateVersion7(now), survey.TenantId, survey.Id, rename.From, rename.To, draft.Number)));
        }

        var next = survey.Publish(draft, Guid.CreateVersion7(now), actor.UserId, now);
        var index = SurveyIndex.Build(draft, () => Guid.CreateVersion7(now));
        context.SurveyPages.AddRange(index.Pages);
        context.SurveyQuestions.AddRange(index.Questions);
        context.SurveyOptions.AddRange(index.Options);

        // The draft must be published (and stored) before the next draft exists: one draft per survey.
        // The published version keeps its draft's approvals; the entry says whether there was one (AWK-28, W16 E).
        var fingerprint = SurveyApproval.FingerprintOf(draft.Definition);
        var approved = await context.SurveyApprovals.AnyAsync(approval => approval.SurveyId == survey.Id && approval.Fingerprint == fingerprint, cancellationToken);
        await AuditAsync(survey, "survey.published", actor, cancellationToken, JsonSerializer.Serialize(new { version = draft.Number, fingerprint, approved }));
        await Askwerk.Api.Integrations.WebhookService.RaiseAsync(context, survey.TenantId, "survey.published", new { surveyId = survey.Id, version = draft.Number }, now, cancellationToken, survey.Id);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        context.SurveyVersions.Add(next);
        await context.SaveChangesAsync(cancellationToken);

        return new PublishOutcome(draft.Number, null, []);
    }

    /// <summary>Stops taking responses (W17 D); the results stay.</summary>
    /// <param name="survey">The survey.</param>
    /// <param name="actor">Who closes it.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>not-published when it is not taking responses; null when closed.</returns>
    public async Task<string?> CloseAsync(Survey survey, SurveyActor actor, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(survey);
        ArgumentNullException.ThrowIfNull(actor);
        var now = time.GetUtcNow();

        if (survey.StatusAt(now) != SurveyStatus.Published)
        {
            return "not-published";
        }

        survey.Close(now);
        await AuditAsync(survey, "survey.closed", actor, cancellationToken);
        await Askwerk.Api.Integrations.WebhookService.RaiseAsync(context, survey.TenantId, "survey.closed", new { surveyId = survey.Id }, now, cancellationToken, survey.Id);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return null;
    }

    /// <summary>Writes the survey's audit entry for the actor.</summary>
    /// <param name="survey">The survey.</param>
    /// <param name="action">The action, e.g. survey.created.</param>
    /// <param name="actor">Who did it.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <param name="diff">Details as JSON.</param>
    /// <returns>When written.</returns>
    public Task AuditAsync(Survey survey, string action, SurveyActor actor, CancellationToken cancellationToken, string? diff = null)
    {
        ArgumentNullException.ThrowIfNull(survey);
        ArgumentNullException.ThrowIfNull(actor);

        return audit.WriteAsync(
            new AuditContent(time.GetUtcNow(), survey.TenantId, actor.Kind, actor.Id, action, "Survey", survey.Id.ToString(), diff, trace.CurrentTraceId),
            cancellationToken);
    }
}
