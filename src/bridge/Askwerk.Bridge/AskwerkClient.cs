// SPDX-License-Identifier: Apache-2.0
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Bridge.Recipes;

namespace Askwerk.Bridge;

/// <summary>Everything the bridge asks Askwerk, over HTTPS; Askwerk never calls the bridge.</summary>
/// <param name="http">A client with Askwerk's address as its base.</param>
public sealed class AskwerkClient(HttpClient http)
{
    private static readonly JsonSerializerOptions Json = JsonSerializerOptions.Web;

    /// <summary>The header with the program's version.</summary>
    public const string VersionHeader = "Askwerk-Bridge-Version";

    /// <summary>The program's version, as Askwerk shows it.</summary>
    public static string Version { get; } = typeof(AskwerkClient).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";

    /// <summary>Uses this key from now on.</summary>
    /// <param name="key">The key from pairing.</param>
    public void UseKey(string key)
    {
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);
        http.DefaultRequestHeaders.Remove(VersionHeader);
        http.DefaultRequestHeaders.Add(VersionHeader, Version);
    }

    /// <summary>Starts pairing.</summary>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The code to show and the secret to ask with.</returns>
    public async Task<PairingStarted> StartPairingAsync(CancellationToken cancellationToken)
    {
        using var response = await http.PostAsJsonAsync(new Uri("api/v1/bridge/pair", UriKind.Relative), new { version = Version }, Json, cancellationToken);
        await EnsureAsync(response, cancellationToken);

        return (await response.Content.ReadFromJsonAsync<PairingStarted>(Json, cancellationToken))!;
    }

    /// <summary>Asks whether the code was typed in.</summary>
    /// <param name="secret">The secret from starting.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The key once paired; null while waiting.</returns>
    /// <exception cref="PairingExpiredException">The code ran out or is unknown; start again.</exception>
    public async Task<Paired?> FetchKeyAsync(string secret, CancellationToken cancellationToken)
    {
        using var response = await http.PostAsJsonAsync(new Uri("api/v1/bridge/pair/key", UriKind.Relative), new { secret }, Json, cancellationToken);

        if (response.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound)
        {
            throw new PairingExpiredException();
        }

        await EnsureAsync(response, cancellationToken);

        return response.StatusCode == HttpStatusCode.OK ? await response.Content.ReadFromJsonAsync<Paired>(Json, cancellationToken) : null;
    }

    /// <summary>The mappings to run.</summary>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The work.</returns>
    public async Task<Work> WorkAsync(CancellationToken cancellationToken)
    {
        using var response = await http.GetAsync(new Uri("api/v1/bridge/work", UriKind.Relative), cancellationToken);
        await EnsureAsync(response, cancellationToken);

        return (await response.Content.ReadFromJsonAsync<Work>(Json, cancellationToken))!;
    }

    /// <summary>Tells Askwerk what the bridge reaches.</summary>
    /// <param name="report">The connections and their tables.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>A task.</returns>
    public async Task ReportAsync(Report report, CancellationToken cancellationToken)
    {
        using var response = await http.PutAsJsonAsync(new Uri("api/v1/bridge/report", UriKind.Relative), report, Json, cancellationToken);
        await EnsureAsync(response, cancellationToken);
    }

    /// <summary>Tells Askwerk how a mapping ran.</summary>
    /// <param name="result">What it did.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>A task.</returns>
    public async Task ResultAsync(RunResult result, CancellationToken cancellationToken)
    {
        using var response = await http.PostAsJsonAsync(new Uri("api/v1/bridge/results", UriKind.Relative), result, Json, cancellationToken);
        await EnsureAsync(response, cancellationToken);
    }

    /// <summary>Sends people a Fetch people run read (W62, AWK-111); Askwerk invites them into the mapping's survey.</summary>
    /// <param name="mappingId">The people mapping.</param>
    /// <param name="test">Only count; invite nobody.</param>
    /// <param name="people">At most 1000.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>What Askwerk did.</returns>
    public async Task<PeopleOutcome> PeopleAsync(Guid mappingId, bool test, IReadOnlyList<PersonRow> people, CancellationToken cancellationToken)
    {
        using var response = await http.PostAsJsonAsync(new Uri("api/v1/bridge/people", UriKind.Relative), new { mappingId, test, people }, Json, cancellationToken);
        await EnsureAsync(response, cancellationToken);

        return (await response.Content.ReadFromJsonAsync<PeopleOutcome>(Json, cancellationToken))!;
    }

    /// <summary>The survey's codebook: what each variable's question is.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The variables by name.</returns>
    public async Task<Dictionary<string, BridgeVariable>> CodebookAsync(Guid surveyId, CancellationToken cancellationToken)
    {
        using var response = await http.GetAsync(new Uri($"api/v1/surveys/{surveyId}/codebook", UriKind.Relative), cancellationToken);
        await EnsureAsync(response, cancellationToken);
        var codebook = (await response.Content.ReadFromJsonAsync<Codebook>(Json, cancellationToken))!;

        return codebook.Variables.ToDictionary(variable => variable.Variable, variable => new BridgeVariable(variable.Variable, variable.Question, variable.QuestionText));
    }

    /// <summary>Which of these responses the mapping wrote before, with the keys it wrote them with.</summary>
    /// <param name="mappingId">The mapping.</param>
    /// <param name="responseIds">The responses.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The written ones, by id: their keys per step.</returns>
    public async Task<Dictionary<Guid, IReadOnlyDictionary<string, IReadOnlyList<string>>>> WrittenAsync(Guid mappingId, IReadOnlyList<Guid> responseIds, CancellationToken cancellationToken)
    {
        using var response = await http.PostAsJsonAsync(new Uri("api/v1/bridge/written", UriKind.Relative), new { mappingId, responseIds }, Json, cancellationToken);
        await EnsureAsync(response, cancellationToken);
        var written = (await response.Content.ReadFromJsonAsync<WrittenList>(Json, cancellationToken))!;

        return written.Items.ToDictionary(item => item.ResponseId, item => (IReadOnlyDictionary<string, IReadOnlyList<string>>)(item.Keys ?? []));
    }

    /// <summary>The skipped and failed responses to write again, asked for in Askwerk after a fix.</summary>
    /// <param name="mappingId">The mapping.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>Each response with its survey.</returns>
    public async Task<IReadOnlyList<(Guid SurveyId, BridgeResponse Response)>> ReplayAsync(Guid mappingId, CancellationToken cancellationToken)
    {
        using var response = await http.GetAsync(new Uri($"api/v1/bridge/replay/{mappingId}", UriKind.Relative), cancellationToken);
        await EnsureAsync(response, cancellationToken);
        var replay = (await response.Content.ReadFromJsonAsync<ReplayList>(Json, cancellationToken))!;

        return [.. replay.Items.Select(item => (item.SurveyId, Of(item.Response)))];
    }

    /// <summary>A page of responses changed after a position.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="since">The last change already written.</param>
    /// <param name="limit">At most this many.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The responses and the position after them.</returns>
    public async Task<(IReadOnlyList<BridgeResponse> Items, long NextSince)> ResponsesAsync(Guid surveyId, long since, int limit, CancellationToken cancellationToken)
    {
        using var response = await http.GetAsync(new Uri($"api/v1/surveys/{surveyId}/responses?since={since}&limit={limit}", UriKind.Relative), cancellationToken);
        await EnsureAsync(response, cancellationToken);
        var page = (await response.Content.ReadFromJsonAsync<ResponsePage>(Json, cancellationToken))!;

        return ([.. page.Items.Select(Of)], page.NextSince);
    }

    private static BridgeResponse Of(ResponseItem item) =>
        new(item.Id, item.Status, item.Version, item.Language, item.CompletedAt, item.ChangeSequence, item.Participant, item.Answers);

    private static async Task EnsureAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        if (!response.IsSuccessStatusCode)
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);

            throw new AskwerkException(response.StatusCode, body.Length > 300 ? body[..300] : body);
        }
    }

    private sealed record Codebook(IReadOnlyList<CodebookVariable> Variables);

    private sealed record CodebookVariable(string Variable, string? Question, string? QuestionText);

    private sealed record ResponsePage(IReadOnlyList<ResponseItem> Items, long NextSince);

    private sealed record WrittenList(IReadOnlyList<WrittenItem> Items);

    private sealed record WrittenItem(Guid ResponseId, Dictionary<string, IReadOnlyList<string>>? Keys);

    private sealed record ReplayList(IReadOnlyList<ReplayItem> Items);

    private sealed record ReplayItem(Guid SurveyId, ResponseItem Response);

    private sealed record ResponseItem(Guid Id, string Status, int Version, string? Language, BridgeParticipant? Participant, DateTimeOffset? CompletedAt, long ChangeSequence, IReadOnlyList<BridgeAnswer> Answers);
}

/// <summary>Askwerk answered with an error.</summary>
/// <param name="status">The HTTP status.</param>
/// <param name="body">The start of the answer.</param>
public sealed class AskwerkException(HttpStatusCode status, string body) : Exception($"Askwerk answered {(int)status}: {body}")
{
    /// <summary>The HTTP status.</summary>
    public HttpStatusCode Status { get; } = status;
}

/// <summary>The pairing code ran out; the bridge starts again with a new one.</summary>
public sealed class PairingExpiredException() : Exception("The pairing code ran out.");

/// <summary>A started pairing.</summary>
/// <param name="Code">The code to show.</param>
/// <param name="Secret">The secret to ask with.</param>
/// <param name="ExpiresAt">When the code runs out.</param>
public sealed record PairingStarted(string Code, string Secret, DateTimeOffset ExpiresAt);

/// <summary>The key, once paired.</summary>
/// <param name="Key">The key.</param>
/// <param name="BridgeId">The bridge.</param>
public sealed record Paired(string Key, Guid BridgeId);

/// <summary>A survey of a mapping.</summary>
/// <param name="Id">Id.</param>
/// <param name="Code">The short code.</param>
/// <param name="Title">The title.</param>
/// <param name="Published">Whether it has a published version.</param>
public sealed record WorkSurvey(Guid Id, string Code, string? Title, bool Published);

/// <summary>A mapping to run.</summary>
/// <param name="Id">Id.</param>
/// <param name="Revision">Changes on every edit.</param>
/// <param name="Version">The saved version, which the activity shows.</param>
/// <param name="Name">Name.</param>
/// <param name="Connection">The connection's name at this bridge; empty for files only.</param>
/// <param name="Settings">The steps.</param>
/// <param name="Surveys">Its surveys.</param>
/// <param name="Positions">The last change written, per survey.</param>
/// <param name="Paused">Paused in Askwerk.</param>
/// <param name="TestRequestedAt">A test is waiting.</param>
/// <param name="Replay">The skipped and failed responses are to be written again.</param>
/// <param name="Job">answers or people.</param>
/// <param name="RunRequestedAt">People: a run is due (Run now or the schedule).</param>
public sealed record WorkMapping(Guid Id, int Revision, int Version, string Name, string Connection, MappingSettings Settings, IReadOnlyList<WorkSurvey> Surveys, IReadOnlyDictionary<Guid, long> Positions, bool Paused, DateTimeOffset? TestRequestedAt, bool Replay, string Job = WorkJobs.Answers, DateTimeOffset? RunRequestedAt = null);

/// <summary>What a mapping does.</summary>
public static class WorkJobs
{
    /// <summary>Writes answers into the lead system.</summary>
    public const string Answers = "answers";

    /// <summary>Fetches people from the lead system (W62, AWK-111).</summary>
    public const string People = "people";
}

/// <summary>A row not invited, and why.</summary>
/// <param name="Row">The row's number in the run.</param>
/// <param name="Code">Why: external-id-required, email-invalid, unsubscribed, name-required, token-invalid or token-taken.</param>
public sealed record PeopleRefused(int Row, string Code);

/// <summary>What Askwerk did with people sent.</summary>
/// <param name="Invited">New people (a test: would be).</param>
/// <param name="Updated">Known people (a test: would be).</param>
/// <param name="Refused">Rows not invited.</param>
public sealed record PeopleOutcome(int Invited, int Updated, IReadOnlyList<PeopleRefused> Refused);

/// <summary>A row as a test shows it.</summary>
/// <param name="ExternalId">External ID.</param>
/// <param name="FirstName">First name.</param>
/// <param name="LastName">Last name.</param>
/// <param name="Email">Email.</param>
/// <param name="Fields">Fields.</param>
public sealed record PeopleSampleRow(string? ExternalId, string? FirstName, string? LastName, string? Email, IReadOnlyDictionary<string, string> Fields);

/// <summary>What a Fetch people run counted.</summary>
/// <param name="Matched">Rows read.</param>
/// <param name="Invited">New people.</param>
/// <param name="Updated">Known people.</param>
/// <param name="Refused">Rows not invited.</param>
/// <param name="Sample">A test: the first rows.</param>
public sealed record PeopleSummary(int Matched, int Invited, int Updated, IReadOnlyList<PeopleRefused> Refused, IReadOnlyList<PeopleSampleRow>? Sample);

/// <summary>The work.</summary>
/// <param name="BridgeId">This bridge.</param>
/// <param name="ReportedAt">When it last reported.</param>
/// <param name="Mappings">Its mappings.</param>
public sealed record Work(Guid BridgeId, DateTimeOffset? ReportedAt, IReadOnlyList<WorkMapping> Mappings);

/// <summary>One connection in a report.</summary>
/// <param name="Name">Name.</param>
/// <param name="Provider">Provider.</param>
/// <param name="Version">Database version.</param>
/// <param name="Reachable">Whether it was reached.</param>
/// <param name="Error">Why not.</param>
/// <param name="Tables">Tables and columns.</param>
public sealed record ReportConnection(string Name, string Provider, string? Version, bool Reachable, string? Error, IReadOnlyList<TableInfo> Tables);

/// <summary>A folder for files in a report.</summary>
/// <param name="Name">Name.</param>
/// <param name="Kind">folder or sftp.</param>
/// <param name="Reachable">Whether it was reached.</param>
/// <param name="Error">Why not.</param>
public sealed record ReportFolder(string Name, string Kind, bool Reachable, string? Error);

/// <summary>What the bridge reaches.</summary>
/// <param name="Connections">Its connections.</param>
/// <param name="CustomSql">Whether custom SQL is switched on here.</param>
/// <param name="Folders">Its folders for files.</param>
public sealed record Report(IReadOnlyList<ReportConnection> Connections, bool CustomSql, IReadOnlyList<ReportFolder>? Folders = null);

/// <summary>What happened to one response.</summary>
/// <param name="Id">The response.</param>
/// <param name="SurveyId">Its survey.</param>
/// <param name="Status">written, skipped or failed.</param>
/// <param name="Message">Why, for skipped and failed.</param>
/// <param name="Rows">Rows written.</param>
/// <param name="Keys">The new keys per step.</param>
public sealed record ResponseResult(Guid Id, Guid SurveyId, string Status, string? Message, int Rows, IReadOnlyDictionary<string, IReadOnlyList<string>>? Keys);

/// <summary>How a mapping ran.</summary>
/// <param name="MappingId">The mapping.</param>
/// <param name="Test">A test, rolled back.</param>
/// <param name="Status">ok, nothing, warning or failed.</param>
/// <param name="Message">What it did, in a sentence.</param>
/// <param name="Written">Responses written.</param>
/// <param name="Failed">Responses skipped or failed.</param>
/// <param name="Positions">The last change written, per survey.</param>
/// <param name="Version">The mapping's version it ran.</param>
/// <param name="Replay">A replay of the skipped and failed.</param>
/// <param name="Responses">What happened to each response (not for tests).</param>
/// <param name="People">Fetch people: what the run counted.</param>
public sealed record RunResult(Guid MappingId, bool Test, string Status, string? Message, int Written, int Failed, IReadOnlyDictionary<Guid, long>? Positions, int Version = 0, bool Replay = false, IReadOnlyList<ResponseResult>? Responses = null, PeopleSummary? People = null);
