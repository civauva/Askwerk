// SPDX-License-Identifier: Apache-2.0
using System.Data.Common;
using System.Globalization;
using Askwerk.Bridge.Recipes;
using Microsoft.Extensions.Logging;

namespace Askwerk.Bridge;

/// <summary>
/// One round of the bridge (W50, W51): report what it reaches when asked to, then run each mapping. A mapping reads the
/// answers changed since its position and writes each completed response in its own transaction. A response a Find
/// skips, or one that fails, is listed with its reason and written again when someone asks after a fix; a database
/// that cannot be reached stops the round where it is, so nothing is skipped. A test writes the newest 50 completed
/// responses and rolls everything back.
/// </summary>
/// <param name="askwerk">The client, with the key in use.</param>
/// <param name="options">The settings.</param>
/// <param name="logger">The log.</param>
public sealed partial class BridgeEngine(AskwerkClient askwerk, BridgeOptions options, ILogger<BridgeEngine> logger)
{
    /// <summary>Responses read per call.</summary>
    public const int PageSize = 200;

    /// <summary>Responses written per mapping and round; the rest follow next round.</summary>
    public const int MaxPerRound = 2_000;

    /// <summary>Responses a test writes and rolls back: the newest completed ones.</summary>
    public const int TestResponses = 50;

    /// <summary>How often the tables are reported again.</summary>
    public static readonly TimeSpan ReportEvery = TimeSpan.FromMinutes(10);

    private readonly Dictionary<string, IReadOnlyList<TableSchema>> schemas = new(StringComparer.OrdinalIgnoreCase);
    private DateTimeOffset reported = DateTimeOffset.MinValue;

    private enum Mode
    {
        Run,
        Test,
        Replay,
    }

    /// <summary>Reads every connection's tables and folder and tells Askwerk.</summary>
    /// <param name="cancellationToken">Cancels.</param>
    /// <returns>A task.</returns>
    public async Task ReportAsync(CancellationToken cancellationToken)
    {
        var connections = new List<ReportConnection>();

        foreach (var (name, connection) in options.Connections)
        {
            try
            {
                var database = Database.Of(connection);
                await using var open = await database.OpenAsync(cancellationToken);
                var tables = await database.TablesAsync(open, cancellationToken);
                schemas[name] = tables;
                connections.Add(new ReportConnection(name, database.Provider, await database.VersionAsync(open, cancellationToken), true, null, [.. tables.Select(table => table.Info)]));
            }
            catch (Exception failure) when (failure is not OperationCanceledException)
            {
                LogUnreachable(name, failure.Message);
                connections.Add(new ReportConnection(name, connection.Provider, null, false, Short(failure.Message), []));
            }
        }

        var folders = options.Folders.Select(pair => FileWriter.Reach(pair.Value) is { } error
            ? new ReportFolder(pair.Key, Kind(pair.Value), false, Short(error))
            : new ReportFolder(pair.Key, Kind(pair.Value), true, null)).ToList();
        await askwerk.ReportAsync(new Report(connections, options.AllowCustomSql, folders), cancellationToken);
        reported = DateTimeOffset.UtcNow;
    }

    /// <summary>One round: report if due, then every mapping: a test asked for, a replay asked for, then its run.</summary>
    /// <param name="cancellationToken">Cancels.</param>
    /// <returns>A task.</returns>
    public async Task RunOnceAsync(CancellationToken cancellationToken)
    {
        var work = await askwerk.WorkAsync(cancellationToken);

        if (work.ReportedAt is null || DateTimeOffset.UtcNow - reported > ReportEvery || schemas.Count < options.Connections.Count)
        {
            await ReportAsync(cancellationToken);
        }

        foreach (var mapping in work.Mappings.OrderBy(row => row.TestRequestedAt is null))
        {
            // Fetch people runs only when asked: a test, Run now or the schedule.
            if (mapping.Job == WorkJobs.People)
            {
                if (mapping.TestRequestedAt is not null)
                {
                    await askwerk.ResultAsync(await PeopleAsync(mapping, test: true, cancellationToken), cancellationToken);
                }

                if (mapping.RunRequestedAt is not null && !mapping.Paused)
                {
                    await askwerk.ResultAsync(await PeopleAsync(mapping, test: false, cancellationToken), cancellationToken);
                }

                continue;
            }

            if (mapping.TestRequestedAt is not null)
            {
                await askwerk.ResultAsync(await RunAsync(mapping, Mode.Test, cancellationToken), cancellationToken);
            }

            if (mapping.Replay)
            {
                await askwerk.ResultAsync(await RunAsync(mapping, Mode.Replay, cancellationToken), cancellationToken);
            }

            if (!mapping.Paused)
            {
                await askwerk.ResultAsync(await RunAsync(mapping, Mode.Run, cancellationToken), cancellationToken);
            }
        }
    }

    private async Task<RunResult> RunAsync(WorkMapping mapping, Mode mode, CancellationToken cancellationToken)
    {
        var test = mode == Mode.Test;
        var needsDatabase = mapping.Settings.Steps.Any(step => StepKinds.OfDatabase.Contains(step.Kind));
        IReadOnlyList<TableSchema> tables = [];
        Database? database = null;

        if (needsDatabase)
        {
            if (!options.Connections.TryGetValue(mapping.Connection, out var connection) || !schemas.TryGetValue(mapping.Connection, out var schema))
            {
                return Failed(mapping, mode, $"The bridge has no reachable connection \"{mapping.Connection}\".");
            }

            tables = schema;
            database = Database.Of(connection);
        }

        var reach = new BridgeReach(needsDatabase ? [.. tables.Select(table => table.Info)] : null, [.. options.Folders.Keys], options.AllowCustomSql);

        if (RecipePlanner.Check(mapping.Settings, reach) is { Count: > 0 } problems)
        {
            // The tables changed since the mapping was saved; read them again so Askwerk shows the change.
            reported = DateTimeOffset.MinValue;

            return Failed(mapping, mode, "The tables no longer fit the mapping: " + string.Join(", ", problems.Select(problem => $"{problem.Field} {problem.Code}")) + ".");
        }

        var writer = new RowWriter(database, tables, options.AllowCustomSql);
        var positions = mapping.Positions.ToDictionary();
        var results = new List<ResponseResult>();
        var files = new List<FileRow>();
        var round = DateTimeOffset.UtcNow;
        int written = 0, skipped = 0, failed = 0;
        string? firstProblem = null;

        DbConnection? open = null;

        try
        {
            open = database is null ? null : await database.OpenAsync(cancellationToken);
            var codebooks = new Dictionary<Guid, Dictionary<string, BridgeVariable>>();

            async Task<Dictionary<string, BridgeVariable>> CodebookAsync(Guid surveyId) =>
                codebooks.TryGetValue(surveyId, out var known) ? known : codebooks[surveyId] = await askwerk.CodebookAsync(surveyId, cancellationToken);

            // A batch of responses: which were written before, then each in its own transaction.
            async Task WriteAllAsync(IReadOnlyList<(WorkSurvey Survey, BridgeResponse Response)> batch)
            {
                var complete = batch.Where(item => item.Response.Status == "complete").ToList();

                if (complete.Count == 0)
                {
                    return;
                }

                var before = test ? [] : await askwerk.WrittenAsync(mapping.Id, [.. complete.Select(item => item.Response.Id)], cancellationToken);

                foreach (var (survey, response) in complete)
                {
                    if (mapping.Settings.OnChange == OnChange.Once && before.ContainsKey(response.Id))
                    {
                        continue;
                    }

                    var codebook = await CodebookAsync(survey.Id);
                    var result = await WriteAsync(open, writer, mapping, response, survey, codebook, before.GetValueOrDefault(response.Id), test, round, files, cancellationToken);
                    results.Add(result);

                    switch (result.Status)
                    {
                        case "written":
                            written++;
                            break;
                        case "skipped":
                            skipped++;
                            firstProblem ??= $"Response {response.Id}: {result.Message}";
                            break;
                        default:
                            failed++;
                            firstProblem ??= $"Response {response.Id}: {result.Message}";
                            break;
                    }
                }
            }

            switch (mode)
            {
                case Mode.Test:
                    // The newest completed responses of all the mapping's surveys, each written and rolled back.
                    var newest = new List<(WorkSurvey Survey, BridgeResponse Response)>();

                    foreach (var survey in mapping.Surveys.Where(survey => survey.Published))
                    {
                        long since = 0;

                        while (true)
                        {
                            var (items, next) = await askwerk.ResponsesAsync(survey.Id, since, 500, cancellationToken);
                            newest.AddRange(items.Where(response => response.Status == "complete").Select(response => (survey, response)));
                            newest = [.. newest.OrderByDescending(item => item.Response.CompletedAt).Take(TestResponses)];

                            if (items.Count < 500)
                            {
                                break;
                            }

                            since = next;
                        }
                    }

                    await WriteAllAsync(newest);
                    break;

                case Mode.Replay:
                    var surveys = mapping.Surveys.ToDictionary(survey => survey.Id);
                    var replay = await askwerk.ReplayAsync(mapping.Id, cancellationToken);
                    await WriteAllAsync([.. replay.Where(item => surveys.ContainsKey(item.SurveyId)).Select(item => (surveys[item.SurveyId], item.Response))]);
                    break;

                default:
                    foreach (var survey in mapping.Surveys.Where(survey => survey.Published))
                    {
                        var since = positions.GetValueOrDefault(survey.Id);
                        var done = 0;

                        while (done < MaxPerRound)
                        {
                            var (items, _) = await askwerk.ResponsesAsync(survey.Id, since, PageSize, cancellationToken);
                            var page = items.Take(MaxPerRound - done).ToList();
                            await WriteAllAsync([.. page.Select(response => (survey, response))]);
                            done += page.Count;

                            if (page.Count > 0)
                            {
                                since = page[^1].ChangeSequence;
                                positions[survey.Id] = since;
                            }

                            if (items.Count < PageSize)
                            {
                                break;
                            }
                        }
                    }

                    break;
            }

            if (!test)
            {
                await FlushAsync(files, cancellationToken);
            }
        }
        catch (Exception failure) when (failure is not OperationCanceledException)
        {
            // The database or a folder could not be reached: the round stops, the position stays, nothing is skipped.
            LogFailed(mapping.Name, null, failure.Message);

            return new RunResult(mapping.Id, test, "failed", Short(failure.Message), 0, failed + 1, null, mapping.Version, mode == Mode.Replay);
        }
        finally
        {
            if (open is not null)
            {
                await open.DisposeAsync();
            }
        }

        var trouble = skipped + failed;
        var status = trouble > 0 ? (written > 0 ? "warning" : "failed") : written > 0 ? "ok" : "nothing";
        var parts = new List<string>();

        if (written > 0 || trouble == 0)
        {
            parts.Add(written == 0 ? (test ? "Test: no completed responses to write" : mode == Mode.Replay ? "Nothing to write again" : "No new answers") : $"{(test ? "Test: " : "")}{Responses(written)} written{(test ? " and rolled back" : "")}");
        }

        if (skipped > 0)
        {
            parts.Add(string.Create(CultureInfo.InvariantCulture, $"{skipped} skipped"));
        }

        if (failed > 0)
        {
            parts.Add(string.Create(CultureInfo.InvariantCulture, $"{failed} failed"));
        }

        var fileNames = files.Select(file => file.FileName).Distinct(StringComparer.Ordinal).ToList();
        var message = string.Join(", ", parts) + "."
            + (fileNames.Count > 0 ? $" {(test ? "Would write" : "Files:")} {string.Join(", ", fileNames.Take(3))}{(fileNames.Count > 3 ? ", …" : "")}." : "")
            + (firstProblem is null ? "" : $" {firstProblem}");

        return new RunResult(mapping.Id, test, status, message, written, trouble, test ? null : positions, mapping.Version, mode == Mode.Replay, test ? null : results);
    }

    private async Task<ResponseResult> WriteAsync(DbConnection? open, RowWriter writer, WorkMapping mapping, BridgeResponse response, WorkSurvey survey, Dictionary<string, BridgeVariable> codebook, IReadOnlyDictionary<string, IReadOnlyList<string>>? before, bool test, DateTimeOffset round, List<FileRow> files, CancellationToken cancellationToken)
    {
        await using var transaction = open is null ? null : await open.BeginTransactionAsync(cancellationToken);

        try
        {
            var operations = RecipePlanner.Plan(mapping.Settings, response, new BridgeSurvey(survey.Code, survey.Title), codebook, before, round);
            var done = await writer.WriteAsync(open, transaction, operations, cancellationToken);

            if (transaction is not null)
            {
                await (test ? transaction.RollbackAsync(cancellationToken) : transaction.CommitAsync(cancellationToken));
            }

            files.AddRange(done.Files);

            return new ResponseResult(response.Id, survey.Id, "written", null, done.Rows + done.Files.Count, done.Keys);
        }
        catch (Exception failure) when (failure is not OperationCanceledException)
        {
            if (transaction is not null)
            {
                await transaction.RollbackAsync(CancellationToken.None);
            }

            // Lost the database: stop the round here; the position stays before this response.
            if (open is not null && open.State != System.Data.ConnectionState.Open)
            {
                throw;
            }

            LogFailed(mapping.Name, response.Id, failure.Message);

            return new ResponseResult(response.Id, survey.Id, failure is SkipException ? "skipped" : "failed", Short(failure.Message), 0, null);
        }
    }

    // The file rows of the round, file by file, once their responses are committed.
    private async Task FlushAsync(List<FileRow> files, CancellationToken cancellationToken)
    {
        foreach (var group in files.GroupBy(file => (file.Folder, file.FileName, file.Format)))
        {
            if (!options.Folders.TryGetValue(group.Key.Folder, out var folder))
            {
                throw new InvalidOperationException($"The bridge has no folder \"{group.Key.Folder}\".");
            }

            var columns = group.First().Values.Select(pair => pair.Key).ToList();
            await FileWriter.AppendAsync(folder, group.Key.FileName, group.Key.Format, columns, [.. group.Select(file => (IReadOnlyList<string?>)[.. file.Values.Select(pair => (string?)RowWriter.Text(pair.Value))])], cancellationToken);
        }
    }

    private static string Kind(FolderOptions folder) => string.IsNullOrWhiteSpace(folder.Host) ? "folder" : "sftp";

    private static string Responses(int count) => count == 1 ? "1 response" : string.Create(CultureInfo.InvariantCulture, $"{count} responses");

    private static RunResult Failed(WorkMapping mapping, Mode mode, string message) => new(mapping.Id, mode == Mode.Test, "failed", message, 0, 0, null, mapping.Version, mode == Mode.Replay);

    private static string Short(string message) => message.Length > 900 ? message[..900] + "…" : message;

    [LoggerMessage(Level = LogLevel.Warning, Message = "Connection {Name} cannot be reached: {Error}")]
    private partial void LogUnreachable(string name, string error);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Mapping {Mapping} failed for response {ResponseId}: {Error}")]
    private partial void LogFailed(string mapping, Guid? responseId, string error);
}
