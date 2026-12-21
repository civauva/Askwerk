// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using Askwerk.Domain.Surveys;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace Askwerk.Api.App.Results;

/// <summary>
/// The Responses grid (AWK-137, W76): any column sorts and responses group, both on the server so they cover every
/// response. A column or a group is named by a key: <c>status</c>, <c>duration</c>, <c>language</c>, <c>person</c>,
/// <c>day</c>, <c>week</c>, <c>month</c>, <c>q:&lt;question id&gt;</c> or <c>field:&lt;person's field&gt;</c>.
/// </summary>
public sealed partial class ResultsController
{
    private const int MaxGroups = 200;

    /// <summary>Response groups (AWK-137, W76 B): each value with how many responses and the averages of the number columns.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="filter">Which responses.</param>
    /// <param name="group">What to group by: status, day, week, month, language, q:&lt;question&gt; or field:&lt;field&gt;.</param>
    /// <param name="search">Part of a typed answer.</param>
    /// <param name="language">The language for labels.</param>
    /// <param name="tz">The time zone days, weeks and months are counted in (IANA); UTC when left out.</param>
    /// <param name="field">A person's field to filter by, with fieldValue.</param>
    /// <param name="fieldValue">The value the person's field has.</param>
    /// <param name="participant">Only this person's responses.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The groups in their order, the empty one last; 400 group-invalid; 404.</returns>
    [HttpGet("responses/groups")]
    [ProducesResponseType<ResponseGroups>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ResponseGroups>> Groups(
        Guid surveyId,
        [FromQuery] ResultsFilter filter,
        string group,
        string? search,
        string? language,
        string? tz,
        CancellationToken cancellationToken,
        string? field = null,
        string? fieldValue = null,
        Guid? participant = null)
    {
        ArgumentNullException.ThrowIfNull(filter);

        if (!await context.Surveys.AnyAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken))
        {
            return NotFound();
        }

        var versions = await PublishedVersionsAsync(context, surveyId, cancellationToken);
        var shown = Shown(versions, filter.Version);
        var definition = shown is null ? null : Followed(versions, shown, filter.Version);
        var columns = definition is null ? [] : Columns(definition).ToList();

        if (await ExpressionAsync(surveyId, group, "g", columns, tz, grouping: true, cancellationToken) is not { } by)
        {
            return Refused(StatusCodes.Status400BadRequest, "group-invalid");
        }

        var (where, parameters) = await NarrowAsync(surveyId, search, field, fieldValue, participant, cancellationToken);
        var numbers = columns.Where(column => column.Type is QuestionType.Rating or QuestionType.Nps or QuestionType.Slider or QuestionType.Number).ToList();
        // The averages come as one JSON array, since how many there are depends on the survey.
        var averages = string.Join(", ", numbers.Select((column, index) =>
            $"avg((SELECT a.number_value FROM answer a JOIN survey_question q ON q.id = a.question_id WHERE a.response_id = r.id AND q.question_key = @avg{index} LIMIT 1))::float8"));
        var sql = $"SELECT ({by.Sql}) AS \"Value\", count(*)::int AS \"Count\", json_build_array({averages})::text AS \"Averages\"" + Responses + where + $" GROUP BY 1 LIMIT {MaxGroups + 1}";
        NpgsqlParameter[] all = [.. parameters, .. by.Parameters, .. numbers.Select((column, index) => new NpgsqlParameter($"avg{index}", column.Id))];
        var rows = await ReadGroupsAsync(sql, filter, numbers.Count, all, cancellationToken);
        var fallback = definition?.DefaultLanguage ?? "en";
        var chosen = language ?? fallback;
        var question = group.StartsWith("q:", StringComparison.Ordinal) ? columns.FirstOrDefault(column => column.Id == group[2..]) : null;

        var groups = rows
            .Take(MaxGroups)
            .Select(row => new ResponseGroup(
                row.Value,
                row.Value is null ? null : Label(question, row.Value, chosen, fallback),
                row.Count,
                numbers.Select((column, index) => (column.Variable, Value: row.Averages[index])).Where(each => each.Value is not null).ToDictionary(each => each.Variable, each => Math.Round(each.Value!.Value, 1), StringComparer.Ordinal)))
            .OrderBy(each => each.Value is null ? 1 : 0)
            .ThenBy(each => each, GroupOrder(group, question))
            .ToList();

        return new ResponseGroups(group, groups, rows.Count > MaxGroups);
    }

    /// <summary>The order of groups: choices as in the question, days newest first, statuses complete first, the rest A to Z.</summary>
    private static Comparer<ResponseGroup> GroupOrder(string group, Question? question)
    {
        if (question is not null)
        {
            var codes = AnswerText.Options(question).Select(option => option.Code).ToList();

            return Comparer<ResponseGroup>.Create((x, y) =>
                question.Type is QuestionType.Rating or QuestionType.Nps or QuestionType.Slider
                    ? decimal.Parse(x.Value!, CultureInfo.InvariantCulture).CompareTo(decimal.Parse(y.Value!, CultureInfo.InvariantCulture))
                    : Position(codes, x.Value!).CompareTo(Position(codes, y.Value!)));
        }

        return group is "day" or "week" or "month"
            ? Comparer<ResponseGroup>.Create((x, y) => string.CompareOrdinal(y.Value, x.Value))
            : Comparer<ResponseGroup>.Create((x, y) => StringComparer.InvariantCultureIgnoreCase.Compare(x.Label ?? x.Value, y.Label ?? y.Value));
    }

    private static int Position(List<string> codes, string code) => codes.IndexOf(code) is var index and >= 0 ? index : int.MaxValue;

    /// <summary>A group's name: a choice or a scale point as the answer reads; other values as they are.</summary>
    private static string Label(Question? question, string value, string language, string fallback) =>
        question is null ? value
        : question.Type is QuestionType.Rating or QuestionType.Nps or QuestionType.Slider
            ? AnswerText.Format(question, new AnswerValue(Number: decimal.Parse(value, CultureInfo.InvariantCulture)), language, fallback) ?? value
            : AnswerText.Format(question, new AnswerValue(Option: value), language, fallback) ?? value;

    private async Task<List<GroupRow>> ReadGroupsAsync(string sql, ResultsFilter filter, int averages, NpgsqlParameter[] extra, CancellationToken cancellationToken) =>
        [.. (await QueryAsync<GroupSqlRow>(sql, filter, cancellationToken, extra)).Select(row =>
        {
            using var parsed = System.Text.Json.JsonDocument.Parse(row.Averages);
            var values = parsed.RootElement.EnumerateArray().Select(value => value.ValueKind == System.Text.Json.JsonValueKind.Number ? value.GetDouble() : (double?)null).ToArray();

            return new GroupRow(row.Value, row.Count, values.Length == averages ? values : new double?[averages]);
        })];

    /// <summary>
    /// The search and the person filters the list and the groups share: a typed answer, a person's field, one person.
    /// </summary>
    private async Task<(string Where, NpgsqlParameter[] Parameters)> NarrowAsync(Guid surveyId, string? search, string? field, string? fieldValue, Guid? participant, CancellationToken cancellationToken)
    {
        var pattern = string.IsNullOrWhiteSpace(search)
            ? ""
            : "%" + search.Trim().Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal) + "%";
        var byField = !string.IsNullOrWhiteSpace(field);
        var byPerson = byField || participant is not null;
        var people = byField ? await PeopleWithAsync(surveyId, field!.Trim(), fieldValue?.Trim() ?? "", cancellationToken) : [];
        people = participant is { } one ? (byField ? [.. people.Where(id => id == one)] : [one]) : people;

        return (
            " AND (@search = '' OR EXISTS (SELECT 1 FROM answer s WHERE s.response_id = r.id AND (s.text_value ILIKE @search OR s.detail ->> 'other' ILIKE @search)))"
            + " AND (NOT @byPerson OR r.participant_id = ANY(@people))",
            [new("search", pattern), new("byPerson", byPerson), new("people", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = people.ToArray() }]);
    }

    /// <summary>
    /// The SQL value of a column or group key for a response <c>r</c>; null when the key names nothing that can be
    /// sorted (or, with grouping, grouped) by. Parameters are named with the prefix, so a sort and a group can share a query.
    /// </summary>
    private async Task<GridExpression?> ExpressionAsync(Guid surveyId, string? key, string prefix, List<Question> columns, string? tz, bool grouping, CancellationToken cancellationToken)
    {
        var zone = new NpgsqlParameter($"{prefix}tz", ValidZone(tz));

        switch (key)
        {
            case "status":
                return new("r.status::text", []);
            case "language":
                return new("r.language::text", []);
            case "duration" when !grouping:
                return new("(r.completed_at - r.started_at)", []);
            case "day" or "week" or "month" when grouping:
                return new(
                    key == "month"
                        ? $"to_char(r.started_at AT TIME ZONE @{prefix}tz, 'YYYY-MM')"
                        : $"to_char(date_trunc('{(key == "week" ? "week" : "day")}', r.started_at AT TIME ZONE @{prefix}tz), 'YYYY-MM-DD')",
                    [zone]);
            case "person" when !grouping:
                return await PersonExpressionAsync(surveyId, prefix, participant => string.Join(' ', new[] { participant.FirstName, participant.LastName }.Where(part => !string.IsNullOrWhiteSpace(part))) is { Length: > 0 } name ? name.ToLowerInvariant() : participant.Email.ToLowerInvariant(), cancellationToken);
            case not null when key.StartsWith("field:", StringComparison.Ordinal) && key.Length > 6:
                var name = key[6..];
                return await PersonExpressionAsync(surveyId, prefix, participant => PersonValuesOf(participant).GetValueOrDefault(name)?.Trim() is { Length: > 0 } value ? (grouping ? value : value.ToLowerInvariant()) : null, cancellationToken);
            case not null when key.StartsWith("q:", StringComparison.Ordinal) && columns.FirstOrDefault(column => column.Id == key[2..]) is { } question:
                return Answered(question, prefix, grouping);
            default:
                return null;
        }
    }

    /// <summary>An answer's value to sort or group by: numbers as numbers, choices in the question's order, text A to Z.</summary>
    private static GridExpression? Answered(Question question, string prefix, bool grouping)
    {
        string Of(string value) => $"(SELECT {value} FROM answer a JOIN survey_question q ON q.id = a.question_id WHERE a.response_id = r.id AND q.question_key = @{prefix}key LIMIT 1)";
        var key = new NpgsqlParameter($"{prefix}key", question.Id);

        return question.Type switch
        {
            QuestionType.Rating or QuestionType.Nps or QuestionType.Slider => new(Of(grouping ? "trim_scale(a.number_value)::text" : "a.number_value"), [key]),
            QuestionType.Number when !grouping => new(Of("a.number_value"), [key]),
            QuestionType.Date when !grouping => new(Of("a.date_value"), [key]),
            QuestionType.SingleChoice or QuestionType.Dropdown or QuestionType.YesNo => grouping
                ? new(Of("a.option_codes[1]"), [key])
                : new(Of($"array_position(@{prefix}order, a.option_codes[1])"), [key, new NpgsqlParameter($"{prefix}order", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = AnswerText.Options(question).Select(option => option.Code).ToArray() }]),
            QuestionType.ShortText or QuestionType.LongText when !grouping => new(Of("lower(a.text_value)"), [key]),
            QuestionType.MultipleChoice or QuestionType.Ranking when !grouping => new(Of("array_to_string(a.option_codes, ',')"), [key]),
            _ => null,
        };
    }

    /// <summary>A value from each response's person, looked up from the survey's people (their fields live in JSON).</summary>
    private async Task<GridExpression> PersonExpressionAsync(Guid surveyId, string prefix, Func<Askwerk.Domain.Participants.Participant, string?> value, CancellationToken cancellationToken)
    {
        var people = (await context.Participants.Where(row => row.SurveyId == surveyId).ToListAsync(cancellationToken))
            .Select(participant => (participant.Id, Value: value(participant)))
            .Where(each => each.Value is not null)
            .ToList();

        return new(
            $"(SELECT x.v FROM unnest(@{prefix}ids, @{prefix}values) AS x(id, v) WHERE x.id = r.participant_id)",
            [
                new NpgsqlParameter($"{prefix}ids", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = people.Select(each => each.Id).ToArray() },
                new NpgsqlParameter($"{prefix}values", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = people.Select(each => each.Value!).ToArray() },
            ]);
    }

    /// <summary>A time zone Postgres knows (IANA names); UTC for anything else.</summary>
    private static string ValidZone(string? tz) =>
        !string.IsNullOrWhiteSpace(tz) && tz.Length <= 64 && TimeZoneInfo.TryFindSystemTimeZoneById(tz, out var zone) && zone.HasIanaId ? zone.Id : "UTC";

    private static string WriteOffset(int offset) => "o" + offset.ToString(CultureInfo.InvariantCulture);

    private static int? ReadOffset(string? cursor) =>
        cursor is { Length: > 1 } && cursor[0] == 'o' && int.TryParse(cursor.AsSpan(1), NumberStyles.None, CultureInfo.InvariantCulture, out var offset) ? offset : null;

    private sealed record GridExpression(string Sql, NpgsqlParameter[] Parameters);

    private sealed record GroupRow(string? Value, int Count, double?[] Averages);

    /// <summary>A group as the query returns it.</summary>
    internal sealed record GroupSqlRow(string? Value, int Count, string Averages);
}

/// <summary>Responses in groups (AWK-137).</summary>
/// <param name="Group">What they are grouped by.</param>
/// <param name="Items">The groups in their order; the one without a value last.</param>
/// <param name="More">There are more than 200 values; only the first 200 are listed.</param>
public sealed record ResponseGroups(string Group, IReadOnlyList<ResponseGroup> Items, bool More);

/// <summary>One group of responses.</summary>
/// <param name="Value">The value the responses share, to list them with groupValue; null for no answer.</param>
/// <param name="Label">The value as people read it (a choice's text); null for no answer. Statuses and dates are named by the app.</param>
/// <param name="Count">How many responses.</param>
/// <param name="Averages">The average of each rating, scale and number column in the group, by variable.</param>
public sealed record ResponseGroup(string? Value, string? Label, int Count, IReadOnlyDictionary<string, double> Averages);
