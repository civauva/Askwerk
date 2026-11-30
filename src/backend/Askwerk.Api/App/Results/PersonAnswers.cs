// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Identity;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Results;

/// <summary>
/// One person's answers inside a host product (W48, &lt;askwerk-person&gt;): the person's responses across surveys, found
/// by the External ID the host named in its hand-over token, and one of them read-only. A person session reaches nothing
/// else; the person comes from the session, never from the address.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(AuthenticationSchemes = EmbedSessions.Scheme)]
[Route("api/app/embed/person")]
public sealed class PersonAnswersController(AskwerkDbContext context) : ControllerBase
{
    /// <summary>The person's responses, newest first.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The responses; 403 for any session but a person session.</returns>
    [HttpGet]
    [ProducesResponseType<PersonResponses>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (Person() is not { } person)
        {
            return Forbid();
        }

        var responses = await OfAsync(person).ToListAsync(cancellationToken);
        var versionIds = responses.Select(response => response.SurveyVersionId).Distinct().ToList();
        var questions = (await context.SurveyVersions.AsNoTracking().Where(version => versionIds.Contains(version.Id)).ToListAsync(cancellationToken))
            .ToDictionary(version => version.Id, version => SurveyQuestions.Of(version.ReadDefinition()).Count);
        var responseIds = responses.Select(response => response.Id).ToList();
        // The privacy notice's agreement is not an answered question (AWK-101).
        var notices = context.SurveyQuestions.Where(question => question.Type == "privacy").Select(question => question.Id);
        var answered = await context.Answers.AsNoTracking().Where(answer => responseIds.Contains(answer.ResponseId) && !notices.Contains(answer.QuestionId))
            .GroupBy(answer => answer.ResponseId).Select(group => new { group.Key, Count = group.Select(answer => answer.QuestionId).Distinct().Count() })
            .ToDictionaryAsync(row => row.Key, row => row.Count, cancellationToken);
        var surveyIds = responses.Select(response => response.SurveyId).Distinct().ToList();
        var titles = await context.Surveys.AsNoTracking().Where(survey => surveyIds.Contains(survey.Id)).ToDictionaryAsync(survey => survey.Id, survey => survey.Title, cancellationToken);

        return Ok(new PersonResponses(
            person,
            [.. responses
                .OrderByDescending(response => response.CompletedAt ?? response.StartedAt)
                .Select(response =>
                {
                    var total = questions.GetValueOrDefault(response.SurveyVersionId);

                    return new PersonResponseItem(response.Id, response.SurveyId, titles.GetValueOrDefault(response.SurveyId, ""), Status(response), response.StartedAt, response.CompletedAt, Math.Min(answered.GetValueOrDefault(response.Id), total), total);
                })]));
    }

    /// <summary>One of the person's responses, every question with its answer, in the language it was answered in.</summary>
    /// <param name="responseId">The response.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The response; 403 for any session but a person session; 404 when it is not this person's.</returns>
    [HttpGet("responses/{responseId:guid}")]
    [ProducesResponseType<PersonResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Get(Guid responseId, CancellationToken cancellationToken)
    {
        if (Person() is not { } person)
        {
            return Forbid();
        }

        var response = await OfAsync(person).FirstOrDefaultAsync(row => row.Id == responseId, cancellationToken);

        if (response is null)
        {
            return NotFound();
        }

        var definition = (await context.SurveyVersions.AsNoTracking().SingleAsync(version => version.Id == response.SurveyVersionId, cancellationToken)).ReadDefinition();
        var title = await context.Surveys.AsNoTracking().Where(survey => survey.Id == response.SurveyId).Select(survey => survey.Title).SingleAsync(cancellationToken);
        var answers = await context.Answers.AsNoTracking().Where(answer => answer.ResponseId == responseId)
            .Join(context.SurveyQuestions, answer => answer.QuestionId, question => question.Id, (answer, question) => new { answer, question.QuestionKey })
            .ToDictionaryAsync(row => row.QuestionKey, row => row.answer, StringComparer.Ordinal, cancellationToken);
        var language = response.Language;
        var fallback = definition.DefaultLanguage;
        // Numbered like everywhere: the privacy notice takes no number; an "Information only" notice stores nothing (AWK-101).
        var numbers = SurveyQuestions.Of(definition).Select((question, index) => (question.Id, Number: index + 1)).ToDictionary(pair => pair.Id, pair => pair.Number, StringComparer.Ordinal);
        var items = Questions(definition)
            .Where(question => question.Type != QuestionType.Privacy || PrivacyNotice.Recorded(question))
            .Select(question =>
            {
                var value = answers.GetValueOrDefault(question.Id)?.ToValue(question.Type);

                return question.Type == QuestionType.Privacy
                    ? new PersonAnswer(question.Id, null, AnswerText.In(question.Text, language, fallback), "text", AnswerText.Agreement(value?.Option == PrivacyNotice.AgreedCode, language, fallback), null, null)
                    : Answer(question, numbers[question.Id], value, language, fallback);
            });

        return Ok(new PersonResponse(response.Id, response.SurveyId, title, Status(response), language, response.StartedAt, response.CompletedAt, [.. items]));
    }

    /// <summary>A question's answer as the person gave it: a scale with its range, the chosen options, or text.</summary>
    internal static PersonAnswer Answer(Question question, int number, AnswerValue? value, string language, string fallback)
    {
        var text = AnswerText.In(question.Text, language, fallback);

        if (value is null || value.IsEmpty)
        {
            return new PersonAnswer(question.Id, number, text, "none", null, null, null);
        }

        if (value.DontKnow != true && value.Number is { } chosen && question.Type is QuestionType.Rating or QuestionType.Nps or QuestionType.Slider)
        {
            var (min, max) = question.Type == QuestionType.Nps ? (0, 10) : question.Scale is { } scale ? (scale.Min, scale.Max) : (1, 5);

            return new PersonAnswer(question.Id, number, text, max - min <= 10 ? "scale" : "text", AnswerText.Format(question, value, language, fallback), null, new PersonScale(min, max, chosen));
        }

        if (value.DontKnow != true && question.Type is QuestionType.SingleChoice or QuestionType.MultipleChoice or QuestionType.Dropdown or QuestionType.YesNo
            && AnswerText.Format(question, value, language, fallback) is { } labels)
        {
            var codes = value.Options is { Count: > 0 } many ? many : value.Option is { } one ? [one] : [];
            var named = AnswerText.Options(question).ToDictionary(option => option.Code, option => AnswerText.In(option.Label, language, fallback), StringComparer.Ordinal);
            var chosenLabels = codes.Select(code => question.Other is { } other && code == other.Code && !string.IsNullOrWhiteSpace(value.Other)
                ? $"{named.GetValueOrDefault(code, code)} {value.Other}".Trim()
                : named.GetValueOrDefault(code, code)).ToList();

            return new PersonAnswer(question.Id, number, text, "choice", labels, chosenLabels, null);
        }

        return new PersonAnswer(question.Id, number, text, "text", AnswerText.Format(question, value, language, fallback), null, null);
    }

    // The person's responses: those the host named the person for, and those of invitations with their External ID.
    private IQueryable<SurveyResponse> OfAsync(string person)
    {
        var invited = context.Participants.Where(participant => participant.ExternalId == person).Select(participant => participant.Id);

        return context.Responses.AsNoTracking()
            .Where(response => response.RespondentExternalId == person || (response.ParticipantId != null && invited.Contains(response.ParticipantId.Value)))
            .Where(response => context.Surveys.Any(survey => survey.Id == response.SurveyId && survey.DeletedAt == null));
    }

    private string? Person() => User.FindFirst(EmbedSessions.PersonClaim)?.Value;

    private static string Status(SurveyResponse response) => response.Status == ResponseStatus.Complete ? "complete" : "partial";

    private static IEnumerable<Question> Questions(SurveyDefinition definition) =>
        definition.Pages.SelectMany(page => page.Questions).Where(question => question.Type is not (QuestionType.TextBlock or QuestionType.Image));
}

/// <summary>One person's responses (W48).</summary>
/// <param name="Person">The person's External ID.</param>
/// <param name="Items">The responses, newest first.</param>
public sealed record PersonResponses(string Person, IReadOnlyList<PersonResponseItem> Items);

/// <summary>One response in the person's list.</summary>
/// <param name="Id">The response.</param>
/// <param name="SurveyId">Its survey.</param>
/// <param name="Survey">The survey's title.</param>
/// <param name="Status">complete or partial.</param>
/// <param name="StartedAt">When it was started.</param>
/// <param name="CompletedAt">When it was finished; null while partial.</param>
/// <param name="Answered">Questions answered.</param>
/// <param name="Questions">Questions in the survey.</param>
public sealed record PersonResponseItem(Guid Id, Guid SurveyId, string Survey, string Status, DateTimeOffset StartedAt, DateTimeOffset? CompletedAt, int Answered, int Questions);

/// <summary>One of the person's responses, read-only.</summary>
/// <param name="Id">The response.</param>
/// <param name="SurveyId">Its survey.</param>
/// <param name="Survey">The survey's title.</param>
/// <param name="Status">complete or partial.</param>
/// <param name="Language">The language it was answered in.</param>
/// <param name="StartedAt">When it was started.</param>
/// <param name="CompletedAt">When it was finished.</param>
/// <param name="Answers">Every question, in order, with its answer.</param>
public sealed record PersonResponse(Guid Id, Guid SurveyId, string Survey, string Status, string Language, DateTimeOffset StartedAt, DateTimeOffset? CompletedAt, IReadOnlyList<PersonAnswer> Answers);

/// <summary>A question with the person's answer.</summary>
/// <param name="Id">The question.</param>
/// <param name="Number">Its number among the questions, from 1; null for the privacy notice, which is not one (AWK-101).</param>
/// <param name="Text">Its text.</param>
/// <param name="Kind">scale, choice, text, or none when not answered.</param>
/// <param name="Value">The answer as text.</param>
/// <param name="Chosen">For choice: the chosen labels.</param>
/// <param name="Scale">For scale: the range and the value.</param>
public sealed record PersonAnswer(string Id, int? Number, string Text, string Kind, string? Value, IReadOnlyList<string>? Chosen, PersonScale? Scale);

/// <summary>A scale answer.</summary>
/// <param name="Min">Lowest value.</param>
/// <param name="Max">Highest value.</param>
/// <param name="Value">The chosen value.</param>
public sealed record PersonScale(int Min, int Max, decimal Value);
