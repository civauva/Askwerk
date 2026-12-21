// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.App.Run;
using Askwerk.Api.App.Themes;
using Askwerk.Domain.Surveys;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Results;

/// <summary>A response as the person saw it (W77, AWK-139): the survey they answered, in its look, with their answers.</summary>
public sealed partial class ResultsController
{
    /// <summary>
    /// One response as the person saw it (W77, AWK-139): the version they answered with the survey's look, their answers
    /// by question, and the pages in order: shown and when saved, skipped by the logic and why, or not reached.
    /// </summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="responseId">The response.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The response as the runner draws it; 404 when it is not one of this survey's.</returns>
    [HttpGet("responses/{responseId:guid}/seen")]
    [ProducesResponseType<ResponseSeen>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ResponseSeen>> Seen(Guid surveyId, Guid responseId, CancellationToken cancellationToken)
    {
        var response = await context.Responses.FirstOrDefaultAsync(row => row.Id == responseId && row.SurveyId == surveyId, cancellationToken);
        var survey = await context.Surveys.FirstOrDefaultAsync(row => row.Id == surveyId, cancellationToken);

        if (response is null || survey is null)
        {
            return NotFound();
        }

        var version = await context.SurveyVersions.SingleAsync(row => row.Id == response.SurveyVersionId, cancellationToken);
        var definition = version.ReadDefinition();
        var participant = response.ParticipantId is { } participantId ? await context.Participants.FirstOrDefaultAsync(row => row.Id == participantId, cancellationToken) : null;
        var person = RunController.PersonValues(survey, participant, definition);
        var answers = await RunController.AnswersAsync(context, response, definition, cancellationToken);
        var organisation = await context.Tenants.Where(tenant => tenant.Id == survey.TenantId).Select(tenant => tenant.Name).SingleAsync(cancellationToken);
        var theme = SurveyThemes.ToJson(await SurveyThemes.ShownAsync(context, survey, cancellationToken));
        var language = response.Language;
        var fallback = definition.DefaultLanguage;
        string In(TranslatedText? text) => AnswerText.In(text, language, fallback);

        // The pages in order: on the person's way, skipped by the logic, or after where a partial response stopped.
        var way = SurveyLogic.Route(definition, answers, person).Select(routed => routed.Page.Id).ToList();
        var saved = response.SavedPages;
        // A partial response continues on its page key: that page and those after it were not saved yet.
        var stopped = response.Status == ResponseStatus.Partial ? way.IndexOf(response.PageKey) - 1 : way.Count - 1;
        var pages = definition.Pages.Select(page =>
        {
            var at = way.IndexOf(page.Id);
            var state = at < 0 ? "skipped" : stopped >= -1 && at > stopped ? "not-reached" : "shown";
            var why = state == "skipped" && page.ShowWhen is { } when ? LogicSentences.Of(when, definition, In, language.StartsWith("de", StringComparison.Ordinal)) : null;

            return new SeenPage(page.Id, In(page.Title), state, saved.TryGetValue(page.Id, out var time) ? time : null, why);
        }).ToList();

        // Starting answers the person changed (AWK-132): what they started with, as the list shows it.
        var changed = new Dictionary<string, string>(StringComparer.Ordinal);
        var fields = participant is null ? null : PersonValuesOf(participant);

        foreach (var question in definition.Pages.SelectMany(page => page.Questions).Where(question => question.StartsWith is { Hidden: not true }))
        {
            var began = fields is null ? "" : StartedWith(question, question.StartsWith!, fields, language, fallback);
            var now = answers.TryGetValue(question.Id, out var value) ? Text(question, value, language, fallback) ?? "" : "";

            if (began.Length > 0 && began != now)
            {
                changed[question.Id] = began;
            }
        }

        var name = participant is null ? null : participant.Name ?? $"{participant.FirstName} {participant.LastName}".Trim();

        return new ResponseSeen(
            new RunSurvey(survey.Id, organisation, "open", JsonDocument.Parse(version.Definition).RootElement, theme, OneResponsePerPerson: survey.OneResponsePerPerson, Anonymous: survey.Anonymous, Person: person),
            new RunResponse(Lower(response.Status), response.PageKey, language, answers),
            version.Number,
            pages,
            changed,
            string.IsNullOrWhiteSpace(name) ? null : name,
            response.CompletedAt);
    }
}

/// <summary>A response as the person saw it (W77).</summary>
/// <param name="Survey">The version they answered, with the survey's look, as the runner opens it.</param>
/// <param name="Response">Their answers by question id, the language and where a partial response stopped.</param>
/// <param name="Version">The version's number.</param>
/// <param name="Pages">Every page of the version in order, with what happened to it.</param>
/// <param name="Changed">Starting answers the person changed (AWK-132), by question id: what they started with.</param>
/// <param name="Name">The person's name; null for anonymous responses.</param>
/// <param name="CompletedAt">When the person sent it; null for a partial response.</param>
public sealed record ResponseSeen(RunSurvey Survey, RunResponse Response, int Version, IReadOnlyList<SeenPage> Pages, IReadOnlyDictionary<string, string> Changed, string? Name, DateTimeOffset? CompletedAt);

/// <summary>A page of a response as the person saw it (W77).</summary>
/// <param name="Id">The page's id.</param>
/// <param name="Title">Its title in the response's language; empty when it has none.</param>
/// <param name="State">shown, skipped (the logic left it out) or not-reached (where a partial response stopped, and after it: not saved yet).</param>
/// <param name="SavedAt">When the person saved it; null for responses before this was kept, and for pages not saved.</param>
/// <param name="Why">Why the logic skipped it, in words; null otherwise or when a jump skipped it.</param>
public sealed record SeenPage(string Id, string Title, string State, DateTimeOffset? SavedAt, string? Why);
