// SPDX-License-Identifier: Apache-2.0
using System.Data.Common;
using System.Globalization;
using Askwerk.Bridge.Recipes;

namespace Askwerk.Bridge;

/// <summary>A value that does not fit its column; the response is not written and the message says why.</summary>
/// <param name="message">What does not fit.</param>
public sealed class ValueException(string message) : Exception(message);

/// <summary>A Find did not find its row and says to skip the response; it shows as skipped, with the reason.</summary>
/// <param name="message">Which row was not there.</param>
public sealed class SkipException(string message) : Exception(message);

/// <summary>What writing one response did.</summary>
/// <param name="Rows">Rows added or changed.</param>
/// <param name="Keys">The new keys per step, as text, so a changed response can replace its rows later.</param>
/// <param name="Files">The file rows, written once the transaction is committed.</param>
public sealed record Written(int Rows, IReadOnlyDictionary<string, IReadOnlyList<string>> Keys, IReadOnlyList<FileRow> Files);

/// <summary>
/// Runs a response's operations (W51, AWK-107): finds, deletes, inserts, updates and custom statements, always with
/// parameters, never values in the SQL. Each step's row is kept under its name, so later steps use its columns.
/// </summary>
/// <param name="database">The database's dialect; null for a mapping that only writes files.</param>
/// <param name="tables">The tables as read, for each column's type.</param>
/// <param name="customSql">Whether custom SQL is switched on at this bridge.</param>
public sealed class RowWriter(Database? database, IReadOnlyList<TableSchema> tables, bool customSql = false)
{
    /// <summary>Runs the operations inside the transaction.</summary>
    /// <param name="connection">An open connection; null for files only.</param>
    /// <param name="transaction">The response's transaction.</param>
    /// <param name="operations">The operations from the planner.</param>
    /// <param name="cancellationToken">Cancels.</param>
    /// <returns>What it wrote.</returns>
    /// <exception cref="SkipException">A Find says to skip.</exception>
    public async Task<Written> WriteAsync(DbConnection? connection, DbTransaction? transaction, IReadOnlyList<RowStep> operations, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(operations);
        var rows = new Dictionary<string, Dictionary<string, object?>>(StringComparer.Ordinal);
        var values = new Dictionary<string, object?>(StringComparer.Ordinal);
        var keys = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        var files = new List<FileRow>();
        var count = 0;

        object? Resolve(object? value) => value switch
        {
            StepValue { Column: null } step => values.GetValueOrDefault(step.Step),
            StepValue step => rows.TryGetValue(step.Step, out var row) && row.FirstOrDefault(pair => string.Equals(pair.Key, step.Column, StringComparison.OrdinalIgnoreCase)) is { Key: not null } found ? found.Value : null,
            Composed composed => string.Concat(composed.Parts.Select(part => Text(Resolve(part)))),
            _ => value,
        };

        foreach (var operation in operations)
        {
            if (operation is FileRow file)
            {
                files.Add(file with { Values = [.. file.Values.Select(pair => new KeyValuePair<string, object?>(pair.Key, Resolve(pair.Value)))] });
                continue;
            }

            if (connection is null || database is null)
            {
                throw new InvalidOperationException("This mapping needs a database connection.");
            }

            await using var command = connection.CreateCommand();
            command.Transaction = transaction;

            switch (operation)
            {
                case DeleteRows delete:
                    command.CommandText = $"DELETE FROM {database.Quote(delete.Table)} WHERE {database.Quote(delete.Column)} = {Add(command, delete.Table, delete.Column, delete.Value)}";
                    await command.ExecuteNonQueryAsync(cancellationToken);
                    break;

                case DeleteRowsIn delete:
                    command.CommandText = $"DELETE FROM {database.Quote(delete.Table)} WHERE {database.Quote(delete.Column)} IN (SELECT {database.Quote(delete.ParentKey)} FROM {database.Quote(delete.ParentTable)} WHERE {database.Quote(delete.ParentColumn)} = {Add(command, delete.ParentTable, delete.ParentColumn, delete.Value)})";
                    await command.ExecuteNonQueryAsync(cancellationToken);
                    break;

                case DeleteKeys delete:
                    command.CommandText = $"DELETE FROM {database.Quote(delete.Table)} WHERE {database.Quote(delete.Column)} IN ({string.Join(", ", delete.Keys.Select(key => Add(command, delete.Table, delete.Column, key)))})";
                    await command.ExecuteNonQueryAsync(cancellationToken);
                    break;

                case FindRow find:
                    var where = find.Where.Select(pair => (pair.Key, Value: Resolve(pair.Value))).ToList();
                    var row = where.Any(pair => pair.Value is null) ? null : await SelectAsync(command, find, where, cancellationToken);

                    if (row is null)
                    {
                        var shown = string.Join(", ", where.Select(pair => $"{pair.Key} {Text(pair.Value)}"));

                        switch (find.Missing)
                        {
                            case Missing.Skip:
                                throw new SkipException($"no row in {find.Table} with {shown}");
                            case Missing.Stop:
                                throw new ValueException($"no row in {find.Table} with {shown}");
                            case Missing.Create:
                                await using (var insert = connection.CreateCommand())
                                {
                                    insert.Transaction = transaction;
                                    var created = find.Create.Select(pair => new KeyValuePair<string, object?>(pair.Key, Resolve(pair.Value))).ToList();
                                    var generated = find.Key is not null && Generated(find.Table, find.Key);
                                    row = await InsertAsync(insert, find.Table, created, generated ? find.Key : null, cancellationToken);
                                    count++;
                                }

                                break;
                        }
                    }

                    if (row is not null)
                    {
                        rows[find.Step] = row;
                    }

                    break;

                case InsertRow insertRow:
                    var resolved = insertRow.Values.Select(pair => new KeyValuePair<string, object?>(pair.Key, Resolve(pair.Value))).ToList();
                    var added = await InsertAsync(command, insertRow.Table, resolved, insertRow.ReturnsKey, cancellationToken);
                    count++;

                    if (insertRow.Step is { } stepName)
                    {
                        rows[stepName] = added;

                        if (insertRow.ReturnsKey is { } keyColumn && added.GetValueOrDefault(keyColumn) is { } key)
                        {
                            (keys.TryGetValue(stepName, out var list) ? list : keys[stepName] = []).Add(Text(key));
                        }
                    }

                    break;

                case UpdateRow update:
                    if (Resolve(update.KeyValue) is not { } keyValue)
                    {
                        break;
                    }

                    var sets = update.Values.Select(pair => $"{database.Quote(pair.Key)} = {Add(command, update.Table, pair.Key, Resolve(pair.Value))}").ToList();
                    command.CommandText = $"UPDATE {database.Quote(update.Table)} SET {string.Join(", ", sets)} WHERE {database.Quote(update.KeyColumn)} = {Add(command, update.Table, update.KeyColumn, keyValue)}";
                    count += await command.ExecuteNonQueryAsync(cancellationToken);
                    break;

                case RunSql sql:
                    if (!customSql)
                    {
                        throw new ValueException("Custom SQL is switched off at this bridge (AllowCustomSql).");
                    }

                    var parameters = sql.Parameters.ToDictionary(pair => pair.Key, pair => Resolve(pair.Value), StringComparer.Ordinal);
                    command.CommandText = RecipePlanner.PlaceholderPattern().Replace(sql.Sql, match => Plain(command, parameters.GetValueOrDefault(match.Value)));
                    values[sql.Step] = await command.ExecuteScalarAsync(cancellationToken) is { } scalar and not DBNull ? scalar : null;
                    count++;
                    break;

                default:
                    throw new InvalidOperationException($"Unknown operation {operation.GetType().Name}.");
            }
        }

        return new Written(count, keys.ToDictionary(pair => pair.Key, pair => (IReadOnlyList<string>)pair.Value, StringComparer.Ordinal), files);
    }

    private async Task<Dictionary<string, object?>?> SelectAsync(DbCommand command, FindRow find, List<(string Key, object? Value)> where, CancellationToken cancellationToken)
    {
        var columns = find.Select.ToList();
        command.CommandText = database!.SelectOne(
            database.Quote(find.Table),
            [.. columns.Select(database.Quote)],
            [.. where.Select(pair => new KeyValuePair<string, string>(database.Quote(pair.Key), Add(command, find.Table, pair.Key, pair.Value)))]);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        var row = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);

        for (var index = 0; index < columns.Count; index++)
        {
            row[columns[index]] = reader.IsDBNull(index) ? null : reader.GetValue(index);
        }

        // The columns it looked by are known too.
        foreach (var (key, value) in where)
        {
            row.TryAdd(key, value);
        }

        return row;
    }

    private async Task<Dictionary<string, object?>> InsertAsync(DbCommand command, string table, List<KeyValuePair<string, object?>> values, string? returnsKey, CancellationToken cancellationToken)
    {
        var parameters = values.Select(pair => Add(command, table, pair.Key, pair.Value)).ToList();
        command.CommandText = database!.Insert(database.Quote(table), [.. values.Select(pair => database.Quote(pair.Key))], parameters, returnsKey is null ? null : database.Quote(returnsKey));
        var row = values.GroupBy(pair => pair.Key, StringComparer.OrdinalIgnoreCase).ToDictionary(group => group.Key, group => group.First().Value, StringComparer.OrdinalIgnoreCase);

        if (returnsKey is null)
        {
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
        else
        {
            row[returnsKey] = await command.ExecuteScalarAsync(cancellationToken);
        }

        return row;
    }

    private bool Generated(string table, string column) =>
        tables.FirstOrDefault(candidate => string.Equals(candidate.Info.Name, table, StringComparison.OrdinalIgnoreCase))?.Info.Columns.FirstOrDefault(known => string.Equals(known.Name, column, StringComparison.OrdinalIgnoreCase))?.Generated ?? false;

    private string Add(DbCommand command, string table, string column, object? value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = $"@p{command.Parameters.Count}";
        parameter.Value = Converted(TypeOf(table, column), column, value) ?? DBNull.Value;
        command.Parameters.Add(parameter);

        return parameter.ParameterName;
    }

    // A placeholder of one's own statement: its value as given, the database takes care of the type.
    private static string Plain(DbCommand command, object? value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = $"@p{command.Parameters.Count}";
        parameter.Value = value switch
        {
            null => DBNull.Value,
            DateTimeOffset at => at.UtcDateTime,
            _ => value,
        };
        command.Parameters.Add(parameter);

        return parameter.ParameterName;
    }

    private string TypeOf(string table, string column) =>
        tables.FirstOrDefault(candidate => string.Equals(candidate.Info.Name, table, StringComparison.OrdinalIgnoreCase)) is { } schema && schema.Types.TryGetValue(column, out var type) ? type : "";

    /// <summary>A value as text, as files and keys keep it.</summary>
    /// <param name="value">The value.</param>
    /// <returns>The text.</returns>
    public static string Text(object? value) => value switch
    {
        null or DBNull => "",
        DateTimeOffset at => at.UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
        DateTime at => at.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
        IFormattable formattable => formattable.ToString(null, CultureInfo.InvariantCulture),
        _ => value.ToString() ?? "",
    };

    /// <summary>Turns a value into what its column takes: text as text, numbers parsed, times in UTC, ids as ids.</summary>
    /// <param name="type">The column's database type, lower case.</param>
    /// <param name="column">The column, for the message.</param>
    /// <param name="value">The value from the planner.</param>
    /// <returns>The value for the parameter.</returns>
    /// <exception cref="ValueException">The value does not fit.</exception>
    public static object? Converted(string type, string column, object? value)
    {
        ArgumentNullException.ThrowIfNull(type);

        if (value is null or DBNull || value is string { Length: 0 } && Database.Kind(type) != "text")
        {
            return null;
        }

        var text = value switch
        {
            DateTimeOffset at => at.UtcDateTime.ToString("O", CultureInfo.InvariantCulture),
            IFormattable formattable => formattable.ToString(null, CultureInfo.InvariantCulture),
            _ => value.ToString(),
        };

        switch (type)
        {
            case "uuid" or "uniqueidentifier":
                return value is Guid ? value : Guid.TryParse(text, out var id) ? id : throw new ValueException($"\"{Short(text)}\" is no id for {column}.");
            case "bit" or "boolean" or "bool":
                return value is bool ? value : text switch
                {
                    "1" or "true" or "True" or "yes" => true,
                    "0" or "false" or "False" or "no" => false,
                    _ => throw new ValueException($"\"{Short(text)}\" is no yes or no for {column}."),
                };
        }

        return Database.Kind(type) switch
        {
            "number" => value is int or long or decimal or double or short or byte or ulong or uint
                ? value
                : decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var number) ? number : throw new ValueException($"\"{Short(text)}\" is no number for {column}."),
            "date" => value switch
            {
                DateTimeOffset at => DateTime.SpecifyKind(at.UtcDateTime, type is "timestamp with time zone" ? DateTimeKind.Utc : DateTimeKind.Unspecified),
                DateTime at => at,
                _ => DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsed)
                    ? DateTime.SpecifyKind(parsed.UtcDateTime, type is "timestamp with time zone" ? DateTimeKind.Utc : DateTimeKind.Unspecified)
                    : throw new ValueException($"\"{Short(text)}\" is no date for {column}."),
            },
            _ => text,
        };
    }

    private static string? Short(string? text) => text is { Length: > 40 } ? text[..40] + "…" : text;
}
