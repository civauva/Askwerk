// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.App.Jobs;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace Askwerk.Api.App.Results;

/// <summary>
/// What the survey list, the survey bar, the cards and the Public API show of a survey's responses (AWK-122). A survey
/// under <see cref="ResultsController.LiveLimit"/> responses is counted live. A larger one is read from its stored
/// overview (all responses), refreshed in the background like the overview: counting 1 M responses takes a third of a
/// second, and its cards' key results take seconds.
/// </summary>
internal static class ReadySurveys
{
    /// <summary>A survey's responses as shown.</summary>
    /// <param name="Responses">How many; a large survey's as of its stored overview.</param>
    /// <param name="Large">Read from the stored overview (or about to be), not live.</param>
    /// <param name="Data">A large survey's stored overview; null until it is first computed.</param>
    internal sealed record Ready(int Responses, bool Large, ResultsController.OverviewData? Data);

    /// <summary>The responses of each survey.</summary>
    /// <param name="context">A context in the user's organisation.</param>
    /// <param name="surveys">Each survey with its organisation.</param>
    /// <param name="time">The clock.</param>
    /// <param name="runner">Woken when a refresh is queued.</param>
    /// <param name="cancellationToken">Cancels the queries.</param>
    /// <returns>One entry per survey.</returns>
    internal static async Task<Dictionary<Guid, Ready>> LoadAsync(
        AskwerkDbContext context, IReadOnlyCollection<(Guid Id, Guid TenantId)> surveys, TimeProvider time, JobRunner runner, CancellationToken cancellationToken)
    {
        var result = new Dictionary<Guid, Ready>();
        var ids = surveys.Select(survey => survey.Id).Distinct().ToArray();

        if (ids.Length == 0)
        {
            return result;
        }

        var stored = await context.ResultsSummaries.AsNoTracking()
            .Where(row => ids.Contains(row.SurveyId) && row.Status == "all" && row.Responses >= ResultsController.LiveLimit)
            .ToDictionaryAsync(row => row.SurveyId, cancellationToken);
        var rest = ids.Where(id => !stored.ContainsKey(id)).ToArray();
        // Counting stops at the limit: a survey that reaches it is large, whatever its full count. The SQL holds only a
        // constant number besides its parameter.
#pragma warning disable EF1003
        var counts = rest.Length == 0
            ? []
            : await context.Database.SqlQueryRaw<CountRow>(
                """SELECT s.id AS "Survey", (SELECT count(*) FROM (SELECT 1 FROM response r WHERE r.survey_id = s.id LIMIT """
                + ResultsController.LiveLimit.ToString(System.Globalization.CultureInfo.InvariantCulture)
                + """) x)::int AS "Count" FROM unnest(@ids) AS s(id)""",
                new NpgsqlParameter("ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = rest }).ToListAsync(cancellationToken);
#pragma warning restore EF1003
        var now = time.GetUtcNow();
        var queued = false;
        Guid TenantOf(Guid id) => surveys.First(survey => survey.Id == id).TenantId;

        foreach (var count in counts)
        {
            if (count.Count < ResultsController.LiveLimit)
            {
                result[count.Survey] = new Ready(count.Count, false, null);
                continue;
            }

            // Large, but not computed yet: counted once more live while the first computation runs in the background.
            queued |= await ResultsController.QueueRefreshAsync(context, count.Survey, TenantOf(count.Survey), "all", null, now, cancellationToken);
            result[count.Survey] = new Ready(await context.Responses.CountAsync(response => response.SurveyId == count.Survey, cancellationToken), true, null);
        }

        foreach (var (id, row) in stored)
        {
            if (row.ChangeSeq != await ResultsController.LatestChangeAsync(context, id, cancellationToken))
            {
                queued |= await ResultsController.QueueRefreshAsync(context, id, row.TenantId, "all", row, now, cancellationToken);
            }

            result[id] = new Ready(row.Responses, true, ResultsController.Read(row));
        }

        if (queued)
        {
            await context.SaveChangesAsync(cancellationToken);
            runner.Nudge();
        }

        return result;
    }

    private sealed class CountRow
    {
        public Guid Survey { get; set; }

        public int Count { get; set; }
    }
}
