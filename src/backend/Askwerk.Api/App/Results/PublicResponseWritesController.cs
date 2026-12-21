// SPDX-License-Identifier: AGPL-3.0-only
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Askwerk.Api.Identity;
using Askwerk.Api.Integrations;
using Askwerk.Api.App.Surveys;
using Askwerk.Domain.Participants;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Results;

/// <summary>
/// Public API: one response read, and responses sent by another system (AWK-138, B2). Answers go both ways in the
/// same long format: variable and code, as in the codebook, so a response read can be sent as it is. A sent response is
/// checked as the survey checks a respondent.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = PublicApi.Group)]
[Route("api/v1/surveys/{surveyId:guid}/responses")]
[Produces("application/json")]
public sealed class PublicResponseWritesController(AskwerkDbContext context, SurveyOperations operations, Askwerk.Application.Persistence.IUnitOfWork unitOfWork, TimeProvider time, Askwerk.Api.App.Diagnostics.AskwerkMetrics metrics) : ControllerBase
{
    private const int MaxAnswers = 2000;
    private static readonly TimeSpan IdempotencyWindow = TimeSpan.FromHours(24);

    /// <summary>Reads one response.</summary>
    /// <remarks>Scope responses:read. The same response the list returns: long format, labels in the chosen language, who answered.</remarks>
    /// <param name="surveyId">The survey.</param>
    /// <param name="responseId">The response.</param>
    /// <param name="language">Labels in this survey language; the default language when not given.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The response.</returns>
    /// <response code="200">The response.</response>
    /// <response code="401">unauthorized: no valid API key.</response>
    /// <response code="403">scope-missing: the key lacks responses:read.</response>
    /// <response code="404">survey-not-found or response-not-found.</response>
    [HttpGet("{responseId:guid}")]
    [Authorize(Policy = PublicApi.ResponsesRead)]
    [ProducesResponseType<PublicResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IActionResult> Read(Guid surveyId, Guid responseId, string? language, CancellationToken cancellationToken)
    {
        if (!await context.Surveys.AnyAsync(survey => survey.Id == surveyId && survey.DeletedAt == null, cancellationToken))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "survey-not-found");
        }

        var response = await context.Responses.AsNoTracking().FirstOrDefaultAsync(row => row.Id == responseId && row.SurveyId == surveyId, cancellationToken);

        return response is null
            ? PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "response-not-found")
            : Ok((await PublicResponsesController.ItemsAsync(context, [response], language, cancellationToken))[0]);
    }

    /// <summary>Sends a response from another system.</summary>
    /// <remarks>
    /// Scope responses:write. Answers in the long format a read returns: variable and value (codes from the codebook).
    /// participant names an invited person by id, externalId (with customerId where External IDs repeat) or the token of
    /// their link; without it the response is anonymous, as by the survey's open link. The answers are checked as the
    /// survey checks a respondent: only questions on the person's way, values that fit, the privacy notice's agreement,
    /// and with complete every required answer. complete false keeps the response partial; sending again for the same
    /// person fills it in, the variables sent replacing those answers. With an Idempotency-Key header, the same key
    /// within 24 hours gives the first result again. Webhooks get response.started, response.updated and
    /// response.completed as for answers in the survey.
    /// </remarks>
    /// <param name="surveyId">The survey.</param>
    /// <param name="request">Who answered, the language, the answers and whether it is complete.</param>
    /// <param name="idempotencyKey">Optional, at most 200 characters: makes a retried call safe.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The response as a read returns it.</returns>
    /// <response code="200">The person's partial response, filled in.</response>
    /// <response code="201">A new response.</response>
    /// <response code="401">unauthorized: no valid API key.</response>
    /// <response code="403">scope-missing: the key lacks responses:write.</response>
    /// <response code="404">survey-not-found or participant-not-found.</response>
    /// <response code="409">not-published, closed, already-answered or participant-ambiguous.</response>
    /// <response code="422">answers-invalid: errors lists each variable with its code.</response>
    [HttpPost]
    [Authorize(Policy = PublicApi.ResponsesWrite)]
    [Consumes("application/json")]
    [ProducesResponseType<PublicResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<PublicResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status422UnprocessableEntity, "application/problem+json")]
    public async Task<IActionResult> Send(Guid surveyId, PublicSendResponseRequest request, [FromHeader(Name = "Idempotency-Key")] string? idempotencyKey, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var survey = await context.Surveys.FirstOrDefaultAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken);

        if (survey is null)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "survey-not-found");
        }

        var actor = await ActorAsync(cancellationToken);
        var now = time.GetUtcNow();
        var key = idempotencyKey?.Trim();

        if (key?.Length > 200)
        {
            return Invalid([new PublicAnswerProblem("Idempotency-Key", "too-long")]);
        }

        var remembered = string.IsNullOrEmpty(key) ? null : $"{actor.Id}:{key}";

        if (remembered is not null
            && await context.Responses.AsNoTracking().FirstOrDefaultAsync(row => row.SurveyId == surveyId && row.IdempotencyKey == remembered && row.UpdatedAt > now - IdempotencyWindow, cancellationToken) is { } earlier)
        {
            return Ok((await PublicResponsesController.ItemsAsync(context, [earlier], request.Language, cancellationToken))[0]);
        }

        if (survey.PublishedVersion is null)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "not-published");
        }

        if (!survey.IsCollecting(now))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "closed");
        }

        Participant? participant = null;

        if (request.Participant is { } who)
        {
            var matches = await ParticipantsAsync(surveyId, who, cancellationToken);

            if (matches.Count == 0)
            {
                return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "participant-not-found");
            }

            if (matches.Count > 1)
            {
                return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "participant-ambiguous");
            }

            participant = matches[0];
        }

        if (participant is not null && (participant.Answered || await context.Responses.AnyAsync(row => row.ParticipantId == participant.Id && row.Status == ResponseStatus.Complete, cancellationToken)))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "already-answered");
        }

        var version = await context.SurveyVersions.SingleAsync(row => row.SurveyId == surveyId && row.Number == survey.PublishedVersion, cancellationToken);
        var definition = version.ReadDefinition();
        var cells = request.Answers ?? [];

        if (cells.Count > MaxAnswers)
        {
            return Invalid([new PublicAnswerProblem("answers", "too-many")]);
        }

        // A person's partial response is filled in (as their personal link would go on with it); otherwise a new one.
        var unfinished = participant is not null && !survey.Anonymous
            ? await context.Responses.Where(row => row.ParticipantId == participant.Id && row.Status == ResponseStatus.Partial).OrderByDescending(row => row.StartedAt).FirstOrDefaultAsync(cancellationToken)
            : null;
        var known = unfinished is null ? new Dictionary<string, AnswerValue>(StringComparer.Ordinal) : await Askwerk.Api.App.Run.RunController.AnswersAsync(context, unfinished, definition, cancellationToken);
        var book = Codebook.Of(definition, definition.DefaultLanguage);
        var read = book.Read(cells.Select(cell => new KeyValuePair<string, string?>(cell.Variable ?? "", cell.Value)));
        var problems = read.Problems.Select(problem => new PublicAnswerProblem(problem.Key, problem.Value)).ToList();
        var questions = definition.Pages.SelectMany(page => page.Questions).ToDictionary(question => question.Id, StringComparer.Ordinal);
        var sentQuestions = cells.Select(cell => book.Variables.FirstOrDefault(variable => variable.Name == cell.Variable)?.QuestionKey).OfType<string>().ToHashSet(StringComparer.Ordinal);

        foreach (var questionId in sentQuestions)
        {
            known.Remove(questionId);
        }

        foreach (var (questionId, value) in read.Answers)
        {
            known[questionId] = value;
        }

        var person = Askwerk.Api.App.Run.RunController.PersonValues(survey, participant, definition);
        var way = SurveyLogic.Route(definition, known, person);
        var shown = way.SelectMany(page => page.Questions).Select(question => question.Id).ToHashSet(StringComparer.Ordinal);
        var today = DateOnly.FromDateTime(now.UtcDateTime);

        foreach (var (questionId, value) in read.Answers)
        {
            var question = questions[questionId];

            if (!shown.Contains(questionId))
            {
                problems.Add(new PublicAnswerProblem(question.Variable, "not-shown"));
            }
            else if (question.Type != QuestionType.Privacy && AnswerRules.Check(question, value, today) is { } problem and not "required" and not "rows-missing")
            {
                problems.Add(new PublicAnswerProblem(question.Variable, problem));
            }
        }

        // Without agreement to be contacted (AWK-101) the contact answers are never stored.
        var notice = PrivacyNotice.Of(definition);

        if (notice is { Privacy.Mode: PrivacyMode.Contact } && !PrivacyNotice.Agreed(notice, known))
        {
            foreach (var contactId in PrivacyNotice.ContactQuestionIds(definition, notice))
            {
                known.Remove(contactId);
            }
        }

        if (notice is { Privacy.Mode: PrivacyMode.Required } && shown.Contains(notice.Id) && !PrivacyNotice.Agreed(notice, known))
        {
            problems.Add(new PublicAnswerProblem(notice.Variable, "privacy-required"));
        }

        if (request.Complete == true)
        {
            foreach (var question in way.SelectMany(page => page.Questions).Where(question => question.Required && question.Type != QuestionType.Privacy && !known.ContainsKey(question.Id)))
            {
                problems.Add(new PublicAnswerProblem(question.Variable, "required"));
            }
        }

        if (problems.Count > 0)
        {
            return Invalid(problems.DistinctBy(problem => (problem.Variable, problem.Code)).ToList());
        }

        var language = request.Language is { } chosen && definition.Languages.Contains(chosen) ? chosen : unfinished?.Language ?? definition.DefaultLanguage;
        var response = unfinished;
        var started = response is null;

        if (response is null)
        {
            var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
            response = SurveyResponse.Start(Guid.CreateVersion7(now), survey.TenantId, survey.Id, version.Id, language, definition.Pages[0].Id, Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token))), now);
            metrics.ResponseStarted();

            if (participant is not null && !survey.Anonymous)
            {
                response.StartedBy(participant.Id);
            }

            context.Responses.Add(response);
        }

        if (remembered is not null)
        {
            response.SentWith(actor.Id, key!);
        }

        await StoreAsync(response, version.Id, definition, known, now, cancellationToken);
        response.PageSaved(response.PageKey, now);

        if (started)
        {
            await WebhookService.RaiseAsync(context, survey.TenantId, "response.started", new { surveyId, responseId = response.Id, participantId = response.ParticipantId, version = version.Number }, now, cancellationToken, surveyId);
        }
        else
        {
            await WebhookService.RaiseAsync(context, survey.TenantId, "response.updated", new { surveyId, responseId = response.Id }, now, cancellationToken, surveyId);
        }

        if (request.Complete == true)
        {
            response.Complete(now);
            metrics.ResponseFinished();

            // An anonymous survey's invited person is only marked as having answered (W65, AWK-113).
            if (survey.Anonymous)
            {
                participant?.MarkAnswered();
            }

            await WebhookService.RaiseAsync(context, survey.TenantId, "response.completed", new { surveyId, responseId = response.Id, version = version.Number, completedAt = now }, now, cancellationToken, surveyId);
        }

        await operations.AuditAsync(survey, "response.submitted", actor, cancellationToken, JsonSerializer.Serialize(new { responseId = response.Id, complete = request.Complete == true, answers = read.Answers.Count }));
        await unitOfWork.SaveChangesAsync(cancellationToken);
        var item = (await PublicResponsesController.ItemsAsync(context, [await context.Responses.AsNoTracking().SingleAsync(row => row.Id == response.Id, cancellationToken)], language, cancellationToken))[0];

        return started ? Created($"/api/v1/surveys/{surveyId}/responses/{response.Id}", item) : Ok(item);
    }

    /// <summary>Stores the answers on the person's way; answers no longer there are removed.</summary>
    private async Task StoreAsync(SurveyResponse response, Guid versionId, SurveyDefinition definition, IReadOnlyDictionary<string, AnswerValue> answers, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var index = await context.SurveyQuestions.Where(question => question.SurveyVersionId == versionId).ToDictionaryAsync(question => question.QuestionKey, question => question.Id, cancellationToken);
        var stored = await context.Answers.Where(answer => answer.ResponseId == response.Id).ToDictionaryAsync(answer => answer.QuestionId, cancellationToken);

        foreach (var question in definition.Pages.SelectMany(page => page.Questions).Where(question => index.ContainsKey(question.Id) && question.Type != QuestionType.File))
        {
            var row = index[question.Id];
            stored.TryGetValue(row, out var existing);

            if (answers.GetValueOrDefault(question.Id) is not { IsEmpty: false } value)
            {
                if (existing is not null)
                {
                    context.Answers.Remove(existing);
                }

                continue;
            }

            if (existing is null)
            {
                existing = Answer.Create(Guid.CreateVersion7(now), response.TenantId, response.Id, row);
                context.Answers.Add(existing);
            }

            existing.Set(question.Type, value, now);
        }
    }

    /// <summary>The invited people the request names: by id, by the token of their link, or by External ID (and customer).</summary>
    private Task<List<Participant>> ParticipantsAsync(Guid surveyId, PublicRespondent who, CancellationToken cancellationToken)
    {
        var people = context.Participants.Where(row => row.SurveyId == surveyId);

        if (who.Id is { } id)
        {
            people = people.Where(row => row.Id == id);
        }
        else if (!string.IsNullOrWhiteSpace(who.Token))
        {
            people = people.Where(row => row.OwnToken == who.Token || row.Token == who.Token);
        }
        else if (!string.IsNullOrWhiteSpace(who.ExternalId))
        {
            people = people.Where(row => row.ExternalId == who.ExternalId && (who.CustomerId == null || row.CustomerId == who.CustomerId));
        }
        else
        {
            return Task.FromResult(new List<Participant>());
        }

        return people.Take(2).ToListAsync(cancellationToken);
    }

    private async Task<SurveyActor> ActorAsync(CancellationToken cancellationToken)
    {
        var (kind, id) = User.IntegrationActor();
        var person = User.OAuthClientId() is { } client
            ? await context.OAuthClients.Where(row => row.Id == client).Select(row => row.CreatedBy).SingleAsync(cancellationToken)
            : await context.ApiKeys.Where(row => row.Id == User.ApiKeyId()).Select(row => row.CreatedBy).SingleAsync(cancellationToken);

        return new SurveyActor(kind, id, person);
    }

    private static IActionResult Invalid(IReadOnlyList<PublicAnswerProblem> problems) =>
        PublicApi.Problem(StatusCodes.Status422UnprocessableEntity, "answers-invalid", new Dictionary<string, object?> { ["errors"] = problems });
}

/// <summary>A response sent from another system (AWK-138).</summary>
/// <param name="Participant">The invited person who answered; left out for an anonymous response.</param>
/// <param name="Language">The language answered in; the survey's default when not given.</param>
/// <param name="Complete">True when the response is finished; false or left out keeps it partial.</param>
/// <param name="Answers">One entry per variable, as a read returns them; at most 2000.</param>
public sealed record PublicSendResponseRequest(PublicRespondent? Participant = null, string? Language = null, bool? Complete = null, IReadOnlyList<PublicAnswerInput>? Answers = null);

/// <summary>Who answered: one of id, token or externalId.</summary>
/// <param name="Id">The participant's id.</param>
/// <param name="ExternalId">Their id in the other system.</param>
/// <param name="CustomerId">Their External Customer ID, where External IDs repeat across customers.</param>
/// <param name="Token">The token of their personal link.</param>
public sealed record PublicRespondent(Guid? Id = null, string? ExternalId = null, string? CustomerId = null, string? Token = null);

/// <summary>One variable's answer to send.</summary>
/// <param name="Variable">As in the codebook, e.g. SAT or SOURCE_2.</param>
/// <param name="Value">The code or number; text for open questions; empty to clear it.</param>
public sealed record PublicAnswerInput(string? Variable, string? Value);

/// <summary>What is wrong with one sent answer.</summary>
/// <param name="Variable">The variable, or answers / Idempotency-Key.</param>
/// <param name="Code">variable-unknown, variable-twice, variable-read-only, value-invalid, not-shown, required, privacy-required, an answer rule's code (e.g. answer-invalid, too-long), too-many or too-long.</param>
public sealed record PublicAnswerProblem(string Variable, string Code);
