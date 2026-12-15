// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Setup;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Organisation;

/// <summary>
/// Administration → Organisation (AWK-38, W29): the organisation chosen in the session. Every member reads it; owners
/// and admins rename it and change its short name; owners hand ownership on and delete it.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/organisation")]
public sealed class OrganisationController(AskwerkDbContext context, ITenantRepository tenants, IInstanceSettingsRepository instance, TenantStates states, IAuditWriter audit, IUnitOfWork unitOfWork, TimeProvider time, ITraceContext trace, Askwerk.Api.App.Partners.PartnerTeam team) : ControllerBase
{
    /// <summary>The organisation: name, short name, size, and the installation's time zone.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The organisation; 409 organisation-not-chosen.</returns>
    [HttpGet]
    [ProducesResponseType<OrganisationDetails>(StatusCodes.Status200OK)]
    [ProducesResponseType<OrganisationProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (await TenantAsync(cancellationToken) is not { } tenant)
        {
            return Conflict(new OrganisationProblem("organisation-not-chosen"));
        }

        var role = await RoleAsync(tenant.Id, cancellationToken);

        return Ok(new OrganisationDetails(
            tenant.Id,
            tenant.Name,
            tenant.Slug,
            tenant.CreatedAt,
            await context.Memberships.CountAsync(membership => membership.TenantId == tenant.Id, cancellationToken),
            await context.Surveys.CountAsync(survey => survey.DeletedAt == null, cancellationToken),
            role?.ToString().ToLowerInvariant() ?? "viewer",
            (await instance.FindAsync(cancellationToken))?.TimeZone ?? "UTC",
            await PartnerLibrary.ContactsOnAsync(context, cancellationToken),
            tenant.PartnerId is null ? null : (await PartnerLibrary.PartnersOfMyOrganisationsAsync(context, cancellationToken)).FirstOrDefault(row => row.TenantId == tenant.Id)?.PartnerName ?? "",
            tenant.IsPartner,
            tenant.LogoAssetId,
            tenant.KeepResponsesMonths));
    }

    /// <summary>
    /// What a retention period would delete tonight (W65, AWK-113): responses older than it, in how many surveys, with how
    /// many files; owners.
    /// </summary>
    /// <param name="request">The period in months; null keeps responses.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The counts; 400 keep-months-invalid; 403 for other roles.</returns>
    [HttpPost("privacy/preview")]
    [ProducesResponseType<RetentionPreview>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> PreviewRetention(RetentionRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await OwnerTenantAsync(cancellationToken) is not { } tenant)
        {
            return Forbid();
        }

        if (request.KeepMonths is { } months && !Tenant.KeepResponsesChoices.Contains(months))
        {
            ModelState.AddModelError("keepMonths", "keep-months-invalid");

            return ValidationProblem(ModelState);
        }

        if (request.KeepMonths is not { } keep)
        {
            return Ok(new RetentionPreview(0, 0, 0));
        }

        var older = Askwerk.Api.App.Privacy.ResponseEraser.Older(context, tenant.Id, keep, time.GetUtcNow());

        return Ok(new RetentionPreview(
            await older.CountAsync(cancellationToken),
            await older.Select(response => response.SurveyId).Distinct().CountAsync(cancellationToken),
            await context.ResponseFiles.CountAsync(file => older.Any(response => response.Id == file.ResponseId), cancellationToken)));
    }

    /// <summary>Sets how long responses are kept (W65, AWK-113); owners. Older ones are deleted the next night.</summary>
    /// <param name="request">The period in months: 6, 12, 24 or 36; null keeps responses as long as their survey exists.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 keep-months-invalid; 403 for other roles.</returns>
    [HttpPut("privacy")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> SetRetention(RetentionRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await OwnerTenantAsync(cancellationToken) is not { } tenant)
        {
            return Forbid();
        }

        if (request.KeepMonths is { } months && !Tenant.KeepResponsesChoices.Contains(months))
        {
            ModelState.AddModelError("keepMonths", "keep-months-invalid");

            return ValidationProblem(ModelState);
        }

        var before = tenant.KeepResponsesMonths;
        tenant.KeepResponses(request.KeepMonths);
        await AuditAsync(tenant.Id, "organisation.retention-changed", cancellationToken, new { from = before, to = request.KeepMonths });
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    private async Task<Tenant?> OwnerTenantAsync(CancellationToken cancellationToken) =>
        await TenantAsync(cancellationToken) is { } tenant && await RoleAsync(tenant.Id, cancellationToken) == TenantRole.Owner ? tenant : null;

    /// <summary>Sets the organisation's logo (AWK-102) to one of its uploaded images; owners and admins.</summary>
    /// <param name="request">The image.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 logo-invalid when it is not one of the organisation's images; 403 for other roles.</returns>
    [HttpPut("logo")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<OrganisationProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetLogo(OrganisationLogoRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await TenantAsync(cancellationToken) is not { } tenant)
        {
            return Conflict(new OrganisationProblem("organisation-not-chosen"));
        }

        if (await RoleAsync(tenant.Id, cancellationToken) is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        if (!await context.Assets.AnyAsync(asset => asset.Id == request.AssetId && asset.Kind == Askwerk.Domain.Assets.AssetKind.Image, cancellationToken))
        {
            ModelState.AddModelError("assetId", "logo-invalid");
            return ValidationProblem(ModelState);
        }

        tenant.SetLogo(request.AssetId);
        await AuditAsync(tenant.Id, "organisation.logo-set", cancellationToken, new { logo = request.AssetId });
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Removes the organisation's logo (AWK-102); owners and admins. The image itself stays uploaded.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for other roles.</returns>
    [HttpDelete("logo")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<OrganisationProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> RemoveLogo(CancellationToken cancellationToken)
    {
        if (await TenantAsync(cancellationToken) is not { } tenant)
        {
            return Conflict(new OrganisationProblem("organisation-not-chosen"));
        }

        if (await RoleAsync(tenant.Id, cancellationToken) is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        tenant.SetLogo(null);
        await AuditAsync(tenant.Id, "organisation.logo-removed", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>
    /// The logo of one of the signed-in user's organisations (AWK-102), for the sidebar and the organisation menu; the
    /// database gives it only for organisations the user is a member of.
    /// </summary>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="storage">File storage.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The image; 404 when it has none or the user is not a member.</returns>
    [HttpGet("logos/{tenantId:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Logo(Guid tenantId, [FromServices] Askwerk.Application.Storage.IFileStorage storage, CancellationToken cancellationToken)
    {
        var found = await context.Database
            .SqlQuery<LogoRow>($"SELECT storage_key AS \"StorageKey\", content_type AS \"ContentType\" FROM organisation_logo({tenantId})")
            .FirstOrDefaultAsync(cancellationToken);

        if (found is null || storage.OpenRead(found.StorageKey) is not { } bytes)
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "private, no-cache";
        Response.Headers["X-Content-Type-Options"] = "nosniff";

        return File(bytes, found.ContentType);
    }

    /// <summary>
    /// Switches Contacts on or off (W59); owners and admins. A partner's choice counts for its customers too; a customer
    /// of a partner cannot change it. The contacts are kept either way.
    /// </summary>
    /// <param name="request">On or off.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for other roles; 409 set-by-partner.</returns>
    [HttpPut("contacts")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<OrganisationProblem>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetContacts(ContactsSettingRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await TenantAsync(cancellationToken) is not { } tenant)
        {
            return Conflict(new OrganisationProblem("organisation-not-chosen"));
        }

        if (await RoleAsync(tenant.Id, cancellationToken) is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        if (tenant.PartnerId is not null)
        {
            return Conflict(new OrganisationProblem("set-by-partner"));
        }

        tenant.SetContacts(request.On);
        await AuditAsync(tenant.Id, request.On ? "organisation.contacts-on" : "organisation.contacts-off", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Renames the organisation or changes its short name; owners and admins.</summary>
    /// <param name="request">Name and short name.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 at the field (name-required, slug-invalid, slug-taken); 403 for other roles.</returns>
    [HttpPut]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Change(ChangeOrganisationRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await TenantAsync(cancellationToken) is not { } tenant)
        {
            return Conflict(new OrganisationProblem("organisation-not-chosen"));
        }

        if (await RoleAsync(tenant.Id, cancellationToken) is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        var slug = (request.Slug ?? tenant.Slug).Trim().ToLowerInvariant();

        if (string.IsNullOrWhiteSpace(request.Name))
        {
            ModelState.AddModelError("name", "name-required");
        }
        else if (!Tenant.IsValidSlug(slug))
        {
            ModelState.AddModelError("slug", "slug-invalid");
        }
        else if (slug != tenant.Slug && await tenants.SlugTakenAsync(slug, cancellationToken))
        {
            ModelState.AddModelError("slug", "slug-taken");
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        tenant.Rename(request.Name!);
        tenant.ChangeSlug(slug);
        await AuditAsync(tenant.Id, "organisation.changed", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }

    /// <summary>Makes another member the owner; the current owner becomes an admin. Owners only.</summary>
    /// <param name="request">The new owner.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for other roles; 404 when the person is not a member.</returns>
    [HttpPost("transfer")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Transfer(TransferOwnershipRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await TenantAsync(cancellationToken) is not { } tenant)
        {
            return Conflict(new OrganisationProblem("organisation-not-chosen"));
        }

        var me = User.UserId();

        if (await RoleAsync(tenant.Id, cancellationToken) != TenantRole.Owner)
        {
            return Forbid();
        }

        // Ownership goes to one of the organisation's own people, never to a partner's team (W52).
        if (request.UserId == me || !await context.Memberships.AnyAsync(membership => membership.TenantId == tenant.Id && membership.UserId == request.UserId && membership.Source == MembershipSource.Own, cancellationToken))
        {
            return NotFound();
        }

        await context.Memberships.Where(membership => membership.TenantId == tenant.Id && membership.UserId == request.UserId).ExecuteUpdateAsync(set => set.SetProperty(row => row.Role, TenantRole.Owner), cancellationToken);
        await context.Memberships.Where(membership => membership.TenantId == tenant.Id && membership.UserId == me).ExecuteUpdateAsync(set => set.SetProperty(row => row.Role, TenantRole.Admin), cancellationToken);
        await AuditAsync(tenant.Id, "organisation.ownership-transferred", cancellationToken, new { to = request.UserId });
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await team.TeamChangedAsync(tenant.Id, me, cancellationToken);

        return NoContent();
    }

    /// <summary>Deletes the organisation: closed for everyone at once, its data kept until an installation administrator removes it. Owners only.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for other roles.</returns>
    [HttpDelete]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Delete(CancellationToken cancellationToken)
    {
        if (await TenantAsync(cancellationToken) is not { } tenant)
        {
            return Conflict(new OrganisationProblem("organisation-not-chosen"));
        }

        if (await RoleAsync(tenant.Id, cancellationToken) != TenantRole.Owner)
        {
            return Forbid();
        }

        tenant.Delete(time.GetUtcNow());
        await AuditAsync(tenant.Id, "organisation.deleted", cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        states.Changed(tenant.Id);

        return NoContent();
    }

    private async Task<Tenant?> TenantAsync(CancellationToken cancellationToken) =>
        User.TenantId() is { } tenantId ? await context.Tenants.FirstOrDefaultAsync(tenant => tenant.Id == tenantId, cancellationToken) : null;

    private Task<TenantRole?> RoleAsync(Guid tenantId, CancellationToken cancellationToken)
    {
        var userId = User.UserId();

        return context.Memberships.Where(membership => membership.TenantId == tenantId && membership.UserId == userId).Select(membership => (TenantRole?)membership.Role).FirstOrDefaultAsync(cancellationToken);
    }

    private sealed class LogoRow
    {
        public string StorageKey { get; set; } = "";

        public string ContentType { get; set; } = "";
    }

    private Task AuditAsync(Guid tenantId, string action, CancellationToken cancellationToken, object? diff = null) =>
        audit.WriteAsync(
            new AuditContent(time.GetUtcNow(), tenantId, AuditActorKind.User, User.UserId().ToString()!, action, "Tenant", tenantId.ToString(), diff is null ? null : System.Text.Json.JsonSerializer.Serialize(diff), trace.CurrentTraceId),
            cancellationToken);
}

/// <summary>The organisation (AWK-38).</summary>
/// <param name="Id">Its id.</param>
/// <param name="Name">Its name.</param>
/// <param name="Slug">Its short name, used in sign-in links.</param>
/// <param name="CreatedAt">When it was created.</param>
/// <param name="Members">How many members it has.</param>
/// <param name="Surveys">How many surveys it has.</param>
/// <param name="Role">The signed-in user's role.</param>
/// <param name="TimeZone">The installation's time zone, which its dates use.</param>
/// <param name="ContactsOn">Whether the organisation keeps Contacts (W59); for a customer of a partner, the partner's choice.</param>
/// <param name="ContactsSetBy">For a customer of a partner: the partner's name, which decides Contacts; null otherwise.</param>
/// <param name="IsPartner">The organisation is a partner (W52): its Contacts choice counts for its customers too.</param>
/// <param name="Logo">The organisation's logo, an uploaded image (AWK-102); null for none.</param>
/// <param name="KeepResponsesMonths">How many months responses are kept (W65, AWK-113); null keeps them.</param>
public sealed record OrganisationDetails(Guid Id, string Name, string Slug, DateTimeOffset CreatedAt, int Members, int Surveys, string Role, string TimeZone, bool ContactsOn = true, string? ContactsSetBy = null, bool IsPartner = false, Guid? Logo = null, int? KeepResponsesMonths = null);

/// <summary>How long responses are kept (W65, AWK-113).</summary>
/// <param name="KeepMonths">6, 12, 24 or 36 months; null keeps them as long as their survey exists.</param>
public sealed record RetentionRequest(int? KeepMonths);

/// <summary>What a retention period deletes tonight.</summary>
/// <param name="Responses">Responses older than it.</param>
/// <param name="Surveys">Surveys they belong to.</param>
/// <param name="Files">Files uploaded with them.</param>
public sealed record RetentionPreview(int Responses, int Surveys, int Files);

/// <summary>The image that becomes the organisation's logo (AWK-102).</summary>
/// <param name="AssetId">One of the organisation's uploaded images.</param>
public sealed record OrganisationLogoRequest(Guid AssetId);

/// <summary>A new name or short name.</summary>
/// <param name="Name">The name.</param>
/// <param name="Slug">The short name; unchanged when not given.</param>
public sealed record ChangeOrganisationRequest(string? Name, string? Slug);

/// <summary>Contacts on or off (W59).</summary>
/// <param name="On">On or off.</param>
public sealed record ContactsSettingRequest(bool On);

/// <summary>The member who becomes the owner.</summary>
/// <param name="UserId">Their user id.</param>
public sealed record TransferOwnershipRequest(Guid UserId);

/// <summary>Why a request about the organisation was refused.</summary>
/// <param name="Code">Stable code.</param>
public sealed record OrganisationProblem(string Code);
