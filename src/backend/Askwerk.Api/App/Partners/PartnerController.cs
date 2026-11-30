// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Application.Auditing;
using Askwerk.Application.Email;
using Askwerk.Application.Persistence;
using Askwerk.Application.Setup;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Domain.Messages;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Partners;

/// <summary>
/// A partner and its customers (W52, AWK-85), from the partner organisation chosen in the session: the overview of all
/// customers, new customers, and the roles of the partner's team in them. A customer's owner ends the partnership here too.
/// Customers are other organisations: they are read and written with the database owner's connection, and only counts
/// (never survey content or answers) come back from them.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
public sealed class PartnerController(
    AskwerkDbContext context,
    AskwerkSettings askwerk,
    PartnerTeam team,
    IAuditWriter audit,
    IUnitOfWork unitOfWork,
    TimeProvider time,
    ITraceContext trace,
    ISecretProtector secrets,
    EmailSettingsProvider email,
    IEmailSender sender,
    IInstanceSettingsRepository instance) : ControllerBase
{
    /// <summary>
    /// All customers (W52 section 2): totals and one row per customer with counts only. Owners and admins of the partner
    /// see every customer; the rest of the team the customers they work in.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The overview; 403 outside a partner.</returns>
    [HttpGet("api/app/partner/customers")]
    [ProducesResponseType<CustomersOverview>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Customers(CancellationToken cancellationToken)
    {
        if (await PartnerRoleAsync(cancellationToken) is not { } role)
        {
            return Forbid();
        }

        var partnerId = User.TenantId()!.Value;
        var me = User.UserId();
        var all = role is TenantRole.Owner or TenantRole.Admin;
        var now = time.GetUtcNow();
        var monthStart = new DateTimeOffset(now.Year, now.Month, 1, 0, 0, 0, TimeSpan.Zero);
        var weekEnd = now.AddDays(7);
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        // Counts only: survey content and answers stay inside each customer.
        var rows = await owner.Tenants.AsNoTracking()
            .Where(tenant => tenant.PartnerId == partnerId && tenant.Status != TenantStatus.Deleted)
            .Where(tenant => all || owner.Memberships.Any(membership => membership.TenantId == tenant.Id && membership.UserId == me))
            .OrderBy(tenant => tenant.Name)
            .Select(tenant => new
            {
                tenant.Id,
                tenant.Name,
                tenant.Slug,
                Open = owner.Surveys.Count(survey => survey.TenantId == tenant.Id && survey.DeletedAt == null && !survey.IsDemo && survey.Status == SurveyStatus.Published && (survey.ClosesAt == null || survey.ClosesAt > now) && !owner.SurveyTemplates.Any(kit => kit.SurveyId == survey.Id)),
                Closing = owner.Surveys.Count(survey => survey.TenantId == tenant.Id && survey.DeletedAt == null && !survey.IsDemo && survey.Status == SurveyStatus.Published && survey.ClosesAt > now && survey.ClosesAt <= weekEnd),
                NextClosing = owner.Surveys.Where(survey => survey.TenantId == tenant.Id && survey.DeletedAt == null && !survey.IsDemo && survey.Status == SurveyStatus.Published && survey.ClosesAt > now).Min(survey => survey.ClosesAt),
                Responses = owner.Responses.Count(response => response.TenantId == tenant.Id && response.StartedAt >= monthStart),
                People = owner.Memberships.Count(membership => membership.TenantId == tenant.Id && membership.Source == MembershipSource.Own),
                LastActivity = owner.AuditLog.Where(entry => entry.TenantId == tenant.Id).Max(entry => (DateTimeOffset?)entry.OccurredAt),
            })
            .ToListAsync(cancellationToken);

        return Ok(new CustomersOverview(
            new CustomerTotals(rows.Count, rows.Sum(row => row.Open), rows.Sum(row => row.Responses), rows.Sum(row => row.Closing)),
            [.. rows.Select(row => new CustomerRow(row.Id, row.Name, row.Slug, row.Open, row.Responses, row.NextClosing, row.People, row.LastActivity))],
            all));
    }

    /// <summary>
    /// A new customer in one step (W52 section 3): its own organisation, linked to the partner, with the partner's library
    /// as chosen and the team's access in place at once; optionally one of the customer's people is invited.
    /// </summary>
    /// <param name="request">Name, short name, what to start with and whom to invite.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the id and the invitation's link; 400 at the field; 403 for everyone but the partner's owners and admins.</returns>
    [HttpPost("api/app/partner/customers")]
    [ProducesResponseType<CreatedCustomerResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Create(CreateCustomerRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await PartnerRoleAsync(cancellationToken) is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        var partnerId = User.TenantId()!.Value;
        var me = User.UserId()!.Value;
        var name = request.Name?.Trim() ?? "";
        var slug = (string.IsNullOrWhiteSpace(request.Slug) ? Tenant.SuggestSlug(name) : request.Slug).Trim().ToLowerInvariant();
        var inviteEmail = string.IsNullOrWhiteSpace(request.InviteEmail) ? null : MemberInvitation.Normalise(request.InviteEmail);
        var inviteRole = Enum.TryParse<TenantRole>(request.InviteRole ?? "editor", ignoreCase: true, out var parsed) && Enum.IsDefined(parsed) && !int.TryParse(request.InviteRole, out _) ? parsed : (TenantRole?)null;
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        if (name.Length is 0 or > 200)
        {
            ModelState.AddModelError("name", "name-required");
        }

        if (!Tenant.IsValidSlug(slug))
        {
            ModelState.AddModelError("slug", "slug-invalid");
        }
        else if (await owner.Tenants.AnyAsync(tenant => tenant.Slug == slug, cancellationToken))
        {
            ModelState.AddModelError("slug", "slug-taken");
        }

        if (inviteEmail is not null && !inviteEmail.Contains('@', StringComparison.Ordinal))
        {
            ModelState.AddModelError("inviteEmail", "email-invalid");
        }

        if (inviteRole is null)
        {
            ModelState.AddModelError("inviteRole", "role-invalid");
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        var now = time.GetUtcNow();
        var customer = Tenant.Create(Guid.CreateVersion7(now), name, slug, now);
        var partnerDefault = await owner.Themes.Where(theme => theme.TenantId == partnerId && theme.IsDefault).Select(theme => (Guid?)theme.Id).FirstOrDefaultAsync(cancellationToken);
        customer.LinkTo(partnerId, partnerDefault, request.Kits, request.Themes);
        owner.Tenants.Add(customer);

        // Message texts are copied once: they become the customer's own, to change as it likes.
        if (request.Messages)
        {
            foreach (var message in await owner.MessageTemplates.AsNoTracking().Where(message => message.TenantId == partnerId).ToListAsync(cancellationToken))
            {
                owner.MessageTemplates.Add(MessageTemplate.Create(Guid.CreateVersion7(now), customer.Id, message.Kind, message.Subject, message.Body, message.AnswerInEmail, now));
            }
        }

        MemberInvitation? invitation = null;
        string? link = null;

        if (inviteEmail is not null)
        {
            var token = MemberInvitation.NewToken();
            invitation = MemberInvitation.Create(Guid.CreateVersion7(now), customer.Id, inviteEmail, inviteRole!.Value, token, secrets.Protect(token), me, now);
            owner.MemberInvitations.Add(invitation);
            link = $"{(await BaseAddressAsync(cancellationToken)).TrimEnd('/')}/join/{token}";
        }

        var partnerName = await owner.Tenants.Where(tenant => tenant.Id == partnerId).Select(tenant => tenant.Name).FirstAsync(cancellationToken);
        var writer = new EfAuditWriter(owner);
        await writer.WriteAsync(Entry(now, customer.Id, "organisation.created", "Tenant", customer.Id, new { name, slug, partner = partnerId, kits = request.Kits, themes = request.Themes, messages = request.Messages }), cancellationToken);
        await writer.WriteAsync(Entry(now, partnerId, "partner.customer-created", "Tenant", customer.Id, new { name, slug }), cancellationToken);

        if (invitation is not null)
        {
            await writer.WriteAsync(Entry(now, customer.Id, "member.invited", "MemberInvitation", invitation.Id, new { email = invitation.Email, role = Name(invitation.Role) }), cancellationToken);
        }

        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);
        await team.SyncAsync(partnerId, me, cancellationToken);
        var sent = false;

        if (invitation is not null && link is not null && await email.FindAsync(cancellationToken) is { } found)
        {
            try
            {
                var inviter = await context.Users.Where(user => user.Id == me).Select(user => user.DisplayName).FirstAsync(cancellationToken);
                await sender.SendAsync(found.Smtp, EmailTexts.MemberInvitation(invitation.Email, name, inviter, link, found.Language, EmailTexts.Product(found.Smtp)), cancellationToken);
                await owner.MemberInvitations.Where(row => row.Id == invitation.Id).ExecuteUpdateAsync(set => set.SetProperty(row => row.SentAt, now), cancellationToken);
                sent = true;
            }
            catch (EmailRejectedException)
            {
                sent = false;
            }
        }

        return Created($"/api/app/partner/customers/{customer.Id}", new CreatedCustomerResponse(customer.Id, partnerName, link, sent));
    }

    /// <summary>The partner ends the partnership with a customer (W52): its team leaves; the customer stays as it is.</summary>
    /// <param name="id">The customer.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for everyone but the partner's owners and admins; 404 when it is not the partner's customer.</returns>
    [HttpDelete("api/app/partner/customers/{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> End(Guid id, CancellationToken cancellationToken)
    {
        if (await PartnerRoleAsync(cancellationToken) is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        var partnerId = User.TenantId()!.Value;

        await using (var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString))
        {
            if (!await owner.Tenants.AnyAsync(tenant => tenant.Id == id && tenant.PartnerId == partnerId, cancellationToken))
            {
                return NotFound();
            }
        }

        await team.EndAsync(id, User.UserId(), "partner", cancellationToken);

        return NoContent();
    }

    /// <summary>
    /// The partner's team and its roles in the customers (W52 section 4): each member's role in all customers, or only chosen
    /// ones, with exceptions per customer.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The team and the customers; 403 for everyone but the partner's owners and admins.</returns>
    [HttpGet("api/app/partner/team")]
    [ProducesResponseType<PartnerTeamResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Team(CancellationToken cancellationToken)
    {
        if (await PartnerRoleAsync(cancellationToken) is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        var partnerId = User.TenantId()!.Value;
        var members = await context.Memberships.AsNoTracking()
            .Where(membership => membership.TenantId == partnerId && membership.Source == MembershipSource.Own)
            .Join(context.Users, membership => membership.UserId, user => user.Id, (membership, user) => new { membership.Role, user.Id, user.DisplayName })
            .ToListAsync(cancellationToken);
        var rules = await context.PartnerAccess.AsNoTracking().Where(rule => rule.TenantId == partnerId).ToListAsync(cancellationToken);
        var customers = await CustomersOfAsync(partnerId, cancellationToken);
        var names = customers.ToDictionary(customer => customer.Id, customer => customer.Name);

        return Ok(new PartnerTeamResponse(
            [.. members
                .OrderBy(member => member.Role)
                .ThenBy(member => member.DisplayName, StringComparer.CurrentCultureIgnoreCase)
                .Select(member =>
                {
                    var own = rules.Where(rule => rule.UserId == member.Id).ToList();
                    var forAll = own.FirstOrDefault(rule => rule.CustomerId is null);
                    var chosen = forAll is { Role: null };

                    return new PartnerTeamMember(
                        member.Id,
                        member.DisplayName,
                        Name(member.Role),
                        chosen ? "chosen" : "all",
                        chosen ? null : Name(forAll?.Role ?? PartnerAccess.Capped(member.Role)),
                        [.. own.Where(rule => rule.CustomerId is { } customerId && names.ContainsKey(customerId))
                            .Select(rule => new PartnerCustomerRole(rule.CustomerId!.Value, names[rule.CustomerId.Value], rule.Role is { } role ? Name(role) : "none"))
                            .OrderBy(exception => exception.CustomerName, StringComparer.CurrentCultureIgnoreCase)]);
                })],
            customers));
    }

    /// <summary>
    /// Sets a team member's roles in the customers (W52): a role in all with exceptions, or only chosen customers. Applies
    /// at once in every customer; admins do not change owners'.
    /// </summary>
    /// <param name="userId">The team member.</param>
    /// <param name="request">Mode, role and exceptions.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 400 at the field; 403; 404 when not in the team.</returns>
    [HttpPut("api/app/partner/team/{userId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ChangeAccess(Guid userId, ChangePartnerAccessRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var myRole = await PartnerRoleAsync(cancellationToken);

        if (myRole is not (TenantRole.Owner or TenantRole.Admin))
        {
            return Forbid();
        }

        var partnerId = User.TenantId()!.Value;
        var member = await context.Memberships.AsNoTracking().FirstOrDefaultAsync(membership => membership.TenantId == partnerId && membership.UserId == userId && membership.Source == MembershipSource.Own, cancellationToken);

        if (member is null)
        {
            return NotFound();
        }

        if (myRole == TenantRole.Admin && member.Role == TenantRole.Owner)
        {
            return Forbid();
        }

        var customers = (await CustomersOfAsync(partnerId, cancellationToken)).Select(customer => customer.Id).ToHashSet();
        var allRole = ParseAccessRole(request.Role);

        if (request.Mode is not ("all" or "chosen"))
        {
            ModelState.AddModelError("mode", "mode-invalid");
        }
        else if (request.Mode == "all" && allRole?.Role is null)
        {
            ModelState.AddModelError("role", "role-invalid");
        }

        var exceptions = new List<(Guid CustomerId, TenantRole? Role)>();

        foreach (var exception in request.Exceptions ?? [])
        {
            if (!customers.Contains(exception.CustomerId) || ParseAccessRole(exception.Role) is not { } role)
            {
                ModelState.AddModelError("exceptions", "exception-invalid");
                break;
            }

            exceptions.Add((exception.CustomerId, role.Role));
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        context.PartnerAccess.RemoveRange(await context.PartnerAccess.Where(rule => rule.TenantId == partnerId && rule.UserId == userId).ToListAsync(cancellationToken));
        var now = time.GetUtcNow();

        // The role in the partner, at most admin, is the default: only a different one is stored.
        if (request.Mode == "chosen")
        {
            context.PartnerAccess.Add(new PartnerAccess(Guid.CreateVersion7(now), partnerId, userId, null, null));
        }
        else if (allRole!.Value.Role != PartnerAccess.Capped(member.Role))
        {
            context.PartnerAccess.Add(new PartnerAccess(Guid.CreateVersion7(now), partnerId, userId, null, allRole.Value.Role));
        }

        foreach (var (customerId, role) in exceptions.DistinctBy(exception => exception.CustomerId))
        {
            context.PartnerAccess.Add(new PartnerAccess(Guid.CreateVersion7(now), partnerId, userId, customerId, role));
        }

        await audit.WriteAsync(Entry(now, partnerId, "partner.access-changed", "Membership", member.Id, new { user = userId, mode = request.Mode, role = request.Role, exceptions = exceptions.Select(exception => new { customer = exception.CustomerId, role = exception.Role is { } role ? Name(role) : "none" }) }), cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await team.SyncAsync(partnerId, User.UserId(), cancellationToken);

        return NoContent();
    }

    /// <summary>
    /// The customer's owner ends the partnership (W52): the partner's team leaves at once, the organisation stays as it is,
    /// and the partner's owners learn of it from their audit log and, when email is set up, by email.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 403 for everyone but the organisation's owners; 404 when it has no partner.</returns>
    [HttpDelete("api/app/partnership")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> EndAsCustomer(CancellationToken cancellationToken)
    {
        var tenantId = User.TenantId();
        var userId = User.UserId();

        if (tenantId is null)
        {
            return Forbid();
        }

        var role = await context.Memberships
            .Where(membership => membership.TenantId == tenantId && membership.UserId == userId && membership.Source == MembershipSource.Own)
            .Select(membership => (TenantRole?)membership.Role)
            .FirstOrDefaultAsync(cancellationToken);

        if (role != TenantRole.Owner)
        {
            return Forbid();
        }

        return await team.EndAsync(tenantId.Value, userId, "customer", cancellationToken) ? NoContent() : NotFound();
    }

    /// <summary>The caller's role in the session's organisation when it is a partner; null otherwise.</summary>
    private async Task<TenantRole?> PartnerRoleAsync(CancellationToken cancellationToken)
    {
        var tenantId = User.TenantId();
        var userId = User.UserId();

        if (tenantId is null || !await context.Tenants.AnyAsync(tenant => tenant.Id == tenantId && tenant.IsPartner, cancellationToken))
        {
            return null;
        }

        return await context.Memberships
            .Where(membership => membership.TenantId == tenantId && membership.UserId == userId)
            .Select(membership => (TenantRole?)membership.Role)
            .FirstOrDefaultAsync(cancellationToken);
    }

    /// <summary>The partner's customers by name; another organisation's rows, so read as the database owner.</summary>
    private async Task<List<PartnerCustomer>> CustomersOfAsync(Guid partnerId, CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        return await owner.Tenants.AsNoTracking()
            .Where(tenant => tenant.PartnerId == partnerId && tenant.Status != TenantStatus.Deleted)
            .OrderBy(tenant => tenant.Name)
            .Select(tenant => new PartnerCustomer(tenant.Id, tenant.Name, tenant.Slug))
            .ToListAsync(cancellationToken);
    }

    /// <summary>A role for the team in customers: owner is not one (at most admin); "none" is no access.</summary>
    private static (TenantRole? Role, bool Valid)? ParseAccessRole(string? role) =>
        role is "none" ? (null, true)
        : Enum.TryParse<TenantRole>(role, ignoreCase: true, out var parsed) && Enum.IsDefined(parsed) && parsed != TenantRole.Owner && !int.TryParse(role, out _) ? (parsed, true)
        : null;

    private async Task<string> BaseAddressAsync(CancellationToken cancellationToken) =>
        (await instance.FindAsync(cancellationToken))?.BaseAddress ?? $"{Request.Scheme}://{Request.Host}";

    private AuditContent Entry(DateTimeOffset now, Guid tenantId, string action, string entityType, Guid entityId, object diff) =>
        new(now, tenantId, AuditActorKind.User, User.UserId().ToString()!, action, entityType, entityId.ToString(), JsonSerializer.Serialize(diff), trace.CurrentTraceId);

    private static string Name(TenantRole role) => role.ToString().ToLowerInvariant();
}

/// <summary>All customers of a partner (W52 section 2).</summary>
/// <param name="Totals">The four tiles.</param>
/// <param name="Customers">One row per customer, by name.</param>
/// <param name="CanCreate">Whether the caller may create customers (the partner's owners and admins).</param>
public sealed record CustomersOverview(CustomerTotals Totals, IReadOnlyList<CustomerRow> Customers, bool CanCreate);

/// <summary>The overview's tiles.</summary>
/// <param name="Customers">Customers.</param>
/// <param name="SurveysOpen">Published surveys still open.</param>
/// <param name="ResponsesThisMonth">Responses started this calendar month (UTC).</param>
/// <param name="CloseThisWeek">Surveys that close within 7 days.</param>
public sealed record CustomerTotals(int Customers, int SurveysOpen, int ResponsesThisMonth, int CloseThisWeek);

/// <summary>One customer, as counts only.</summary>
/// <param name="Id">The organisation.</param>
/// <param name="Name">Its name.</param>
/// <param name="Slug">Its short name.</param>
/// <param name="SurveysOpen">Published surveys still open.</param>
/// <param name="ResponsesThisMonth">Responses started this month.</param>
/// <param name="NextClosing">When the next open survey closes; null for none.</param>
/// <param name="People">The customer's own members, not the partner's team.</param>
/// <param name="LastActivity">The latest entry in its audit log.</param>
public sealed record CustomerRow(Guid Id, string Name, string Slug, int SurveysOpen, int ResponsesThisMonth, DateTimeOffset? NextClosing, int People, DateTimeOffset? LastActivity);

/// <summary>A new customer (W52 section 3).</summary>
/// <param name="Name">Its name.</param>
/// <param name="Slug">Its short name; made from the name when empty.</param>
/// <param name="Kits">Start with the partner's survey kits: offered kits reach it.</param>
/// <param name="Themes">Start with the partner's themes: offered themes reach it, the partner's default is its default.</param>
/// <param name="Messages">Start with the partner's message texts: copied once.</param>
/// <param name="InviteEmail">Someone of the customer to invite, if any.</param>
/// <param name="InviteRole">Their role; editor when not given.</param>
public sealed record CreateCustomerRequest(string? Name, string? Slug, bool Kits, bool Themes, bool Messages, string? InviteEmail = null, string? InviteRole = null);

/// <summary>The customer made.</summary>
/// <param name="Id">Its id.</param>
/// <param name="PartnerName">The partner's name.</param>
/// <param name="InvitationLink">The invitation's link, when someone was invited.</param>
/// <param name="InvitationSent">Whether it went out by email.</param>
public sealed record CreatedCustomerResponse(Guid Id, string PartnerName, string? InvitationLink, bool InvitationSent);

/// <summary>The partner's team and its customers (W52 section 4).</summary>
/// <param name="Members">The team, owners first.</param>
/// <param name="Customers">The customers, by name.</param>
public sealed record PartnerTeamResponse(IReadOnlyList<PartnerTeamMember> Members, IReadOnlyList<PartnerCustomer> Customers);

/// <summary>A team member's access to the customers.</summary>
/// <param name="Id">The user.</param>
/// <param name="Name">Their name.</param>
/// <param name="RoleHere">Their role in the partner.</param>
/// <param name="Mode">all: a role in every customer; chosen: only the exceptions.</param>
/// <param name="Role">The role in all customers; null for chosen.</param>
/// <param name="Exceptions">Customers with another role, or none.</param>
public sealed record PartnerTeamMember(Guid Id, string Name, string RoleHere, string Mode, string? Role, IReadOnlyList<PartnerCustomerRole> Exceptions);

/// <summary>A customer where a team member has another role.</summary>
/// <param name="CustomerId">The customer.</param>
/// <param name="CustomerName">Its name.</param>
/// <param name="Role">The role there, or none.</param>
public sealed record PartnerCustomerRole(Guid CustomerId, string CustomerName, string Role);

/// <summary>A customer of the partner.</summary>
/// <param name="Id">The organisation.</param>
/// <param name="Name">Its name.</param>
/// <param name="Slug">Its short name.</param>
public sealed record PartnerCustomer(Guid Id, string Name, string Slug);

/// <summary>A team member's access to the customers.</summary>
/// <param name="Mode">all or chosen.</param>
/// <param name="Role">For all: admin, editor, analyst or viewer.</param>
/// <param name="Exceptions">Customers with another role (or none).</param>
public sealed record ChangePartnerAccessRequest(string? Mode, string? Role, IReadOnlyList<PartnerCustomerRoleRequest>? Exceptions);

/// <summary>An exception for one customer.</summary>
/// <param name="CustomerId">The customer.</param>
/// <param name="Role">admin, editor, analyst, viewer or none.</param>
public sealed record PartnerCustomerRoleRequest(Guid CustomerId, string? Role);
