// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using Askwerk.Bridge.Recipes;

namespace Askwerk.Bridge;

/// <summary>
/// Fetch people (W62, AWK-111): when asked (Run now or the schedule), read the rows of a table or view that match the
/// conditions, by External ID, and send them to Askwerk in pages; Askwerk invites them into the mapping's survey. A row
/// without an External ID is refused here, with its number. A test sends the same pages for counting only and shows
/// the first rows, so the columns can be checked.
/// </summary>
public sealed partial class BridgeEngine
{
    /// <summary>People sent in one call.</summary>
    public const int PeoplePage = 1_000;

    /// <summary>Rows a test shows.</summary>
    public const int PeopleSample = 5;

    private async Task<RunResult> PeopleAsync(WorkMapping mapping, bool test, CancellationToken cancellationToken)
    {
        var mode = test ? Mode.Test : Mode.Run;

        if (mapping.Settings.People is not { } people)
        {
            return Failed(mapping, mode, "The mapping has no people settings.");
        }

        if (!options.Connections.TryGetValue(mapping.Connection, out var connection) || !schemas.TryGetValue(mapping.Connection, out var schema))
        {
            return Failed(mapping, mode, $"The bridge has no reachable connection \"{mapping.Connection}\".");
        }

        if (PeoplePlanner.Check(people, new BridgeReach([.. schema.Select(table => table.Info)], [.. options.Folders.Keys], options.AllowCustomSql)) is { Count: > 0 } problems)
        {
            reported = DateTimeOffset.MinValue;

            return Failed(mapping, mode, "The tables no longer fit the mapping: " + string.Join(", ", problems.Select(problem => $"{problem.Field} {problem.Code}")) + ".");
        }

        List<PersonRow> rows;

        try
        {
            rows = await ReadPeopleAsync(Database.Of(connection), schema.First(table => string.Equals(table.Info.Name, people.Table.Trim(), StringComparison.OrdinalIgnoreCase)), people, cancellationToken);
        }
        catch (Exception exception) when (exception is System.Data.Common.DbException or ValueException or InvalidOperationException)
        {
            return Failed(mapping, mode, Short(exception.Message));
        }

        if (rows.Count > PeoplePlanner.MaxRows)
        {
            return Failed(mapping, mode, string.Create(CultureInfo.InvariantCulture, $"More than {PeoplePlanner.MaxRows:N0} rows match; narrow the conditions."));
        }

        var refused = rows.Where(row => row.ExternalId is null).Select(row => new PeopleRefused(row.Row, "external-id-required")).ToList();
        int invited = 0, updated = 0;

        foreach (var page in rows.Where(row => row.ExternalId is not null).Chunk(PeoplePage))
        {
            var outcome = await askwerk.PeopleAsync(mapping.Id, test, page, cancellationToken);
            invited += outcome.Invited;
            updated += outcome.Updated;
            refused.AddRange(outcome.Refused);
        }

        refused.Sort((left, right) => left.Row.CompareTo(right.Row));
        var sample = test ? rows.Take(PeopleSample).Select(row => new PeopleSampleRow(row.ExternalId, row.FirstName, row.LastName, row.Email, row.Fields)).ToList() : null;
        var counts = string.Create(CultureInfo.InvariantCulture, $"{rows.Count} rows match: {invited} {(test ? "new" : "invited")}, {updated} {(test ? "known" : "updated")}, {refused.Count} refused.");

        return new RunResult(
            mapping.Id,
            test,
            refused.Count > 0 ? "warning" : "ok",
            test ? "Test: " + counts + " Nobody was invited." : counts,
            invited + updated,
            refused.Count,
            null,
            mapping.Version,
            People: new PeopleSummary(rows.Count, invited, updated, refused, sample));
    }

    // The matching rows, one more than allowed so too many can be told; by External ID, empty ones last.
    private static async Task<List<PersonRow>> ReadPeopleAsync(Database database, TableSchema table, PeopleIn people, CancellationToken cancellationToken)
    {
        var columns = PeoplePlanner.Columns(people);
        await using var open = await database.OpenAsync(cancellationToken);
        await using var command = open.CreateCommand();
        var where = new List<string>();

        foreach (var condition in people.WhereList)
        {
            var names = new List<string>();
            var column = condition.Column.Trim();
            var type = table.Types.TryGetValue(column, out var known) ? known : "text";

            foreach (var value in condition.Values)
            {
                var parameter = command.CreateParameter();
                parameter.ParameterName = string.Create(CultureInfo.InvariantCulture, $"@p{command.Parameters.Count}");
                parameter.Value = RowWriter.Converted(type, column, value) ?? DBNull.Value;
                command.Parameters.Add(parameter);
                names.Add(parameter.ParameterName);
            }

            where.Add($"{database.Quote(column)} IN ({string.Join(", ", names)})");
        }

        var id = database.Quote(people.ExternalId.Trim());
        command.CommandText = database.SelectMany(database.Quote(people.Table.Trim()), [.. columns.Select(database.Quote)], where, $"CASE WHEN {id} IS NULL THEN 1 ELSE 0 END, {id}", PeoplePlanner.MaxRows + 1);
        var rows = new List<PersonRow>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            var values = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);

            for (var index = 0; index < columns.Count; index++)
            {
                values[columns[index]] = reader.IsDBNull(index) ? null : reader.GetValue(index);
            }

            rows.Add(PeoplePlanner.Person(people, rows.Count + 1, values));
        }

        return rows;
    }
}
