// SPDX-License-Identifier: Apache-2.0
using System.Data.Common;
using Askwerk.Bridge.Recipes;
using Microsoft.Data.SqlClient;
using MySqlConnector;
using Npgsql;

namespace Askwerk.Bridge;

/// <summary>A table as read from the database: what Askwerk sees, and the database's own type names for writing.</summary>
/// <param name="Info">Name and columns as reported.</param>
/// <param name="Types">The database's type of each column, by name, ignoring case.</param>
public sealed record TableSchema(TableInfo Info, IReadOnlyDictionary<string, string> Types);

/// <summary>What differs between SQL Server, PostgreSQL and MySQL / MariaDB: quoting, keys, the catalogue.</summary>
public abstract class Database
{
    /// <summary>The names in the configuration.</summary>
    public static readonly IReadOnlyList<string> Providers = ["sqlserver", "postgresql", "mysql"];

    /// <summary>The provider's name.</summary>
    public abstract string Provider { get; }

    /// <summary>Makes the database for a configured connection.</summary>
    /// <param name="options">Provider and connection string.</param>
    /// <returns>The database.</returns>
    /// <exception cref="InvalidOperationException">An unknown provider.</exception>
    public static Database Of(ConnectionOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        return options.Provider.Trim().ToLowerInvariant() switch
        {
            "sqlserver" => new SqlServerDatabase(options.ConnectionString),
            "postgresql" or "postgres" => new PostgresDatabase(options.ConnectionString),
            "mysql" or "mariadb" => new MySqlDatabase(options.ConnectionString),
            var other => throw new InvalidOperationException($"Unknown provider \"{other}\"; use sqlserver, postgresql or mysql."),
        };
    }

    /// <summary>Opens a connection; times are UTC in it.</summary>
    /// <param name="cancellationToken">Cancels.</param>
    /// <returns>The open connection.</returns>
    public abstract Task<DbConnection> OpenAsync(CancellationToken cancellationToken);

    /// <summary>Quotes a name, part by part: dbo.answer becomes [dbo].[answer].</summary>
    /// <param name="name">A table or column.</param>
    /// <returns>The quoted name.</returns>
    public string Quote(string name)
    {
        ArgumentNullException.ThrowIfNull(name);

        return string.Join('.', name.Split('.').Select(QuotePart));
    }

    /// <summary>Quotes one part of a name.</summary>
    /// <param name="part">The part.</param>
    /// <returns>The quoted part.</returns>
    protected abstract string QuotePart(string part);

    /// <summary>The INSERT, and how its new key comes back.</summary>
    /// <param name="table">The quoted table.</param>
    /// <param name="columns">The quoted columns.</param>
    /// <param name="parameters">The parameter names.</param>
    /// <param name="returnsKey">The quoted key column to return, or null.</param>
    /// <returns>The SQL; with a key, it gives the key as its single value.</returns>
    public abstract string Insert(string table, IReadOnlyList<string> columns, IReadOnlyList<string> parameters, string? returnsKey);

    /// <summary>A SELECT of one row's columns, by columns equal to parameters.</summary>
    /// <param name="table">The quoted table.</param>
    /// <param name="columns">The quoted columns read; none reads a 1.</param>
    /// <param name="where">The quoted columns and their parameters.</param>
    /// <returns>The SQL.</returns>
    public virtual string SelectOne(string table, IReadOnlyList<string> columns, IReadOnlyList<KeyValuePair<string, string>> where)
    {
        ArgumentNullException.ThrowIfNull(columns);
        ArgumentNullException.ThrowIfNull(where);

        return $"SELECT {(columns.Count == 0 ? "1" : string.Join(", ", columns))} FROM {table} WHERE {string.Join(" AND ", where.Select(pair => $"{pair.Key} = {pair.Value}"))} LIMIT 1";
    }

    /// <summary>A SELECT of many rows (Fetch people, AWK-111): conditions joined with AND, an order and a limit.</summary>
    /// <param name="table">The quoted table or view.</param>
    /// <param name="columns">The quoted columns read.</param>
    /// <param name="where">The conditions, in SQL with parameters; none reads every row.</param>
    /// <param name="orderBy">The order, in SQL.</param>
    /// <param name="limit">The most rows read.</param>
    /// <returns>The SQL.</returns>
    public virtual string SelectMany(string table, IReadOnlyList<string> columns, IReadOnlyList<string> where, string orderBy, int limit)
    {
        ArgumentNullException.ThrowIfNull(columns);
        ArgumentNullException.ThrowIfNull(where);

        return string.Create(System.Globalization.CultureInfo.InvariantCulture, $"SELECT {string.Join(", ", columns)} FROM {table}{Where(where)} ORDER BY {orderBy} LIMIT {limit}");
    }

    /// <summary>The WHERE clause of conditions, or nothing.</summary>
    /// <param name="where">The conditions.</param>
    /// <returns>The clause, with a leading space.</returns>
    protected static string Where(IReadOnlyList<string> where) => where is { Count: > 0 } ? " WHERE " + string.Join(" AND ", where) : "";

    /// <summary>The database's version.</summary>
    /// <param name="connection">An open connection.</param>
    /// <param name="cancellationToken">Cancels.</param>
    /// <returns>The version.</returns>
    public virtual Task<string?> VersionAsync(DbConnection connection, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(connection);

        return Task.FromResult<string?>(connection.ServerVersion);
    }

    /// <summary>The query that lists the tables' columns: schema, table, column, type, nullable, has default, generated.</summary>
    protected abstract string CatalogueSql { get; }

    /// <summary>Reads the tables and their columns.</summary>
    /// <param name="connection">An open connection.</param>
    /// <param name="cancellationToken">Cancels.</param>
    /// <returns>The tables, by name.</returns>
    public async Task<IReadOnlyList<TableSchema>> TablesAsync(DbConnection connection, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(connection);
        await using var command = connection.CreateCommand();
        command.CommandText = CatalogueSql;
        var columns = new List<(string Table, ColumnInfo Column, string Type)>();

        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                var schema = reader.IsDBNull(0) ? null : reader.GetString(0);
                var table = schema is null ? reader.GetString(1) : $"{schema}.{reader.GetString(1)}";
                var type = reader.GetString(3).ToLowerInvariant();
                var nullable = Convert.ToBoolean(reader.GetValue(4), System.Globalization.CultureInfo.InvariantCulture);
                var hasDefault = Convert.ToBoolean(reader.GetValue(5), System.Globalization.CultureInfo.InvariantCulture);
                var generated = Convert.ToBoolean(reader.GetValue(6), System.Globalization.CultureInfo.InvariantCulture);
                columns.Add((table, new ColumnInfo(reader.GetString(2), Kind(type), !nullable && !hasDefault && !generated, generated), type));
            }
        }

        return [.. columns.GroupBy(column => column.Table, StringComparer.OrdinalIgnoreCase).Select(group => new TableSchema(
            new TableInfo(group.Key, [.. group.Select(column => column.Column)]),
            group.ToDictionary(column => column.Column.Name, column => column.Type, StringComparer.OrdinalIgnoreCase)))];
    }

    /// <summary>The kind Askwerk shows for a database type: text, number, date or other.</summary>
    /// <param name="type">The database's type, lower case.</param>
    /// <returns>The kind.</returns>
    public static string Kind(string type)
    {
        ArgumentNullException.ThrowIfNull(type);

        return type switch
        {
            "int" or "integer" or "bigint" or "smallint" or "tinyint" or "mediumint" or "decimal" or "numeric" or "float" or "real" or "double" or "double precision" or "money" or "smallmoney" => "number",
            "char" or "varchar" or "nchar" or "nvarchar" or "text" or "ntext" or "tinytext" or "mediumtext" or "longtext" or "character" or "character varying" or "uniqueidentifier" or "uuid" or "citext" or "enum" => "text",
            "date" or "datetime" or "datetime2" or "smalldatetime" or "datetimeoffset" or "timestamp" or "timestamp without time zone" or "timestamp with time zone" => "date",
            _ => "other",
        };
    }
}

/// <summary>Microsoft SQL Server.</summary>
/// <param name="connectionString">The connection string.</param>
public sealed class SqlServerDatabase(string connectionString) : Database
{
    /// <inheritdoc />
    public override string Provider => "sqlserver";

    /// <inheritdoc />
    public override async Task<DbConnection> OpenAsync(CancellationToken cancellationToken)
    {
        var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);

        return connection;
    }

    /// <inheritdoc />
    protected override string QuotePart(string part) => $"[{part.Replace("]", "]]", StringComparison.Ordinal)}]";

    /// <inheritdoc />
    public override string Insert(string table, IReadOnlyList<string> columns, IReadOnlyList<string> parameters, string? returnsKey) =>
        $"INSERT INTO {table} ({string.Join(", ", columns)}){(returnsKey is null ? "" : $" OUTPUT INSERTED.{returnsKey}")} VALUES ({string.Join(", ", parameters)})";

    /// <inheritdoc />
    public override string SelectMany(string table, IReadOnlyList<string> columns, IReadOnlyList<string> where, string orderBy, int limit)
    {
        ArgumentNullException.ThrowIfNull(columns);
        ArgumentNullException.ThrowIfNull(where);

        return string.Create(System.Globalization.CultureInfo.InvariantCulture, $"SELECT TOP {limit} {string.Join(", ", columns)} FROM {table}{Where(where)} ORDER BY {orderBy}");
    }

    /// <inheritdoc />
    public override string SelectOne(string table, IReadOnlyList<string> columns, IReadOnlyList<KeyValuePair<string, string>> where)
    {
        ArgumentNullException.ThrowIfNull(columns);
        ArgumentNullException.ThrowIfNull(where);

        return $"SELECT TOP 1 {(columns.Count == 0 ? "1" : string.Join(", ", columns))} FROM {table} WHERE {string.Join(" AND ", where.Select(pair => $"{pair.Key} = {pair.Value}"))}";
    }

    /// <inheritdoc />
    protected override string CatalogueSql => """
        SELECT c.TABLE_SCHEMA, c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE,
               CASE WHEN c.IS_NULLABLE = 'YES' THEN 1 ELSE 0 END,
               CASE WHEN c.COLUMN_DEFAULT IS NULL THEN 0 ELSE 1 END,
               CASE WHEN COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME)), c.COLUMN_NAME, 'IsIdentity') = 1
                      OR COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME)), c.COLUMN_NAME, 'IsComputed') = 1
                      OR c.DATA_TYPE IN ('timestamp', 'rowversion') THEN 1 ELSE 0 END
        FROM INFORMATION_SCHEMA.COLUMNS c
        JOIN INFORMATION_SCHEMA.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE IN ('BASE TABLE', 'VIEW')
        ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION
        """;
}

/// <summary>PostgreSQL.</summary>
/// <param name="connectionString">The connection string.</param>
public sealed class PostgresDatabase(string connectionString) : Database
{
    /// <inheritdoc />
    public override string Provider => "postgresql";

    /// <inheritdoc />
    public override async Task<DbConnection> OpenAsync(CancellationToken cancellationToken)
    {
        var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = "SET TIME ZONE 'UTC'";
        await command.ExecuteNonQueryAsync(cancellationToken);

        return connection;
    }

    /// <inheritdoc />
    protected override string QuotePart(string part) => $"\"{part.Replace("\"", "\"\"", StringComparison.Ordinal)}\"";

    /// <inheritdoc />
    public override string Insert(string table, IReadOnlyList<string> columns, IReadOnlyList<string> parameters, string? returnsKey) =>
        $"INSERT INTO {table} ({string.Join(", ", columns)}) VALUES ({string.Join(", ", parameters)}){(returnsKey is null ? "" : $" RETURNING {returnsKey}")}";

    /// <inheritdoc />
    protected override string CatalogueSql => """
        SELECT c.table_schema, c.table_name, c.column_name, c.data_type,
               CASE WHEN c.is_nullable = 'YES' THEN 1 ELSE 0 END,
               CASE WHEN c.column_default IS NULL THEN 0 ELSE 1 END,
               CASE WHEN c.is_identity = 'YES' OR c.is_generated = 'ALWAYS' OR c.column_default LIKE 'nextval(%' THEN 1 ELSE 0 END
        FROM information_schema.columns c
        JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type IN ('BASE TABLE', 'VIEW')
        WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY c.table_schema, c.table_name, c.ordinal_position
        """;
}

/// <summary>MySQL and MariaDB: the tables of the connection's database, named without a schema.</summary>
/// <param name="connectionString">The connection string.</param>
public sealed class MySqlDatabase(string connectionString) : Database
{
    /// <inheritdoc />
    public override string Provider => "mysql";

    /// <inheritdoc />
    public override async Task<DbConnection> OpenAsync(CancellationToken cancellationToken)
    {
        var connection = new MySqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = "SET time_zone = '+00:00'";
        await command.ExecuteNonQueryAsync(cancellationToken);

        return connection;
    }

    /// <inheritdoc />
    protected override string QuotePart(string part) => $"`{part.Replace("`", "``", StringComparison.Ordinal)}`";

    /// <inheritdoc />
    public override string Insert(string table, IReadOnlyList<string> columns, IReadOnlyList<string> parameters, string? returnsKey) =>
        $"INSERT INTO {table} ({string.Join(", ", columns)}) VALUES ({string.Join(", ", parameters)}){(returnsKey is null ? "" : "; SELECT LAST_INSERT_ID()")}";

    /// <inheritdoc />
    protected override string CatalogueSql => """
        SELECT NULL, c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE,
               CASE WHEN c.IS_NULLABLE = 'YES' THEN 1 ELSE 0 END,
               CASE WHEN c.COLUMN_DEFAULT IS NULL THEN 0 ELSE 1 END,
               CASE WHEN c.EXTRA LIKE '%auto_increment%' OR c.EXTRA LIKE '%GENERATED%' THEN 1 ELSE 0 END
        FROM information_schema.COLUMNS c
        JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE IN ('BASE TABLE', 'VIEW')
        WHERE c.TABLE_SCHEMA = DATABASE()
        ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION
        """;
}
