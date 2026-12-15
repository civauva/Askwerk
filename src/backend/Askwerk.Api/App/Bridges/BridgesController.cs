// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.Json;
using Askwerk.Api.App.Results;
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Setup;
using Askwerk.Application.Telemetry;
using Askwerk.Bridge.Recipes;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Domain.Integrations;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using BridgeEntity = Askwerk.Domain.Integrations.Bridge;

namespace Askwerk.Api.App.Bridges;

/// <summary>
/// Connections → Bridges (W50, AWK-106; W51, AWK-107): pair a bridge with the code it shows, see what it reaches, and set
/// up what it writes: steps whose tables and columns come from the bridge's report, with a live preview on a real
/// response. Each save is a version, with a diff and a way back; each response's fate shows in the activity, and the
/// skipped and failed are written again with one click. Owners and admins only; every change is audited.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/bridges")]
public sealed class BridgesController(AskwerkDbContext context, ISecretProtector secrets, IAuditWriter audit, IUnitOfWork unitOfWork, TimeProvider time, ITraceContext trace) : ControllerBase
{
    /// <summary>The scopes a bridge's key has: it reads surveys and answers, nothing else.</summary>
    public static readonly string[] Scopes = [ApiScopes.SurveysRead, ApiScopes.ResponsesRead];

    /// <summary>Responses the activity shows.</summary>
    public const int ActivityShown = 100;

    /// <summary>Largest mapping or recipe accepted, as JSON.</summary>
    public const int MaxSettingsBytes = 200 * 1024;

    /// <summary>The organisation's bridges and their mappings.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Bridges and mappings; 403.</returns>
    [HttpGet]
    [ProducesResponseType<BridgeList>(StatusCodes.Status200OK)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var bridges = await context.Bridges.AsNoTracking().OrderBy(row => row.CreatedAt).ToListAsync(cancellationToken);
        var mappings = await context.BridgeMappings.AsNoTracking().OrderBy(row => row.CreatedAt).ToListAsync(cancellationToken);

        return Ok(new BridgeList([.. bridges.Select(View)], await MappingViewsAsync(mappings, cancellationToken)));
    }

    /// <summary>Pairs the bridge that shows this code, with a key that reads surveys and answers.</summary>
    /// <param name="request">The code and a name.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the bridge; 400 code-invalid or name; 403; 409 bridges-too-many.</returns>
    [HttpPost]
    [ProducesResponseType<BridgeView>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Pair(BridgePairRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.Bridges.CountAsync(cancellationToken) >= BridgeEntity.MaxPerOrganisation)
        {
            return Conflict(new BridgeProblem("bridges-too-many"));
        }

        var now = time.GetUtcNow();
        var code = BridgePairing.Normalize(request.Code);

        if (code.Length != 8 || await context.BridgePairings.FirstOrDefaultAsync(row => row.Code == code, cancellationToken) is not { } pairing || !pairing.Open(now))
        {
            return Invalid("code", "code-invalid");
        }

        var tenantId = User.TenantId()!.Value;
        var userId = User.UserId()!.Value;
        var bridgeId = Guid.CreateVersion7(now);
        var (key, secret) = ApiKey.Issue(Guid.CreateVersion7(now), tenantId, $"Bridge: {(request.Name ?? "").Trim()}"[..Math.Min(100, 8 + (request.Name ?? "").Trim().Length)], Scopes, null, userId, now);
        BridgeEntity bridge;

        try
        {
            bridge = BridgeEntity.Pair(bridgeId, tenantId, request.Name ?? "", key.Id, pairing.Version, userId, now);
        }
        catch (DomainValidationException invalid)
        {
            return Invalid(invalid.Field, invalid.Code);
        }

        context.ApiKeys.Add(key);
        context.Bridges.Add(bridge);
        pairing.Paired(tenantId, bridgeId, secrets.Protect(secret));
        await AuditAsync(tenantId, "bridge.paired", "Bridge", bridgeId, bridge.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, View(bridge));
    }

    /// <summary>Renames a bridge.</summary>
    /// <param name="id">The bridge.</param>
    /// <param name="request">The name.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The bridge; 400; 403; 404.</returns>
    [HttpPut("{id:guid}")]
    [ProducesResponseType<BridgeView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Rename(Guid id, BridgeRenameRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.Bridges.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } bridge)
        {
            return NotFound(new BridgeProblem("bridge-not-found"));
        }

        try
        {
            bridge.Rename(request.Name ?? "");
        }
        catch (DomainValidationException invalid)
        {
            return Invalid(invalid.Field, invalid.Code);
        }

        await AuditAsync(bridge.TenantId, "bridge.renamed", "Bridge", id, bridge.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok(View(bridge));
    }

    /// <summary>Removes a bridge: its key stops at once, its mappings go.</summary>
    /// <param name="id">The bridge.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404.</returns>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Remove(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.Bridges.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } bridge)
        {
            return NotFound(new BridgeProblem("bridge-not-found"));
        }

        var key = await context.ApiKeys.FirstAsync(row => row.Id == bridge.ApiKeyId, cancellationToken);
        key.Revoke(time.GetUtcNow());
        context.Bridges.Remove(bridge);
        await AuditAsync(bridge.TenantId, "bridge.removed", "Bridge", id, bridge.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>One mapping with its runs, what happened to each response lately, the counts, and its versions.</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The mapping; 403; 404.</returns>
    [HttpGet("mappings/{id:guid}")]
    [ProducesResponseType<BridgeMappingDetail>(StatusCodes.Status200OK)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Mapping(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeMappings.AsNoTracking().FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } mapping)
        {
            return NotFound(new BridgeProblem("mapping-not-found"));
        }

        var runs = await context.BridgeRuns.AsNoTracking().Where(row => row.MappingId == id).OrderByDescending(row => row.At).Take(BridgeRun.Kept).ToListAsync(cancellationToken);
        var versions = await context.BridgeMappingVersions.AsNoTracking().Where(row => row.MappingId == id).OrderByDescending(row => row.Number).ToListAsync(cancellationToken);
        var savers = versions.Select(row => row.SavedBy).Distinct().ToList();
        var names = await context.Users.AsNoTracking().Where(row => savers.Contains(row.Id)).ToDictionaryAsync(row => row.Id, row => row.DisplayName, cancellationToken);

        return Ok(new BridgeMappingDetail(
            (await MappingViewsAsync([mapping], cancellationToken))[0],
            [.. runs.Select(run => new BridgeRunView(run.At, run.Status, run.Test, run.Written, run.Failed, run.Message, run.Version, run.People is null ? null : JsonSerializer.Deserialize<BridgePeopleSummary>(run.People, JsonSerializerOptions.Web)))],
            await WritesAsync(mapping, cancellationToken),
            await StatsAsync(mapping, cancellationToken),
            [.. versions.Select(row => new BridgeVersionView(row.Number, row.Name, row.Connection, Settings(row.Settings), row.SurveyIds, row.Note, names.GetValueOrDefault(row.SavedBy), row.SavedAt))]));
    }

    /// <summary>Sets up what a bridge writes; checked against what the bridge reported. Saved as version 1.</summary>
    /// <param name="request">The bridge, steps, connection and surveys, and a note such as "from the recipe CRM style".</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the mapping; 400 at the field; 403; 404 bridge-not-found; 409 mappings-too-many.</returns>
    [HttpPost("mappings")]
    [ProducesResponseType<BridgeMappingView>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateMapping(BridgeMappingRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.Bridges.FirstOrDefaultAsync(row => row.Id == request.BridgeId, cancellationToken) is not { } bridge)
        {
            return NotFound(new BridgeProblem("bridge-not-found"));
        }

        if (await context.BridgeMappings.CountAsync(row => row.BridgeId == bridge.Id, cancellationToken) >= BridgeMapping.MaxPerBridge)
        {
            return Conflict(new BridgeProblem("mappings-too-many"));
        }

        if (await CheckedAsync(bridge, request, cancellationToken) is { } invalid)
        {
            return invalid;
        }

        var now = time.GetUtcNow();
        var mapping = BridgeMapping.Create(Guid.CreateVersion7(now), bridge, request.Name!, request.Settings!.Recipe, request.Connection ?? "", Serialize(request.Settings), request.SurveyIds!, User.UserId()!.Value, now);
        context.BridgeMappings.Add(mapping);
        context.BridgeMappingVersions.Add(BridgeMappingVersion.Of(Guid.CreateVersion7(now), mapping, request.Note, User.UserId()!.Value, now));
        await AuditAsync(bridge.TenantId, "bridge.mapping-created", "BridgeMapping", mapping.Id, mapping.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, (await MappingViewsAsync([mapping], cancellationToken))[0]);
    }

    /// <summary>Saves a new version of a mapping; where it stands is kept, so nothing is written twice.</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="request">The bridge (unchanged), steps, connection and surveys.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The mapping; 400; 403; 404.</returns>
    [HttpPut("mappings/{id:guid}")]
    [ProducesResponseType<BridgeMappingView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ChangeMapping(Guid id, BridgeMappingRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeMappings.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } mapping)
        {
            return NotFound(new BridgeProblem("mapping-not-found"));
        }

        var bridge = await context.Bridges.FirstAsync(row => row.Id == mapping.BridgeId, cancellationToken);

        if (await CheckedAsync(bridge, request, cancellationToken) is { } invalid)
        {
            return invalid;
        }

        await SaveVersionAsync(mapping, request.Name!, request.Settings!, request.Connection ?? "", request.SurveyIds!, request.Note, cancellationToken);
        await AuditAsync(bridge.TenantId, "bridge.mapping-changed", "BridgeMapping", id, $"{mapping.Name} v{mapping.Version}", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok((await MappingViewsAsync([mapping], cancellationToken))[0]);
    }

    /// <summary>Goes back to an earlier version: saved again as the newest, so the way back can be undone too.</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="number">The version to go back to.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The mapping; 400 when the version no longer fits the tables; 403; 404.</returns>
    [HttpPost("mappings/{id:guid}/versions/{number:int}/restore")]
    [ProducesResponseType<BridgeMappingView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RestoreVersion(Guid id, int number, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeMappings.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } mapping)
        {
            return NotFound(new BridgeProblem("mapping-not-found"));
        }

        if (await context.BridgeMappingVersions.AsNoTracking().FirstOrDefaultAsync(row => row.MappingId == id && row.Number == number, cancellationToken) is not { } version)
        {
            return NotFound(new BridgeProblem("version-not-found"));
        }

        var bridge = await context.Bridges.FirstAsync(row => row.Id == mapping.BridgeId, cancellationToken);
        var request = new BridgeMappingRequest(bridge.Id, version.Name, version.Connection, Settings(version.Settings), version.SurveyIds, null);

        if (await CheckedAsync(bridge, request, cancellationToken) is { } invalid)
        {
            return invalid;
        }

        await SaveVersionAsync(mapping, version.Name, request.Settings!, version.Connection, version.SurveyIds, $"back to v{number}", cancellationToken);
        await AuditAsync(bridge.TenantId, "bridge.mapping-restored", "BridgeMapping", id, $"{mapping.Name} v{number}", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok((await MappingViewsAsync([mapping], cancellationToken))[0]);
    }

    /// <summary>Pauses a mapping, or lets it run again.</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="request">Paused or not.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The mapping; 403; 404.</returns>
    [HttpPut("mappings/{id:guid}/paused")]
    [ProducesResponseType<BridgeMappingView>(StatusCodes.Status200OK)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> PauseMapping(Guid id, BridgeMappingPauseRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeMappings.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } mapping)
        {
            return NotFound(new BridgeProblem("mapping-not-found"));
        }

        mapping.Pause(request.Paused, time.GetUtcNow());
        await AuditAsync(mapping.TenantId, request.Paused ? "bridge.mapping-paused" : "bridge.mapping-resumed", "BridgeMapping", id, mapping.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok((await MappingViewsAsync([mapping], cancellationToken))[0]);
    }

    /// <summary>Asks the bridge for a test: it writes the newest 50 responses and rolls everything back.</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>202; the result shows as the mapping's last run once the bridge called; 403; 404.</returns>
    [HttpPost("mappings/{id:guid}/test")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> TestMapping(Guid id, CancellationToken cancellationToken) =>
        AskAsync(id, "bridge.mapping-tested", (mapping, now) => mapping.RequestTest(now), cancellationToken);

    /// <summary>Asks the bridge to fetch people now (W62, AWK-111).</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>202; the result shows in the activity once the bridge called; 403; 404.</returns>
    [HttpPost("mappings/{id:guid}/run")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> RunMapping(Guid id, CancellationToken cancellationToken) =>
        AskAsync(id, "bridge.mapping-run", (mapping, now) => mapping.RequestRun(now), cancellationToken);

    /// <summary>Asks the bridge to write the skipped and failed responses again, after a fix.</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>202; the result shows in the activity once the bridge called; 403; 404.</returns>
    [HttpPost("mappings/{id:guid}/replay")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> ReplayMapping(Guid id, CancellationToken cancellationToken) =>
        AskAsync(id, "bridge.mapping-replayed", (mapping, now) => mapping.RequestReplay(now), cancellationToken);

    /// <summary>Removes a mapping; the bridge stops writing it.</summary>
    /// <param name="id">The mapping.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404.</returns>
    [HttpDelete("mappings/{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RemoveMapping(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeMappings.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } mapping)
        {
            return NotFound(new BridgeProblem("mapping-not-found"));
        }

        context.BridgeMappings.Remove(mapping);
        await AuditAsync(mapping.TenantId, "bridge.mapping-removed", "BridgeMapping", id, mapping.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>
    /// The live preview: what the steps would do for a real response of the survey (the newest completed, or the one
    /// before with skip): the rows per table, the look-ups, the files; what is still wrong with each step, and the
    /// questions a step does not map yet. Nothing is written anywhere; values from the lead system show as arrows.
    /// </summary>
    /// <param name="request">The draft mapping, the survey and how many responses to go back.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The preview; 403; 404 bridge-not-found or survey-not-found.</returns>
    [HttpPost("mappings/preview")]
    [ProducesResponseType<BridgePreview>(StatusCodes.Status200OK)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Preview(BridgePreviewRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.Bridges.AsNoTracking().FirstOrDefaultAsync(row => row.Id == request.BridgeId, cancellationToken) is not { } bridge)
        {
            return NotFound(new BridgeProblem("bridge-not-found"));
        }

        if (await context.Surveys.AsNoTracking().FirstOrDefaultAsync(row => row.Id == request.SurveyId && row.DeletedAt == null, cancellationToken) is not { } survey)
        {
            return NotFound(new BridgeProblem("survey-not-found"));
        }

        var settings = request.Settings ?? new MappingSettings(RecipeKinds.Own, []);
        var problems = RecipePlanner.Check(settings, ReachOf(bridge, request.Connection));
        var codebook = await CodebookAsync(survey, cancellationToken);
        var unmapped = RecipePlanner.Unmapped(settings, codebook);
        var completed = await context.Responses.AsNoTracking()
            .Where(row => row.SurveyId == survey.Id && row.Status == ResponseStatus.Complete)
            .OrderByDescending(row => row.CompletedAt).ThenByDescending(row => row.Id)
            .Skip(Math.Max(0, request.Skip))
            .Take(1)
            .ToListAsync(cancellationToken);
        var total = await context.Responses.CountAsync(row => row.SurveyId == survey.Id && row.Status == ResponseStatus.Complete, cancellationToken);

        // Steps that cannot be planned (no table, unknown kind) are left out of the preview; their problems show.
        var plannable = settings with
        {
            Steps = [.. settings.Steps.Where(step => StepKinds.All.Contains(step.Kind) && !problems.Any(problem => problem.Field == step.Name && problem.Code is "table-required" or "of-invalid" or "folder-required" or "step-kind-invalid" or "sql-required"))],
        };

        var fields = await FieldsOfAsync(survey.Id, cancellationToken);

        if (completed.Count == 0)
        {
            return Ok(new BridgePreview(null, total, [], [.. problems], unmapped, QuestionsOf(codebook), fields));
        }

        var item = (await PublicResponsesController.ItemsAsync(context, completed, null, cancellationToken))[0];
        var response = new BridgeResponse(item.Id, item.Status, item.Version, item.Language, item.CompletedAt, item.ChangeSequence, new BridgeParticipant(item.Participant.Email, item.Participant.ExternalId, item.Participant.Fields), [.. item.Answers.Select(answer => new BridgeAnswer(answer.Variable, answer.Value, answer.Label))]);
        List<BridgePreviewTable> tables;

        try
        {
            var operations = RecipePlanner.Plan(plannable with { OnChange = OnChange.Once }, response, new BridgeSurvey(survey.Code, survey.Title), codebook, null, time.GetUtcNow());
            tables = PreviewTables(operations);
        }
        catch (Exception failure) when (failure is NullReferenceException or InvalidOperationException or KeyNotFoundException)
        {
            // A half-made step; its problems say what is missing.
            tables = [];
        }

        return Ok(new BridgePreview(new BridgePreviewResponse(item.Id, item.Participant.ExternalId, item.Participant.Email, item.CompletedAt), total, tables, [.. problems], unmapped, QuestionsOf(codebook), fields));
    }

    // The names of the fields the survey's people came with (AWK-110), for the editor's "Field · name" values. The
    // newest 1,000 people are enough to know a list's columns; jsonb_object_keys keeps the work in the database.
    private async Task<IReadOnlyList<string>> FieldsOfAsync(Guid surveyId, CancellationToken cancellationToken) =>
        await context.Database
            .SqlQuery<string>($"SELECT DISTINCT key AS \"Value\" FROM (SELECT fields FROM participant WHERE survey_id = {surveyId} ORDER BY created_at DESC LIMIT 1000) AS people, jsonb_object_keys(people.fields) AS key ORDER BY key")
            .ToListAsync(cancellationToken);

    /// <summary>The organisation's own recipes, saved from mappings or imported from a file.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The recipes, newest first; 403.</returns>
    [HttpGet("recipes")]
    [ProducesResponseType<IReadOnlyList<BridgeRecipeView>>(StatusCodes.Status200OK)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Recipes(CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var recipes = await context.BridgeRecipes.AsNoTracking().OrderByDescending(row => row.CreatedAt).ToListAsync(cancellationToken);

        return Ok(recipes.Select(RecipeView).ToList());
    }

    /// <summary>Keeps a recipe: the steps of a mapping, or of a file someone imported.</summary>
    /// <param name="request">Its name and steps.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the recipe; 400 name-required, settings-required or settings-too-large; 403; 409 recipes-too-many.</returns>
    [HttpPost("recipes")]
    [ProducesResponseType<BridgeRecipeView>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateRecipe(BridgeRecipeRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeRecipes.CountAsync(cancellationToken) >= BridgeRecipe.MaxPerOrganisation)
        {
            return Conflict(new BridgeProblem("recipes-too-many"));
        }

        if (request.Settings is not { Steps.Count: > 0 } settings || settings.Steps.Any(step => !StepKinds.All.Contains(step.Kind)))
        {
            return Invalid("settings", "settings-required");
        }

        var json = Serialize(settings with { Recipe = RecipeKinds.Own });

        if (json.Length > MaxSettingsBytes)
        {
            return Invalid("settings", "settings-too-large");
        }

        BridgeRecipe recipe;

        try
        {
            recipe = BridgeRecipe.Create(Guid.CreateVersion7(time.GetUtcNow()), User.TenantId()!.Value, request.Name ?? "", json, User.UserId()!.Value, time.GetUtcNow());
        }
        catch (DomainValidationException invalid)
        {
            return Invalid(invalid.Field, invalid.Code);
        }

        context.BridgeRecipes.Add(recipe);
        await AuditAsync(recipe.TenantId, "bridge.recipe-saved", "BridgeRecipe", recipe.Id, recipe.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, RecipeView(recipe));
    }

    /// <summary>Removes a recipe; mappings started from it stay.</summary>
    /// <param name="id">The recipe.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404.</returns>
    [HttpDelete("recipes/{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<BridgeProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RemoveRecipe(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeRecipes.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } recipe)
        {
            return NotFound(new BridgeProblem("recipe-not-found"));
        }

        context.BridgeRecipes.Remove(recipe);
        await AuditAsync(recipe.TenantId, "bridge.recipe-removed", "BridgeRecipe", id, recipe.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    private async Task<IActionResult> AskAsync(Guid id, string action, Action<BridgeMapping, DateTimeOffset> ask, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.BridgeMappings.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } mapping)
        {
            return NotFound(new BridgeProblem("mapping-not-found"));
        }

        ask(mapping, time.GetUtcNow());
        await AuditAsync(mapping.TenantId, action, "BridgeMapping", id, mapping.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Accepted();
    }

    private async Task SaveVersionAsync(BridgeMapping mapping, string name, MappingSettings settings, string connection, IReadOnlyCollection<Guid> surveyIds, string? note, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        mapping.Change(name, settings.Recipe, connection, Serialize(settings), surveyIds);
        context.BridgeMappingVersions.Add(BridgeMappingVersion.Of(Guid.CreateVersion7(now), mapping, note, User.UserId()!.Value, now));
        var old = await context.BridgeMappingVersions.Where(row => row.MappingId == mapping.Id).OrderByDescending(row => row.Number).Skip(BridgeMappingVersion.Kept - 1).ToListAsync(cancellationToken);
        context.BridgeMappingVersions.RemoveRange(old);
    }

    private async Task<IActionResult?> CheckedAsync(BridgeEntity bridge, BridgeMappingRequest request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name))
        {
            return Invalid("name", "name-required");
        }

        if (request.Settings is null)
        {
            return Invalid("settings", "settings-required");
        }

        if (Serialize(request.Settings).Length > MaxSettingsBytes)
        {
            return Invalid("settings", "settings-too-large");
        }

        var people = request.Settings.Recipe == RecipeKinds.People;
        var needsDatabase = people || (request.Settings.Steps ?? []).Any(step => StepKinds.OfDatabase.Contains(step.Kind));

        if (needsDatabase && (string.IsNullOrWhiteSpace(request.Connection) || TablesOf(bridge, request.Connection) is null))
        {
            return Invalid("connection", "connection-unknown");
        }

        var surveyIds = request.SurveyIds ?? [];

        // People come into one survey.
        if (people && surveyIds.Distinct().Count() != 1)
        {
            return Invalid("surveyIds", "one-survey");
        }

        if (surveyIds.Count == 0 || await context.Surveys.CountAsync(row => surveyIds.Contains(row.Id) && row.DeletedAt == null, cancellationToken) != surveyIds.Distinct().Count())
        {
            return Invalid("surveyIds", "surveys-required");
        }

        var problems = RecipePlanner.Check(request.Settings, ReachOf(bridge, needsDatabase ? request.Connection : null));

        return problems.Count == 0
            ? null
            : BadRequest(new ValidationProblemDetails(problems.GroupBy(problem => problem.Field).ToDictionary(group => group.Key, group => group.Select(problem => problem.Code).ToArray())));
    }

    // What the bridge reported: a connection's tables (unknown without one), its folders and whether custom SQL may run.
    private static BridgeReach ReachOf(BridgeEntity bridge, string? connection)
    {
        var report = JsonSerializer.Deserialize<BridgeReport>(bridge.Report, JsonSerializerOptions.Web);

        return new BridgeReach(
            string.IsNullOrWhiteSpace(connection) ? null : TablesOf(bridge, connection) ?? [],
            [.. (report?.Folders ?? []).Select(folder => folder.Name)],
            report?.CustomSql ?? false);
    }

    // The tables of one of the bridge's connections, as it reported them; null for a connection it does not have.
    private static List<TableInfo>? TablesOf(BridgeEntity bridge, string? connection)
    {
        var report = JsonSerializer.Deserialize<BridgeReport>(bridge.Report, JsonSerializerOptions.Web);

        return report?.Connections.FirstOrDefault(candidate => string.Equals(candidate.Name, connection, StringComparison.OrdinalIgnoreCase))?.Tables.ToList();
    }

    private static List<BridgePreviewTable> PreviewTables(IReadOnlyList<RowStep> operations)
    {
        var tables = new List<BridgePreviewTable>();

        void Add(string step, string kind, string table, IReadOnlyList<KeyValuePair<string, object?>> values)
        {
            if (tables.FirstOrDefault(known => known.Step == step && known.Table == table) is { } known)
            {
                ((List<IReadOnlyList<string?>>)known.Rows).Add([.. values.Select(value => Shown(value.Value))]);
                return;
            }

            tables.Add(new BridgePreviewTable(step, kind, table, [.. values.Select(value => value.Key)], new List<IReadOnlyList<string?>> { (IReadOnlyList<string?>)[.. values.Select(value => Shown(value.Value))] }));
        }

        foreach (var operation in operations)
        {
            switch (operation)
            {
                case FindRow find:
                    Add(find.Step, "find", find.Table, find.Where);
                    break;
                case InsertRow insert:
                    Add(insert.Step ?? insert.Table, "insert", insert.Table, [.. (insert.ReturnsKey is null ? [] : new[] { new KeyValuePair<string, object?>(insert.ReturnsKey, "new") }), .. insert.Values]);
                    break;
                case UpdateRow update:
                    Add(update.Table, "update", update.Table, [.. update.Values, new(update.KeyColumn, update.KeyValue)]);
                    break;
                case FileRow file:
                    Add(file.Step, "file", file.FileName, file.Values);
                    break;
                case RunSql sql:
                    Add(sql.Step, "sql", sql.Step, sql.Parameters);
                    break;
            }
        }

        return tables;
    }

    private async Task<Dictionary<string, BridgeVariable>> CodebookAsync(Survey survey, CancellationToken cancellationToken)
    {
        if (survey.PublishedVersion is not { } number
            || await context.SurveyVersions.AsNoTracking().FirstOrDefaultAsync(version => version.SurveyId == survey.Id && version.Number == number, cancellationToken) is not { } version)
        {
            return [];
        }

        var definition = version.ReadDefinition();
        var questions = definition.Pages.SelectMany(page => page.Questions).ToDictionary(question => question.Id);

        return Domain.Surveys.Codebook.Of(definition, definition.DefaultLanguage).Variables.ToDictionary(
            variable => variable.Name,
            variable => new BridgeVariable(variable.Name, questions[variable.QuestionKey].Variable, AnswerText.In(questions[variable.QuestionKey].Text, definition.DefaultLanguage, definition.DefaultLanguage)));
    }

    // The latest responses' fates, with who answered: the invited person's name, External ID or address.
    private async Task<List<BridgeWriteView>> WritesAsync(BridgeMapping mapping, CancellationToken cancellationToken)
    {
        var writes = await context.BridgeWrites.AsNoTracking().Where(row => row.MappingId == mapping.Id).OrderByDescending(row => row.At).Take(ActivityShown).ToListAsync(cancellationToken);
        var ids = writes.Select(row => row.ResponseId).ToList();
        var responses = await context.Responses.AsNoTracking().Where(row => ids.Contains(row.Id))
            .Select(row => new { row.Id, row.ParticipantId, row.RespondentExternalId, row.RespondentEmail, row.CompletedAt })
            .ToDictionaryAsync(row => row.Id, cancellationToken);
        var participantIds = responses.Values.Where(row => row.ParticipantId is not null).Select(row => row.ParticipantId!.Value).ToList();
        var people = await context.Participants.AsNoTracking().Where(row => participantIds.Contains(row.Id))
            .Select(row => new { row.Id, row.Name, row.ExternalId, row.Email })
            .ToDictionaryAsync(row => row.Id, cancellationToken);
        var surveyIds = writes.Select(row => row.SurveyId).Distinct().ToList();
        var titles = await context.Surveys.AsNoTracking().Where(row => surveyIds.Contains(row.Id)).ToDictionaryAsync(row => row.Id, row => row.Title, cancellationToken);

        return [.. writes.Select(row =>
        {
            var response = responses.GetValueOrDefault(row.ResponseId);
            var person = response?.ParticipantId is { } participant ? people.GetValueOrDefault(participant) : null;

            return new BridgeWriteView(
                row.ResponseId,
                row.SurveyId,
                titles.GetValueOrDefault(row.SurveyId, ""),
                person?.Name,
                person?.ExternalId ?? response?.RespondentExternalId,
                person?.Email is { Length: > 0 } email ? email : response?.RespondentEmail,
                response?.CompletedAt,
                row.Status,
                row.Message,
                row.Rows,
                row.Version,
                row.At);
        })];
    }

    private async Task<BridgeMappingStats> StatsAsync(BridgeMapping mapping, CancellationToken cancellationToken)
    {
        var today = new DateTimeOffset(time.GetUtcNow().UtcDateTime.Date, TimeSpan.Zero);
        var counts = await context.BridgeWrites.AsNoTracking().Where(row => row.MappingId == mapping.Id)
            .GroupBy(row => row.Status)
            .Select(group => new { Status = group.Key, Count = group.Count(), Today = group.Count(row => row.At >= today) })
            .ToListAsync(cancellationToken);
        var positions = JsonSerializer.Deserialize<Dictionary<Guid, long>>(mapping.Positions) ?? [];
        var waiting = 0;

        foreach (var surveyId in mapping.SurveyIds)
        {
            var position = positions.GetValueOrDefault(surveyId);
            waiting += await context.Responses.CountAsync(row => row.SurveyId == surveyId && row.Status == ResponseStatus.Complete && row.ChangeSeq > position, cancellationToken);
        }

        return new BridgeMappingStats(
            counts.FirstOrDefault(row => row.Status == "written")?.Today ?? 0,
            waiting,
            counts.FirstOrDefault(row => row.Status == "skipped")?.Count ?? 0,
            counts.FirstOrDefault(row => row.Status == "failed")?.Count ?? 0,
            mapping.LastRunAt);
    }

    private static List<string> QuestionsOf(Dictionary<string, BridgeVariable> codebook) =>
        [.. codebook.Values.Select(variable => variable.Question ?? variable.Variable).Distinct(StringComparer.Ordinal)];

    private static string? Shown(object? value) => value switch
    {
        null => null,
        DateTimeOffset at => at.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture),
        _ => Convert.ToString(value, CultureInfo.InvariantCulture),
    };

    private static string Serialize(MappingSettings settings) => JsonSerializer.Serialize(settings, JsonSerializerOptions.Web);

    private static MappingSettings Settings(string json) => JsonSerializer.Deserialize<MappingSettings>(json, JsonSerializerOptions.Web) ?? new MappingSettings(RecipeKinds.Own, []);

    private static BridgeRecipeView RecipeView(BridgeRecipe recipe) => new(recipe.Id, recipe.Name, Settings(recipe.Settings), recipe.CreatedAt);

    private BridgeView View(BridgeEntity bridge)
    {
        var report = JsonSerializer.Deserialize<BridgeReport>(bridge.Report, JsonSerializerOptions.Web);
        var now = time.GetUtcNow();

        return new BridgeView(
            bridge.Id,
            bridge.Name,
            bridge.Version,
            bridge.LastSeenAt,
            bridge.LastSeenAt is { } seen && now - seen < BridgeEntity.SeenWithin,
            bridge.ReportedAt,
            report?.CustomSql ?? false,
            [.. (report?.Connections ?? []).Select(connection => new BridgeConnectionView(connection.Name, connection.Provider, connection.Version, connection.Reachable, connection.Error, connection.Tables))],
            [.. (report?.Folders ?? []).Select(folder => new BridgeFolderView(folder.Name, folder.Kind, folder.Reachable, folder.Error))]);
    }

    private async Task<List<BridgeMappingView>> MappingViewsAsync(List<BridgeMapping> mappings, CancellationToken cancellationToken)
    {
        var surveyIds = mappings.SelectMany(row => row.SurveyIds).Distinct().ToList();
        var titles = await context.Surveys.AsNoTracking().Where(row => surveyIds.Contains(row.Id)).ToDictionaryAsync(row => row.Id, row => row.Title, cancellationToken);

        return [.. mappings.Select(row => new BridgeMappingView(
            row.Id,
            row.BridgeId,
            row.Name,
            row.Connection,
            Settings(row.Settings),
            [.. row.SurveyIds.Select(id => new BridgeMappingSurvey(id, titles.GetValueOrDefault(id, "")))],
            row.PausedAt is not null,
            row.TestRequestedAt is not null,
            row.LastRunAt,
            row.LastStatus,
            row.LastMessage,
            row.Version,
            row.ReplayRequestedAt is not null,
            row.RunRequestedAt is not null))];
    }

    private BadRequestObjectResult Invalid(string field, string code) =>
        BadRequest(new ValidationProblemDetails(new Dictionary<string, string[]> { [field] = [code] }));

    private Task AuditAsync(Guid tenantId, string action, string kind, Guid id, string details, CancellationToken cancellationToken) =>
        audit.WriteAsync(new AuditContent(time.GetUtcNow(), tenantId, AuditActorKind.User, User.UserId().ToString(), action, kind, id.ToString(), details, trace.CurrentTraceId), cancellationToken);

    private async Task<IActionResult?> RefusedAsync(CancellationToken cancellationToken)
    {
        var tenantId = User.TenantId();
        var userId = User.UserId();
        var role = await context.Memberships
            .Where(membership => membership.UserId == userId && membership.TenantId == tenantId)
            .Select(membership => (TenantRole?)membership.Role)
            .FirstOrDefaultAsync(cancellationToken);

        return role is TenantRole.Owner or TenantRole.Admin ? null : StatusCode(StatusCodes.Status403Forbidden, new BridgeProblem("role-not-allowed"));
    }
}

/// <summary>Pairing a bridge.</summary>
/// <param name="Code">The code the bridge shows, e.g. K7Q-4WX-9P; case, spaces and dashes do not matter.</param>
/// <param name="Name">What to call it, e.g. Head office.</param>
public sealed record BridgePairRequest(string? Code, string? Name);

/// <summary>Renaming a bridge.</summary>
/// <param name="Name">The name.</param>
public sealed record BridgeRenameRequest(string? Name);

/// <summary>Pausing a mapping.</summary>
/// <param name="Paused">Whether it is paused.</param>
public sealed record BridgeMappingPauseRequest(bool Paused);

/// <summary>What a bridge writes.</summary>
/// <param name="BridgeId">The bridge.</param>
/// <param name="Name">Name.</param>
/// <param name="Connection">The bridge's connection; empty when it only writes files.</param>
/// <param name="Settings">The steps.</param>
/// <param name="SurveyIds">The surveys.</param>
/// <param name="Note">What the version says about itself, e.g. "from the recipe CRM style".</param>
public sealed record BridgeMappingRequest(Guid BridgeId, string? Name, string? Connection, MappingSettings? Settings, IReadOnlyList<Guid>? SurveyIds, string? Note = null);

/// <summary>A live preview.</summary>
/// <param name="BridgeId">The bridge.</param>
/// <param name="Connection">Its connection.</param>
/// <param name="Settings">The draft steps.</param>
/// <param name="SurveyId">The survey.</param>
/// <param name="Skip">0 for the newest completed response, 1 for the one before, and so on.</param>
public sealed record BridgePreviewRequest(Guid BridgeId, string? Connection, MappingSettings? Settings, Guid SurveyId, int Skip = 0);

/// <summary>Keeping a recipe.</summary>
/// <param name="Name">Its name.</param>
/// <param name="Settings">The steps.</param>
public sealed record BridgeRecipeRequest(string? Name, MappingSettings? Settings);

/// <summary>A recipe of the organisation.</summary>
/// <param name="Id">Id.</param>
/// <param name="Name">Name.</param>
/// <param name="Settings">The steps.</param>
/// <param name="CreatedAt">When it was kept (UTC).</param>
public sealed record BridgeRecipeView(Guid Id, string Name, MappingSettings Settings, DateTimeOffset CreatedAt);

/// <summary>A bridge's connection as the screen shows it.</summary>
/// <param name="Name">Name at the bridge.</param>
/// <param name="Provider">sqlserver, postgresql or mysql.</param>
/// <param name="Version">Database version.</param>
/// <param name="Reachable">Whether the bridge reached it.</param>
/// <param name="Error">Why not.</param>
/// <param name="Tables">Its tables and columns.</param>
public sealed record BridgeConnectionView(string Name, string Provider, string? Version, bool Reachable, string? Error, IReadOnlyList<TableInfo> Tables);

/// <summary>A bridge's folder for files as the screen shows it.</summary>
/// <param name="Name">Name at the bridge.</param>
/// <param name="Kind">folder or sftp.</param>
/// <param name="Reachable">Whether the bridge reached it.</param>
/// <param name="Error">Why not.</param>
public sealed record BridgeFolderView(string Name, string Kind, bool Reachable, string? Error);

/// <summary>A bridge as the screen shows it.</summary>
/// <param name="Id">Id.</param>
/// <param name="Name">Name.</param>
/// <param name="Version">Program version.</param>
/// <param name="LastSeenAt">Last call (UTC).</param>
/// <param name="Running">Seen in the last three minutes.</param>
/// <param name="ReportedAt">When it last reported its tables.</param>
/// <param name="CustomSql">Whether custom SQL is switched on at the bridge.</param>
/// <param name="Connections">What it reaches.</param>
/// <param name="Folders">Its folders for files.</param>
public sealed record BridgeView(Guid Id, string Name, string? Version, DateTimeOffset? LastSeenAt, bool Running, DateTimeOffset? ReportedAt, bool CustomSql, IReadOnlyList<BridgeConnectionView> Connections, IReadOnlyList<BridgeFolderView> Folders);

/// <summary>A survey of a mapping.</summary>
/// <param name="Id">Id.</param>
/// <param name="Title">Name.</param>
public sealed record BridgeMappingSurvey(Guid Id, string Title);

/// <summary>A mapping as the screen shows it.</summary>
/// <param name="Id">Id.</param>
/// <param name="BridgeId">Bridge.</param>
/// <param name="Name">Name.</param>
/// <param name="Connection">Connection.</param>
/// <param name="Settings">The steps.</param>
/// <param name="Surveys">Surveys.</param>
/// <param name="Paused">Paused.</param>
/// <param name="TestWaiting">A test asked for and not yet run.</param>
/// <param name="LastRunAt">Last run (UTC).</param>
/// <param name="LastStatus">ok, nothing, warning or failed.</param>
/// <param name="LastMessage">What it did.</param>
/// <param name="Version">The saved version.</param>
/// <param name="ReplayWaiting">Writing the skipped and failed again was asked for and not yet done.</param>
/// <param name="RunWaiting">Fetch people: Run now was pressed and the bridge has not run yet (W62, AWK-111).</param>
public sealed record BridgeMappingView(Guid Id, Guid BridgeId, string Name, string Connection, MappingSettings Settings, IReadOnlyList<BridgeMappingSurvey> Surveys, bool Paused, bool TestWaiting, DateTimeOffset? LastRunAt, string? LastStatus, string? LastMessage, int Version, bool ReplayWaiting, bool RunWaiting = false);

/// <summary>A run of a mapping.</summary>
/// <param name="At">When (UTC).</param>
/// <param name="Status">ok, nothing, warning or failed.</param>
/// <param name="Test">A test.</param>
/// <param name="Written">Responses written.</param>
/// <param name="Failed">Responses skipped or failed.</param>
/// <param name="Message">What it did.</param>
/// <param name="Version">The mapping's version it ran.</param>
/// <param name="People">Fetch people: what the run counted (W62, AWK-111).</param>
public sealed record BridgeRunView(DateTimeOffset At, string Status, bool Test, int Written, int Failed, string Message, int Version, BridgePeopleSummary? People = null);

/// <summary>What happened to a response.</summary>
/// <param name="ResponseId">The response.</param>
/// <param name="SurveyId">Its survey.</param>
/// <param name="SurveyTitle">Its survey's title.</param>
/// <param name="Name">The invited person's name.</param>
/// <param name="ExternalId">Their External ID.</param>
/// <param name="Email">Their address.</param>
/// <param name="CompletedAt">When the response was completed (UTC).</param>
/// <param name="Status">written, skipped or failed.</param>
/// <param name="Message">Why, when skipped or failed.</param>
/// <param name="Rows">Rows written.</param>
/// <param name="Version">The mapping's version.</param>
/// <param name="At">When (UTC).</param>
public sealed record BridgeWriteView(Guid ResponseId, Guid SurveyId, string SurveyTitle, string? Name, string? ExternalId, string? Email, DateTimeOffset? CompletedAt, string Status, string? Message, int Rows, int Version, DateTimeOffset At);

/// <summary>A mapping's counts.</summary>
/// <param name="WrittenToday">Responses written today (UTC).</param>
/// <param name="Waiting">Completed responses after where it stands.</param>
/// <param name="Skipped">Responses skipped, waiting to be written again.</param>
/// <param name="Failed">Responses failed, waiting to be written again.</param>
/// <param name="LastRunAt">Last run (UTC).</param>
public sealed record BridgeMappingStats(int WrittenToday, int Waiting, int Skipped, int Failed, DateTimeOffset? LastRunAt);

/// <summary>A saved version.</summary>
/// <param name="Number">Its number.</param>
/// <param name="Name">The mapping's name then.</param>
/// <param name="Connection">The connection then.</param>
/// <param name="Settings">The steps then.</param>
/// <param name="SurveyIds">The surveys then.</param>
/// <param name="Note">What it says about itself.</param>
/// <param name="SavedBy">Who saved it.</param>
/// <param name="SavedAt">When (UTC).</param>
public sealed record BridgeVersionView(int Number, string Name, string Connection, MappingSettings Settings, IReadOnlyList<Guid> SurveyIds, string Note, string? SavedBy, DateTimeOffset SavedAt);

/// <summary>Bridges and mappings.</summary>
/// <param name="Bridges">The bridges, oldest first.</param>
/// <param name="Mappings">Their mappings.</param>
public sealed record BridgeList(IReadOnlyList<BridgeView> Bridges, IReadOnlyList<BridgeMappingView> Mappings);

/// <summary>A mapping with its runs, responses, counts and versions.</summary>
/// <param name="Mapping">The mapping.</param>
/// <param name="Runs">Last runs, newest first.</param>
/// <param name="Writes">The latest responses' fates, newest first.</param>
/// <param name="Stats">Counts.</param>
/// <param name="Versions">Saved versions, newest first.</param>
public sealed record BridgeMappingDetail(BridgeMappingView Mapping, IReadOnlyList<BridgeRunView> Runs, IReadOnlyList<BridgeWriteView> Writes, BridgeMappingStats Stats, IReadOnlyList<BridgeVersionView> Versions);

/// <summary>The response a preview shows.</summary>
/// <param name="Id">Id.</param>
/// <param name="ExternalId">The person's External ID.</param>
/// <param name="Email">The person's email.</param>
/// <param name="CompletedAt">Completed (UTC).</param>
public sealed record BridgePreviewResponse(Guid Id, string? ExternalId, string? Email, DateTimeOffset? CompletedAt);

/// <summary>What one step does in a preview.</summary>
/// <param name="Step">The step.</param>
/// <param name="Kind">find, insert, update, file or sql.</param>
/// <param name="Table">The table, or the file's name.</param>
/// <param name="Columns">Columns.</param>
/// <param name="Rows">Values as text; "→ person.id" for a value from the lead system, "new" for a new key.</param>
public sealed record BridgePreviewTable(string Step, string Kind, string Table, IReadOnlyList<string> Columns, IReadOnlyList<IReadOnlyList<string?>> Rows);

/// <summary>A live preview.</summary>
/// <param name="Response">The response shown, or null when the survey has none completed.</param>
/// <param name="Completed">How many completed responses there are, to page through.</param>
/// <param name="Tables">What the steps would do.</param>
/// <param name="Problems">What is still wrong.</param>
/// <param name="Unmapped">Per step, the questions it does not map yet.</param>
/// <param name="Questions">The survey's questions, by their codes, to map.</param>
/// <param name="Fields">The names of the fields the survey's people came with, for field:&lt;name&gt; values (AWK-110).</param>
public sealed record BridgePreview(BridgePreviewResponse? Response, int Completed, IReadOnlyList<BridgePreviewTable> Tables, IReadOnlyList<RecipeProblem> Problems, IReadOnlyDictionary<string, IReadOnlyList<string>> Unmapped, IReadOnlyList<string> Questions, IReadOnlyList<string> Fields);

/// <summary>Why a request was refused.</summary>
/// <param name="Code">role-not-allowed, bridge-not-found, mapping-not-found, version-not-found, recipe-not-found, bridges-too-many, mappings-too-many or recipes-too-many.</param>
public sealed record BridgeProblem(string Code);
