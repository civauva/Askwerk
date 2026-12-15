// SPDX-License-Identifier: Apache-2.0
using System.Globalization;

namespace Askwerk.Bridge.Recipes;

/// <summary>When a people mapping runs (W62, AWK-111).</summary>
public static class PeopleSchedules
{
    /// <summary>Only when Run now is pressed.</summary>
    public const string Manual = "manual";

    /// <summary>Every hour.</summary>
    public const string Hourly = "hourly";

    /// <summary>Every day at a set time, in the organisation's time zone.</summary>
    public const string Daily = "daily";

    /// <summary>Every schedule.</summary>
    public static readonly IReadOnlyList<string> All = [Manual, Hourly, Daily];
}

/// <summary>A condition on the rows read: the column equals one of the values.</summary>
/// <param name="Column">The column.</param>
/// <param name="Values">The values; one of them matches.</param>
public sealed record PeopleCondition(string Column, IReadOnlyList<string> Values);

/// <summary>A column that travels with the person as a field.</summary>
/// <param name="Column">The table's column.</param>
/// <param name="Name">The field's name in Askwerk.</param>
public sealed record PeopleField(string Column, string Name);

/// <summary>
/// Fetch people (W62, AWK-111): which rows of a table or view become a survey's participants, and which columns say who
/// they are. The bridge reads the rows; Askwerk invites them and makes their links.
/// </summary>
/// <param name="Table">The table or view.</param>
/// <param name="Where">The conditions, joined with AND; none reads every row.</param>
/// <param name="ExternalId">The column with the person's id; finds them again on the next run.</param>
/// <param name="FirstName">The first name's column.</param>
/// <param name="LastName">The last name's column.</param>
/// <param name="Email">The email's column; without one the person is invited by letter.</param>
/// <param name="Language">The language's column.</param>
/// <param name="Token">The column with the token for the link; Askwerk makes one when empty.</param>
/// <param name="Fields">Columns that travel with the person as fields.</param>
/// <param name="Send">Send invitation emails to new people; otherwise links only.</param>
/// <param name="Schedule">A <see cref="PeopleSchedules"/> value.</param>
/// <param name="At">Daily: HH:mm.</param>
public sealed record PeopleIn(
    string Table,
    IReadOnlyList<PeopleCondition>? Where,
    string ExternalId,
    string? FirstName = null,
    string? LastName = null,
    string? Email = null,
    string? Language = null,
    string? Token = null,
    IReadOnlyList<PeopleField>? Fields = null,
    bool Send = false,
    string Schedule = PeopleSchedules.Manual,
    string? At = null)
{
    /// <summary>The conditions, never null.</summary>
    public IReadOnlyList<PeopleCondition> WhereList => Where ?? [];

    /// <summary>The fields, never null.</summary>
    public IReadOnlyList<PeopleField> FieldList => Fields ?? [];
}

/// <summary>A row read as a person, before Askwerk checks it.</summary>
/// <param name="Row">Its number in the run, from 1, so a refusal can name it.</param>
/// <param name="ExternalId">External ID; null when the row has none.</param>
/// <param name="FirstName">First name.</param>
/// <param name="LastName">Last name.</param>
/// <param name="Email">Email; null for a letter.</param>
/// <param name="Language">Language.</param>
/// <param name="Token">Token for the link.</param>
/// <param name="Fields">The chosen fields that have a value.</param>
public sealed record PersonRow(int Row, string? ExternalId, string? FirstName, string? LastName, string? Email, string? Language, string? Token, IReadOnlyDictionary<string, string> Fields);

/// <summary>Checks a people mapping and turns rows into people.</summary>
public static class PeoplePlanner
{
    /// <summary>Most rows one run reads; a selection with more fails and says so.</summary>
    public const int MaxRows = 50_000;

    /// <summary>Most conditions.</summary>
    public const int MaxConditions = 10;

    /// <summary>Most values in one condition.</summary>
    public const int MaxValues = 100;

    /// <summary>Most fields.</summary>
    public const int MaxFields = 50;

    /// <summary>What is wrong with a people mapping, if anything.</summary>
    /// <param name="people">The settings.</param>
    /// <param name="reach">What the bridge reported; names are checked when known.</param>
    /// <returns>The problems; empty when it can run.</returns>
    public static IReadOnlyList<RecipeProblem> Check(PeopleIn? people, BridgeReach? reach)
    {
        var problems = new List<RecipeProblem>();

        if (people is null)
        {
            problems.Add(new("people", "people-required"));
            return problems;
        }

        var table = reach?.Tables is { } tables ? tables.FirstOrDefault(each => string.Equals(each.Name, people.Table, StringComparison.OrdinalIgnoreCase)) : null;

        if (string.IsNullOrWhiteSpace(people.Table) || (reach?.Tables is not null && table is null))
        {
            problems.Add(new("people.table", "table-unknown"));
            return problems;
        }

        bool Known(string column) => table is null || table.Columns.Any(each => string.Equals(each.Name, column, StringComparison.OrdinalIgnoreCase));

        void Column(string field, string? column, bool required = false)
        {
            if (string.IsNullOrWhiteSpace(column))
            {
                if (required)
                {
                    problems.Add(new(field, "column-required"));
                }
            }
            else if (!Known(column))
            {
                problems.Add(new(field, "column-unknown"));
            }
        }

        Column("people.externalId", people.ExternalId, required: true);
        Column("people.firstName", people.FirstName);
        Column("people.lastName", people.LastName);
        Column("people.email", people.Email);
        Column("people.language", people.Language);
        Column("people.token", people.Token);

        if (people.WhereList.Count > MaxConditions)
        {
            problems.Add(new("people.where", "too-many-conditions"));
        }

        for (var index = 0; index < people.WhereList.Count; index++)
        {
            var condition = people.WhereList[index];
            var values = (condition.Values ?? []).Where(value => !string.IsNullOrWhiteSpace(value)).ToList();

            if (string.IsNullOrWhiteSpace(condition.Column) || !Known(condition.Column))
            {
                problems.Add(new($"people.where.{index}", "column-unknown"));
            }
            else if (values.Count == 0 || values.Count > MaxValues)
            {
                problems.Add(new($"people.where.{index}", "values-required"));
            }
        }

        if (people.FieldList.Count > MaxFields)
        {
            problems.Add(new("people.fields", "too-many-fields"));
        }

        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        for (var index = 0; index < people.FieldList.Count; index++)
        {
            var field = people.FieldList[index];

            if (string.IsNullOrWhiteSpace(field.Column) || !Known(field.Column))
            {
                problems.Add(new($"people.fields.{index}", "column-unknown"));
            }
            else if (string.IsNullOrWhiteSpace(field.Name) || field.Name.Trim().Length > 100 || !names.Add(field.Name.Trim()))
            {
                problems.Add(new($"people.fields.{index}", "name-invalid"));
            }
        }

        if (!PeopleSchedules.All.Contains(people.Schedule))
        {
            problems.Add(new("people.schedule", "schedule-invalid"));
        }
        else if (people.Schedule == PeopleSchedules.Daily && !TimeOnly.TryParseExact(people.At ?? "", "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
        {
            problems.Add(new("people.at", "time-required"));
        }

        return problems;
    }

    /// <summary>The columns a run reads, each once: who the person is, then the fields.</summary>
    /// <param name="people">The settings; checked.</param>
    /// <returns>The columns.</returns>
    public static IReadOnlyList<string> Columns(PeopleIn people)
    {
        ArgumentNullException.ThrowIfNull(people);

        return [.. new[] { people.ExternalId, people.FirstName, people.LastName, people.Email, people.Language, people.Token }
            .Concat(people.FieldList.Select(field => field.Column))
            .Where(column => !string.IsNullOrWhiteSpace(column))
            .Select(column => column!.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)];
    }

    /// <summary>A row as a person.</summary>
    /// <param name="people">The settings; checked.</param>
    /// <param name="row">The row's number in the run, from 1.</param>
    /// <param name="values">The row's values by column (any case).</param>
    /// <returns>The person.</returns>
    public static PersonRow Person(PeopleIn people, int row, IReadOnlyDictionary<string, object?> values)
    {
        ArgumentNullException.ThrowIfNull(people);
        ArgumentNullException.ThrowIfNull(values);

        string? Of(string? column) => string.IsNullOrWhiteSpace(column) || !values.TryGetValue(column.Trim(), out var value) ? null : Text(value);

        var fields = new Dictionary<string, string>(StringComparer.Ordinal);

        foreach (var field in people.FieldList)
        {
            if (Of(field.Column) is { } value)
            {
                fields[field.Name.Trim()] = value;
            }
        }

        return new PersonRow(row, Of(people.ExternalId), Of(people.FirstName), Of(people.LastName), Of(people.Email), Of(people.Language), Of(people.Token), fields);
    }

    /// <summary>A value as text: trimmed, invariant, null when empty.</summary>
    /// <param name="value">The value.</param>
    /// <returns>The text.</returns>
    public static string? Text(object? value)
    {
        var text = value switch
        {
            null or DBNull => null,
            string plain => plain,
            DateTime date => date.TimeOfDay == TimeSpan.Zero ? date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : date.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture),
            IFormattable formattable => formattable.ToString(null, CultureInfo.InvariantCulture),
            _ => value.ToString(),
        };

        return string.IsNullOrWhiteSpace(text) ? null : text.Trim();
    }
}
