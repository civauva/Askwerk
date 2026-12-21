// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Exports;
using Askwerk.Application.Persistence;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace Askwerk.Api.App.Results;

/// <summary>
/// Results of a survey (AWK-24, W11): an overview per question, the responses newest first on a cursor, and one
/// response. Every member of the organisation may read them; row-level security limits every query to it. The
/// overview aggregates in PostgreSQL, so it stays fast with many responses. Exports go to owners, admins, editors and
/// analysts, and into the audit log.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/surveys/{surveyId:guid}")]
public sealed partial class ResultsController(AskwerkDbContext context, TimeProvider time, Askwerk.Api.App.Jobs.JobRunner runner, IMemoryCache cache) : ControllerBase
{
    private const int DefaultLimit = 50;
    private const int MaxLimit = 200;
    private const int LatestTexts = 3;
    private const int LatestFiles = 3;
    private static readonly DateTimeOffset Beginning = new(1970, 1, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset End = new(9999, 1, 1, 0, 0, 0, TimeSpan.Zero);

    /// <summary>The overview: totals, and a summary per question of the latest published version.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="filter">Which responses count.</param>
    /// <param name="language">The language for texts and labels; the survey's default when it does not offer it.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The overview; 404 when the survey is not in this organisation.</returns>
    [HttpGet("results")]
    [ProducesResponseType<ResultsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ResultsResponse>> Overview(Guid surveyId, [FromQuery] ResultsFilter filter, string? language, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filter);
        var survey = await context.Surveys.FirstOrDefaultAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var versions = await PublishedVersionsAsync(context, surveyId, cancellationToken);
        var shown = Shown(versions, filter.Version);

        if (shown is null)
        {
            var totals = (await QueryAsync<TotalsRow>(context, surveyId, TotalsSql, filter with { Status = null }, cancellationToken)).Single();
            return new ResultsResponse(survey.Title, survey.Languages, survey.Languages.FirstOrDefault() ?? "en", false, Totals(totals), [.. versions.Select(version => version.Number)], []);
        }

        var definition = Followed(versions, shown, filter.Version);
        var chosen = definition.Languages.Contains(language ?? "") ? language! : definition.DefaultLanguage;
        var (data, updatedAt) = IsReady(filter)
            ? await ReadyOverviewAsync(context, survey, StatusOf(filter), versions, shown, definition, time, runner, cancellationToken)
            : (await FilteredAsync(surveyId, versions, definition, filter, cancellationToken), null);

        return Build(survey, versions, definition, chosen, data, updatedAt);
    }

    /// <summary>A survey with this many responses or more is not recomputed while someone waits (AWK-122).</summary>
    internal const int LiveLimit = 10_000;

    /// <summary>The shortest time between two background refreshes of one survey's overview.</summary>
    internal static readonly TimeSpan RefreshEvery = TimeSpan.FromMinutes(1);

    private const string TotalsSql =
        """
        SELECT count(*)::int AS "Responses",
               (count(*) FILTER (WHERE r.status = 'complete'))::int AS "Complete",
               (count(*) FILTER (WHERE r.status = 'partial'))::int AS "Partial",
               (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM r.completed_at - r.started_at)) FILTER (WHERE r.status = 'complete'))::float8 AS "MedianSeconds",
               max(r.updated_at) AS "LastAt"
        """ + Responses;

    /// <summary>The views kept ready: every status, without a period or a version (the overview opens on complete).</summary>
    private static bool IsReady(ResultsFilter filter) => filter.From is null && filter.To is null && filter.Version is null;

    private static string StatusOf(ResultsFilter filter) => filter.Status is "complete" or "partial" ? filter.Status : "all";

    /// <summary>
    /// The whole survey's overview (AWK-122): the stored one when it includes the newest response change and version;
    /// else, for a survey under <see cref="LiveLimit"/> responses, computed now and stored; else the stored one with the
    /// time it was computed, and a background refresh at most every <see cref="RefreshEvery"/> (longer when computing
    /// is slow). After a new version a large survey also shows the stored one until the refresh: new questions show none.
    /// </summary>
    private static async Task<(OverviewData Data, DateTimeOffset? UpdatedAt)> ReadyOverviewAsync(
        AskwerkDbContext context, Survey survey, string status, List<SurveyVersion> versions, SurveyVersion shown, SurveyDefinition definition, TimeProvider time, Askwerk.Api.App.Jobs.JobRunner runner, CancellationToken cancellationToken)
    {
        var stored = await context.ResultsSummaries.AsNoTracking().FirstOrDefaultAsync(row => row.SurveyId == survey.Id && row.Status == status, cancellationToken);
        var latest = await LatestChangeAsync(context, survey.Id, cancellationToken);

        if (stored is not null && stored.Version == shown.Number && stored.ChangeSeq == latest)
        {
            return (Read(stored), null);
        }

        if (stored is null || stored.Responses < LiveLimit)
        {
            // One computation per survey and status at a time: the others wait, then read what it stored.
            using var gate = await GateAsync($"{survey.Id:N}:{status}", cancellationToken);
            var again = await context.ResultsSummaries.AsNoTracking().FirstOrDefaultAsync(row => row.SurveyId == survey.Id && row.Status == status, cancellationToken);
            latest = await LatestChangeAsync(context, survey.Id, cancellationToken);

            return again is not null && again.Version == shown.Number && again.ChangeSeq == latest
                ? (Read(again), null)
                : (await StoreAsync(context, survey, status, versions, shown, definition, latest, time, cancellationToken), null);
        }

        if (await QueueRefreshAsync(context, survey.Id, survey.TenantId, status, stored, time.GetUtcNow(), cancellationToken))
        {
            await context.SaveChangesAsync(cancellationToken);
            runner.Nudge();
        }

        return (Read(stored), stored.ComputedAt);
    }

    /// <summary>
    /// Queues a background refresh of a stored overview, unless one is queued or the last computation is too recent: at
    /// least a minute apart, and five times as long as one computation took. The caller saves.
    /// </summary>
    /// <returns>Whether a refresh was queued.</returns>
    internal static async Task<bool> QueueRefreshAsync(
        AskwerkDbContext context, Guid surveyId, Guid tenantId, string status, Askwerk.Infrastructure.Results.ResultsSummaryRow? stored, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (stored is not null && now - stored.ComputedAt < TimeSpan.FromSeconds(Math.Max(RefreshEvery.TotalSeconds, stored.Seconds * 5)))
        {
            return false;
        }

        var payload = JsonSerializer.Serialize(new RefreshResultsPayload(surveyId, status), JsonSerializerOptions.Web);

        if (await context.Jobs.AnyAsync(job => job.Kind == RefreshResultsJob.JobKind && job.Payload == payload && job.DoneAt == null, cancellationToken))
        {
            return false;
        }

        Askwerk.Api.App.Jobs.JobRunner.Enqueue(context, tenantId, RefreshResultsJob.JobKind, new RefreshResultsPayload(surveyId, status), now, now);

        return true;
    }

    /// <summary>Computes a survey's whole overview and stores it; the refresh job and small surveys use it.</summary>
    internal static async Task<OverviewData> StoreAsync(
        AskwerkDbContext context, Survey survey, string status, List<SurveyVersion> versions, SurveyVersion shown, SurveyDefinition definition, long latest, TimeProvider time, CancellationToken cancellationToken)
    {
        var started = time.GetTimestamp();
        var previous = await context.ResultsSummaries.FirstOrDefaultAsync(row => row.SurveyId == survey.Id && row.Status == status, cancellationToken);
        var data = await ComputeAsync(context, survey.Id, versions, definition, new ResultsFilter(status == "all" ? null : status), large: previous?.Responses >= LiveLimit, cancellationToken);

        if (status == "all")
        {
            // The cards' last 14 days (W32), for a large survey read from here.
            data = data with { Started = await StartedAsync(context, survey.Id, time.GetUtcNow(), cancellationToken) };
        }
        var row = previous ?? new Askwerk.Infrastructure.Results.ResultsSummaryRow { SurveyId = survey.Id, Status = status, TenantId = survey.TenantId };
        row.Version = shown.Number;
        row.ChangeSeq = latest;
        row.Responses = data.Totals.Responses;
        row.ComputedAt = time.GetUtcNow();
        row.Seconds = time.GetElapsedTime(started).TotalSeconds;
        row.Payload = JsonSerializer.Serialize(data, JsonSerializerOptions.Web);

        if (previous is null)
        {
            context.ResultsSummaries.Add(row);
        }

        try
        {
            await context.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            // Two people opened a fresh survey's overview at once: the other one stored it, and it is as good.
            context.ChangeTracker.Clear();
        }

        return data;
    }

    /// <summary>The refresh job's work: the survey's overview computed again, unless it is already current.</summary>
    internal static async Task RefreshAsync(AskwerkDbContext context, Guid surveyId, string status, TimeProvider time, CancellationToken cancellationToken)
    {
        var survey = await context.Surveys.FirstOrDefaultAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken);

        if (survey is null)
        {
            return;
        }

        var versions = await PublishedVersionsAsync(context, surveyId, cancellationToken);

        if (Shown(versions, null) is not { } shown)
        {
            return;
        }

        using var gate = await GateAsync($"{surveyId:N}:{status}", cancellationToken);
        var latest = await LatestChangeAsync(context, surveyId, cancellationToken);
        var stored = await context.ResultsSummaries.AsNoTracking().FirstOrDefaultAsync(row => row.SurveyId == surveyId && row.Status == status, cancellationToken);

        if (stored is not null && stored.Version == shown.Number && stored.ChangeSeq == latest)
        {
            return;
        }

        await StoreAsync(context, survey, status, versions, shown, Followed(versions, shown, null), latest, time, cancellationToken);
    }

    /// <summary>
    /// Marks the stored overviews of these surveys as behind after responses were removed, which leaves no newer change
    /// to notice. They are computed again like any overview that is behind; a large one keeps showing until then.
    /// </summary>
    /// <param name="context">The database context of the removal.</param>
    /// <param name="surveyIds">The surveys whose responses went.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>When done.</returns>
    public static Task MarkBehindAsync(AskwerkDbContext context, IReadOnlyCollection<Guid> surveyIds, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(surveyIds);

        foreach (var surveyId in surveyIds)
        {
            Removals.AddOrUpdate(surveyId, 1, (_, count) => count + 1);
        }

        return surveyIds.Count == 0
            ? Task.CompletedTask
            : context.ResultsSummaries.Where(row => surveyIds.Contains(row.SurveyId)).ExecuteUpdateAsync(row => row.SetProperty(each => each.ChangeSeq, -1L), cancellationToken);
    }

    /// <summary>
    /// A filtered overview (a period or a version), computed on request. People who ask for the same one while nothing
    /// changed share one computation: at 1 M responses one takes seconds, and many at once exhaust PostgreSQL's memory.
    /// </summary>
    private async Task<OverviewData> FilteredAsync(Guid surveyId, List<SurveyVersion> versions, SurveyDefinition definition, ResultsFilter filter, CancellationToken cancellationToken)
    {
        var latest = await LatestChangeAsync(context, surveyId, cancellationToken);
        var key = $"results-filtered:{surveyId:N}:{filter.Status}:{filter.From:O}:{filter.To:O}:{filter.Version}:{latest}:{Removals.GetValueOrDefault(surveyId)}";

        if (cache.TryGetValue(key, out OverviewData? known))
        {
            return known!;
        }

        using var gate = await GateAsync(key, cancellationToken);

        if (cache.TryGetValue(key, out known))
        {
            return known!;
        }

        var data = await ComputeAsync(context, surveyId, versions, definition, filter, large: false, cancellationToken);
        cache.Set(key, data, TimeSpan.FromMinutes(10));

        return data;
    }

    /// <summary>64 locks shared by key, so one survey's view is computed once at a time without a lock per key kept forever.</summary>
    private static readonly SemaphoreSlim[] Gates = [.. Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1, 1))];

    private static async Task<IDisposable> GateAsync(string key, CancellationToken cancellationToken)
    {
        var gate = Gates[(int)((uint)StringComparer.Ordinal.GetHashCode(key) % (uint)Gates.Length)];
        await gate.WaitAsync(cancellationToken);
        return new Released(gate);
    }

    private sealed class Released(SemaphoreSlim gate) : IDisposable
    {
        public void Dispose() => gate.Release();
    }

    /// <summary>How often responses were removed from a survey since Askwerk started; part of the list count's key.</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<Guid, long> Removals = new();

    /// <summary>Responses started on each of the last 14 days (UTC), by day as yyyy-MM-dd.</summary>
    private static async Task<Dictionary<string, int>> StartedAsync(AskwerkDbContext context, Guid surveyId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var from = new DateTimeOffset(now.UtcDateTime.Date.AddDays(-13), TimeSpan.Zero);
        var days = await context.Database.SqlQueryRaw<DayRow>(
            """SELECT to_char(r.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "Day", count(*)::int AS "Count" FROM response r WHERE r.survey_id = @survey AND r.started_at >= @from GROUP BY 1""",
            new NpgsqlParameter("survey", surveyId),
            new NpgsqlParameter("from", from)).ToListAsync(cancellationToken);

        return days.ToDictionary(day => day.Day, day => day.Count, StringComparer.Ordinal);
    }

    private sealed class DayRow
    {
        public string Day { get; set; } = "";

        public int Count { get; set; }
    }

    internal static async Task<long> LatestChangeAsync(AskwerkDbContext context, Guid surveyId, CancellationToken cancellationToken) =>
        await context.Responses.Where(response => response.SurveyId == surveyId).MaxAsync(response => (long?)response.ChangeSeq, cancellationToken) ?? 0;

    internal static OverviewData Read(Askwerk.Infrastructure.Results.ResultsSummaryRow row) =>
        JsonSerializer.Deserialize<OverviewData>(row.Payload, JsonSerializerOptions.Web)!;

    /// <summary>
    /// Every aggregate of the overview, without labels. A large survey's queries run without nested loops: row-level
    /// security hides how many rows a survey has, and PostgreSQL then probes every answer of every response one by
    /// one (AWK-122: over 9 minutes at 1 M responses, about 4 s per query with hash joins).
    /// </summary>
    private static async Task<OverviewData> ComputeAsync(
        AskwerkDbContext context, Guid surveyId, List<SurveyVersion> versions, SurveyDefinition definition, ResultsFilter filter, bool large, CancellationToken cancellationToken)
    {
        var totals = (await QueryAsync<TotalsRow>(context, surveyId, TotalsSql, filter with { Status = null }, cancellationToken)).Single();
        large = large || totals.Responses >= LiveLimit;
        await using var transaction = large && context.Database.CurrentTransaction is null ? await context.Database.BeginTransactionAsync(cancellationToken) : null;

        if (transaction is not null)
        {
            await context.Database.ExecuteSqlRawAsync("SET LOCAL enable_nestloop = off", cancellationToken);
        }

        var stats = await QueryAsync<StatsRow>(
            context,
            surveyId,
            """
            SELECT q.question_key AS "Key", count(*)::int AS "Answered",
                   (count(*) FILTER (WHERE a.detail ->> 'dontKnow' IS NOT NULL))::int AS "DontKnow",
                   avg(a.number_value)::float8 AS "Average",
                   (percentile_cont(0.5) WITHIN GROUP (ORDER BY a.number_value))::float8 AS "Median",
                   min(a.number_value)::float8 AS "Min", max(a.number_value)::float8 AS "Max",
                   min(a.date_value) AS "Earliest", max(a.date_value) AS "Latest"
            """ + Answers + " GROUP BY q.question_key",
            filter,
            cancellationToken);
        var options = await QueryAsync<OptionRow>(
            context,
            surveyId,
            """
            SELECT q.question_key AS "Key", o.code AS "Code", count(*)::int AS "Count", avg(o.position)::float8 AS "Position"
            FROM answer a JOIN survey_question q ON q.id = a.question_id
                 CROSS JOIN LATERAL unnest(a.option_codes) WITH ORDINALITY AS o(code, position)
            """ + AnswersWhere + " GROUP BY q.question_key, o.code",
            filter,
            cancellationToken);
        var values = await QueryAsync<ValueRow>(
            context,
            surveyId,
            """
            SELECT q.question_key AS "Key", a.number_value::float8 AS "Value", count(*)::int AS "Count"
            """ + Answers + " AND q.type IN ('rating', 'nps', 'slider') AND a.number_value IS NOT NULL GROUP BY q.question_key, a.number_value",
            filter,
            cancellationToken);
        var cells = await QueryAsync<CellRow>(
            context,
            surveyId,
            """
            SELECT q.question_key AS "Key", m.key AS "Row", m.value AS "Code", count(*)::int AS "Count"
            FROM answer a JOIN survey_question q ON q.id = a.question_id
                 CROSS JOIN LATERAL jsonb_each_text(a.detail -> 'rows') AS m
            """ + AnswersWhere + " AND q.type = 'matrix' GROUP BY q.question_key, m.key, m.value",
            filter,
            cancellationToken);
        var texts = await QueryAsync<TextRow>(
            context,
            surveyId,
            """
            SELECT t."Key", t."Text", t."At" FROM (
                SELECT q.question_key AS "Key", a.text_value AS "Text", a.updated_at AS "At",
                       row_number() OVER (PARTITION BY q.question_key ORDER BY a.updated_at DESC, a.id) AS n
            """ + Answers + $" AND a.text_value IS NOT NULL) t WHERE t.n <= {LatestTexts} ORDER BY t.\"Key\", t.\"At\" DESC",
            filter,
            cancellationToken);
        var files = await FilesAsync(context, surveyId, Questions(definition).Where(question => question.Type == QuestionType.File).Select(question => question.Id).ToList(), filter, cancellationToken);
        var notice = PrivacyNotice.Of(definition);
        var privacy = notice is null
            ? null
            : await PrivacyAsync(context, surveyId, notice, versions, filter, options.FirstOrDefault(row => row.Key == notice.Id && row.Code == PrivacyNotice.AgreedCode)?.Count ?? 0, cancellationToken);

        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        return new OverviewData(totals, stats, options, values, cells, texts, files, privacy);
    }

    private static ResultsResponse Build(Survey survey, List<SurveyVersion> versions, SurveyDefinition definition, string chosen, OverviewData data, DateTimeOffset? updatedAt)
    {
        var stats = data.Stats.ToDictionary(row => row.Key, StringComparer.Ordinal);
        var options = data.Options.ToLookup(row => row.Key, StringComparer.Ordinal);
        var values = data.Values.ToLookup(row => row.Key, StringComparer.Ordinal);
        var cells = data.Cells.ToLookup(row => row.Key, StringComparer.Ordinal);
        var texts = data.Texts.ToLookup(row => row.Key, StringComparer.Ordinal);
        var files = data.Files;
        var notice = PrivacyNotice.Of(definition);
        var privacy = data.Privacy;

        string In(TranslatedText? text) => AnswerText.In(text, chosen, definition.DefaultLanguage);

        var questions = Questions(definition).Select(question =>
        {
            var stat = stats.GetValueOrDefault(question.Id);
            var counted = options[question.Id].ToDictionary(row => row.Code, StringComparer.Ordinal);
            var choices = AnswerText.Options(question)
                .Select(option => new OptionCount(option.Code, In(option.Label), counted.GetValueOrDefault(option.Code)?.Count ?? 0, question.Type == QuestionType.Ranking ? counted.GetValueOrDefault(option.Code)?.Position : null))
                .ToList();
            var distribution = Distribution(question, values[question.Id].ToList());

            return new QuestionResult(
                question.Id,
                question.Variable,
                TypeName(question.Type),
                In(question.Text),
                stat?.Answered ?? 0,
                stat?.DontKnow ?? 0,
                question.Type is QuestionType.Matrix || choices.Count == 0 ? null : choices,
                stat?.Average is { } average && question.Type is QuestionType.Rating or QuestionType.Nps or QuestionType.Slider or QuestionType.Number
                    ? new NumberSummary(average, stat.Median ?? average, stat.Min ?? average, stat.Max ?? average)
                    : null,
                distribution,
                question.Type == QuestionType.Nps && distribution is not null ? Nps(distribution) : null,
                question.Type == QuestionType.Matrix
                    ? [.. (question.Rows ?? []).Select(row => new MatrixRowResult(row.Code, In(row.Label), [.. (question.Options ?? []).Select(option =>
                        new OptionCount(option.Code, In(option.Label), cells[question.Id].Where(cell => cell.Row == row.Code && cell.Code == option.Code).Sum(cell => cell.Count), null))]))]
                    : null,
                question.Type is QuestionType.ShortText or QuestionType.LongText ? [.. texts[question.Id].Select(text => new TextAnswer(text.Text, text.At))] : null,
                question.Type == QuestionType.Date && stat?.Earliest is not null ? new DateSummary(stat.Earliest, stat.Latest ?? stat.Earliest) : null,
                question.Type != QuestionType.Privacy ? null
                    : question.Id == notice?.Id ? privacy
                    : new PrivacyResult(Lower(question.Privacy?.Mode ?? PrivacyMode.Inform), 0, null),
                question.Type == QuestionType.File ? files.GetValueOrDefault(question.Id) ?? new FileSummary(0, 0, []) : null);
        });

        return new ResultsResponse(survey.Title, definition.Languages, definition.DefaultLanguage, true, Totals(data.Totals), [.. versions.Select(version => version.Number)], [.. questions], updatedAt);
    }

    /// <summary>Responses, newest or oldest first, a page at a time; the next page starts at <c>next</c>.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="filter">Which responses.</param>
    /// <param name="search">Part of a typed answer.</param>
    /// <param name="language">The language for labels.</param>
    /// <param name="cursor">Where the page starts; from the previous page's <c>next</c>.</param>
    /// <param name="limit">Responses per page (at most 200).</param>
    /// <param name="order">oldest for oldest first; newest first when empty.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <param name="field">A person's field to filter by (AWK-132, W73 D), e.g. Mannr; with fieldValue.</param>
    /// <param name="fieldValue">The value the person's field has.</param>
    /// <param name="fields">Person's fields to show as columns, comma-separated.</param>
    /// <param name="participant">Only this person's responses (AWK-136, W75): See answers in Participants.</param>
    /// <param name="sort">The column to sort by (AWK-137, W76): status, duration, language, person, q:&lt;question&gt; or field:&lt;field&gt;; Started when left out. Empty values last.</param>
    /// <param name="group">Only one group's responses, with groupValue (AWK-137): status, day, week, month, language, q:&lt;question&gt; or field:&lt;field&gt;.</param>
    /// <param name="groupValue">The group's value; left out for the group without one.</param>
    /// <param name="tz">The time zone days, weeks and months are counted in (IANA); UTC when left out.</param>
    /// <returns>One page; 400 sort-invalid or group-invalid; 404 when the survey is not in this organisation.</returns>
    [HttpGet("responses")]
    [ProducesResponseType<ResponseListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ResponseListResponse>> List(
        Guid surveyId,
        [FromQuery] ResultsFilter filter,
        string? search,
        string? language,
        string? cursor,
        int? limit,
        string? order,
        CancellationToken cancellationToken,
        string? field = null,
        string? fieldValue = null,
        string? fields = null,
        Guid? participant = null,
        string? sort = null,
        string? group = null,
        string? groupValue = null,
        string? tz = null)
    {
        ArgumentNullException.ThrowIfNull(filter);

        if (!await context.Surveys.AnyAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken))
        {
            return NotFound();
        }

        var versions = await PublishedVersionsAsync(context, surveyId, cancellationToken);
        var shown = Shown(versions, filter.Version);
        var columns = shown is null ? [] : Columns(Followed(versions, shown, filter.Version)).ToList();
        var (narrow, narrowParameters) = await NarrowAsync(surveyId, search, field, fieldValue, participant, cancellationToken);
        var questionColumns = columns.ToList();

        // Any column sorts (AWK-137, W76 A): newest first by default, empty answers last; then by start, so pages hold.
        var sorted = string.IsNullOrEmpty(sort) || sort == "started" ? null : await ExpressionAsync(surveyId, sort, "s", questionColumns, tz, grouping: false, cancellationToken);
        var grouped = string.IsNullOrEmpty(group) ? null : await ExpressionAsync(surveyId, group, "g", questionColumns, tz, grouping: true, cancellationToken);

        if ((sorted is null && !string.IsNullOrEmpty(sort) && sort != "started") || (grouped is null && !string.IsNullOrEmpty(group)))
        {
            return Refused(StatusCodes.Status400BadRequest, sorted is null && !string.IsNullOrEmpty(sort) && sort != "started" ? "sort-invalid" : "group-invalid");
        }

        var where = narrow + (grouped is null ? "" : $" AND ({grouped.Sql}) IS NOT DISTINCT FROM @groupValue");
        NpgsqlParameter[] WhereParameters() => [.. narrowParameters.Select(parameter => parameter.Clone()), .. (grouped?.Parameters ?? []).Select(parameter => parameter.Clone()), new("groupValue", NpgsqlDbType.Text) { Value = (object?)groupValue ?? DBNull.Value }];
        var size = Math.Clamp(limit ?? DefaultLimit, 1, MaxLimit);
        var ascending = order == "oldest";
        var total = await TotalAsync(surveyId, filter, where, $"{search}|{field}={fieldValue}|{participant}|{group}={groupValue}|{tz}", WhereParameters(), cancellationToken);
        List<Guid> ids;

        if (sorted is null)
        {
            var (after, afterId) = ReadCursor(cursor);
            ids = (await QueryAsync<IdRow>(
                "SELECT r.id AS \"Value\"" + Responses + where
                + (ascending
                    ? " AND (NOT @paged OR (r.started_at, r.id) > (@after, @afterId)) ORDER BY r.started_at, r.id LIMIT @take"
                    : " AND (NOT @paged OR (r.started_at, r.id) < (@after, @afterId)) ORDER BY r.started_at DESC, r.id DESC LIMIT @take"),
                filter,
                cancellationToken,
                [
                    new NpgsqlParameter("paged", after is not null),
                    new NpgsqlParameter("after", NpgsqlDbType.TimestampTz) { Value = after ?? Beginning },
                    new NpgsqlParameter("afterId", afterId),
                    new NpgsqlParameter("take", size + 1),
                    .. WhereParameters(),
                ])).Select(row => row.Value).ToList();
        }
        else
        {
            // Sorted by a value: pages by position, since values repeat and change.
            var skip = ReadOffset(cursor) ?? 0;
            ids = (await QueryAsync<IdRow>(
                "SELECT r.id AS \"Value\"" + Responses + where
                + $" ORDER BY ({sorted.Sql}) {(ascending ? "ASC" : "DESC")} NULLS LAST, r.started_at DESC, r.id DESC OFFSET @skip LIMIT @take",
                filter,
                cancellationToken,
                [new NpgsqlParameter("skip", skip), new NpgsqlParameter("take", size + 1), .. sorted.Parameters, .. WhereParameters()])).Select(row => row.Value).ToList();
        }

        var page = ids.Take(size).ToList();
        var responses = (await context.Responses.Where(response => page.Contains(response.Id)).ToListAsync(cancellationToken)).ToDictionary(response => response.Id);
        var answers = await AnswersOfAsync(page, cancellationToken);
        var definitions = versions.ToDictionary(version => version.Id, version => version.ReadDefinition());
        var fallback = shown?.ReadDefinition().DefaultLanguage ?? "en";
        var chosen = language ?? fallback;
        var wanted = (fields ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct(StringComparer.Ordinal).Take(50).ToList();
        var participantIds = responses.Values.Where(response => response.ParticipantId is not null).Select(response => response.ParticipantId!.Value).Distinct().ToList();
        var persons = participantIds.Count == 0
            ? []
            : (await context.Participants.Where(row => participantIds.Contains(row.Id)).ToListAsync(cancellationToken)).ToDictionary(row => row.Id, PersonValuesOf);

        var items = page.Select(id =>
        {
            var response = responses[id];
            var questions = Questions(definitions[response.SurveyVersionId]).ToDictionary(question => question.Id, StringComparer.Ordinal);
            var texts = new Dictionary<string, string>(StringComparer.Ordinal);
            var person = response.ParticipantId is { } participantId ? persons.GetValueOrDefault(participantId) : null;
            var changed = new Dictionary<string, string>(StringComparer.Ordinal);
            bool? agreed = null;

            foreach (var column in columns)
            {
                if (!questions.TryGetValue(column.Id, out var question))
                {
                    continue;
                }

                var value = answers[id].Where(answer => answer.Key == column.Id).Select(answer => answer.Answer).FirstOrDefault()?.ToValue(question.Type);

                if (Text(question, value, chosen, fallback) is { } text)
                {
                    texts[column.Variable] = text;
                    agreed = question.Type == QuestionType.Privacy ? value?.Option == PrivacyNotice.AgreedCode : agreed;
                }

                // A starting answer the person changed (AWK-132, W73 D): what it started with.
                if (question.StartsWith is { Hidden: not true } start && person is not null && StartedWith(question, start, person, chosen, fallback) is var was && was != (texts.GetValueOrDefault(column.Variable) ?? ""))
                {
                    changed[column.Variable] = was;
                }
            }

            var shownPerson = person is null || wanted.Count == 0 ? null : wanted.Where(person.ContainsKey).ToDictionary(key => key, key => person[key], StringComparer.Ordinal);

            return new ResponseRow(response.Id, Lower(response.Status), versions.Single(version => version.Id == response.SurveyVersionId).Number, response.Language, response.StartedAt, response.CompletedAt, Duration(response), texts, agreed, shownPerson, changed.Count == 0 ? null : changed);
        });
        var last = page.Count > 0 && ids.Count > size ? responses[page[^1]] : null;

        return new ResponseListResponse(
            total,
            [.. columns.Select(question => new ResponseColumn(question.Id, question.Variable, TypeName(question.Type), AnswerText.In(question.Text, chosen, fallback)))],
            [.. items],
            last is null ? null : sorted is null ? WriteCursor(last.StartedAt, last.Id) : WriteOffset((ReadOffset(cursor) ?? 0) + size));
    }

    /// <summary>
    /// How many responses the list's filter selects (AWK-122). Counting 1 M responses takes about 150 ms, so the count
    /// is kept while nothing changed: the key holds the survey's newest response change and how often responses were
    /// removed from it, since a removal leaves no newer change.
    /// </summary>
    private async Task<int> TotalAsync(Guid surveyId, ResultsFilter filter, string where, string narrowKey, NpgsqlParameter[] whereParameters, CancellationToken cancellationToken)
    {
        var latest = await LatestChangeAsync(context, surveyId, cancellationToken);
        var key = $"results-total:{surveyId:N}:{filter.Status}:{filter.From:O}:{filter.To:O}:{filter.Version}:{narrowKey}:{latest}:{Removals.GetValueOrDefault(surveyId)}";

        if (cache.TryGetValue(key, out int known))
        {
            return known;
        }

        var total = (await QueryAsync<CountRow>("SELECT count(*)::int AS \"Value\"" + Responses + where, filter, cancellationToken, whereParameters)).Single().Value;
        cache.Set(key, total, TimeSpan.FromMinutes(10));

        return total;
    }

    /// <summary>A person's field values (AWK-132): the details, the fields from your system and the External Person ID.</summary>
    private static Dictionary<string, string> PersonValuesOf(Askwerk.Domain.Participants.Participant participant)
    {
        var values = new Dictionary<string, string>(Askwerk.Api.App.Participants.PersonPlaceholders.PersonFields(participant), StringComparer.OrdinalIgnoreCase);

        if (participant.ExternalId is { } externalId)
        {
            values["external_id"] = externalId;
        }

        return values;
    }

    /// <summary>The people of the survey whose field has the value; an empty value finds those without it.</summary>
    private async Task<List<Guid>> PeopleWithAsync(Guid surveyId, string field, string value, CancellationToken cancellationToken) =>
        (await context.Participants.Where(row => row.SurveyId == surveyId).ToListAsync(cancellationToken))
            .Where(participant => (PersonValuesOf(participant).GetValueOrDefault(field)?.Trim() ?? "") == value)
            .Select(participant => participant.Id)
            .ToList();

    /// <summary>What a starting answer began with for the person, as the answer would read; empty when it did not suit.</summary>
    private static string StartedWith(Question question, StartingAnswer start, IReadOnlyDictionary<string, string> person, string language, string fallback) =>
        PersonFields.Answer(person.GetValueOrDefault(start.Field)) is { } value && PersonFields.StartingAnswer(question, value) is { IsEmpty: false } started
            ? Text(question, started, language, fallback) ?? ""
            : "";

    /// <summary>One response with every question of its version, in the language it was answered in.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="responseId">The response.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The response; 404 when it is not one of this survey's.</returns>
    [HttpGet("responses/{responseId:guid}")]
    [ProducesResponseType<ResponseDetail>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ResponseDetail>> Get(Guid surveyId, Guid responseId, CancellationToken cancellationToken)
    {
        var response = await context.Responses.FirstOrDefaultAsync(row => row.Id == responseId && row.SurveyId == surveyId, cancellationToken);

        if (response is null)
        {
            return NotFound();
        }

        var version = await context.SurveyVersions.SingleAsync(row => row.Id == response.SurveyVersionId, cancellationToken);
        var definition = version.ReadDefinition();
        var answers = (await AnswersOfAsync([responseId], cancellationToken))[responseId].ToDictionary(answer => answer.Key, answer => answer.Answer, StringComparer.Ordinal);
        var language = response.Language;
        var fallback = definition.DefaultLanguage;
        var items = new List<AnsweredQuestion>();

        foreach (var question in Columns(definition))
        {
            var text = AnswerText.In(question.Text, language, fallback);
            var value = answers.GetValueOrDefault(question.Id)?.ToValue(question.Type);

            if (question.Type == QuestionType.Matrix && value?.Rows is { Count: > 0 } rows && value.DontKnow != true)
            {
                items.AddRange(AnswerText.Rows(question, rows, language, fallback).Select(row => new AnsweredQuestion(question.Id, question.Variable, $"{text} · {row.Row}", row.Value)));
                continue;
            }

            var answered = Text(question, value, language, fallback);
            items.Add(new AnsweredQuestion(
                question.Id,
                question.Variable,
                text,
                answered,
                question.Type == QuestionType.Privacy && answered is not null ? value?.Option == PrivacyNotice.AgreedCode : null,
                question.Type == QuestionType.File && value?.Files is { Count: > 0 } attached ? attached : null));
        }

        // Who answered (AWK-136): with a way back to their panel in Participants; none for anonymous responses.
        var person = response.ParticipantId is { } participantId
            ? await context.Participants.Where(row => row.Id == participantId).Select(row => new ResponsePerson(row.Id, row.Name ?? (row.FirstName + " " + row.LastName).Trim(), row.Email)).FirstOrDefaultAsync(cancellationToken)
            : null;

        return new ResponseDetail(response.Id, Lower(response.Status), version.Number, language, response.StartedAt, response.CompletedAt, Duration(response), items, person);
    }

    // The responses a filter selects; the survey, status, time and version are parameters. The version is a subquery,
    // not a join, so newest-first pages read the (survey_id, started_at, id) index instead of sorting every response
    // (AWK-122: 600 ms to 0.2 ms at 1 M responses).
    private const string Responses =
        """

        FROM response r
        WHERE r.survey_id = @survey AND (@status = 'all' OR r.status = @status)
          AND r.started_at >= @from AND r.started_at < @to
          AND (@version = 0 OR r.survey_version_id IN (SELECT v.id FROM survey_version v WHERE v.survey_id = @survey AND v.number = @version))
        """;

    // The answers of the responses a filter selects, with their question.
    private const string Answers =
        """

        FROM answer a JOIN survey_question q ON q.id = a.question_id
        """ + AnswersWhere;

    private const string AnswersWhere =
        """

        JOIN response r ON r.id = a.response_id
        WHERE r.survey_id = @survey AND (@status = 'all' OR r.status = @status)
          AND r.started_at >= @from AND r.started_at < @to
          AND (@version = 0 OR r.survey_version_id IN (SELECT v.id FROM survey_version v WHERE v.survey_id = @survey AND v.number = @version))
        """;

    private ObjectResult Refused(int status, string code) =>
        StatusCode(status, new ResultsProblem(code, System.Diagnostics.Activity.Current?.TraceId.ToHexString()));

    private static IEnumerable<Question> Questions(SurveyDefinition definition) =>
        definition.Pages.SelectMany(page => page.Questions).Where(question => question.Type is not (QuestionType.TextBlock or QuestionType.Image));

    /// <summary>The questions with a column: not an "Information only" privacy notice, which stores nothing (AWK-101).</summary>
    private static IEnumerable<Question> Columns(SurveyDefinition definition) =>
        Questions(definition).Where(question => question.Type != QuestionType.Privacy || PrivacyNotice.Recorded(question));

    /// <summary>
    /// The definition Results follow: the shown version's; for all versions with an earlier privacy notice kept, so
    /// responses that agreed to a notice removed later still show it (AWK-101).
    /// </summary>
    private static SurveyDefinition Followed(List<SurveyVersion> versions, SurveyVersion shown, int? number) =>
        number is > 0
            ? shown.ReadDefinition()
            : PrivacyNotice.WithEarlierNotice(shown.ReadDefinition(), versions.Where(version => version.Id != shown.Id).Select(version => version.ReadDefinition()));

    /// <summary>An answer as text; a "May agree to contact" notice without agreement reads "Not agreed" (AWK-101).</summary>
    private static string? Text(Question question, AnswerValue? value, string language, string fallback) =>
        value is not null && AnswerText.Format(question, value, language, fallback) is { } text ? text
        : question.Type == QuestionType.Privacy && question.Privacy?.Mode == PrivacyMode.Contact ? AnswerText.Agreement(false, language, fallback)
        : null;

    private static SurveyVersion? Shown(List<SurveyVersion> versions, int? number) =>
        number is > 0 ? versions.FirstOrDefault(version => version.Number == number) : versions.LastOrDefault();

    private static ResultTotals Totals(TotalsRow row) => new(row.Responses, row.Complete, row.Partial, row.MedianSeconds, row.LastAt);

    private static int? Duration(SurveyResponse response) => response.CompletedAt is { } completed ? (int)Math.Round((completed - response.StartedAt).TotalSeconds) : null;

    private static string Lower<TEnum>(TEnum value)
        where TEnum : struct, Enum => value.ToString().ToLowerInvariant();

    private static string TypeName(QuestionType type) =>
        System.Text.Json.JsonSerializer.Serialize(type, SurveyDefinitionJson.Options).Trim('"');

    /// <summary>Counts per value, with every value of the scale, also unchosen ones, while there are few.</summary>
    private static List<ValueCount>? Distribution(Question question, List<ValueRow> rows)
    {
        if (question.Type is not (QuestionType.Rating or QuestionType.Nps or QuestionType.Slider))
        {
            return null;
        }

        var (min, max, step) = question.Type == QuestionType.Nps
            ? (0, 10, 1)
            : (question.Scale?.Min ?? 1, question.Scale?.Max ?? 5, Math.Max(1, question.Scale?.Step ?? 1));
        var counts = rows.ToDictionary(row => row.Value, row => row.Count);
        var scale = (max - min) / step <= 20 ? Enumerable.Range(0, ((max - min) / step) + 1).Select(index => (double)(min + (index * step))) : [];

        return [.. scale.Union(counts.Keys).Order().Select(value => new ValueCount(value, counts.GetValueOrDefault(value)))];
    }

    private static NpsSummary Nps(List<ValueCount> distribution)
    {
        var detractors = distribution.Where(value => value.Value <= 6).Sum(value => value.Count);
        var passives = distribution.Where(value => value.Value is > 6 and <= 8).Sum(value => value.Count);
        var promoters = distribution.Where(value => value.Value > 8).Sum(value => value.Count);
        var all = detractors + passives + promoters;

        return new NpsSummary(all == 0 ? 0 : (int)Math.Round((promoters - detractors) * 100.0 / all), detractors, passives, promoters);
    }

    private static string WriteCursor(DateTimeOffset startedAt, Guid id) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes($"{startedAt.UtcTicks.ToString(CultureInfo.InvariantCulture)}:{id:N}")).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static (DateTimeOffset? At, Guid Id) ReadCursor(string? cursor)
    {
        if (string.IsNullOrWhiteSpace(cursor))
        {
            return (null, Guid.Empty);
        }

        try
        {
            var base64 = cursor.Replace('-', '+').Replace('_', '/');
            var parts = Encoding.UTF8.GetString(Convert.FromBase64String(base64.PadRight(base64.Length + ((4 - (base64.Length % 4)) % 4), '='))).Split(':');

            return (new DateTimeOffset(long.Parse(parts[0], CultureInfo.InvariantCulture), TimeSpan.Zero), Guid.ParseExact(parts[1], "N"));
        }
        catch (Exception exception) when (exception is FormatException or IndexOutOfRangeException or ArgumentOutOfRangeException)
        {
            return (null, Guid.Empty);
        }
    }

    private static async Task<List<SurveyVersion>> PublishedVersionsAsync(AskwerkDbContext context, Guid surveyId, CancellationToken cancellationToken) =>
        await context.SurveyVersions
            .Where(version => version.SurveyId == surveyId && version.State != SurveyVersionState.Draft)
            .OrderBy(version => version.Number)
            .ToListAsync(cancellationToken);

    private async Task<ILookup<Guid, (string Key, Answer Answer)>> AnswersOfAsync(List<Guid> responseIds, CancellationToken cancellationToken)
    {
        var rows = await context.Answers
            .Where(answer => responseIds.Contains(answer.ResponseId))
            .Join(context.SurveyQuestions, answer => answer.QuestionId, question => question.Id, (answer, question) => new { answer, question.QuestionKey })
            .ToListAsync(cancellationToken);

        return rows.ToLookup(row => row.answer.ResponseId, row => (row.QuestionKey, row.answer));
    }

    /// <summary>
    /// The privacy notice's card (AWK-101): how many agreed; in "May agree to contact" also how many did not, counted
    /// over the responses of the versions where the notice had that mode. "Must agree" keeps no one who declined.
    /// </summary>
    private static async Task<PrivacyResult> PrivacyAsync(AskwerkDbContext context, Guid surveyId, Question notice, List<SurveyVersion> versions, ResultsFilter filter, int agreed, CancellationToken cancellationToken)
    {
        var mode = notice.Privacy?.Mode ?? PrivacyMode.Inform;

        if (mode != PrivacyMode.Contact)
        {
            return new PrivacyResult(Lower(mode), mode == PrivacyMode.Inform ? 0 : agreed, null);
        }

        var contact = versions
            .Where(version => PrivacyNotice.Of(version.ReadDefinition()) is { Privacy.Mode: PrivacyMode.Contact } each && each.Id == notice.Id)
            .Select(version => version.Number)
            .ToArray();
        var notAgreed = (await QueryAsync<CountRow>(
            context,
            surveyId,
            "SELECT count(*)::int AS \"Value\"" + Responses
            + " AND r.survey_version_id IN (SELECT v.id FROM survey_version v WHERE v.survey_id = @survey AND v.number = ANY(@contact)) AND NOT EXISTS (SELECT 1 FROM answer a JOIN survey_question q ON q.id = a.question_id"
            + " WHERE a.response_id = r.id AND q.question_key = @notice AND @agreed = ANY(a.option_codes))",
            filter,
            cancellationToken,
            new NpgsqlParameter("contact", contact),
            new NpgsqlParameter("notice", notice.Id),
            new NpgsqlParameter("agreed", PrivacyNotice.AgreedCode))).Single().Value;

        return new PrivacyResult(Lower(mode), agreed, notAgreed);
    }

    /// <summary>
    /// File uploads' cards (AWK-102): per question, how many files and bytes the filtered responses hold, and the latest
    /// few with the person who sent them, when the response is an invited or identified person's.
    /// </summary>
    private static async Task<Dictionary<string, FileSummary>> FilesAsync(AskwerkDbContext context, Guid surveyId, List<string> questionIds, ResultsFilter filter, CancellationToken cancellationToken)
    {
        if (questionIds.Count == 0)
        {
            return [];
        }

        const string Files =
            """

            FROM response_file f JOIN response r ON r.id = f.response_id JOIN survey_version v ON v.id = r.survey_version_id
            WHERE r.survey_id = @survey AND (@status = 'all' OR r.status = @status)
              AND r.started_at >= @from AND r.started_at < @to AND (@version = 0 OR v.number = @version)
              AND f.question_key = ANY(@questions)
            """;
        var questions = new NpgsqlParameter("questions", questionIds.ToArray());
        var totals = await QueryAsync<FileTotalRow>(
            context,
            surveyId,
            "SELECT f.question_key AS \"Key\", count(*)::int AS \"Count\", sum(f.size)::bigint AS \"Bytes\"" + Files + " GROUP BY f.question_key",
            filter,
            cancellationToken,
            questions);
        var latest = (await QueryAsync<FileRow>(
            context,
            surveyId,
            $"""
            SELECT t."Key", t."Id", t."ResponseId", t."Name", t."Size", t."CreatedAt", t."Person" FROM (
                SELECT f.question_key AS "Key", f.id AS "Id", f.response_id AS "ResponseId", f.original_name AS "Name", f.size AS "Size",
                       f.created_at AS "CreatedAt", coalesce(p.name, p.email, r.respondent_email) AS "Person",
                       row_number() OVER (PARTITION BY f.question_key ORDER BY f.created_at DESC, f.id DESC) AS n
                {Files.Replace("JOIN survey_version v", "LEFT JOIN participant p ON p.id = r.participant_id JOIN survey_version v", StringComparison.Ordinal)}
            ) t WHERE t.n <= {LatestFiles} ORDER BY t."Key", t."CreatedAt" DESC
            """,
            filter,
            cancellationToken,
            new NpgsqlParameter("questions", questionIds.ToArray()))).ToLookup(row => row.Key, StringComparer.Ordinal);

        return totals.ToDictionary(
            total => total.Key,
            total => new FileSummary(total.Count, total.Bytes, [.. latest[total.Key].Select(row => new ResultFile(row.Id, row.ResponseId, row.Name, row.Size, row.CreatedAt, string.IsNullOrWhiteSpace(row.Person) ? null : row.Person))]),
            StringComparer.Ordinal);
    }

    private Task<List<T>> QueryAsync<T>(string sql, ResultsFilter filter, CancellationToken cancellationToken, params NpgsqlParameter[] extra) =>
        QueryAsync<T>(context, Guid.Parse(Convert.ToString(RouteData.Values["surveyId"], CultureInfo.InvariantCulture)!, CultureInfo.InvariantCulture), sql, filter, cancellationToken, extra);

    private static Task<List<T>> QueryAsync<T>(AskwerkDbContext context, Guid surveyId, string sql, ResultsFilter filter, CancellationToken cancellationToken, params NpgsqlParameter[] extra)
    {
        var parameters = Parameters(surveyId, filter, extra);

        return context.Database.SqlQueryRaw<T>(sql, parameters).ToListAsync(cancellationToken);
    }

    private static NpgsqlParameter[] Parameters(Guid surveyId, ResultsFilter filter, NpgsqlParameter[] extra) =>
        [
            new("survey", surveyId),
            new("status", filter.Status is "complete" or "partial" ? filter.Status : "all"),
            new("from", NpgsqlDbType.TimestampTz) { Value = filter.From?.ToUniversalTime() ?? Beginning },
            new("to", NpgsqlDbType.TimestampTz) { Value = filter.To?.ToUniversalTime() ?? End },
            new("version", filter.Version ?? 0),
            .. extra,
        ];

    /// <summary>The overview's aggregates without labels: what is stored for a survey and read in any language (AWK-122).</summary>
    internal sealed record OverviewData(
        TotalsRow Totals,
        List<StatsRow> Stats,
        List<OptionRow> Options,
        List<ValueRow> Values,
        List<CellRow> Cells,
        List<TextRow> Texts,
        Dictionary<string, FileSummary> Files,
        PrivacyResult? Privacy,
        Dictionary<string, int>? Started = null);

    internal sealed class TotalsRow
    {
        public int Responses { get; set; }

        public int Complete { get; set; }

        public int Partial { get; set; }

        public double? MedianSeconds { get; set; }

        public DateTimeOffset? LastAt { get; set; }
    }

    internal sealed class StatsRow
    {
        public string Key { get; set; } = "";

        public int Answered { get; set; }

        public int DontKnow { get; set; }

        public double? Average { get; set; }

        public double? Median { get; set; }

        public double? Min { get; set; }

        public double? Max { get; set; }

        public string? Earliest { get; set; }

        public string? Latest { get; set; }
    }

    internal sealed class OptionRow
    {
        public string Key { get; set; } = "";

        public string Code { get; set; } = "";

        public int Count { get; set; }

        public double? Position { get; set; }
    }

    internal sealed class ValueRow
    {
        public string Key { get; set; } = "";

        public double Value { get; set; }

        public int Count { get; set; }
    }

    internal sealed class CellRow
    {
        public string Key { get; set; } = "";

        public string Row { get; set; } = "";

        public string Code { get; set; } = "";

        public int Count { get; set; }
    }

    internal sealed class TextRow
    {
        public string Key { get; set; } = "";

        public string Text { get; set; } = "";

        public DateTimeOffset At { get; set; }
    }

    private sealed class FileTotalRow
    {
        public string Key { get; set; } = "";

        public int Count { get; set; }

        public long Bytes { get; set; }
    }

    private sealed class FileRow
    {
        public string Key { get; set; } = "";

        public Guid Id { get; set; }

        public Guid ResponseId { get; set; }

        public string Name { get; set; } = "";

        public long Size { get; set; }

        public DateTimeOffset CreatedAt { get; set; }

        public string? Person { get; set; }
    }

    private sealed class CountRow
    {
        public int Value { get; set; }
    }

    private sealed class IdRow
    {
        public Guid Value { get; set; }
    }
}

/// <summary>An export (W11 C).</summary>
/// <param name="Format">excel, csv, spss, stata or json.</param>
/// <param name="Layout">wide (default) or long; CSV and Excel only.</param>
/// <param name="Values">labels (default), codes or both; CSV and Excel only.</param>
/// <param name="Status">complete or partial; all when empty.</param>
/// <param name="From">Started at or after (UTC).</param>
/// <param name="To">Started before (UTC).</param>
/// <param name="Version">One published version; all when empty. Its codebook is used; the latest otherwise.</param>
/// <param name="Language">The language of labels; the survey's default when it does not offer it.</param>
/// <param name="PersonFields">Include the person's fields (AWK-132, W73 D) and whether starting answers were changed.</param>
/// <param name="Field">Only the responses of the people whose field has FieldValue (AWK-132), as Responses filters.</param>
/// <param name="FieldValue">The field's value; empty for the people without it.</param>
public sealed record ExportRequest(string Format, string? Layout = null, string? Values = null, string? Status = null, DateTimeOffset? From = null, DateTimeOffset? To = null, int? Version = null, string? Language = null, bool? PersonFields = null, string? Field = null, string? FieldValue = null);

/// <summary>Why the results refused a request.</summary>
/// <param name="Code">role-not-allowed, not-published or too-many-rows-for-excel.</param>
/// <param name="TraceId">The request's trace, to quote to support.</param>
public sealed record ResultsProblem(string Code, string? TraceId);

/// <summary>Which responses results count (W11, the filter chips).</summary>
/// <param name="Status">complete or partial; all when empty.</param>
/// <param name="From">Started at or after (UTC).</param>
/// <param name="To">Started before (UTC).</param>
/// <param name="Version">One published version; all when empty.</param>
public sealed record ResultsFilter(string? Status = null, DateTimeOffset? From = null, DateTimeOffset? To = null, int? Version = null);

/// <summary>The overview of a survey's results.</summary>
/// <param name="Title">The survey's internal name.</param>
/// <param name="Languages">Languages of the version shown.</param>
/// <param name="DefaultLanguage">Its default language.</param>
/// <param name="Published">Whether the survey was ever published; there are no results before.</param>
/// <param name="Totals">Counts over all statuses.</param>
/// <param name="Versions">Published version numbers, for the version filter.</param>
/// <param name="Questions">A summary per question, in the survey's order.</param>
/// <param name="UpdatedAt">When the numbers were computed, when they may be behind: a large survey's overview is kept ready and refreshed in the background (AWK-122); null when they are current.</param>
public sealed record ResultsResponse(string Title, IReadOnlyList<string> Languages, string DefaultLanguage, bool Published, ResultTotals Totals, IReadOnlyList<int> Versions, IReadOnlyList<QuestionResult> Questions, DateTimeOffset? UpdatedAt = null);

/// <summary>Counts over the filtered time and version, all statuses.</summary>
/// <param name="Responses">All responses.</param>
/// <param name="Complete">Finished ones.</param>
/// <param name="Partial">Started, not finished.</param>
/// <param name="MedianSeconds">Median time to finish.</param>
/// <param name="LastAt">The last change.</param>
public sealed record ResultTotals(int Responses, int Complete, int Partial, double? MedianSeconds, DateTimeOffset? LastAt);

/// <summary>The summary of one question; only the parts its type has are set.</summary>
/// <param name="Id">The question's id.</param>
/// <param name="Variable">Its variable name.</param>
/// <param name="Type">Its type, as in the definition.</param>
/// <param name="Text">Its text in the language.</param>
/// <param name="Answered">Responses with an answer.</param>
/// <param name="DontKnow">Of those, "Don't know".</param>
/// <param name="Options">Choices: count per option, in the survey's order.</param>
/// <param name="Numbers">Ratings, sliders, numbers: average, median, smallest and largest.</param>
/// <param name="Distribution">Ratings, NPS, sliders: count per value.</param>
/// <param name="Nps">NPS: the score and its three groups.</param>
/// <param name="Rows">Matrix: counts per row.</param>
/// <param name="Latest">Texts: the latest answers.</param>
/// <param name="Dates">Dates: earliest and latest.</param>
/// <param name="Privacy">Privacy notices: the mode and how many agreed (AWK-101).</param>
/// <param name="Files">File uploads: how many files and bytes, and the latest files (AWK-102).</param>
public sealed record QuestionResult(
    string Id,
    string Variable,
    string Type,
    string Text,
    int Answered,
    int DontKnow,
    IReadOnlyList<OptionCount>? Options,
    NumberSummary? Numbers,
    IReadOnlyList<ValueCount>? Distribution,
    NpsSummary? Nps,
    IReadOnlyList<MatrixRowResult>? Rows,
    IReadOnlyList<TextAnswer>? Latest,
    DateSummary? Dates,
    PrivacyResult? Privacy,
    FileSummary? Files = null);

/// <summary>A file upload's files (AWK-102).</summary>
/// <param name="Count">Files the responses hold.</param>
/// <param name="Bytes">Their size together.</param>
/// <param name="Latest">The latest few, newest first.</param>
public sealed record FileSummary(int Count, long Bytes, IReadOnlyList<ResultFile> Latest);

/// <summary>A file in Results (AWK-102).</summary>
/// <param name="Id">The file; downloaded at /api/app/surveys/{surveyId}/files/{id}.</param>
/// <param name="ResponseId">The response it belongs to.</param>
/// <param name="Name">Its name as uploaded.</param>
/// <param name="Size">Bytes.</param>
/// <param name="CreatedAt">When it was uploaded.</param>
/// <param name="Person">The invited or identified person who sent it; null when anonymous.</param>
public sealed record ResultFile(Guid Id, Guid ResponseId, string Name, long Size, DateTimeOffset CreatedAt, string? Person);

/// <summary>A privacy notice's agreement (AWK-101).</summary>
/// <param name="Mode">inform, required or contact.</param>
/// <param name="Agreed">Responses that agreed; 0 for inform, which asks nothing.</param>
/// <param name="NotAgreed">Contact only: responses that did not agree; null otherwise ("Must agree" keeps no one who declined).</param>
public sealed record PrivacyResult(string Mode, int Agreed, int? NotAgreed);

/// <summary>How often an option was chosen.</summary>
/// <param name="Code">The option's code.</param>
/// <param name="Label">Its label.</param>
/// <param name="Count">Times chosen.</param>
/// <param name="AveragePosition">Ranking: its average place, 1 = first.</param>
public sealed record OptionCount(string Code, string Label, int Count, double? AveragePosition);

/// <summary>Numbers of a numeric question.</summary>
/// <param name="Average">Mean.</param>
/// <param name="Median">Median.</param>
/// <param name="Min">Smallest.</param>
/// <param name="Max">Largest.</param>
public sealed record NumberSummary(double Average, double Median, double Min, double Max);

/// <summary>How often a value was given.</summary>
/// <param name="Value">The value.</param>
/// <param name="Count">Times given.</param>
public sealed record ValueCount(double Value, int Count);

/// <summary>Net Promoter Score.</summary>
/// <param name="Score">Promoters minus detractors, in percent of all.</param>
/// <param name="Detractors">0–6.</param>
/// <param name="Passives">7–8.</param>
/// <param name="Promoters">9–10.</param>
public sealed record NpsSummary(int Score, int Detractors, int Passives, int Promoters);

/// <summary>One row of a matrix question.</summary>
/// <param name="Code">The row's code.</param>
/// <param name="Label">Its label.</param>
/// <param name="Options">Count per option in this row.</param>
public sealed record MatrixRowResult(string Code, string Label, IReadOnlyList<OptionCount> Options);

/// <summary>A typed answer.</summary>
/// <param name="Text">The text.</param>
/// <param name="At">When it was given.</param>
public sealed record TextAnswer(string Text, DateTimeOffset At);

/// <summary>The range of a date question's answers.</summary>
/// <param name="Earliest">Earliest, as written.</param>
/// <param name="Latest">Latest, as written.</param>
public sealed record DateSummary(string Earliest, string Latest);

/// <summary>One page of responses.</summary>
/// <param name="Total">Responses the filter selects.</param>
/// <param name="Columns">The questions, in the survey's order.</param>
/// <param name="Items">The responses, newest first.</param>
/// <param name="Next">The cursor of the next page; null on the last.</param>
public sealed record ResponseListResponse(int Total, IReadOnlyList<ResponseColumn> Columns, IReadOnlyList<ResponseRow> Items, string? Next);

/// <summary>A question as a column of the response list.</summary>
/// <param name="Id">The question's id.</param>
/// <param name="Variable">Its variable name, the column's key.</param>
/// <param name="Type">Its type.</param>
/// <param name="Text">Its text in the language.</param>
public sealed record ResponseColumn(string Id, string Variable, string Type, string Text);

/// <summary>A response in the list.</summary>
/// <param name="Id">The response.</param>
/// <param name="Status">complete or partial.</param>
/// <param name="Version">The version answered.</param>
/// <param name="Language">The language answered in.</param>
/// <param name="StartedAt">Started (UTC).</param>
/// <param name="CompletedAt">Finished (UTC).</param>
/// <param name="DurationSeconds">Time to finish.</param>
/// <param name="Answers">Answers as text, by the column's variable name.</param>
/// <param name="Agreed">Whether the response agreed to the privacy notice; null without a notice that records it (AWK-101).</param>
/// <param name="Person">The person's fields asked for (AWK-132), by key; null without a person or without fields asked for.</param>
/// <param name="Changed">Starting answers the person changed (AWK-132), by variable: what they started with.</param>
public sealed record ResponseRow(Guid Id, string Status, int Version, string Language, DateTimeOffset StartedAt, DateTimeOffset? CompletedAt, int? DurationSeconds, IReadOnlyDictionary<string, string> Answers, bool? Agreed, IReadOnlyDictionary<string, string>? Person = null, IReadOnlyDictionary<string, string>? Changed = null);

/// <summary>One response with all its answers.</summary>
/// <param name="Id">The response.</param>
/// <param name="Status">complete or partial.</param>
/// <param name="Version">The version answered.</param>
/// <param name="Language">The language answered in; texts are in it.</param>
/// <param name="StartedAt">Started (UTC).</param>
/// <param name="CompletedAt">Finished (UTC).</param>
/// <param name="DurationSeconds">Time to finish.</param>
/// <param name="Answers">Every question of the version, in order; a matrix gives one line per answered row.</param>
/// <param name="Person">Who answered by their personal link (AWK-136); null for the open link and anonymous surveys.</param>
public sealed record ResponseDetail(Guid Id, string Status, int Version, string Language, DateTimeOffset StartedAt, DateTimeOffset? CompletedAt, int? DurationSeconds, IReadOnlyList<AnsweredQuestion> Answers, ResponsePerson? Person = null);

/// <summary>The person a response belongs to (AWK-136).</summary>
/// <param name="ParticipantId">Their entry in the survey's participants.</param>
/// <param name="Name">Their name.</param>
/// <param name="Email">Their email address.</param>
public sealed record ResponsePerson(Guid ParticipantId, string? Name, string Email);

/// <summary>A question and its answer.</summary>
/// <param name="Id">The question's id.</param>
/// <param name="Variable">Its variable name.</param>
/// <param name="Text">Its text.</param>
/// <param name="Value">The answer as text; null when not answered.</param>
/// <param name="Agreed">The privacy notice: whether agreed; null for every other question (AWK-101).</param>
/// <param name="Files">File uploads: the attached files, each downloaded at /api/app/surveys/{surveyId}/files/{id} (AWK-102).</param>
public sealed record AnsweredQuestion(string Id, string Variable, string Text, string? Value, bool? Agreed = null, IReadOnlyList<AnswerFile>? Files = null);
