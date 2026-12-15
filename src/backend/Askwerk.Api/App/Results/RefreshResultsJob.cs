// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.App.Jobs;
using Askwerk.Infrastructure.Persistence;

namespace Askwerk.Api.App.Results;

/// <summary>Payload of the overview refresh.</summary>
/// <param name="SurveyId">The survey.</param>
/// <param name="Status">Which responses: all, complete or partial.</param>
public sealed record RefreshResultsPayload(Guid SurveyId, string Status = "all");

/// <summary>
/// Computes a large survey's Results overview again in the background (AWK-122), so people opening it are not kept
/// waiting; queued when someone opens an overview that is behind, at most once a minute per survey.
/// </summary>
public sealed class RefreshResultsJob(AskwerkDbContext context, TimeProvider time) : IJobHandler
{
    /// <summary>The job kind.</summary>
    public const string JobKind = "refresh-results";

    /// <inheritdoc />
    public string Kind => JobKind;

    /// <inheritdoc />
    public Task RunAsync(string payload, CancellationToken cancellationToken)
    {
        var work = JsonSerializer.Deserialize<RefreshResultsPayload>(payload, JsonSerializerOptions.Web)!;
        return ResultsController.RefreshAsync(context, work.SurveyId, work.Status, time, cancellationToken);
    }
}
