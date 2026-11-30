// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.Json;
using Askwerk.Api.App.Jobs;
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Setup;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Domain.Integrations;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Deliveries;

/// <summary>
/// File deliveries (W49, AWK-105): Organisation → Connections → File deliveries. Askwerk makes the answers or the
/// personal links as files and delivers them by SFTP or email, or fetches lists of people from SFTP, on a schedule.
/// Owners and admins only; every change is audited; the SFTP secret is stored encrypted and never shown again.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/file-deliveries")]
public sealed class FileDeliveriesController(
    AskwerkDbContext context,
    ISecretProtector secrets,
    IInstanceSettingsRepository settings,
    IAuditWriter audit,
    IUnitOfWork unitOfWork,
    JobRunner jobs,
    TimeProvider time,
    ITraceContext trace) : ControllerBase
{
    /// <summary>The organisation's file deliveries, newest first.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The deliveries; 403 role-not-allowed.</returns>
    [HttpGet]
    [ProducesResponseType<FileDeliveryList>(StatusCodes.Status200OK)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        var deliveries = await context.FileDeliveries.AsNoTracking().OrderByDescending(row => row.CreatedAt).ToListAsync(cancellationToken);

        return Ok(new FileDeliveryList(await ViewsAsync(deliveries, cancellationToken)));
    }

    /// <summary>One file delivery with its last runs.</summary>
    /// <param name="id">The delivery.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The delivery; 403; 404.</returns>
    [HttpGet("{id:guid}")]
    [ProducesResponseType<FileDeliveryDetail>(StatusCodes.Status200OK)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Get(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.FileDeliveries.AsNoTracking().FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } delivery)
        {
            return NotFound(new FileDeliveryProblem("delivery-not-found"));
        }

        var runs = await context.FileDeliveryRuns.AsNoTracking().Where(row => row.DeliveryId == id).OrderByDescending(row => row.At).Take(FileDeliveryRun.Kept).ToListAsync(cancellationToken);

        return Ok(new FileDeliveryDetail((await ViewsAsync([delivery], cancellationToken))[0], [.. runs.Select(run => new FileDeliveryRunView(run.At, run.Status, run.Test, run.Rows, run.FileName, run.Message))]));
    }

    /// <summary>Creates a file delivery and plans its first run.</summary>
    /// <param name="request">What, where and when; the SFTP secret, if any.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the delivery; 400 at the field; 403; 409 deliveries-too-many.</returns>
    [HttpPost]
    [ProducesResponseType<FileDeliveryView>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Create(FileDeliveryRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.FileDeliveries.CountAsync(cancellationToken) >= FileDelivery.MaxPerOrganisation)
        {
            return Conflict(new FileDeliveryProblem("deliveries-too-many"));
        }

        if (await SettingsOfAsync(request, cancellationToken) is not { } chosen)
        {
            return Invalid("surveyId", "survey-not-found");
        }

        var now = time.GetUtcNow();
        FileDelivery delivery;

        try
        {
            delivery = FileDelivery.Create(Guid.CreateVersion7(now), User.TenantId()!.Value, chosen, User.UserId()!.Value, now);
        }
        catch (DomainValidationException invalid)
        {
            return Invalid(invalid.Field, invalid.Code);
        }

        if (!string.IsNullOrWhiteSpace(request.Secret))
        {
            delivery.SetSecret(secrets.Protect(request.Secret.Trim()));
        }

        context.FileDeliveries.Add(delivery);
        FileDeliveryPlans.Plan(context, delivery, await TimeZoneAsync(cancellationToken), now);
        await AuditAsync(delivery, "file-delivery.created", Describe(delivery), cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, (await ViewsAsync([delivery], cancellationToken))[0]);
    }

    /// <summary>Changes a file delivery; its plan starts again.</summary>
    /// <param name="id">The delivery.</param>
    /// <param name="request">What, where and when; a new SFTP secret, if any (empty keeps the old one).</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The delivery; 400; 403; 404.</returns>
    [HttpPut("{id:guid}")]
    [ProducesResponseType<FileDeliveryView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Change(Guid id, FileDeliveryRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.FileDeliveries.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } delivery)
        {
            return NotFound(new FileDeliveryProblem("delivery-not-found"));
        }

        if (await SettingsOfAsync(request, cancellationToken) is not { } chosen)
        {
            return Invalid("surveyId", "survey-not-found");
        }

        try
        {
            delivery.Change(chosen);
        }
        catch (DomainValidationException invalid)
        {
            return Invalid(invalid.Field, invalid.Code);
        }

        if (!string.IsNullOrWhiteSpace(request.Secret))
        {
            delivery.SetSecret(secrets.Protect(request.Secret.Trim()));
        }

        FileDeliveryPlans.Plan(context, delivery, await TimeZoneAsync(cancellationToken), time.GetUtcNow());
        await AuditAsync(delivery, "file-delivery.changed", Describe(delivery), cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok((await ViewsAsync([delivery], cancellationToken))[0]);
    }

    /// <summary>Sends a test file now (or, for people in, looks into the folder); moves nothing on.</summary>
    /// <param name="id">The delivery.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>202; the result shows on the delivery as its last run; 403; 404.</returns>
    [HttpPost("{id:guid}/test")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Test(Guid id, CancellationToken cancellationToken) => StartAsync(id, test: true, cancellationToken);

    /// <summary>Runs the delivery now, as if it were planned; the plan stays as it is.</summary>
    /// <param name="id">The delivery.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>202; 403; 404.</returns>
    [HttpPost("{id:guid}/run")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Run(Guid id, CancellationToken cancellationToken) => StartAsync(id, test: false, cancellationToken);

    /// <summary>Pauses the delivery, or lets it run again.</summary>
    /// <param name="id">The delivery.</param>
    /// <param name="request">Whether it is paused.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The delivery; 403; 404.</returns>
    [HttpPut("{id:guid}/paused")]
    [ProducesResponseType<FileDeliveryView>(StatusCodes.Status200OK)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Pause(Guid id, FileDeliveryPauseRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.FileDeliveries.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } delivery)
        {
            return NotFound(new FileDeliveryProblem("delivery-not-found"));
        }

        var now = time.GetUtcNow();
        delivery.Pause(request.Paused, now);
        FileDeliveryPlans.Plan(context, delivery, await TimeZoneAsync(cancellationToken), now);
        await AuditAsync(delivery, request.Paused ? "file-delivery.paused" : "file-delivery.resumed", delivery.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok((await ViewsAsync([delivery], cancellationToken))[0]);
    }

    /// <summary>Trusts the SFTP server's new key: forgets the pinned one, so the next connection pins it again.</summary>
    /// <param name="id">The delivery.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The delivery; 403; 404.</returns>
    [HttpPost("{id:guid}/trust-new-key")]
    [ProducesResponseType<FileDeliveryView>(StatusCodes.Status200OK)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> TrustNewKey(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.FileDeliveries.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } delivery)
        {
            return NotFound(new FileDeliveryProblem("delivery-not-found"));
        }

        var old = delivery.SftpHostKey;
        delivery.ForgetHostKey();
        await AuditAsync(delivery, "file-delivery.key-trusted", $"forgot {old}", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return Ok((await ViewsAsync([delivery], cancellationToken))[0]);
    }

    /// <summary>Deletes a file delivery with its runs.</summary>
    /// <param name="id">The delivery.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403; 404.</returns>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<FileDeliveryProblem>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.FileDeliveries.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } delivery)
        {
            return NotFound(new FileDeliveryProblem("delivery-not-found"));
        }

        context.FileDeliveries.Remove(delivery);
        await AuditAsync(delivery, "file-delivery.deleted", delivery.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    private async Task<IActionResult> StartAsync(Guid id, bool test, CancellationToken cancellationToken)
    {
        if (await RefusedAsync(cancellationToken) is { } refused)
        {
            return refused;
        }

        if (await context.FileDeliveries.FirstOrDefaultAsync(row => row.Id == id, cancellationToken) is not { } delivery)
        {
            return NotFound(new FileDeliveryProblem("delivery-not-found"));
        }

        var now = time.GetUtcNow();
        JobRunner.Enqueue(context, delivery.TenantId, FileDeliveryPlans.JobKind, new FileDeliveryPayload(delivery.Id, delivery.Revision, Manual: true, Test: test), now, now);
        await AuditAsync(delivery, test ? "file-delivery.tested" : "file-delivery.run", delivery.Name, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        jobs.Nudge();

        return Accepted();
    }

    private async Task<FileDeliverySettings?> SettingsOfAsync(FileDeliveryRequest request, CancellationToken cancellationToken)
    {
        if (request.SurveyId is not { } surveyId || !await context.Surveys.AnyAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken))
        {
            return null;
        }

        TimeOnly? dailyAt = TimeOnly.TryParseExact(request.DailyAt ?? "", "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var at) ? at : null;

        return new FileDeliverySettings(
            request.Name ?? "",
            request.Kind ?? "",
            surveyId,
            request.Format ?? "csv",
            request.Layout,
            request.Values,
            request.Language,
            request.SendInvitations ?? false,
            request.Target ?? "",
            request.SftpHost,
            request.SftpPort ?? 22,
            request.SftpUser,
            request.SftpFolder,
            request.EmailTo,
            request.Schedule ?? "",
            dailyAt);
    }

    private async Task<List<FileDeliveryView>> ViewsAsync(List<FileDelivery> deliveries, CancellationToken cancellationToken)
    {
        var surveyIds = deliveries.Select(row => row.SurveyId).Distinct().ToList();
        var titles = await context.Surveys.AsNoTracking().Where(row => surveyIds.Contains(row.Id)).ToDictionaryAsync(row => row.Id, row => row.Title, cancellationToken);
        var timeZone = await TimeZoneAsync(cancellationToken);
        var now = time.GetUtcNow();

        return [.. deliveries.Select(row => new FileDeliveryView(
            row.Id,
            row.Name,
            row.Kind,
            row.SurveyId,
            titles.GetValueOrDefault(row.SurveyId, ""),
            row.Format,
            row.Layout,
            row.Values,
            row.Language,
            row.SendInvitations,
            row.Target,
            row.SftpHost,
            row.SftpPort,
            row.SftpUser,
            row.SftpFolder,
            row.SftpSecret is not null,
            row.SftpHostKey,
            row.EmailTo,
            row.Schedule,
            row.DailyAt?.ToString("HH:mm", CultureInfo.InvariantCulture),
            row.PausedAt is not null,
            row.PausedAt is null ? row.NextRun(now, timeZone) : null,
            row.LastRunAt,
            row.LastStatus,
            row.LastMessage))];
    }

    private async Task<TimeZoneInfo> TimeZoneAsync(CancellationToken cancellationToken) =>
        FileDeliveryPlans.TimeZone((await settings.FindAsync(cancellationToken))?.TimeZone);

    private static string Describe(FileDelivery delivery) =>
        JsonSerializer.Serialize(new { delivery.Name, delivery.Kind, delivery.Format, delivery.Target, delivery.SftpHost, delivery.SftpFolder, delivery.EmailTo, delivery.Schedule });

    private BadRequestObjectResult Invalid(string field, string code) =>
        BadRequest(new ValidationProblemDetails(new Dictionary<string, string[]> { [field] = [code] }));

    private Task AuditAsync(FileDelivery delivery, string action, string details, CancellationToken cancellationToken) =>
        audit.WriteAsync(new AuditContent(time.GetUtcNow(), delivery.TenantId, AuditActorKind.User, User.UserId().ToString(), action, "FileDelivery", delivery.Id.ToString(), details, trace.CurrentTraceId), cancellationToken);

    private async Task<IActionResult?> RefusedAsync(CancellationToken cancellationToken)
    {
        var tenantId = User.TenantId();
        var userId = User.UserId();
        var role = await context.Memberships
            .Where(membership => membership.UserId == userId && membership.TenantId == tenantId)
            .Select(membership => (TenantRole?)membership.Role)
            .FirstOrDefaultAsync(cancellationToken);

        return role is TenantRole.Owner or TenantRole.Admin ? null : StatusCode(StatusCodes.Status403Forbidden, new FileDeliveryProblem("role-not-allowed"));
    }
}

/// <summary>What, where and when for a file delivery.</summary>
/// <param name="Name">What the organisation calls it.</param>
/// <param name="Kind">answers, links or people.</param>
/// <param name="SurveyId">The survey.</param>
/// <param name="Format">csv or excel (answers; links are always a ZIP with a CSV and QR codes).</param>
/// <param name="Layout">wide (one row per response) or long (one row per answer).</param>
/// <param name="Values">labels, codes or both.</param>
/// <param name="Language">The language of labels.</param>
/// <param name="SendInvitations">People in: send invitation emails; otherwise links only.</param>
/// <param name="Target">sftp or email (people in: sftp only).</param>
/// <param name="SftpHost">SFTP host.</param>
/// <param name="SftpPort">SFTP port (22 when empty).</param>
/// <param name="SftpUser">SFTP user.</param>
/// <param name="SftpFolder">SFTP folder.</param>
/// <param name="Secret">SFTP password or private key; stored encrypted, never shown again; empty keeps the old one.</param>
/// <param name="EmailTo">Email address.</param>
/// <param name="Schedule">hourly, daily or soon.</param>
/// <param name="DailyAt">HH:mm for daily, in the installation's time zone.</param>
public sealed record FileDeliveryRequest(
    string? Name,
    string? Kind,
    Guid? SurveyId,
    string? Format,
    string? Layout,
    string? Values,
    string? Language,
    bool? SendInvitations,
    string? Target,
    string? SftpHost,
    int? SftpPort,
    string? SftpUser,
    string? SftpFolder,
    string? Secret,
    string? EmailTo,
    string? Schedule,
    string? DailyAt);

/// <summary>Pausing a delivery.</summary>
/// <param name="Paused">Whether it is paused.</param>
public sealed record FileDeliveryPauseRequest(bool Paused);

/// <summary>A file delivery as the screen shows it; never its secret.</summary>
/// <param name="Id">Id.</param>
/// <param name="Name">Name.</param>
/// <param name="Kind">answers, links or people.</param>
/// <param name="SurveyId">The survey.</param>
/// <param name="SurveyTitle">The survey's name.</param>
/// <param name="Format">csv or excel.</param>
/// <param name="Layout">wide or long.</param>
/// <param name="Values">labels, codes or both.</param>
/// <param name="Language">Labels' language.</param>
/// <param name="SendInvitations">People in sends invitation emails.</param>
/// <param name="Target">sftp or email.</param>
/// <param name="SftpHost">SFTP host.</param>
/// <param name="SftpPort">SFTP port.</param>
/// <param name="SftpUser">SFTP user.</param>
/// <param name="SftpFolder">SFTP folder.</param>
/// <param name="HasSecret">Whether a password or key is set.</param>
/// <param name="HostKey">The pinned host key fingerprint.</param>
/// <param name="EmailTo">Email address.</param>
/// <param name="Schedule">hourly, daily or soon.</param>
/// <param name="DailyAt">HH:mm.</param>
/// <param name="Paused">Whether it is paused.</param>
/// <param name="NextRunAt">The next planned run (UTC).</param>
/// <param name="LastRunAt">The last run (UTC).</param>
/// <param name="LastStatus">ok, nothing, warning or failed.</param>
/// <param name="LastMessage">What the last run did.</param>
public sealed record FileDeliveryView(
    Guid Id,
    string Name,
    string Kind,
    Guid SurveyId,
    string SurveyTitle,
    string Format,
    string? Layout,
    string? Values,
    string? Language,
    bool SendInvitations,
    string Target,
    string? SftpHost,
    int SftpPort,
    string? SftpUser,
    string? SftpFolder,
    bool HasSecret,
    string? HostKey,
    string? EmailTo,
    string Schedule,
    string? DailyAt,
    bool Paused,
    DateTimeOffset? NextRunAt,
    DateTimeOffset? LastRunAt,
    string? LastStatus,
    string? LastMessage);

/// <summary>A run of a delivery.</summary>
/// <param name="At">When (UTC).</param>
/// <param name="Status">ok, nothing, warning or failed.</param>
/// <param name="Test">Whether it was a test.</param>
/// <param name="Rows">Rows or people moved.</param>
/// <param name="FileName">The file.</param>
/// <param name="Message">What it did.</param>
public sealed record FileDeliveryRunView(DateTimeOffset At, string Status, bool Test, int Rows, string? FileName, string Message);

/// <summary>The deliveries.</summary>
/// <param name="Items">Newest first.</param>
public sealed record FileDeliveryList(IReadOnlyList<FileDeliveryView> Items);

/// <summary>A delivery with its runs.</summary>
/// <param name="Delivery">The delivery.</param>
/// <param name="Runs">The last runs, newest first.</param>
public sealed record FileDeliveryDetail(FileDeliveryView Delivery, IReadOnlyList<FileDeliveryRunView> Runs);

/// <summary>Why a request was refused.</summary>
/// <param name="Code">role-not-allowed, delivery-not-found or deliveries-too-many.</param>
public sealed record FileDeliveryProblem(string Code);
