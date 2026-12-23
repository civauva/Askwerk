// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.Json;
using Askwerk.Api.App.Jobs;
using Askwerk.Api.App.Run;
using Askwerk.Api.App.Templates;
using Askwerk.Api.App.Themes;
using Askwerk.Application.Storage;
using Askwerk.Infrastructure.Pdf;
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Setup;
using Askwerk.Application.SurveyImports;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Domain.Surveys;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Persistence;
using Askwerk.Infrastructure.Pictures;
using Askwerk.Infrastructure.Templates;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Surveys;

/// <summary>
/// Surveys of the organisation chosen in the session (AWK-15 step 3, W6): the list, new surveys, the draft the
/// designer edits, and publishing. Row-level security limits every query to that organisation.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/surveys")]
public sealed class SurveysController(AskwerkDbContext context, IAuditWriter audit, IUnitOfWork unitOfWork, TimeProvider time, ITraceContext trace) : ControllerBase
{
    private const int DefaultLimit = 50;
    private const int MaxLimit = 100;
    private static readonly TenantRole[] Editors = [TenantRole.Owner, TenantRole.Admin, TenantRole.Editor];

    /// <summary>The organisation's surveys a page at a time (W13 A), last changed first, with counts per status.</summary>
    /// <param name="status">draft, published, closed or archived; all when empty.</param>
    /// <param name="search">Part of the title.</param>
    /// <param name="sort">title, status, responses or changed; a leading minus sorts descending. -changed when empty.</param>
    /// <param name="offset">Rows to skip.</param>
    /// <param name="limit">Rows per page, at most 100; 50 when empty.</param>
    /// <param name="runner">Woken when a large survey's numbers are refreshed in the background (AWK-122).</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <param name="cards">Also each survey's front page and look, for the Cards view (W32).</param>
    /// <param name="demos">false leaves the demo surveys out of the page and the counts (W48, AWK-78).</param>
    /// <returns>One page of surveys and the number of all that match.</returns>
    [HttpGet]
    [ProducesResponseType<SurveyListResponse>(StatusCodes.Status200OK)]
    public async Task<ActionResult<SurveyListResponse>> List(string? status, string? search, string? sort, int offset, int? limit, [FromServices] Askwerk.Api.App.Jobs.JobRunner runner, CancellationToken cancellationToken, bool cards = false, bool demos = true)
    {
        if (User.TenantId() is null)
        {
            return OrganisationNotChosen();
        }

        // A template's editing survey (W32) is not one of the organisation's surveys.
        var surveys = context.Surveys.Where(survey => survey.DeletedAt == null && !context.SurveyTemplates.Any(template => template.SurveyId == survey.Id));
        // The demos (W48, AWK-78): counted always, so the list knows to offer its switch; left out when the person hides them.
        var demoCount = await surveys.CountAsync(survey => survey.IsDemo && survey.Status != SurveyStatus.Archived, cancellationToken);

        if (!demos)
        {
            surveys = surveys.Where(survey => !survey.IsDemo);
        }

        var counts = await surveys.GroupBy(survey => survey.Status).Select(group => new { group.Key, Count = group.Count() }).ToListAsync(cancellationToken);

        // Archived surveys leave the list (AWK-29); asking for them by status still finds them.
        surveys = Enum.TryParse<SurveyStatus>(status, ignoreCase: true, out var wanted)
            ? surveys.Where(survey => survey.Status == wanted)
            : surveys.Where(survey => survey.Status != SurveyStatus.Archived);

        if (!string.IsNullOrWhiteSpace(search))
        {
            var pattern = "%" + search.Trim().Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal) + "%";
            surveys = surveys.Where(survey => EF.Functions.ILike(survey.Title, pattern));
        }

        var total = await surveys.CountAsync(cancellationToken);
        var size = Math.Clamp(limit ?? DefaultLimit, 1, MaxLimit);
        var rows = await Sorted(surveys, sort)
            .Skip(Math.Max(0, offset))
            .Take(size)
            .Select(survey => new
            {
                survey,
                CreatedBy = context.Users.Where(user => user.Id == survey.CreatedBy).Select(user => user.DisplayName).FirstOrDefault(),
                HasChanges = survey.PublishedVersion != null && context.SurveyVersions.Any(draft =>
                    draft.SurveyId == survey.Id && draft.State == SurveyVersionState.Draft
                    && context.SurveyVersions.Any(published => published.SurveyId == survey.Id && published.Number == survey.PublishedVersion && published.Definition != draft.Definition)),
                Draft = cards ? context.SurveyVersions.Where(draft => draft.SurveyId == survey.Id && draft.State == SurveyVersionState.Draft).Select(draft => draft.Definition).FirstOrDefault() : null,
                Published = cards && survey.PublishedVersion != null ? context.SurveyVersions.Where(version => version.SurveyId == survey.Id && version.Number == survey.PublishedVersion).Select(version => version.Definition).FirstOrDefault() : null,
            })
            .ToListAsync(cancellationToken);
        // Responses of large surveys come from their stored overview (AWK-122).
        var ready = await Askwerk.Api.App.Results.ReadySurveys.LoadAsync(context, [.. rows.Select(row => (row.survey.Id, row.survey.TenantId))], time, runner, cancellationToken);
        var fronts = cards ? await SurveyFronts.LoadAsync(context, cancellationToken) : null;
        var answers = cards ? await AnswersAsync([.. rows.Select(row => row.survey.Id)], ready, cancellationToken) : null;
        // Key results (W38): from the version respondents answer, else the draft.
        var keys = cards
            ? await SurveyKeyResults.LoadAsync(
                context,
                [.. rows.Where(row => (row.Published ?? row.Draft) is not null).Select(row => (row.survey.Id, JsonSerializer.Deserialize<SurveyDefinition>((row.Published ?? row.Draft)!, SurveyDefinitionJson.Options)!, row.Published is not null))],
                ready,
                cancellationToken)
            : null;
        var published = cards
            ? await context.SurveyVersions
                .Where(version => rows.Select(row => row.survey.Id).Contains(version.SurveyId) && version.PublishedAt != null)
                .GroupBy(version => version.SurveyId)
                .Select(group => new { SurveyId = group.Key, At = group.Max(version => version.PublishedAt) })
                .ToDictionaryAsync(entry => entry.SurveyId, entry => entry.At, cancellationToken)
            : null;

        int Count(SurveyStatus key) => counts.Where(count => count.Key == key).Sum(count => count.Count);

        return new SurveyListResponse(
            [.. rows.Select(row => new SurveyListItem(
                row.survey.Id,
                row.survey.Title,
                Lower(row.survey.StatusAt(time.GetUtcNow())),
                row.survey.PublishedVersion,
                row.HasChanges,
                row.survey.Languages,
                row.CreatedBy ?? "",
                row.survey.UpdatedAt,
                ready[row.survey.Id].Responses,
                fronts?.Of(row.Draft is null ? null : JsonSerializer.Deserialize<SurveyDefinition>(row.Draft, SurveyDefinitionJson.Options), row.survey.Look, row.survey.ThemeId, row.survey.LookBase) is { } front
                    ? front with { Answers = answers?.GetValueOrDefault(row.survey.Id), Code = row.survey.Code, PublishedAt = published?.GetValueOrDefault(row.survey.Id), Keys = keys?.GetValueOrDefault(row.survey.Id) }
                    : null,
                row.survey.IsDemo))],
            new Dictionary<string, int>
            {
                ["all"] = counts.Where(count => count.Key != SurveyStatus.Archived).Sum(count => count.Count),
                ["draft"] = Count(SurveyStatus.Draft),
                ["published"] = Count(SurveyStatus.Published),
                ["closed"] = Count(SurveyStatus.Closed),
                ["archived"] = Count(SurveyStatus.Archived),
            },
            total,
            demoCount);
    }

    /// <summary>The list's order; ties go by id, so pages never overlap.</summary>
    private IQueryable<Survey> Sorted(IQueryable<Survey> surveys, string? sort)
    {
        var descending = sort?.StartsWith('-') ?? true;

        IOrderedQueryable<Survey> By<TKey>(System.Linq.Expressions.Expression<Func<Survey, TKey>> key) =>
            descending ? surveys.OrderByDescending(key) : surveys.OrderBy(key);

        IOrderedQueryable<Survey> ordered = sort?.TrimStart('-') switch
        {
            "title" => By(survey => survey.Title),
            "status" => By(survey => survey.Status),
            // A large survey by its stored count, as the list shows it (AWK-122); PostgreSQL then skips counting it.
            "responses" => By(survey => context.ResultsSummaries
                .Where(row => row.SurveyId == survey.Id && row.Status == "all" && row.Responses >= Askwerk.Api.App.Results.ResultsController.LiveLimit)
                .Select(row => (int?)row.Responses)
                .FirstOrDefault() ?? context.Responses.Count(response => response.SurveyId == survey.Id)),
            _ => By(survey => survey.UpdatedAt),
        };

        return descending ? ordered.ThenByDescending(survey => survey.Id) : ordered.ThenBy(survey => survey.Id);
    }

    /// <summary>How answering goes for each survey on a page of cards (W32): counts, the last response, the last 14 days.</summary>
    private async Task<Dictionary<Guid, SurveyAnswers>> AnswersAsync(Guid[] all, Dictionary<Guid, Askwerk.Api.App.Results.ReadySurveys.Ready> ready, CancellationToken cancellationToken)
    {
        var today = time.GetUtcNow().UtcDateTime.Date;
        var from = new DateTimeOffset(today.AddDays(-13), TimeSpan.Zero);
        // Large surveys from their stored overview (AWK-122); the others live.
        var surveyIds = all.Where(id => !ready.TryGetValue(id, out var known) || !known.Large).ToArray();
        var totals = await context.Responses
            .Where(response => surveyIds.Contains(response.SurveyId))
            .GroupBy(response => response.SurveyId)
            .Select(group => new
            {
                SurveyId = group.Key,
                Complete = group.Count(response => response.Status == ResponseStatus.Complete),
                Partial = group.Count(response => response.Status == ResponseStatus.Partial),
                LastAt = group.Max(response => (DateTimeOffset?)response.UpdatedAt),
            })
            .ToListAsync(cancellationToken);
        var recent = await context.Responses
            .Where(response => surveyIds.Contains(response.SurveyId) && response.StartedAt >= from)
            .Select(response => new { response.SurveyId, response.StartedAt })
            .ToListAsync(cancellationToken);

        var answers = totals.ToDictionary(
            total => total.SurveyId,
            total =>
            {
                var days = new int[14];

                foreach (var started in recent.Where(response => response.SurveyId == total.SurveyId))
                {
                    var day = (int)(started.StartedAt.UtcDateTime.Date - from.UtcDateTime).TotalDays;
                    days[Math.Clamp(day, 0, 13)]++;
                }

                return new SurveyAnswers(total.Complete, total.Partial, total.LastAt, days);
            });

        foreach (var (surveyId, known) in ready)
        {
            if (known.Large && known.Data is { } data)
            {
                int[] days = [.. Enumerable.Range(0, 14).Select(day => data.Started?.GetValueOrDefault(from.UtcDateTime.AddDays(day).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)) ?? 0)];
                answers[surveyId] = new SurveyAnswers(data.Totals.Complete, data.Totals.Partial, data.Totals.LastAt, days);
            }
        }

        return answers;
    }

    /// <summary>Creates a survey with one empty page in the current organisation (editors, admins, owners).</summary>
    /// <param name="request">Title and languages.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the id; 400 at the field; 403 for other roles.</returns>
    [HttpPost]
    [ProducesResponseType<CreatedSurveyResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Create(CreateSurveyRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        // From a template: its definition is copied, and its languages win (AWK-17, W10 C).
        SurveyDefinition? template = null;
        Guid? templateTheme = null;

        if (request.TemplateId is { Length: > 0 } templateId)
        {
            (template, templateTheme) = await TemplatesController.SourceOfAsync(context, templateId, cancellationToken);

            if (template is null)
            {
                ModelState.AddModelError("templateId", "template-not-found");
                return ValidationProblem(ModelState);
            }
        }

        var now = time.GetUtcNow();
        var (survey, draft) = Survey.Create(
            Guid.CreateVersion7(now),
            User.TenantId()!.Value,
            request.Title ?? "",
            template?.Languages ?? request.Languages ?? [],
            template?.DefaultLanguage ?? request.DefaultLanguage ?? "",
            User.UserId()!.Value,
            now);

        if (template is not null)
        {
            draft.ReplaceDefinition(template, now);
            survey.DraftSaved(template, now);

            // A survey made from a kit follows the kit's theme (W49c, AWK-82), never a copy of a look: a change to the
            // theme in Themes reaches it. A kit without a theme gives the organisation's default.
            survey.UseTheme(templateTheme, now);
            survey.MadeFrom(request.TemplateId!);
        }

        context.Surveys.Add(survey);
        context.SurveyVersions.Add(draft);
        await AuditAsync(survey, "survey.created", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Created($"/api/app/surveys/{survey.Id}/draft", new CreatedSurveyResponse(survey.Id));
    }

    /// <summary>What the survey's bar and tabs show (AWK-29, W17): title, status and counts. Every member reads it.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="settings">The instance's time zone, for the closing date.</param>
    /// <param name="runner">Woken when a large survey's numbers are refreshed in the background (AWK-122).</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The summary; 404 when not found.</returns>
    [HttpGet("{id:guid}/summary")]
    [ProducesResponseType<SurveySummaryResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Summary(Guid id, [FromServices] IInstanceSettingsRepository settings, [FromServices] Askwerk.Api.App.Jobs.JobRunner runner, CancellationToken cancellationToken)
    {
        var row = await context.Surveys
            .Where(survey => survey.Id == id && survey.DeletedAt == null)
            .Select(survey => new
            {
                survey,
                Participants = context.Participants.Count(participant => participant.SurveyId == survey.Id),
                TemplateId = context.SurveyTemplates.Where(template => template.SurveyId == survey.Id).Select(template => (Guid?)template.Id).FirstOrDefault(),
                PublishedAt = context.SurveyVersions.Where(version => version.SurveyId == survey.Id && version.Number == survey.PublishedVersion).Select(version => version.PublishedAt).FirstOrDefault(),
                HasChanges = survey.PublishedVersion != null && context.SurveyVersions.Any(draft =>
                    draft.SurveyId == survey.Id && draft.State == SurveyVersionState.Draft
                    && context.SurveyVersions.Any(published => published.SurveyId == survey.Id && published.Number == survey.PublishedVersion && published.Definition != draft.Definition)),
            })
            .FirstOrDefaultAsync(cancellationToken);

        if (row is null)
        {
            return NotFound();
        }

        var survey = row.survey;
        var happened = await LastChangesAsync(survey, cancellationToken);
        var responses = (await Askwerk.Api.App.Results.ReadySurveys.LoadAsync(context, [(survey.Id, survey.TenantId)], time, runner, cancellationToken))[survey.Id].Responses;

        return Ok(new SurveySummaryResponse(
            survey.Id,
            survey.Title,
            Lower(survey.StatusAt(time.GetUtcNow())),
            survey.PublishedVersion,
            row.HasChanges,
            survey.Languages,
            responses,
            row.Participants,
            survey.ClosesAt,
            (await settings.FindAsync(cancellationToken))?.TimeZone ?? "UTC",
            survey.OneResponsePerPerson,
            row.TemplateId?.ToString(),
            survey.PublishedVersion == null ? null : row.PublishedAt,
            happened.GetValueOrDefault("survey.published")?.By,
            happened.GetValueOrDefault("survey.closed"),
            happened.GetValueOrDefault("survey.archived"),
            survey.Anonymous));
    }

    /// <summary>The last publish, close and archive from the audit log (AWK-93): when, and the name of who did it.</summary>
    private async Task<Dictionary<string, SurveyChange>> LastChangesAsync(Survey survey, CancellationToken cancellationToken)
    {
        string[] actions = ["survey.published", "survey.closed", "survey.archived"];
        var entity = survey.Id.ToString();
        var rows = await context.AuditLog
            .Where(entry => entry.TenantId == survey.TenantId && entry.EntityType == "Survey" && entry.EntityId == entity && actions.Contains(entry.Action))
            .OrderByDescending(entry => entry.Sequence)
            .Select(entry => new { entry.Action, entry.OccurredAt, entry.ActorKind, entry.ActorId })
            .ToListAsync(cancellationToken);
        rows = rows.DistinctBy(entry => entry.Action).ToList();
        var people = rows.Where(entry => entry.ActorKind == nameof(AuditActorKind.User)).Select(entry => Guid.TryParse(entry.ActorId, out var id) ? id : Guid.Empty).Distinct().ToList();
        var names = await context.Users.Where(user => people.Contains(user.Id)).ToDictionaryAsync(user => user.Id.ToString(), user => user.DisplayName, cancellationToken);

        return rows.ToDictionary(entry => entry.Action, entry => new SurveyChange(entry.OccurredAt, entry.ActorId is null ? null : names.GetValueOrDefault(entry.ActorId)));
    }

    /// <summary>Gives the survey a new internal title (W17 D).</summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">The title.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 at the title; 403 for analysts and viewers; 404.</returns>
    [HttpPut("{id:guid}/title")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Rename(Guid id, RenameSurveyRequest request, CancellationToken cancellationToken)
    {
        // A template's editing survey (W32) renames its template too.
        if (!string.IsNullOrWhiteSpace(request?.Title) && await context.SurveyTemplates.FirstOrDefaultAsync(template => template.SurveyId == id, cancellationToken) is { } template)
        {
            template.Rename(request.Title);
        }

        return await ChangeAsync(id, "survey.renamed", survey => survey.Rename(request?.Title ?? "", time.GetUtcNow()), cancellationToken);
    }

    /// <summary>Copies the draft into a new survey, a draft with no responses (W17 D).</summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">The copy's title.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the copy's id; 400 at the title; 403; 404.</returns>
    [HttpPost("{id:guid}/duplicate")]
    [ProducesResponseType<CreatedSurveyResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Duplicate(Guid id, RenameSurveyRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await FindAsync(id, cancellationToken) is not { } original)
        {
            return NotFound();
        }

        var definition = (await DraftOfAsync(id, cancellationToken)).ReadDefinition();
        var now = time.GetUtcNow();
        var (copy, draft) = Survey.Create(Guid.CreateVersion7(now), original.TenantId, request.Title ?? "", definition.Languages, definition.DefaultLanguage, User.UserId()!.Value, now);
        draft.ReplaceDefinition(definition, now);
        copy.DraftSaved(definition, now);
        copy.UseTheme(original.ThemeId, now);

        if (original.Look is { } look)
        {
            copy.UseLook(look, original.LookBase, now);
        }
        context.Surveys.Add(copy);
        context.SurveyVersions.Add(draft);
        await AuditAsync(copy, "survey.duplicated", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Created($"/api/app/surveys/{copy.Id}/draft", new CreatedSurveyResponse(copy.Id));
    }

    /// <summary>Stops taking responses (W17 D); the results stay.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="operations">Closing, shared with the Public API (AWK-125).</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404; 409 not-published.</returns>
    [HttpPost("{id:guid}/close")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    [RefusedWhenArchived]
    public async Task<IActionResult> Close(Guid id, [FromServices] SurveyOperations operations, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(operations);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await FindAsync(id, cancellationToken) is not { } survey)
        {
            return NotFound();
        }

        return await operations.CloseAsync(survey, Actor, cancellationToken) is { } refusal
            ? StatusCode(StatusCodes.Status409Conflict, new PublishProblem(refusal, [], System.Diagnostics.Activity.Current?.TraceId.ToHexString()))
            : NoContent();
    }

    /// <summary>Takes responses again after closing.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404; 409 not-closed.</returns>
    [HttpPost("{id:guid}/reopen")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    [RefusedWhenArchived]
    public Task<IActionResult> Reopen(Guid id, CancellationToken cancellationToken) =>
        ChangeAsync(id, "survey.reopened", survey => survey.Reopen(time.GetUtcNow()), cancellationToken, survey => survey.StatusAt(time.GetUtcNow()) == SurveyStatus.Closed ? null : "not-closed");

    /// <summary>
    /// Sets or removes the closing date (W24). It is entered as a local date and time in the instance's time zone; from
    /// then on the runner refuses responses, and a job closes the survey.
    /// </summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">The date and time, e.g. 2026-10-31T18:00; null removes it.</param>
    /// <param name="settings">The instance's time zone.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 at closesAt; 403; 404; 409 when closed or archived.</returns>
    [HttpPut("{id:guid}/closing-date")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    [RefusedWhenArchived]
    public async Task<IActionResult> SetClosingDate(Guid id, SetClosingDateRequest request, [FromServices] IInstanceSettingsRepository settings, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var zone = (await settings.FindAsync(cancellationToken))?.TimeZone ?? "UTC";
        DateTimeOffset? closesAt = null;

        if (request.ClosesAt is not null)
        {
            if (ClosingDates.ToUtc(request.ClosesAt, zone) is not { } utc)
            {
                ModelState.AddModelError("closesAt", "closing-date-invalid");

                return ValidationProblem(ModelState);
            }

            closesAt = utc;
        }

        var now = time.GetUtcNow();

        return await ChangeAsync(
            id,
            closesAt is null ? "survey.closing-date-removed" : "survey.closing-date-set",
            survey =>
            {
                var before = survey.ClosesAt;
                survey.SetClosingDate(closesAt, now);

                if (closesAt is { } due)
                {
                    JobRunner.Enqueue(context, survey.TenantId, CloseSurveyJob.JobKind, new { surveyId = survey.Id }, due, now);
                }

                return JsonSerializer.Serialize(new { before, after = closesAt, timeZone = zone });
            },
            cancellationToken,
            survey => survey.StatusAt(now) is SurveyStatus.Draft or SurveyStatus.Published ? null : "not-collecting");
    }

    /// <summary>Turns one response per person on or off (W24): whether a browser that finished may answer again.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">On or off.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404.</returns>
    [HttpPut("{id:guid}/one-response")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public Task<IActionResult> SetOneResponse(Guid id, SetOneResponseRequest request, CancellationToken cancellationToken) =>
        ChangeAsync(
            id,
            "survey.one-response-changed",
            survey =>
            {
                survey.AllowOneResponsePerPerson(request?.On ?? true, time.GetUtcNow());

                return JsonSerializer.Serialize(new { on = survey.OneResponsePerPerson });
            },
            cancellationToken);

    /// <summary>
    /// Makes responses anonymous or not (W65, AWK-113): no response is then linked to a person. Locked once the first
    /// response is in: turning it off would make earlier answers look identified, turning it on would not make them
    /// anonymous.
    /// </summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">On or off.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404; 409 anonymous-locked.</returns>
    [HttpPut("{id:guid}/anonymous")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetAnonymous(Guid id, SetAnonymousRequest request, CancellationToken cancellationToken)
    {
        var on = request?.On ?? false;
        var answered = await context.Responses.AnyAsync(response => response.SurveyId == id, cancellationToken);

        return await ChangeAsync(
            id,
            "survey.anonymous-changed",
            survey =>
            {
                survey.MakeAnonymous(on, time.GetUtcNow());

                return JsonSerializer.Serialize(new { on });
            },
            cancellationToken,
            survey => survey.Anonymous != on && answered ? "anonymous-locked" : null);
    }

    /// <summary>Puts the survey away: out of the list, no responses; its results stay (W17 D).</summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404.</returns>
    [HttpPost("{id:guid}/archive")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Archive(Guid id, CancellationToken cancellationToken) =>
        ChangeAsync(id, "survey.archived", survey => survey.Archive(time.GetUtcNow()), cancellationToken);

    /// <summary>Brings an archived survey back into the list (AWK-100): closed when it was ever published, else a draft.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404; 409 not-archived.</returns>
    [HttpPost("{id:guid}/restore")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Restore(Guid id, CancellationToken cancellationToken) =>
        ChangeAsync(id, "survey.restored", survey => survey.Restore(time.GetUtcNow()), cancellationToken, survey => survey.Status == SurveyStatus.Archived ? null : "not-archived");

    /// <summary>The draft the designer edits, with the last published definition for the rename checks.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The draft; 404 when the survey is not in this organisation.</returns>
    [HttpGet("{id:guid}/draft")]
    [ProducesResponseType<SurveyDraftResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<SurveyDraftResponse>> Draft(Guid id, CancellationToken cancellationToken)
    {
        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var draft = await DraftOfAsync(id, cancellationToken);
        var published = await PublishedOfAsync(survey, cancellationToken);

        return new SurveyDraftResponse(
            survey.Id,
            survey.Title,
            draft.Number,
            JsonDocument.Parse(draft.Definition).RootElement,
            published is null ? null : JsonDocument.Parse(published.Definition).RootElement,
            survey.ThemeId,
            survey.ImportNote is null ? null : JsonSerializer.Deserialize<SurveyImportNote>(survey.ImportNote, JsonSerializerOptions.Web));
    }

    /// <summary>Saves the draft (autosave). Checked to be a definition; the publish checks run at publishing.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">The definition.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 when it is not a definition; 403 for viewers and analysts; 404 when not found.</returns>
    [HttpPut("{id:guid}/draft")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SaveDraft(Guid id, SaveDraftRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var definition = ReadDefinition(request.Definition);

        if (definition is null)
        {
            ModelState.AddModelError("definition", "definition-invalid");
            return ValidationProblem(ModelState);
        }

        var now = time.GetUtcNow();
        (await DraftOfAsync(id, cancellationToken)).ReplaceDefinition(definition, now);
        survey.DraftSaved(definition, now);
        await context.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>
    /// The last saved draft in the runner's shape, for the preview (AWK-22, W9). Only editors of the organisation see
    /// drafts; nothing is started or stored.
    /// </summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The draft as the runner opens it, for every member of the organisation (W15 rev. 2); 404 when not found.</returns>
    [HttpGet("{id:guid}/preview")]
    [ProducesResponseType<RunSurveyResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<RunSurveyResponse>> Preview(Guid id, CancellationToken cancellationToken)
    {
        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var draft = await DraftOfAsync(id, cancellationToken);
        var organisation = await context.Tenants.Where(tenant => tenant.Id == survey.TenantId).Select(tenant => tenant.Name).SingleAsync(cancellationToken);

        var theme = SurveyThemes.ToJson(await SurveyThemes.ShownAsync(context, survey, cancellationToken));

        // Fields in texts and logic (AWK-132) show the first person's values, so the preview reads as it will.
        var first = await context.Participants.Where(row => row.SurveyId == id).OrderBy(row => row.CreatedAt).FirstOrDefaultAsync(cancellationToken);
        var person = Run.RunController.PersonValues(survey, first, draft.ReadDefinition());

        return new RunSurveyResponse(new RunSurvey(survey.Id, organisation, "open", JsonDocument.Parse(draft.Definition).RootElement, theme, Anonymous: survey.Anonymous, Person: person), null);
    }

    /// <summary>
    /// A personal link opened to test it (AWK-130, W73): what the person sees now, the published version (the draft
    /// before the first publish) with their answers so far, for members of the organisation only. Nothing is stored:
    /// the link is not marked as opened and no response starts.
    /// </summary>
    /// <param name="id">The survey.</param>
    /// <param name="t">The personal link's token.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The survey as the runner opens it, with the person's name; 404 when the survey or the person is not found.</returns>
    [HttpGet("{id:guid}/test")]
    [ProducesResponseType<RunSurveyResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<RunSurveyResponse>> Test(Guid id, [FromQuery] string? t, CancellationToken cancellationToken)
    {
        if (await FindAsync(id, cancellationToken) is not { } survey || string.IsNullOrEmpty(t) || t.Length > 100)
        {
            return NotFound();
        }

        var person = await context.Participants.Where(row => row.SurveyId == id && (row.OwnToken == t || row.Token == t)).OrderBy(row => row.OwnToken == t ? 0 : 1).FirstOrDefaultAsync(cancellationToken);

        if (person is null)
        {
            return NotFound();
        }

        var version = await PublishedOfAsync(survey, cancellationToken) ?? await DraftOfAsync(id, cancellationToken);
        var definition = version.ReadDefinition();
        var organisation = await context.Tenants.Where(tenant => tenant.Id == survey.TenantId).Select(tenant => tenant.Name).SingleAsync(cancellationToken);
        var theme = SurveyThemes.ToJson(await SurveyThemes.ShownAsync(context, survey, cancellationToken));
        var response = await context.Responses.Where(row => row.ParticipantId == person.Id)
            .OrderBy(row => row.Status == ResponseStatus.Complete ? 0 : 1)
            .ThenByDescending(row => row.StartedAt)
            .FirstOrDefaultAsync(cancellationToken);
        var answers = response is null ? null : new RunResponse(response.Status.ToString().ToLowerInvariant(), response.PageKey, response.Language, await Run.RunController.AnswersAsync(context, response, definition, cancellationToken));
        var name = string.Join(' ', new[] { person.FirstName, person.LastName }.Where(part => !string.IsNullOrWhiteSpace(part)));

        return new RunSurveyResponse(
            new RunSurvey(survey.Id, organisation, "open", JsonDocument.Parse(version.Definition).RootElement, theme, OneResponsePerPerson: survey.OneResponsePerPerson, Anonymous: survey.Anonymous, Person: Run.RunController.PersonValues(survey, person, definition)),
            answers,
            TestAs: name.Length > 0 ? name : person.Name ?? person.Email);
    }

    /// <summary>Checks one page of the draft like the real survey does, without storing anything (preview, W9).</summary>
    /// <param name="id">The survey.</param>
    /// <param name="pageId">The page's id in the draft.</param>
    /// <param name="request">Answers by question id.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 with the problems per question; 404 when not found.</returns>
    [HttpPut("{id:guid}/preview/pages/{pageId}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> CheckPreviewPage(Guid id, string pageId, SavePageRequest request, CancellationToken cancellationToken) =>
        CheckPageAsync(id, pageId, request, published: false, cancellationToken);

    /// <summary>Checks one page of what a test opening of a personal link shows (AWK-130), without storing anything.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="pageId">The page's id in the published version (the draft before the first publish).</param>
    /// <param name="request">Answers by question id.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 with the problems per question; 404 when not found.</returns>
    [HttpPut("{id:guid}/test/pages/{pageId}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> CheckTestPage(Guid id, string pageId, SavePageRequest request, CancellationToken cancellationToken) =>
        CheckPageAsync(id, pageId, request, published: true, cancellationToken);

    private async Task<IActionResult> CheckPageAsync(Guid id, string pageId, SavePageRequest request, bool published, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await FindAsync(id, cancellationToken) is not { } survey)
        {
            return NotFound();
        }

        var version = (published ? await PublishedOfAsync(survey, cancellationToken) : null) ?? await DraftOfAsync(id, cancellationToken);
        var page = version.ReadDefinition().Pages.FirstOrDefault(page => page.Id == pageId);

        if (page is null)
        {
            return NotFound();
        }

        var today = DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime);

        foreach (var (questionId, problem) in AnswerRules.CheckPage(page, request.Answers ?? new Dictionary<string, AnswerValue>(), today))
        {
            ModelState.AddModelError(questionId, problem);
        }

        return ModelState.IsValid ? NoContent() : ValidationProblem(ModelState);
    }

    /// <summary>The survey's links on the system address and every verified domain, the primary first (AWK-7, W12 B).</summary>
    /// <param name="id">The survey.</param>
    /// <param name="settings">Instance settings, for the system address.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The links; 404 when the survey is not in this organisation.</returns>
    [HttpGet("{id:guid}/links")]
    [ProducesResponseType<SurveyLinksResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<SurveyLinksResponse>> Links(Guid id, [FromServices] IInstanceSettingsRepository settings, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(settings);
        var survey = await FindAsync(id, cancellationToken);

        return survey is null ? NotFound() : new SurveyLinksResponse(survey.Code, await SurveyLinks.OfAsync(context, settings, Request, survey, cancellationToken));
    }

    /// <summary>The survey's current draft as a printable A4 PDF in its theme (AWK-17 step 7, W10 E).</summary>
    /// <param name="id">The survey.</param>
    /// <param name="language">The language to print; the survey's default when it does not offer it.</param>
    /// <param name="host">The address the PDF's link and QR code show (AWK-7); the primary one when the survey has no link there.</param>
    /// <param name="storage">File storage, for images.</param>
    /// <param name="images">Makes images small enough for print and PNG where needed.</param>
    /// <param name="settings">Instance settings, for the survey's address.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The PDF; 404 when the survey is not in this organisation.</returns>
    [HttpGet("{id:guid}/pdf")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Pdf(
        Guid id,
        [FromQuery] string? language,
        [FromQuery] string? host,
        [FromServices] IFileStorage storage,
        [FromServices] IImageProcessor images,
        [FromServices] IInstanceSettingsRepository settings,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(storage);
        ArgumentNullException.ThrowIfNull(images);
        ArgumentNullException.ThrowIfNull(settings);
        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var definition = (await DraftOfAsync(id, cancellationToken)).ReadDefinition();
        var chosen = definition.Languages.Contains(language ?? "") ? language! : definition.DefaultLanguage;
        var theme = await SurveyThemes.ShownAsync(context, survey, cancellationToken);
        var organisation = await context.Tenants.Where(tenant => tenant.Id == survey.TenantId).Select(tenant => tenant.Name).SingleAsync(cancellationToken);
        var baseAddress = (await settings.FindAsync(cancellationToken))?.BaseAddress.TrimEnd('/') ?? $"{Request.Scheme}://{Request.Host}";
        // A photo look's photo (AWK-143): Askwerk's own pictures come from the build, the rest from storage.
        var still = definition.HeaderImage?.Asset ?? ThemeHeader.StillOf(theme);
        var duotone = definition.HeaderImage is null ? ThemeHeader.DuotoneOf(theme) : null;
        var wanted = new[] { definition.HeaderImage?.Asset, theme.HeaderImage?.Asset, theme.Background?.Image?.Asset, theme.Logo?.Asset }
            .Concat(definition.Pages.SelectMany(page => page.Questions).Select(question => question.Image?.Asset))
            .Concat(definition.Pages.SelectMany(page => page.Questions).SelectMany(question => question.Options ?? []).Select(option => option.Image?.Asset))
            .OfType<string>()
            .Select(asset => Guid.TryParse(asset, out var assetId) ? assetId : Guid.Empty)
            .Where(assetId => assetId != Guid.Empty)
            .Distinct()
            .ToList();
        var pictures = new Dictionary<string, byte[]>();

        foreach (var asset in await context.Assets.Where(row => wanted.Contains(row.Id)).ToListAsync(cancellationToken))
        {
            await using var stream = storage.OpenRead(asset.StorageKey);

            if (stream is null)
            {
                continue;
            }

            using var buffer = new MemoryStream();
            await stream.CopyToAsync(buffer, cancellationToken);

            // At most 1600 px wide, and PNG for WebP, which the PDF library cannot place.
            var width = Math.Min(asset.Width ?? 1600, 1600);
            pictures[asset.Id.ToString()] = asset.ContentType == "image/jpeg" && width == asset.Width
                ? buffer.ToArray()
                : images.Resize(buffer.ToArray(), width, asset.ContentType == "image/jpeg" ? "image/jpeg" : "image/png");
        }

        if (ThemeHeader.PictureId(still) is { } pictureId && AskwerkPictures.Find(pictureId) is { } own)
        {
            pictures[still!] = images.Still(AskwerkPictures.Image(own), 1600, duotone);
        }
        else if (duotone is not null && still is not null && pictures.TryGetValue(still, out var uploaded))
        {
            pictures[still] = images.Still(uploaded, 1600, duotone);
        }

        // The title respondents see (AWK-100), else the survey's (AWK-102); the file is named after it.
        var title = SurveyTitles.Shown(definition, chosen, survey.Title);
        var pdf = SurveyPdf.Render(definition, theme, new SurveyPdfContent(title, organisation, await SurveyLinks.PrimaryAsync(context, settings, Request, survey, cancellationToken, host), chosen, pictures));

        return File(pdf, "application/pdf", $"{title}.pdf");
    }

    /// <summary>The survey's look (W26): the tokens it is shown with, whether they are its own, and where they started.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The look; 404 when not found.</returns>
    [HttpGet("{id:guid}/look")]
    [ProducesResponseType<SurveyLookResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<SurveyLookResponse>> Look(Guid id, CancellationToken cancellationToken)
    {
        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var tokens = SurveyThemes.ToJson(await SurveyThemes.EffectiveAsync(context, survey, cancellationToken));
        var kit = await context.SurveyTemplates
            .Where(template => template.SurveyId == survey.Id)
            .Select(template => new KitResponse(
                template.Id.ToString(),
                template.Name,
                context.Surveys.Count(made => made.MadeFromTemplate == template.Id.ToString() && made.DeletedAt == null)))
            .FirstOrDefaultAsync(cancellationToken);

        return new SurveyLookResponse(tokens, survey.Look is not null, survey.LookBase, survey.ThemeId, kit, await MadeFromKitAsync(survey, cancellationToken));
    }

    /// <summary>The kit a survey was made from (W49c), while it still exists: Askwerk's by "askwerk:…", ours by id.</summary>
    private async Task<KitLink?> MadeFromKitAsync(Survey survey, CancellationToken cancellationToken)
    {
        if (survey.MadeFromTemplate is not { } templateId)
        {
            return null;
        }

        if (SystemTemplates.Find(templateId) is { } system)
        {
            return new KitLink(system.Id, system.Names.TryGetValue("en", out var english) ? english : system.Names.Values.First(), system.Names);
        }

        return Guid.TryParse(templateId, out var id)
            ? await context.SurveyTemplates.Where(template => template.Id == id).Select(template => new KitLink(template.Id.ToString(), template.Name, null)).FirstOrDefaultAsync(cancellationToken)
            : null;
    }

    /// <summary>
    /// Gives the survey its own look (W26): a look from the gallery, changed or not. Checked like a theme; errors refuse
    /// it. Not part of a version: published surveys follow at once.
    /// </summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">The tokens and the look they started from.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 with the check's findings; 403 for viewers and analysts; 404 when not found.</returns>
    [HttpPut("{id:guid}/look")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ThemeProblem>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetLook(Guid id, SetSurveyLookRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        if (ThemeTokensJson.Read(request.Tokens) is not { } tokens)
        {
            return BadRequest(new ThemeProblem("theme-checks-failed", [new ThemeIssueResponse("tokens-invalid", "error", "tokens", null, null)], System.Diagnostics.Activity.Current?.TraceId.ToHexString()));
        }

        var issues = ThemeChecks.Check(tokens);

        if (issues.Any(issue => issue.Severity == IssueSeverity.Error))
        {
            return BadRequest(new ThemeProblem(
                "theme-checks-failed",
                [.. issues.Select(issue => new ThemeIssueResponse(issue.Code, issue.Severity.ToString().ToLowerInvariant(), issue.Path, issue.Against, issue.Ratio))],
                System.Diagnostics.Activity.Current?.TraceId.ToHexString()));
        }

        survey.UseLook(JsonSerializer.Serialize(tokens, SurveyDefinitionJson.Options), request.LookBase, time.GetUtcNow());
        await AuditAsync(survey, "survey.look-changed", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Drops the survey's own look (W26): it shows with its theme, or the organisation's default, again.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for viewers and analysts; 404 when not found.</returns>
    [HttpDelete("{id:guid}/look")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DropLook(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        survey.UseTheme(survey.ThemeId, time.GetUtcNow());
        await AuditAsync(survey, "survey.look-changed", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Chooses the survey's theme, or the organisation's default with null (AWK-17, W10 B). Not part of a version.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="request">The theme.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 for an unknown theme; 403 for viewers and analysts; 404 when not found.</returns>
    [HttpPut("{id:guid}/theme")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetTheme(Guid id, SetSurveyThemeRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        // The organisation's themes, or its partner's offered ones (W52).
        if (request.ThemeId is { } themeId && !await context.Themes.AnyAsync(theme => theme.Id == themeId, cancellationToken)
            && !(await PartnerLibrary.ThemesAsync(context, cancellationToken)).Any(theme => theme.Id == themeId))
        {
            ModelState.AddModelError("themeId", "theme-not-found");
            return ValidationProblem(ModelState);
        }

        survey.UseTheme(request.ThemeId, time.GetUtcNow());
        await AuditAsync(survey, "survey.theme-chosen", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Publishes the draft after the publish checks (M3); renames become variable mappings.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="settings">Instance settings, for the link.</param>
    /// <param name="operations">Publishing, shared with the Public API (AWK-125).</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The version number and links; 409 with the findings that block it.</returns>
    [HttpPost("{id:guid}/publish")]
    [ProducesResponseType<PublishedSurveyResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<PublishProblem>(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [RefusedWhenArchived]
    public async Task<IActionResult> Publish(Guid id, [FromServices] IInstanceSettingsRepository settings, [FromServices] SurveyOperations operations, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(operations);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var survey = await FindAsync(id, cancellationToken);

        if (survey is null)
        {
            return NotFound();
        }

        var outcome = await operations.PublishAsync(survey, Actor, cancellationToken);

        if (outcome.Refusal is { } refusal)
        {
            return Conflict(new PublishProblem(refusal, outcome.Issues, System.Diagnostics.Activity.Current?.TraceId.ToHexString()));
        }

        return Ok(new PublishedSurveyResponse(outcome.Version!.Value, await SurveyLinks.OfAsync(context, settings, Request, survey, cancellationToken)));
    }

    private static string Lower<TEnum>(TEnum value)
        where TEnum : struct, Enum => value.ToString().ToLowerInvariant();

    private static SurveyDefinition? ReadDefinition(JsonElement json)
    {
        try
        {
            var definition = json.Deserialize<SurveyDefinition>(SurveyDefinitionJson.Options);

            return definition is { Languages.Count: > 0, Pages: not null } && definition.Languages.Contains(definition.DefaultLanguage) ? definition : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private ObjectResult OrganisationNotChosen() =>
        StatusCode(StatusCodes.Status409Conflict, new PublishProblem("organisation-not-chosen", [], System.Diagnostics.Activity.Current?.TraceId.ToHexString()));

    /// <summary>Null when the user may change surveys in the current organisation; otherwise the answer to give.</summary>
    /// <summary>
    /// New survey → From a file, step 1 (AWK-123, W67 B): what a LimeSurvey or Qualtrics export holds and what would
    /// change. Nothing is stored.
    /// </summary>
    /// <param name="file">The export, at most 10 MB.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>What was found; 400 at the file (file-too-large, not-a-survey-export, file-damaged, too-old, no-questions); 403 for viewers and analysts.</returns>
    [HttpPost("import/check")]
    [Consumes("multipart/form-data")]
    [ProducesResponseType<SurveyImportPreview>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> CheckImport(IFormFile file, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(file);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var (import, problem) = await ReadImportAsync(file, cancellationToken);

        return problem ?? Ok(new SurveyImportPreview(
            SourceName(import!.Source),
            import.SourceVersion,
            import.Title,
            import.Definition.Languages,
            import.Definition.Pages.Count,
            import.Questions,
            import.Taken,
            import.Simplified,
            import.LeftOut,
            Lines(import)));
    }

    /// <summary>
    /// New survey → From a file, step 2 (AWK-123, W67 B): makes the draft from the export and keeps the report as the
    /// note the designer shows until someone closes it. Nothing is published.
    /// </summary>
    /// <param name="file">The export, at most 10 MB.</param>
    /// <param name="title">The internal title; the file's title when empty.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the id; 400 at the file as for the check; 403 for viewers and analysts.</returns>
    [HttpPost("import")]
    [Consumes("multipart/form-data")]
    [ProducesResponseType<CreatedSurveyResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Import(IFormFile file, [FromForm] string? title, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(file);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var (import, problem) = await ReadImportAsync(file, cancellationToken);

        if (problem is not null)
        {
            return problem;
        }

        var now = time.GetUtcNow();
        var fileName = Path.GetFileName(file.FileName ?? "");
        fileName = fileName.Length > 200 ? fileName[..200] : fileName;
        var name = (title ?? "").Trim() is { Length: > 0 } given ? given : import!.Title is { Length: > 0 } fromFile ? fromFile : Path.GetFileNameWithoutExtension(fileName);
        name = name.Length > 200 ? name[..200] : name;
        var definition = import!.Definition;
        var (survey, draft) = Survey.Create(Guid.CreateVersion7(now), User.TenantId()!.Value, name, definition.Languages, definition.DefaultLanguage, User.UserId()!.Value, now);

        draft.ReplaceDefinition(definition, now);
        survey.DraftSaved(definition, now);
        survey.Imported(JsonSerializer.Serialize(new SurveyImportNote(SourceName(import.Source), import.SourceVersion, fileName, Lines(import)), JsonSerializerOptions.Web));

        context.Surveys.Add(survey);
        context.SurveyVersions.Add(draft);
        await AuditAsync(survey, "survey.imported", cancellationToken, JsonSerializer.Serialize(new
        {
            fileName,
            source = SourceName(import.Source),
            version = import.SourceVersion,
            questions = import.Questions,
            taken = import.Taken,
            simplified = import.Simplified,
            leftOut = import.LeftOut,
        }));
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Created($"/api/app/surveys/{survey.Id}/draft", new CreatedSurveyResponse(survey.Id));
    }

    /// <summary>Closes the note from importing (W67 C, "Done, close"): it is not shown again, for anyone.</summary>
    /// <param name="id">The survey.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for viewers and analysts; 404 when not found.</returns>
    [HttpDelete("{id:guid}/import-note")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> CloseImportNote(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await FindAsync(id, cancellationToken) is not { } survey)
        {
            return NotFound();
        }

        if (survey.CloseImportNote(time.GetUtcNow()))
        {
            await AuditAsync(survey, "survey.import-note-closed", cancellationToken);
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return NoContent();
    }

    private static string SourceName(ImportSource source) => source == ImportSource.LimeSurvey ? "limesurvey" : "qualtrics";

    private static List<SurveyImportLine> Lines(SurveyImport import) =>
        [.. import.Lines.Select(line => new SurveyImportLine(line.Question, line.Kind == ImportLineKind.Simplified ? "simplified" : "left-out", line.Code, line.Detail))];

    private async Task<(SurveyImport? Import, IActionResult? Problem)> ReadImportAsync(IFormFile file, CancellationToken cancellationToken)
    {
        IActionResult Refuse(string code) => ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]> { ["file"] = [code] }));

        if (file.Length > SurveyImporter.MaxBytes)
        {
            return (null, Refuse("file-too-large"));
        }

        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, cancellationToken);
        buffer.Position = 0;
        var result = SurveyImporter.Read(buffer, () => Guid.NewGuid().ToString());

        return result.Import is null ? (null, Refuse(result.Error ?? "not-a-survey-export")) : (result.Import, null);
    }

    private async Task<IActionResult?> RefusedAsync(CancellationToken cancellationToken)
    {
        var tenantId = User.TenantId();

        if (tenantId is null)
        {
            return OrganisationNotChosen();
        }

        var userId = User.UserId();
        var role = await context.Memberships
            .Where(membership => membership.UserId == userId && membership.TenantId == tenantId)
            .Select(membership => (TenantRole?)membership.Role)
            .FirstOrDefaultAsync(cancellationToken);

        return role is { } known && Editors.Contains(known)
            ? null
            : StatusCode(StatusCodes.Status403Forbidden, new PublishProblem("role-not-allowed", [], System.Diagnostics.Activity.Current?.TraceId.ToHexString()));
    }

    private Task<Survey?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        context.Surveys.FirstOrDefaultAsync(survey => survey.Id == id && survey.DeletedAt == null, cancellationToken);

    private Task<SurveyVersion> DraftOfAsync(Guid id, CancellationToken cancellationToken) =>
        context.SurveyVersions.SingleAsync(version => version.SurveyId == id && version.State == SurveyVersionState.Draft, cancellationToken);

    private Task<SurveyVersion?> PublishedOfAsync(Survey survey, CancellationToken cancellationToken) =>
        survey.PublishedVersion is null
            ? Task.FromResult<SurveyVersion?>(null)
            : context.SurveyVersions.FirstOrDefaultAsync(version => version.SurveyId == survey.Id && version.Number == survey.PublishedVersion, cancellationToken);

    /// <summary>One change of the survey's menu: editors only, a refusal when the state does not allow it, audited.</summary>
    private Task<IActionResult> ChangeAsync(Guid id, string action, Action<Survey> change, CancellationToken cancellationToken, Func<Survey, string?>? refusedFor = null) =>
        ChangeAsync(
            id,
            action,
            survey =>
            {
                change(survey);

                return null;
            },
            cancellationToken,
            refusedFor);

    /// <summary>The same, with the audit entry's details from the change.</summary>
    private async Task<IActionResult> ChangeAsync(Guid id, string action, Func<Survey, string?> change, CancellationToken cancellationToken, Func<Survey, string?>? refusedFor = null)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await FindAsync(id, cancellationToken) is not { } survey)
        {
            return NotFound();
        }

        if (refusedFor?.Invoke(survey) is { } code)
        {
            return StatusCode(StatusCodes.Status409Conflict, new PublishProblem(code, [], System.Diagnostics.Activity.Current?.TraceId.ToHexString()));
        }

        var diff = change(survey);
        await AuditAsync(survey, action, cancellationToken, diff);

        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>The signed-in person, as the actor of a shared survey operation.</summary>
    private SurveyActor Actor => new(AuditActorKind.User, User.UserId().ToString()!, User.UserId()!.Value);

    private Task AuditAsync(Survey survey, string action, CancellationToken cancellationToken, string? diff = null) =>
        audit.WriteAsync(
            new AuditContent(time.GetUtcNow(), survey.TenantId, AuditActorKind.User, User.UserId().ToString()!, action, "Survey", survey.Id.ToString(), diff, trace.CurrentTraceId),
            cancellationToken);
}

/// <summary>A new survey.</summary>
/// <param name="Title">Internal name.</param>
/// <param name="Languages">Languages offered.</param>
/// <param name="DefaultLanguage">One of the languages.</param>
/// <param name="TemplateId">A template to start from (AWK-17); its languages replace the ones given.</param>
public sealed record CreateSurveyRequest(string? Title, IReadOnlyList<string>? Languages, string? DefaultLanguage, string? TemplateId = null);

/// <summary>The new survey.</summary>
/// <param name="Id">Its id.</param>
public sealed record CreatedSurveyResponse(Guid Id);

/// <summary>A survey's new title.</summary>
/// <param name="Title">The internal title.</param>
public sealed record RenameSurveyRequest(string? Title);

/// <summary>What the survey's bar and tabs show (AWK-29).</summary>
/// <param name="Id">The survey.</param>
/// <param name="Title">The internal title.</param>
/// <param name="Status">draft, published, closed or archived.</param>
/// <param name="PublishedVersion">The latest published version.</param>
/// <param name="HasChanges">Whether the draft differs from the published version.</param>
/// <param name="Languages">The draft's languages.</param>
/// <param name="Responses">Responses so far.</param>
/// <param name="Participants">People invited.</param>
/// <param name="ClosesAt">The closing date (UTC), if any (W24).</param>
/// <param name="TimeZone">The instance's time zone the closing date is entered and shown in.</param>
/// <param name="OneResponsePerPerson">Whether a browser that finished may not answer again.</param>
/// <param name="TemplateId">Set when this survey is where a template is edited (W32): no publishing, no results.</param>
/// <param name="PublishedAt">When the version now published was published (UTC); null for a draft (W57).</param>
/// <param name="PublishedBy">Who published it last, by name; null when not known (AWK-93).</param>
/// <param name="Closed">The last time it was closed by hand, and by whom (AWK-93).</param>
/// <param name="Archived">The last time it was archived, and by whom (AWK-93).</param>
/// <param name="Anonymous">Whether responses are anonymous (W65, AWK-113).</param>
public sealed record SurveySummaryResponse(Guid Id, string Title, string Status, int? PublishedVersion, bool HasChanges, IReadOnlyList<string> Languages, int Responses, int Participants, DateTimeOffset? ClosesAt, string TimeZone, bool OneResponsePerPerson, string? TemplateId = null, DateTimeOffset? PublishedAt = null, string? PublishedBy = null, SurveyChange? Closed = null, SurveyChange? Archived = null, bool Anonymous = false);

/// <summary>Anonymous responses on or off (W65, AWK-113).</summary>
/// <param name="On">On or off.</param>
public sealed record SetAnonymousRequest(bool On);

/// <summary>A change of a survey's state from its audit log (AWK-93).</summary>
/// <param name="At">When (UTC).</param>
/// <param name="By">Who, by name; null for an automatic change or a person since removed.</param>
public sealed record SurveyChange(DateTimeOffset At, string? By);

/// <summary>A survey's closing date (W24).</summary>
/// <param name="ClosesAt">Local date and time in the instance's time zone, e.g. 2026-10-31T18:00; null for none.</param>
public sealed record SetClosingDateRequest(string? ClosesAt);

/// <summary>One response per person on or off (W24).</summary>
/// <param name="On">On or off.</param>
public sealed record SetOneResponseRequest(bool On);

/// <summary>One page of the survey list.</summary>
/// <param name="Items">Surveys, last changed first.</param>
/// <param name="Counts">Surveys per status filter: all, draft, published, closed.</param>
/// <param name="Total">How many surveys match the status and search.</param>
/// <param name="Demos">How many demo surveys the organisation has (W48, AWK-78), shown or not: the list offers its switch while there is one.</param>
public sealed record SurveyListResponse(IReadOnlyList<SurveyListItem> Items, IReadOnlyDictionary<string, int> Counts, int Total, int Demos = 0);

/// <summary>One row of the survey list (W6).</summary>
/// <param name="Id">The survey.</param>
/// <param name="Title">Internal name.</param>
/// <param name="Status">draft, published, closed or archived.</param>
/// <param name="PublishedVersion">Latest published version, if any.</param>
/// <param name="HasChanges">Whether the draft differs from the published version.</param>
/// <param name="Languages">Languages of the draft.</param>
/// <param name="CreatedBy">Name of the person who created it.</param>
/// <param name="UpdatedAt">Last change (UTC).</param>
/// <param name="Responses">Responses so far, complete and partial (AWK-24).</param>
/// <param name="Front">With cards=true: the front page a card draws (W32).</param>
/// <param name="IsDemo">One of Askwerk's demo surveys (W48, AWK-78).</param>
public sealed record SurveyListItem(Guid Id, string Title, string Status, int? PublishedVersion, bool HasChanges, IReadOnlyList<string> Languages, string CreatedBy, DateTimeOffset UpdatedAt, int Responses, SurveyFront? Front = null, bool IsDemo = false);

/// <summary>The draft the designer edits.</summary>
/// <param name="SurveyId">The survey.</param>
/// <param name="Title">Internal name.</param>
/// <param name="VersionNumber">Number the draft gets when published.</param>
/// <param name="Definition">The draft definition.</param>
/// <param name="Published">The last published definition, if any.</param>
/// <param name="ThemeId">The survey's theme; null for the organisation's default (AWK-17).</param>
/// <param name="ImportNote">What the import from another tool said (AWK-123), until someone closes it.</param>
public sealed record SurveyDraftResponse(Guid SurveyId, string Title, int VersionNumber, JsonElement Definition, JsonElement? Published, Guid? ThemeId, SurveyImportNote? ImportNote = null);

/// <summary>What a survey file holds and what changes when it is imported (AWK-123, W67 B).</summary>
/// <param name="Source">limesurvey or qualtrics.</param>
/// <param name="Version">The tool's major version when the file says it ("6"), else empty.</param>
/// <param name="Title">The survey's title in the file.</param>
/// <param name="Languages">Its languages, the default first.</param>
/// <param name="Pages">Pages it becomes.</param>
/// <param name="Questions">Questions in the file.</param>
/// <param name="Taken">Questions taken over as they were.</param>
/// <param name="Simplified">Questions taken over simplified.</param>
/// <param name="LeftOut">Questions left out.</param>
/// <param name="Lines">One line per thing simplified or left out.</param>
public sealed record SurveyImportPreview(string Source, string Version, string Title, IReadOnlyList<string> Languages, int Pages, int Questions, int Taken, int Simplified, int LeftOut, IReadOnlyList<SurveyImportLine> Lines);

/// <summary>One line of the import report; the app writes the sentence from the code.</summary>
/// <param name="Question">The question's variable; null for the survey as a whole.</param>
/// <param name="Kind">simplified or left-out.</param>
/// <param name="Code">What happened, e.g. dual-scale-first-scale.</param>
/// <param name="Detail">The name in the file when the sentence needs it, e.g. the original code or type.</param>
public sealed record SurveyImportLine(string? Question, string Kind, string Code, string? Detail);

/// <summary>The note a survey keeps from its import until someone closes it (W67 C).</summary>
/// <param name="Source">limesurvey or qualtrics.</param>
/// <param name="Version">The tool's major version, or empty.</param>
/// <param name="FileName">The file it came from.</param>
/// <param name="Lines">What was simplified or left out.</param>
public sealed record SurveyImportNote(string Source, string Version, string FileName, IReadOnlyList<SurveyImportLine> Lines);

/// <summary>A draft to save.</summary>
/// <param name="Definition">The definition (packages/schema format).</param>
public sealed record SaveDraftRequest(JsonElement Definition);

/// <summary>The published version.</summary>
/// <param name="VersionNumber">Its number.</param>
/// <param name="Links">Where respondents answer it.</param>
public sealed record PublishedSurveyResponse(int VersionNumber, IReadOnlyList<SurveyLinkResponse> Links);

/// <summary>A link to the survey (AWK-7).</summary>
/// <param name="Kind">system (the instance's address) or domain (a verified domain of the organisation).</param>
/// <param name="Hostname">The address's host.</param>
/// <param name="IsPrimary">Whether it is the organisation's primary address.</param>
/// <param name="Url">The link, /s/{code}.</param>
public sealed record SurveyLinkResponse(string Kind, string Hostname, bool IsPrimary, string Url);

/// <summary>Where a survey is answered.</summary>
/// <param name="Code">Its short code.</param>
/// <param name="Links">Its links, the primary first.</param>
public sealed record SurveyLinksResponse(string Code, IReadOnlyList<SurveyLinkResponse> Links);

/// <summary>Why a survey change was refused.</summary>
/// <param name="Code">publish-checks-failed, role-not-allowed, organisation-not-chosen or archived (AWK-95).</param>
/// <param name="Issues">The findings of the publish checks.</param>
/// <param name="TraceId">Reference for support.</param>
public sealed record PublishProblem(string Code, IReadOnlyList<PublishIssue> Issues, string? TraceId);

/// <summary>One finding of the publish checks.</summary>
/// <param name="Code">Stable code.</param>
/// <param name="Severity">error or warning.</param>
/// <param name="Path">Slash path into the definition.</param>
/// <param name="Language">The language concerned, if any.</param>
public sealed record PublishIssue(string Code, string Severity, string Path, string? Language);

/// <summary>The theme a survey uses.</summary>
/// <param name="ThemeId">A theme of the organisation, or null for the default.</param>
public sealed record SetSurveyThemeRequest(Guid? ThemeId);

/// <summary>The survey's look (W26).</summary>
/// <param name="Tokens">The tokens it is shown with (packages/schema/src/theme.ts).</param>
/// <param name="Own">Whether they are the survey's own look; otherwise its theme's or the organisation's default.</param>
/// <param name="LookBase">The look its own look started from: "preset:konfetti" or "theme:{id}".</param>
/// <param name="ThemeId">The survey's theme, if it picked one.</param>
/// <param name="Kit">Set when the survey is where a kit is edited (W49c): the kit picks a theme instead of a look.</param>
/// <param name="MadeFromKit">The kit the survey was made from, while it exists (W49c).</param>
public sealed record SurveyLookResponse(JsonElement Tokens, bool Own, string? LookBase, Guid? ThemeId, KitResponse? Kit = null, KitLink? MadeFromKit = null);

/// <summary>A kit being edited (W49c).</summary>
/// <param name="Id">The template id.</param>
/// <param name="Name">Its name.</param>
/// <param name="SurveysMade">How many surveys, not deleted, were made from it.</param>
public sealed record KitResponse(string Id, string Name, int SurveysMade);

/// <summary>The kit a survey was made from (W49c).</summary>
/// <param name="Id">"askwerk:…" or the organisation's template id.</param>
/// <param name="Name">Its name; Askwerk's in English.</param>
/// <param name="Names">Askwerk's kits: the name per language.</param>
public sealed record KitLink(string Id, string Name, IReadOnlyDictionary<string, string>? Names);

/// <summary>The survey's own look (W26).</summary>
/// <param name="Tokens">Theme tokens (packages/schema/src/theme.ts).</param>
/// <param name="LookBase">The look it started from: "preset:konfetti" or "theme:{id}"; optional.</param>
public sealed record SetSurveyLookRequest(JsonElement Tokens, string? LookBase);
