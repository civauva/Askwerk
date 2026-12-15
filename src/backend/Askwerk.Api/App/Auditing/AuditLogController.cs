// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Auditing;

/// <summary>
/// Administration → Audit log (W64, AWK-112): the organisation's log for its owners and admins. Read with the
/// request's connection, so row-level security keeps it to the organisation's own chain.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/audit")]
public sealed class AuditLogController(AskwerkDbContext context, AuditChecker checker, IAuditWriter audit, IUnitOfWork unitOfWork, TimeProvider time, ITraceContext trace) : ControllerBase
{
    /// <summary>One page of the log, newest first.</summary>
    /// <param name="q">Search in names and items.</param>
    /// <param name="actor">One actor as kind:id, from the page's actors.</param>
    /// <param name="kind">people, surveys, results, settings or integrations.</param>
    /// <param name="from">Not before.</param>
    /// <param name="to">Before.</param>
    /// <param name="before">The page's next, for more.</param>
    /// <param name="lang">de or en.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page; 403 for members who are not owners or admins.</returns>
    [HttpGet]
    [ProducesResponseType<AuditPageResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Get(string? q, string? actor, string? kind, DateTimeOffset? from, DateTimeOffset? to, long? before, string? lang, CancellationToken cancellationToken)
    {
        if (await TenantAsync(cancellationToken) is not { } tenantId)
        {
            return Forbid();
        }

        var check = await context.AuditChecks.AsNoTracking().FirstOrDefaultAsync(row => row.TenantId == tenantId, cancellationToken);

        return Ok(await new AuditLogPages(context, tenantId).PageAsync(new AuditQuery(q, actor, kind, from, to, before, lang ?? "en"), check, cancellationToken));
    }

    /// <summary>The filtered log as a file; the export is itself an entry.</summary>
    /// <param name="format">csv or json.</param>
    /// <param name="q">Search.</param>
    /// <param name="actor">One actor.</param>
    /// <param name="kind">One kind.</param>
    /// <param name="from">Not before.</param>
    /// <param name="to">Before.</param>
    /// <param name="lang">de or en.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The file; 400 for another format; 403.</returns>
    [HttpGet("export")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Export(string? format, string? q, string? actor, string? kind, DateTimeOffset? from, DateTimeOffset? to, string? lang, CancellationToken cancellationToken)
    {
        if (await TenantAsync(cancellationToken) is not { } tenantId)
        {
            return Forbid();
        }

        if (format is not ("csv" or "json"))
        {
            return BadRequest();
        }

        var query = new AuditQuery(q, actor, kind, from, to, null, lang ?? "en");
        var entries = await new AuditLogPages(context, tenantId).AllAsync(query, cancellationToken);
        await audit.WriteAsync(new AuditContent(time.GetUtcNow(), tenantId, AuditActorKind.User, User.UserId().ToString(), "audit.exported", "Tenant", tenantId.ToString(), AuditLogFiles.Diff(format, query, entries.Count), trace.CurrentTraceId), cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return AuditLogFiles.File(this, format, entries, query.Language, time.GetUtcNow());
    }

    /// <summary>Checks the organisation's log now.</summary>
    /// <param name="cancellationToken">Cancels the check.</param>
    /// <returns>The check; 403.</returns>
    [HttpPost("verify")]
    [ProducesResponseType<AuditCheckResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Verify(CancellationToken cancellationToken)
    {
        if (await TenantAsync(cancellationToken) is not { } tenantId)
        {
            return Forbid();
        }

        return Ok(AuditLogPages.Check(await checker.CheckAsync(tenantId, cancellationToken)));
    }

    /// <summary>The session's organisation when the person is its owner or admin.</summary>
    private async Task<Guid?> TenantAsync(CancellationToken cancellationToken)
    {
        var tenantId = User.TenantId();
        var userId = User.UserId();

        return tenantId is { } id && await context.Memberships.AnyAsync(row => row.TenantId == id && row.UserId == userId && (row.Role == TenantRole.Owner || row.Role == TenantRole.Admin), cancellationToken)
            ? id
            : null;
    }
}

/// <summary>
/// Administration → This Askwerk → Audit log (W64, AWK-112): the installation's own log (setup, organisations,
/// administrators, settings, backups, sign-ins) for installation administrators. The app role cannot read that
/// chain (AWK-109); it is read with the owner's connection.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/installation/audit")]
public sealed class InstallationAuditLogController(AskwerkDbContext context, AskwerkSettings askwerk, AuditChecker checker, TimeProvider time, ITraceContext trace) : ControllerBase
{
    /// <summary>One page of the installation's log, newest first.</summary>
    /// <param name="q">Search in names and items.</param>
    /// <param name="actor">One actor as kind:id.</param>
    /// <param name="kind">One kind.</param>
    /// <param name="from">Not before.</param>
    /// <param name="to">Before.</param>
    /// <param name="before">The page's next, for more.</param>
    /// <param name="lang">de or en.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page; 403 for everyone but installation administrators.</returns>
    [HttpGet]
    [ProducesResponseType<AuditPageResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Get(string? q, string? actor, string? kind, DateTimeOffset? from, DateTimeOffset? to, long? before, string? lang, CancellationToken cancellationToken)
    {
        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var check = await owner.AuditChecks.AsNoTracking().FirstOrDefaultAsync(row => row.TenantId == null, cancellationToken);

        return Ok(await new AuditLogPages(owner, null).PageAsync(new AuditQuery(q, actor, kind, from, to, before, lang ?? "en"), check, cancellationToken));
    }

    /// <summary>The filtered installation log as a file; the export is itself an entry.</summary>
    /// <param name="format">csv or json.</param>
    /// <param name="q">Search.</param>
    /// <param name="actor">One actor.</param>
    /// <param name="kind">One kind.</param>
    /// <param name="from">Not before.</param>
    /// <param name="to">Before.</param>
    /// <param name="lang">de or en.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The file; 400; 403.</returns>
    [HttpGet("export")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Export(string? format, string? q, string? actor, string? kind, DateTimeOffset? from, DateTimeOffset? to, string? lang, CancellationToken cancellationToken)
    {
        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        if (format is not ("csv" or "json"))
        {
            return BadRequest();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var query = new AuditQuery(q, actor, kind, from, to, null, lang ?? "en");
        var entries = await new AuditLogPages(owner, null).AllAsync(query, cancellationToken);
        await new EfAuditWriter(owner).WriteAsync(new AuditContent(time.GetUtcNow(), null, AuditActorKind.User, User.UserId().ToString(), "audit.exported", "Instance", "installation", AuditLogFiles.Diff(format, query, entries.Count), trace.CurrentTraceId), cancellationToken);
        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);

        return AuditLogFiles.File(this, format, entries, query.Language, time.GetUtcNow());
    }

    /// <summary>Checks the installation's log now.</summary>
    /// <param name="cancellationToken">Cancels the check.</param>
    /// <returns>The check; 403.</returns>
    [HttpPost("verify")]
    [ProducesResponseType<AuditCheckResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Verify(CancellationToken cancellationToken)
    {
        if (!await IsAdminAsync(cancellationToken))
        {
            return Forbid();
        }

        return Ok(AuditLogPages.Check(await checker.CheckAsync(null, cancellationToken)));
    }

    private async Task<bool> IsAdminAsync(CancellationToken cancellationToken)
    {
        var userId = User.UserId();

        return userId is not null && await context.Users.AnyAsync(user => user.Id == userId && user.IsInstallationAdmin && user.DeactivatedAt == null, cancellationToken);
    }
}

/// <summary>The export's file and the details its own entry records.</summary>
internal static class AuditLogFiles
{
    /// <summary>The format, the filters and how many entries went out.</summary>
    public static string Diff(string format, AuditQuery query, int entries) =>
        JsonSerializer.Serialize(new { format, entries, query.Q, query.Actor, query.Kind, query.From, query.To }, JsonSerializerOptions.Web);

    /// <summary>audit-log-2026-12-09.csv or .json.</summary>
    public static FileContentResult File(ControllerBase controller, string format, IReadOnlyList<(AuditItem Item, AuditLogRow Row)> entries, string language, DateTimeOffset now)
    {
        var name = $"audit-log-{now:yyyy-MM-dd}.{format}";

        return format == "csv"
            ? controller.File(AuditLogPages.Csv(entries, language), "text/csv; charset=utf-8", name)
            : controller.File(AuditLogPages.Json(entries), "application/json", name);
    }
}
