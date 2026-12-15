// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.Identity;
using Askwerk.Api.Integrations;
using Askwerk.Application.Persistence;
using Askwerk.Application.Setup;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Surveys;

/// <summary>
/// Public API: surveys made, changed, published and closed by integrations (AWK-125, contract C1). The same
/// operations as in the designer; the audit log names the key or client, and the survey's creator is the person who
/// made it.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = PublicApi.Group)]
[Authorize(Policy = PublicApi.SurveysWrite)]
[Route("api/v1/surveys")]
[Produces("application/json")]
public sealed class PublicSurveyWritesController(
    AskwerkDbContext context,
    SurveyOperations operations,
    IUnitOfWork unitOfWork,
    IInstanceSettingsRepository settings,
    TimeProvider time,
    Askwerk.Api.App.Jobs.JobRunner runner) : ControllerBase
{
    private static readonly TimeSpan IdempotencyWindow = TimeSpan.FromHours(24);

    /// <summary>Creates a draft survey from Askwerk JSON.</summary>
    /// <remarks>
    /// Scope surveys:write. The definition follows askwerk.org/schemas/survey.json (also at /api/v1/schemas/survey.json);
    /// what GET /surveys/{id}/definition returns can be sent unchanged. With an Idempotency-Key header, the same key
    /// within 24 hours gives the same survey. Nothing is published.
    /// </remarks>
    /// <param name="request">The title and the definition.</param>
    /// <param name="idempotencyKey">Optional, at most 200 characters: makes a retried call safe.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The new survey.</returns>
    /// <response code="201">The survey, as draft, with its ETag and Location.</response>
    /// <response code="400">invalid-definition: errors names each place (title, definition.pages[0]…) with its codes.</response>
    /// <response code="401">unauthorized: no valid API key.</response>
    /// <response code="403">scope-missing: the key lacks surveys:write.</response>
    /// <response code="429">rate-limited: too many calls; see Retry-After.</response>
    [HttpPost]
    [Consumes("application/json")]
    [ProducesResponseType<PublicSurvey>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests, "application/problem+json")]
    public async Task<IActionResult> Create(PublicCreateSurveyRequest request, [FromHeader(Name = "Idempotency-Key")] string? idempotencyKey, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var actor = await ActorAsync(cancellationToken);
        var now = time.GetUtcNow();
        var remembered = string.IsNullOrWhiteSpace(idempotencyKey) ? null : $"{actor.Id}:{idempotencyKey.Trim()}";

        if (remembered is not null
            && await context.Surveys.FirstOrDefaultAsync(survey => survey.IdempotencyKey == remembered && survey.CreatedAt > now - IdempotencyWindow && survey.DeletedAt == null, cancellationToken) is { } earlier)
        {
            return await CreatedAsync(earlier, cancellationToken);
        }

        var errors = new Dictionary<string, string[]>(StringComparer.Ordinal);

        if (string.IsNullOrWhiteSpace(request.Title))
        {
            errors["title"] = ["title-required"];
        }
        else if (request.Title.Trim().Length > 200)
        {
            errors["title"] = ["title-too-long"];
        }

        if (idempotencyKey?.Trim().Length > 200)
        {
            errors["Idempotency-Key"] = ["too-long"];
        }

        var definition = await ReadAsync(request.Definition, errors, cancellationToken);

        if (errors.Count > 0 || definition is null)
        {
            return Invalid(errors);
        }

        var (survey, draft) = Survey.Create(Guid.CreateVersion7(now), User.TenantId()!.Value, request.Title!, definition.Languages, definition.DefaultLanguage, actor.UserId, now);
        draft.ReplaceDefinition(definition, now);
        survey.DraftSaved(definition, now);

        if (remembered is not null)
        {
            survey.CreatedWith(actor.Id, idempotencyKey!.Trim());
        }

        context.Surveys.Add(survey);
        context.SurveyVersions.Add(draft);
        await operations.AuditAsync(survey, "survey.created", actor, cancellationToken, JsonSerializer.Serialize(new { source = "api" }));
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return await CreatedAsync(survey, cancellationToken);
    }

    /// <summary>Replaces a survey's draft with Askwerk JSON.</summary>
    /// <remarks>
    /// Scope surveys:write. If-Match must carry the ETag the draft was read with, so no one else's change is
    /// overwritten. Published versions never change; publish the draft to make it the next version.
    /// </remarks>
    /// <param name="surveyId">The survey.</param>
    /// <param name="definition">The new draft.</param>
    /// <param name="ifMatch">The draft's ETag, from the ETag header or the survey's etag; required.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Nothing; the new ETag is in the header.</returns>
    /// <response code="200">Replaced; the ETag header is the draft's new ETag.</response>
    /// <response code="400">invalid-definition: errors names each place with its codes.</response>
    /// <response code="401">unauthorized: no valid API key.</response>
    /// <response code="403">scope-missing: the key lacks surveys:write.</response>
    /// <response code="404">survey-not-found.</response>
    /// <response code="409">survey-archived.</response>
    /// <response code="412">stale: the draft changed since it was read.</response>
    /// <response code="428">if-match-required: send the draft's ETag as If-Match.</response>
    /// <response code="429">rate-limited: too many calls; see Retry-After.</response>
    [HttpPut("{surveyId:guid}/definition")]
    [Consumes("application/json")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status412PreconditionFailed, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status428PreconditionRequired, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests, "application/problem+json")]
    public async Task<IActionResult> ReplaceDefinition(Guid surveyId, [FromBody] JsonElement definition, [FromHeader(Name = "If-Match")] string? ifMatch, CancellationToken cancellationToken)
    {
        if (await FindAsync(surveyId, cancellationToken) is not { } survey)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "survey-not-found");
        }

        if (survey.Status == SurveyStatus.Archived)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "survey-archived");
        }

        if (string.IsNullOrWhiteSpace(ifMatch))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status428PreconditionRequired, "if-match-required");
        }

        var draft = await operations.DraftOfAsync(surveyId, cancellationToken);

        if (!PublicApi.IfMatchAllows(ifMatch, SurveyOperations.ETagOf(draft)))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status412PreconditionFailed, "stale");
        }

        var errors = new Dictionary<string, string[]>(StringComparer.Ordinal);
        var read = await ReadAsync(definition, errors, cancellationToken);

        if (read is null)
        {
            return Invalid(errors);
        }

        var now = time.GetUtcNow();
        draft.ReplaceDefinition(read, now);
        survey.DraftSaved(read, now);
        await operations.AuditAsync(survey, "survey.definition-replaced", await ActorAsync(cancellationToken), cancellationToken, JsonSerializer.Serialize(new { version = draft.Number }));
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return PublicApi.WithETag(Ok(), SurveyOperations.ETagOf(draft));
    }

    /// <summary>Publishes a survey's draft as its next version.</summary>
    /// <remarks>
    /// Scope surveys:write. The same checks as in the designer run first. With If-Match, only the draft read with that
    /// ETag is published. Raises the webhook survey.published.
    /// </remarks>
    /// <param name="surveyId">The survey.</param>
    /// <param name="ifMatch">Optional: the draft's ETag; only that draft is published.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The version and the links.</returns>
    /// <response code="200">Published: the version's number and the links respondents open.</response>
    /// <response code="401">unauthorized: no valid API key.</response>
    /// <response code="403">scope-missing: the key lacks surveys:write.</response>
    /// <response code="404">survey-not-found.</response>
    /// <response code="409">publish-checks-failed (issues lists what blocks it), template-not-publishable or survey-archived.</response>
    /// <response code="412">stale: the draft changed since it was read.</response>
    /// <response code="429">rate-limited: too many calls; see Retry-After.</response>
    [HttpPost("{surveyId:guid}/publish")]
    [ProducesResponseType<PublicPublishedSurvey>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status412PreconditionFailed, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests, "application/problem+json")]
    public async Task<IActionResult> Publish(Guid surveyId, [FromHeader(Name = "If-Match")] string? ifMatch, CancellationToken cancellationToken)
    {
        if (await RefusalAsync(surveyId, ifMatch, cancellationToken) is { } refusal)
        {
            return refusal;
        }

        var survey = (await FindAsync(surveyId, cancellationToken))!;
        var outcome = await operations.PublishAsync(survey, await ActorAsync(cancellationToken), cancellationToken);

        if (outcome.Refusal is { } code)
        {
            return PublicApi.Problem(StatusCodes.Status409Conflict, code, new Dictionary<string, object?> { ["issues"] = outcome.Issues });
        }

        var links = (await SurveyLinks.OfAsync(context, settings, Request, survey, cancellationToken)).Select(link => link.Url).ToList();

        return Ok(new PublicPublishedSurvey(outcome.Version!.Value, links));
    }

    /// <summary>Closes a published survey: it takes no more responses; the results stay.</summary>
    /// <remarks>Scope surveys:write. With If-Match, only when the draft still has that ETag. Raises the webhook survey.closed.</remarks>
    /// <param name="surveyId">The survey.</param>
    /// <param name="ifMatch">Optional: the draft's ETag; closes only when it still matches.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Nothing.</returns>
    /// <response code="204">Closed.</response>
    /// <response code="401">unauthorized: no valid API key.</response>
    /// <response code="403">scope-missing: the key lacks surveys:write.</response>
    /// <response code="404">survey-not-found.</response>
    /// <response code="409">not-published (a draft or a closed survey) or survey-archived.</response>
    /// <response code="412">stale: the survey changed since it was read.</response>
    /// <response code="429">rate-limited: too many calls; see Retry-After.</response>
    [HttpPost("{surveyId:guid}/close")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status412PreconditionFailed, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests, "application/problem+json")]
    public async Task<IActionResult> Close(Guid surveyId, [FromHeader(Name = "If-Match")] string? ifMatch, CancellationToken cancellationToken)
    {
        if (await RefusalAsync(surveyId, ifMatch, cancellationToken) is { } refusal)
        {
            return refusal;
        }

        var survey = (await FindAsync(surveyId, cancellationToken))!;

        return await operations.CloseAsync(survey, await ActorAsync(cancellationToken), cancellationToken) is { } code
            ? PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, code)
            : NoContent();
    }

    /// <summary>The refusal for a publish or close: no survey, archived, or a stale If-Match; null to go ahead.</summary>
    private async Task<IActionResult?> RefusalAsync(Guid surveyId, string? ifMatch, CancellationToken cancellationToken)
    {
        if (await FindAsync(surveyId, cancellationToken) is not { } survey)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "survey-not-found");
        }

        if (survey.Status == SurveyStatus.Archived)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "survey-archived");
        }

        if (!PublicApi.IfMatchAllows(ifMatch, SurveyOperations.ETagOf(await operations.DraftOfAsync(surveyId, cancellationToken))))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status412PreconditionFailed, "stale");
        }

        return null;
    }

    private Task<Survey?> FindAsync(Guid surveyId, CancellationToken cancellationToken) =>
        context.Surveys.FirstOrDefaultAsync(survey => survey.Id == surveyId && survey.DeletedAt == null, cancellationToken);

    /// <summary>The key or client, and the person who made it: a survey always has a person as its creator.</summary>
    private async Task<SurveyActor> ActorAsync(CancellationToken cancellationToken)
    {
        var (kind, id) = User.IntegrationActor();
        var person = User.OAuthClientId() is { } client
            ? await context.OAuthClients.Where(row => row.Id == client).Select(row => row.CreatedBy).SingleAsync(cancellationToken)
            : await context.ApiKeys.Where(row => row.Id == User.ApiKeyId()).Select(row => row.CreatedBy).SingleAsync(cancellationToken);

        return new SurveyActor(kind, id, person);
    }

    /// <summary>Reads Askwerk JSON strictly and checks that its images belong to this organisation.</summary>
    private async Task<SurveyDefinition?> ReadAsync(JsonElement json, Dictionary<string, string[]> errors, CancellationToken cancellationToken)
    {
        var (definition, problems) = SurveyDefinitionJson.ReadStrict(json);

        foreach (var (place, codes) in problems)
        {
            errors[place.Length == 0 ? "definition" : $"definition.{place}"] = codes;
        }

        if (definition is null)
        {
            return null;
        }

        var images = ImagesOf(definition).ToList();
        var ids = images.Select(image => Guid.TryParse(image.Asset, out var id) ? id : Guid.Empty).Where(id => id != Guid.Empty).Distinct().ToList();
        var known = ids.Count == 0 ? [] : await context.Assets.Where(asset => ids.Contains(asset.Id)).Select(asset => asset.Id).ToListAsync(cancellationToken);

        foreach (var (place, asset) in images)
        {
            if (!Guid.TryParse(asset, out var id) || !known.Contains(id))
            {
                errors[$"definition.{place}"] = ["asset-not-found"];
            }
        }

        return errors.Count == 0 ? definition : null;
    }

    /// <summary>Every uploaded image the definition shows, with its place.</summary>
    private static IEnumerable<(string Place, string Asset)> ImagesOf(SurveyDefinition definition)
    {
        if (definition.HeaderImage is { } header)
        {
            yield return ("headerImage.asset", header.Asset);
        }

        for (var page = 0; page < definition.Pages.Count; page++)
        {
            var questions = definition.Pages[page].Questions;

            for (var question = 0; question < questions.Count; question++)
            {
                if (questions[question].Image is { } image)
                {
                    yield return ($"pages[{page}].questions[{question}].image.asset", image.Asset);
                }

                var options = questions[question].Options ?? [];

                for (var option = 0; option < options.Count; option++)
                {
                    if (options[option].Image is { } picture)
                    {
                        yield return ($"pages[{page}].questions[{question}].options[{option}].image.asset", picture.Asset);
                    }
                }
            }
        }
    }

    private static IActionResult Invalid(IReadOnlyDictionary<string, string[]> errors) =>
        PublicApi.Problem(StatusCodes.Status400BadRequest, "invalid-definition", new Dictionary<string, object?> { ["errors"] = errors });

    private async Task<IActionResult> CreatedAsync(Survey survey, CancellationToken cancellationToken)
    {
        var reader = new PublicSurveysController(context, settings, time, runner) { ControllerContext = ControllerContext };

        return PublicApi.WithETag(
            Created($"/api/v1/surveys/{survey.Id}", await reader.DescribeAsync(survey, cancellationToken)),
            SurveyOperations.ETagOf(await operations.DraftOfAsync(survey.Id, cancellationToken)));
    }
}

/// <summary>A survey to create from Askwerk JSON.</summary>
/// <param name="Title">Its internal title, at most 200 characters; respondents never see it.</param>
/// <param name="Definition">Askwerk JSON (askwerk.org/schemas/survey.json).</param>
public sealed record PublicCreateSurveyRequest(string? Title, JsonElement Definition);

/// <summary>A published version.</summary>
/// <param name="Version">The version's number: 1, 2, 3 …</param>
/// <param name="Links">Where respondents open it, primary first.</param>
public sealed record PublicPublishedSurvey(int Version, IReadOnlyList<string> Links);
