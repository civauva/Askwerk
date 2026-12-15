// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using System.Globalization;
using Askwerk.Api.App.Deliveries;
using Askwerk.Api.App.Participants;
using Askwerk.Api.App.Results;
using Askwerk.Api.Identity;
using Askwerk.Bridge.Recipes;
using Askwerk.Api.Integrations;
using Askwerk.Application.Persistence;
using Askwerk.Application.Setup;
using Askwerk.Domain.Integrations;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Bridges;

/// <summary>
/// Public API for bridges (W50, AWK-106; W51, AWK-107). A bridge pairs with a one-time code a person types in Askwerk,
/// then calls with its key: it fetches its work, reports the tables and folders it reaches (names only, never data),
/// reads the answers through the responses and codebook endpoints like any other client, and reports what it did with
/// each response, so a changed response replaces exactly its rows and a skipped one can be written again.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = PublicApi.Group)]
[Route("api/v1/bridge")]
[Produces("application/json")]
public sealed class BridgeApiController(AskwerkDbContext context, ISecretProtector secrets, IUnitOfWork unitOfWork, TimeProvider time, IInstanceSettingsRepository settings, EmailSettingsProvider email) : ControllerBase
{
    /// <summary>The header with the bridge program's version.</summary>
    public const string VersionHeader = "Askwerk-Bridge-Version";

    /// <summary>Largest table report accepted.</summary>
    public const int MaxReportBytes = 2 * 1024 * 1024;

    /// <summary>Most responses asked about, or written again, at once.</summary>
    public const int MaxResponses = 500;

    /// <summary>Most people in one call of Fetch people.</summary>
    public const int MaxPeople = 1000;

    /// <summary>Starts pairing: a one-time code to show, and a secret to poll with.</summary>
    /// <param name="request">The program's version.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The code and the secret.</returns>
    /// <response code="201">The code to show and the secret to poll with.</response>
    [HttpPost("pair")]
    [AllowAnonymous]
    [ProducesResponseType<BridgePairingStarted>(StatusCodes.Status201Created)]
    public async Task<IActionResult> StartPairing(BridgePairingRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var now = time.GetUtcNow();

        // Old codes go; a code is unique while it lives.
        await context.BridgePairings.Where(row => row.CreatedAt < now - TimeSpan.FromDays(1)).ExecuteDeleteAsync(cancellationToken);
        BridgePairing pairing;
        string secret;

        do
        {
            (pairing, secret) = BridgePairing.Start(Guid.CreateVersion7(now), request.Version, now);
        }
        while (await context.BridgePairings.AnyAsync(row => row.Code == pairing.Code, cancellationToken));

        context.BridgePairings.Add(pairing);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, new BridgePairingStarted(pairing.Shown, secret, now + BridgePairing.Lifetime));
    }

    /// <summary>Asks whether the code was typed in; once it was, the bridge gets its key, in this answer only.</summary>
    /// <param name="request">The secret from starting.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Waiting, or the key.</returns>
    /// <response code="200">Paired: the key, shown once.</response>
    /// <response code="202">Waiting for the code to be typed in.</response>
    /// <response code="404">pairing-not-found.</response>
    /// <response code="410">pairing-expired, or the key was fetched already.</response>
    [HttpPost("pair/key")]
    [AllowAnonymous]
    [ProducesResponseType<BridgePaired>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status410Gone, "application/problem+json")]
    public async Task<IActionResult> FetchKey(BridgeKeyRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var hash = BridgePairing.Hash(request.Secret ?? "");
        var now = time.GetUtcNow();

        if (await context.BridgePairings.FirstOrDefaultAsync(row => row.SecretHash == hash, cancellationToken) is not { } pairing)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "pairing-not-found");
        }

        if (pairing.KeySecret is { } protectedKey)
        {
            pairing.Fetched(now);
            await unitOfWork.SaveChangesAsync(cancellationToken);

            return Ok(new BridgePaired(secrets.Unprotect(protectedKey), pairing.BridgeId!.Value));
        }

        return pairing.Open(now) ? Accepted() : PublicApi.Problem(HttpContext, StatusCodes.Status410Gone, "pairing-expired");
    }

    /// <summary>The bridge's work: its mappings with their surveys, recipes and where each stands.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The work; 403 not-a-bridge.</returns>
    [HttpGet("work")]
    [Authorize(Policy = PublicApi.Integration)]
    [ProducesResponseType<BridgeWork>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    public async Task<IActionResult> Work(CancellationToken cancellationToken)
    {
        if (await BridgeAsync(cancellationToken) is not { } bridge)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status403Forbidden, "not-a-bridge");
        }

        bridge.Seen(Request.Headers[VersionHeader], time.GetUtcNow());
        var mappings = await context.BridgeMappings.AsNoTracking().Where(row => row.BridgeId == bridge.Id).OrderBy(row => row.CreatedAt).ToListAsync(cancellationToken);
        var surveyIds = mappings.SelectMany(row => row.SurveyIds).Distinct().ToList();
        var surveys = await context.Surveys.AsNoTracking().Where(row => surveyIds.Contains(row.Id) && row.DeletedAt == null).ToDictionaryAsync(row => row.Id, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        var now = time.GetUtcNow();
        var timeZone = mappings.Any(row => row.Recipe == RecipeKinds.People) ? FileDeliveryPlans.TimeZone((await settings.FindAsync(cancellationToken))?.TimeZone) : TimeZoneInfo.Utc;

        return Ok(new BridgeWork(
            bridge.Id,
            bridge.ReportedAt,
            [.. mappings.Select(row => new BridgeWorkMapping(
                row.Id,
                row.Revision,
                row.Version,
                row.Name,
                row.Connection,
                JsonDocument.Parse(row.Settings).RootElement,
                [.. row.SurveyIds.Where(surveys.ContainsKey).Select(id => new BridgeWorkSurvey(id, surveys[id].Code, surveys[id].Title, surveys[id].PublishedVersion is not null))],
                JsonSerializer.Deserialize<Dictionary<Guid, long>>(row.Positions) ?? [],
                row.PausedAt is not null,
                row.TestRequestedAt,
                row.ReplayRequestedAt is not null,
                row.Recipe == RecipeKinds.People ? Jobs.People : Jobs.Answers,
                row.Recipe == RecipeKinds.People ? RunAsked(row, now, timeZone) : null))]));
    }

    /// <summary>Invites the people a Fetch people run read (W62, AWK-111) into the mapping's survey; a test only counts.</summary>
    /// <param name="request">The mapping, whether it is a test, and at most 1000 people.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The counts and the refused rows; 400 people-required or too-many-people; 403 not-a-bridge; 404 mapping-not-found; 409 not-published or email-not-set-up.</returns>
    [HttpPost("people")]
    [Authorize(Policy = PublicApi.Integration)]
    [ProducesResponseType<BridgePeopleResult>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict, "application/problem+json")]
    public async Task<IActionResult> People(BridgePeopleRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await BridgeAsync(cancellationToken) is not { } bridge)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status403Forbidden, "not-a-bridge");
        }

        if (await context.BridgeMappings.FirstOrDefaultAsync(row => row.Id == request.MappingId && row.BridgeId == bridge.Id && row.Recipe == RecipeKinds.People, cancellationToken) is not { } mapping
            || await context.Surveys.FirstOrDefaultAsync(row => mapping.SurveyIds.Contains(row.Id) && row.DeletedAt == null, cancellationToken) is not { } survey)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "mapping-not-found");
        }

        var rows = request.People ?? [];

        if (rows.Count == 0 || rows.Count > MaxPeople)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status400BadRequest, rows.Count == 0 ? "people-required" : "too-many-people");
        }

        if (survey.PublishedVersion is null)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "not-published");
        }

        var send = (JsonSerializer.Deserialize<MappingSettings>(mapping.Settings, JsonSerializerOptions.Web)?.People?.Send ?? false) && !request.Test;

        if (send && await email.FindAsync(cancellationToken) is null)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status409Conflict, "email-not-set-up");
        }

        // A row without an External ID could not be found again on the next run: it is refused here.
        var refused = rows.Where(row => string.IsNullOrWhiteSpace(row.ExternalId)).Select(row => new BridgePeopleRefused(row.Row, "external-id-required")).ToList();
        var people = rows.Where(row => !string.IsNullOrWhiteSpace(row.ExternalId)).ToList();
        var now = time.GetUtcNow();
        var outcome = await ParticipantInvites.InviteAsync(
            context,
            survey,
            people.Select(row => new PublicPerson(row.Email, null, row.Language, row.ExternalId, row.Fields, row.FirstName, row.LastName, Token: row.Token)),
            send,
            null,
            null,
            true,
            mapping.CreatedBy,
            byExternalId: true,
            now,
            cancellationToken);
        refused.AddRange(outcome.Refused.Select(person => new BridgePeopleRefused(people[person.Index].Row, person.Code)));

        if (request.Test)
        {
            // A test counts and keeps nothing.
            context.ChangeTracker.Clear();
        }
        else
        {
            bridge.Seen(Request.Headers[VersionHeader], now);
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return Ok(new BridgePeopleResult(outcome.Added.Count, outcome.Updated, [.. refused.OrderBy(row => row.Row)]));
    }

    // Run now, or the schedule: hourly once each hour, daily once a day from the time set, in the organisation's zone.
    private static DateTimeOffset? RunAsked(BridgeMapping mapping, DateTimeOffset now, TimeZoneInfo timeZone)
    {
        if (mapping.RunRequestedAt is { } asked)
        {
            return asked;
        }

        var people = JsonSerializer.Deserialize<MappingSettings>(mapping.Settings, JsonSerializerOptions.Web)?.People;
        var last = mapping.LastRealRunAt ?? DateTimeOffset.MinValue;

        switch (people?.Schedule)
        {
            case PeopleSchedules.Hourly:
                var hour = new DateTimeOffset(now.UtcDateTime.Date.AddHours(now.UtcDateTime.Hour), TimeSpan.Zero);
                return last < hour ? now : null;
            case PeopleSchedules.Daily when TimeOnly.TryParseExact(people.At ?? "", "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var at):
                var local = TimeZoneInfo.ConvertTime(now, timeZone);
                var today = local.Date + at.ToTimeSpan();
                var due = new DateTimeOffset(today, timeZone.GetUtcOffset(today));
                return now >= due && last < due ? now : null;
            default:
                return null;
        }
    }

    /// <summary>The tables the bridge reaches, per connection: names and types, never data.</summary>
    /// <param name="report">The connections with their tables.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 report-too-large; 403 not-a-bridge.</returns>
    [HttpPut("report")]
    [Authorize(Policy = PublicApi.Integration)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    public async Task<IActionResult> Report(BridgeReport report, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(report);

        if (await BridgeAsync(cancellationToken) is not { } bridge)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status403Forbidden, "not-a-bridge");
        }

        var json = JsonSerializer.Serialize(report, JsonSerializerOptions.Web);

        if (json.Length > MaxReportBytes)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status400BadRequest, "report-too-large");
        }

        bridge.Reported(json, time.GetUtcNow());
        bridge.Seen(Request.Headers[VersionHeader], time.GetUtcNow());
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>What the bridge did for a mapping: a run, or the test asked for; a run moves where it stands.</summary>
    /// <param name="result">The result.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 not-a-bridge; 404 mapping-not-found.</returns>
    [HttpPost("results")]
    [Authorize(Policy = PublicApi.Integration)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IActionResult> Results(BridgeResult result, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(result);

        if (await BridgeAsync(cancellationToken) is not { } bridge)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status403Forbidden, "not-a-bridge");
        }

        if (await context.BridgeMappings.FirstOrDefaultAsync(row => row.Id == result.MappingId && row.BridgeId == bridge.Id, cancellationToken) is not { } mapping)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "mapping-not-found");
        }

        var now = time.GetUtcNow();
        var status = result.Status is "ok" or "nothing" or "warning" ? result.Status : "failed";
        var message = (result.Message ?? "").Trim();

        // Positions only move forward, and only for a real run of the current mapping.
        string? positions = null;

        if (!result.Test && result.Positions is { Count: > 0 } moved)
        {
            var known = JsonSerializer.Deserialize<Dictionary<Guid, long>>(mapping.Positions) ?? [];

            foreach (var (survey, position) in moved.Where(entry => mapping.SurveyIds.Contains(entry.Key)))
            {
                known[survey] = Math.Max(known.GetValueOrDefault(survey), position);
            }

            positions = JsonSerializer.Serialize(known);
        }

        mapping.Ran(status, message, positions, result.Test, now, result.Replay);
        bridge.Seen(Request.Headers[VersionHeader], now);

        // What happened to each response; its keys, so a changed response replaces exactly its rows.
        if (!result.Test && result.Responses is { Count: > 0 } responses)
        {
            var ids = responses.Select(row => row.Id).Distinct().ToList();
            var known = await context.BridgeWrites.Where(row => row.MappingId == mapping.Id && ids.Contains(row.ResponseId)).ToDictionaryAsync(row => row.ResponseId, cancellationToken);

            foreach (var response in responses.Where(row => mapping.SurveyIds.Contains(row.SurveyId)).GroupBy(row => row.Id).Select(group => group.Last()))
            {
                if (!known.TryGetValue(response.Id, out var write))
                {
                    write = BridgeWrite.For(Guid.CreateVersion7(now), mapping, response.Id, response.SurveyId);
                    context.BridgeWrites.Add(write);
                    known[response.Id] = write;
                }

                write.Record(response.Status, response.Message, response.Rows, response.Keys is null ? null : JsonSerializer.Serialize(response.Keys), result.Version, now);
            }
        }

        // A quiet run that wrote nothing is not worth a line in the activity.
        if (result.Test || status != "nothing")
        {
            context.BridgeRuns.Add(BridgeRun.Record(Guid.CreateVersion7(now), mapping, status, result.Test, result.Written, result.Failed, message, now, result.Version, result.People is null ? null : JsonSerializer.Serialize(Trimmed(result.People), JsonSerializerOptions.Web)));
            var old = await context.BridgeRuns.Where(row => row.MappingId == mapping.Id).OrderByDescending(row => row.At).Skip(BridgeRun.Kept - 1).ToListAsync(cancellationToken);
            context.BridgeRuns.RemoveRange(old);
        }

        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Which of these responses the mapping wrote, with the keys of the rows it created.</summary>
    /// <param name="request">The mapping and the responses, at most 500.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The written ones; 403 not-a-bridge; 404 mapping-not-found.</returns>
    [HttpPost("written")]
    [Authorize(Policy = PublicApi.Integration)]
    [ProducesResponseType<BridgeWrittenList>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IActionResult> Written(BridgeWrittenRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await BridgeAsync(cancellationToken) is not { } bridge)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status403Forbidden, "not-a-bridge");
        }

        if (!await context.BridgeMappings.AnyAsync(row => row.Id == request.MappingId && row.BridgeId == bridge.Id, cancellationToken))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "mapping-not-found");
        }

        var ids = (request.ResponseIds ?? []).Distinct().Take(MaxResponses).ToList();
        var written = await context.BridgeWrites.AsNoTracking()
            .Where(row => row.MappingId == request.MappingId && ids.Contains(row.ResponseId) && row.Status == "written")
            .Select(row => new { row.ResponseId, row.Keys })
            .ToListAsync(cancellationToken);

        return Ok(new BridgeWrittenList([.. written.Select(row => new BridgeWrittenItem(row.ResponseId, JsonSerializer.Deserialize<Dictionary<string, IReadOnlyList<string>>>(row.Keys) ?? []))]));
    }

    /// <summary>The skipped and failed responses to write again, asked for in Askwerk: as the responses endpoint has them.</summary>
    /// <param name="mappingId">The mapping.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>At most 500 responses with their surveys; 403 not-a-bridge; 404 mapping-not-found.</returns>
    [HttpGet("replay/{mappingId:guid}")]
    [Authorize(Policy = PublicApi.Integration)]
    [ProducesResponseType<BridgeReplayList>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IActionResult> Replay(Guid mappingId, CancellationToken cancellationToken)
    {
        if (await BridgeAsync(cancellationToken) is not { } bridge)
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status403Forbidden, "not-a-bridge");
        }

        if (!await context.BridgeMappings.AnyAsync(row => row.Id == mappingId && row.BridgeId == bridge.Id, cancellationToken))
        {
            return PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "mapping-not-found");
        }

        var waiting = await context.BridgeWrites.AsNoTracking()
            .Where(row => row.MappingId == mappingId && row.Status != "written")
            .OrderBy(row => row.At)
            .Take(MaxResponses)
            .Select(row => new { row.ResponseId, row.SurveyId })
            .ToListAsync(cancellationToken);
        var ids = waiting.Select(row => row.ResponseId).ToList();
        var responses = await context.Responses.AsNoTracking().Where(row => ids.Contains(row.Id)).ToListAsync(cancellationToken);
        var items = responses.Count == 0 ? [] : await PublicResponsesController.ItemsAsync(context, responses, null, cancellationToken);
        var surveys = waiting.ToDictionary(row => row.ResponseId, row => row.SurveyId);

        return Ok(new BridgeReplayList([.. items.Select(item => new BridgeReplayItem(surveys[item.Id], item))]));
    }

    // At most 100 refusals and 5 sample rows are kept with a run.
    private static BridgePeopleSummary Trimmed(BridgePeopleSummary people) =>
        people with { Refused = people.Refused is null ? null : [.. people.Refused.Take(100)], Sample = people.Sample is null ? null : [.. people.Sample.Take(5)] };

    private async Task<Askwerk.Domain.Integrations.Bridge?> BridgeAsync(CancellationToken cancellationToken) =>
        User.ApiKeyId() is { } keyId ? await context.Bridges.FirstOrDefaultAsync(row => row.ApiKeyId == keyId, cancellationToken) : null;
}

/// <summary>Starting to pair.</summary>
/// <param name="Version">The bridge program's version.</param>
public sealed record BridgePairingRequest(string? Version);

/// <summary>The code to show and the secret to poll with.</summary>
/// <param name="Code">The one-time code, e.g. K7Q-4WX-9P.</param>
/// <param name="Secret">The secret to fetch the key with; keep it to the bridge.</param>
/// <param name="ExpiresAt">When the code stops working (UTC).</param>
public sealed record BridgePairingStarted(string Code, string Secret, DateTimeOffset ExpiresAt);

/// <summary>Fetching the key.</summary>
/// <param name="Secret">The secret from starting.</param>
public sealed record BridgeKeyRequest(string? Secret);

/// <summary>The bridge's key, shown once.</summary>
/// <param name="Key">The API key; the bridge sends it as a bearer token.</param>
/// <param name="BridgeId">The bridge.</param>
public sealed record BridgePaired(string Key, Guid BridgeId);

/// <summary>A survey a mapping writes.</summary>
/// <param name="Id">The survey.</param>
/// <param name="Code">Its short code.</param>
/// <param name="Title">Its title.</param>
/// <param name="Published">Whether it has answers to read.</param>
public sealed record BridgeWorkSurvey(Guid Id, string Code, string Title, bool Published);

/// <summary>A mapping as the bridge needs it.</summary>
/// <param name="Id">Id.</param>
/// <param name="Revision">Revision: every change, pausing too.</param>
/// <param name="Version">The saved version, which the activity shows.</param>
/// <param name="Name">Name.</param>
/// <param name="Connection">The bridge's connection; empty when it only writes files.</param>
/// <param name="Settings">The steps.</param>
/// <param name="Surveys">Its surveys.</param>
/// <param name="Positions">The last change sequence written, per survey.</param>
/// <param name="Paused">Whether it is paused.</param>
/// <param name="TestRequestedAt">A test asked for and not yet run.</param>
/// <param name="Replay">The skipped and failed responses are to be written again.</param>
/// <param name="Job">answers or people (W62, AWK-111).</param>
/// <param name="RunRequestedAt">People: run now, asked by Run now or due by the schedule; null when nothing is due.</param>
public sealed record BridgeWorkMapping(Guid Id, int Revision, int Version, string Name, string Connection, JsonElement Settings, IReadOnlyList<BridgeWorkSurvey> Surveys, IReadOnlyDictionary<Guid, long> Positions, bool Paused, DateTimeOffset? TestRequestedAt, bool Replay, string Job = Jobs.Answers, DateTimeOffset? RunRequestedAt = null);

/// <summary>What a bridge mapping does (W62, AWK-111).</summary>
public static class Jobs
{
    /// <summary>Writes answers into the lead system.</summary>
    public const string Answers = "answers";

    /// <summary>Fetches people from the lead system into a survey.</summary>
    public const string People = "people";
}

/// <summary>A person a Fetch people run read (W62, AWK-111).</summary>
/// <param name="Row">The row's number in the run, from 1.</param>
/// <param name="ExternalId">External ID; required.</param>
/// <param name="FirstName">First name; a new person needs it.</param>
/// <param name="LastName">Last name; a new person needs it.</param>
/// <param name="Email">Email; without one the person is invited by letter, a link only.</param>
/// <param name="Language">Language.</param>
/// <param name="Token">A token for their link; Askwerk makes one when empty.</param>
/// <param name="Fields">Fields that travel with the person.</param>
public sealed record BridgePerson(int Row, string? ExternalId, string? FirstName = null, string? LastName = null, string? Email = null, string? Language = null, string? Token = null, IReadOnlyDictionary<string, string>? Fields = null);

/// <summary>People a Fetch people run read, for the mapping's survey.</summary>
/// <param name="MappingId">The people mapping.</param>
/// <param name="Test">Only count; invite nobody.</param>
/// <param name="People">At most 1000.</param>
public sealed record BridgePeopleRequest(Guid MappingId, bool Test, IReadOnlyList<BridgePerson>? People);

/// <summary>A row that was not invited, and why: external-id-required, email-invalid, unsubscribed, name-required, token-invalid or token-taken.</summary>
/// <param name="Row">The row's number in the run.</param>
/// <param name="Code">Why.</param>
public sealed record BridgePeopleRefused(int Row, string Code);

/// <summary>What Askwerk did with the people sent (or would do, for a test).</summary>
/// <param name="Invited">New people.</param>
/// <param name="Updated">Known people, who keep their link.</param>
/// <param name="Refused">Rows not invited, with why.</param>
public sealed record BridgePeopleResult(int Invited, int Updated, IReadOnlyList<BridgePeopleRefused> Refused);

/// <summary>A row of a test, as it would be sent, to check the columns.</summary>
/// <param name="ExternalId">External ID.</param>
/// <param name="FirstName">First name.</param>
/// <param name="LastName">Last name.</param>
/// <param name="Email">Email.</param>
/// <param name="Fields">Fields.</param>
public sealed record BridgePeopleSample(string? ExternalId, string? FirstName, string? LastName, string? Email = null, IReadOnlyDictionary<string, string>? Fields = null);

/// <summary>What a Fetch people run counted (W62, AWK-111).</summary>
/// <param name="Matched">Rows that matched the conditions.</param>
/// <param name="Invited">New people (a test: would be).</param>
/// <param name="Updated">Known people (a test: would be).</param>
/// <param name="Refused">Rows not invited, with why; at most 100 kept.</param>
/// <param name="Sample">A test: the first 5 rows as sent.</param>
public sealed record BridgePeopleSummary(int Matched, int Invited, int Updated, IReadOnlyList<BridgePeopleRefused>? Refused = null, IReadOnlyList<BridgePeopleSample>? Sample = null);

/// <summary>The bridge's work.</summary>
/// <param name="BridgeId">The bridge.</param>
/// <param name="ReportedAt">When it last reported its tables.</param>
/// <param name="Mappings">Its mappings.</param>
public sealed record BridgeWork(Guid BridgeId, DateTimeOffset? ReportedAt, IReadOnlyList<BridgeWorkMapping> Mappings);

/// <summary>What a bridge reaches.</summary>
/// <param name="Connections">Its connections.</param>
/// <param name="CustomSql">Whether custom SQL is switched on at the bridge.</param>
/// <param name="Folders">Its folders for files.</param>
public sealed record BridgeReport(IReadOnlyList<BridgeReportConnection> Connections, bool CustomSql = false, IReadOnlyList<BridgeReportFolder>? Folders = null);

/// <summary>A connection of the bridge.</summary>
/// <param name="Name">The name it has at the bridge, e.g. crm.</param>
/// <param name="Provider">sqlserver, postgresql or mysql.</param>
/// <param name="Version">The database's version.</param>
/// <param name="Reachable">Whether the bridge reached it.</param>
/// <param name="Error">Why not.</param>
/// <param name="Tables">Its tables.</param>
public sealed record BridgeReportConnection(string Name, string Provider, string? Version, bool Reachable, string? Error, IReadOnlyList<Askwerk.Bridge.Recipes.TableInfo> Tables);

/// <summary>A folder the bridge writes files into.</summary>
/// <param name="Name">The name it has at the bridge, e.g. drop.</param>
/// <param name="Kind">folder or sftp.</param>
/// <param name="Reachable">Whether the bridge reached it.</param>
/// <param name="Error">Why not.</param>
public sealed record BridgeReportFolder(string Name, string Kind, bool Reachable, string? Error);

/// <summary>What happened to one response.</summary>
/// <param name="Id">The response.</param>
/// <param name="SurveyId">Its survey.</param>
/// <param name="Status">written, skipped or failed.</param>
/// <param name="Message">Why, when skipped or failed.</param>
/// <param name="Rows">Rows written.</param>
/// <param name="Keys">The keys of the rows created, per step.</param>
public sealed record BridgeResponseResult(Guid Id, Guid SurveyId, string Status, string? Message, int Rows, IReadOnlyDictionary<string, IReadOnlyList<string>>? Keys);

/// <summary>What a bridge did for a mapping.</summary>
/// <param name="MappingId">The mapping.</param>
/// <param name="Test">The test asked for (rolled back).</param>
/// <param name="Status">ok, nothing, warning or failed.</param>
/// <param name="Message">What it did, in words.</param>
/// <param name="Written">Responses written.</param>
/// <param name="Failed">Responses skipped or failed.</param>
/// <param name="Positions">Where it stands now, per survey (real runs).</param>
/// <param name="Version">The mapping's version it ran.</param>
/// <param name="Replay">It wrote the skipped and failed again, as asked.</param>
/// <param name="Responses">What happened to each response (real runs).</param>
/// <param name="People">Fetch people: what the run counted (W62, AWK-111).</param>
public sealed record BridgeResult(Guid MappingId, bool Test, string Status, string? Message, int Written, int Failed, IReadOnlyDictionary<Guid, long>? Positions = null, int Version = 0, bool Replay = false, IReadOnlyList<BridgeResponseResult>? Responses = null, BridgePeopleSummary? People = null);

/// <summary>Asking which responses were written.</summary>
/// <param name="MappingId">The mapping.</param>
/// <param name="ResponseIds">The responses, at most 500.</param>
public sealed record BridgeWrittenRequest(Guid MappingId, IReadOnlyList<Guid>? ResponseIds);

/// <summary>A response written before.</summary>
/// <param name="ResponseId">The response.</param>
/// <param name="Keys">The keys of the rows created, per step.</param>
public sealed record BridgeWrittenItem(Guid ResponseId, IReadOnlyDictionary<string, IReadOnlyList<string>> Keys);

/// <summary>The responses written before.</summary>
/// <param name="Items">Those of the ones asked about.</param>
public sealed record BridgeWrittenList(IReadOnlyList<BridgeWrittenItem> Items);

/// <summary>A response to write again.</summary>
/// <param name="SurveyId">Its survey.</param>
/// <param name="Response">The response, as the responses endpoint has it.</param>
public sealed record BridgeReplayItem(Guid SurveyId, PublicResponse Response);

/// <summary>The responses to write again.</summary>
/// <param name="Items">At most 500.</param>
public sealed record BridgeReplayList(IReadOnlyList<BridgeReplayItem> Items);
