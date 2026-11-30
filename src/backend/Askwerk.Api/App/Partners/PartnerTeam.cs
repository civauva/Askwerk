// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Application.Email;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Partners;

/// <summary>
/// Keeps a partner's team inside its customers (W52, AWK-85). The team's access is materialised as ordinary memberships
/// with source "partner" in each customer, so switching into a customer and row-level security work as for its own
/// people. Only this class writes them, through the database owner's connection (the app role may not), always from the
/// partner's current team and rules; every change is audited in the customer's own log with the person who caused it.
/// </summary>
public sealed class PartnerTeam(AskwerkSettings askwerk, TenantMemberships memberships, EmailSettingsProvider email, IEmailSender sender, TimeProvider time, ITraceContext trace)
{
    /// <summary>Brings the team's memberships in every customer of the partner in line with its team and rules.</summary>
    /// <param name="partnerId">The partner; nothing happens for an organisation that is not one.</param>
    /// <param name="actorId">The person whose change caused it.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>When done.</returns>
    public async Task SyncAsync(Guid partnerId, Guid? actorId, CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        if (!await owner.Tenants.AnyAsync(tenant => tenant.Id == partnerId && tenant.IsPartner, cancellationToken))
        {
            return;
        }

        var customers = await owner.Tenants.Where(tenant => tenant.PartnerId == partnerId && tenant.Status != TenantStatus.Deleted).Select(tenant => tenant.Id).ToListAsync(cancellationToken);
        var team = await owner.Memberships.AsNoTracking().Where(membership => membership.TenantId == partnerId && membership.Source == MembershipSource.Own).ToListAsync(cancellationToken);
        var rules = await owner.PartnerAccess.AsNoTracking().Where(rule => rule.TenantId == partnerId).ToListAsync(cancellationToken);
        var given = await owner.Memberships.Where(membership => membership.Source == MembershipSource.Partner && customers.Contains(membership.TenantId)).ToListAsync(cancellationToken);
        var own = (await owner.Memberships.AsNoTracking()
            .Where(membership => membership.Source == MembershipSource.Own && customers.Contains(membership.TenantId))
            .Select(membership => new { membership.UserId, membership.TenantId })
            .ToListAsync(cancellationToken)).Select(row => (row.UserId, row.TenantId)).ToHashSet();
        var wanted = new Dictionary<(Guid UserId, Guid TenantId), TenantRole>();

        foreach (var customer in customers)
        {
            foreach (var member in team)
            {
                // Someone who is also the customer's own member keeps that membership; the partner adds nothing.
                if (!own.Contains((member.UserId, customer)) && PartnerAccess.RoleIn(customer, member.Role, [.. rules.Where(rule => rule.UserId == member.UserId)]) is { } role)
                {
                    wanted[(member.UserId, customer)] = role;
                }
            }
        }

        var now = time.GetUtcNow();
        var audit = new EfAuditWriter(owner);
        var removed = new List<(Guid UserId, Guid TenantId)>();

        foreach (var membership in given)
        {
            if (!wanted.TryGetValue((membership.UserId, membership.TenantId), out var role))
            {
                owner.Memberships.Remove(membership);
                removed.Add((membership.UserId, membership.TenantId));
                await AuditAsync(audit, membership.TenantId, actorId, "member.partner-removed", "Membership", membership.Id, new { user = membership.UserId, role = Name(membership.Role) }, cancellationToken);
            }
            else if (role != membership.Role)
            {
                owner.Entry(membership).Property(row => row.Role).CurrentValue = role;
                await AuditAsync(audit, membership.TenantId, actorId, "member.partner-role-changed", "Membership", membership.Id, new { user = membership.UserId, from = Name(membership.Role), to = Name(role) }, cancellationToken);
            }

            wanted.Remove((membership.UserId, membership.TenantId));
        }

        foreach (var ((userId, tenantId), role) in wanted)
        {
            var membership = new Membership(Guid.CreateVersion7(now), userId, tenantId, null, role, now, MembershipSource.Partner);
            owner.Memberships.Add(membership);
            await AuditAsync(audit, tenantId, actorId, "member.partner-added", "Membership", membership.Id, new { user = userId, role = Name(role), partner = partnerId }, cancellationToken);
        }

        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);
        Forget(removed);
    }

    /// <summary>Syncs when the organisation is a partner; a change to its team (role, removal, joining) calls this.</summary>
    /// <param name="tenantId">The organisation whose team changed.</param>
    /// <param name="actorId">Who changed it.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>When done.</returns>
    public Task TeamChangedAsync(Guid tenantId, Guid? actorId, CancellationToken cancellationToken) => SyncAsync(tenantId, actorId, cancellationToken);

    /// <summary>
    /// Ends a partnership (W52): the partner's team leaves the customer, surveys keep the partner's themes as their own
    /// look, the link goes; both organisations' logs record it and the partner's owners get an email when email is set up.
    /// </summary>
    /// <param name="customerId">The customer.</param>
    /// <param name="actorId">Who ended it.</param>
    /// <param name="endedBy">customer, partner or installation.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>False when the organisation has no partner.</returns>
    public async Task<bool> EndAsync(Guid customerId, Guid? actorId, string endedBy, CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var customer = await owner.Tenants.FirstOrDefaultAsync(tenant => tenant.Id == customerId && tenant.PartnerId != null, cancellationToken);

        if (customer is null)
        {
            return false;
        }

        var partnerId = customer.PartnerId!.Value;
        var partner = await owner.Tenants.AsNoTracking().FirstAsync(tenant => tenant.Id == partnerId, cancellationToken);
        var given = await owner.Memberships.Where(membership => membership.TenantId == customerId && membership.Source == MembershipSource.Partner).ToListAsync(cancellationToken);
        var now = time.GetUtcNow();
        owner.Memberships.RemoveRange(given);
        owner.PartnerAccess.RemoveRange(await owner.PartnerAccess.Where(rule => rule.TenantId == partnerId && rule.CustomerId == customerId).ToListAsync(cancellationToken));
        await KeepLooksAsync(owner, partnerId, [customerId], themeId: null, now, cancellationToken);
        await KeepDefaultAsync(owner, customer, actorId, now, cancellationToken);
        customer.Unlink();
        var audit = new EfAuditWriter(owner);
        await AuditAsync(audit, customerId, actorId, "partnership.ended", "Tenant", customerId, new { partner = partnerId, partnerName = partner.Name, by = endedBy, removed = given.Count }, cancellationToken);
        await AuditAsync(audit, partnerId, actorId, "partnership.ended", "Tenant", customerId, new { customer = customerId, customerName = customer.Name, by = endedBy }, cancellationToken);
        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);
        Forget([.. given.Select(membership => (membership.UserId, membership.TenantId))]);
        await TellOwnersAsync(owner, partner, customer.Name, cancellationToken);

        return true;
    }

    /// <summary>
    /// Surveys of the partner's customers that use the partner's theme (one, or any when null) keep its tokens as their own
    /// look (W52): when the partner stops offering it, deletes it, or the partnership ends. A customer that uses the theme
    /// as its default keeps following it.
    /// </summary>
    /// <param name="owner">A context of the database owner; the caller saves it.</param>
    /// <param name="partnerId">The partner.</param>
    /// <param name="customerIds">The customers; null for all of the partner's.</param>
    /// <param name="themeId">The theme; null for every theme of the partner.</param>
    /// <param name="now">The time.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>How many surveys kept a look.</returns>
    public static async Task<int> KeepLooksAsync(AskwerkDbContext owner, Guid partnerId, IReadOnlyList<Guid>? customerIds, Guid? themeId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(owner);
        var themes = await owner.Themes.AsNoTracking().Where(theme => theme.TenantId == partnerId && (themeId == null || theme.Id == themeId)).ToDictionaryAsync(theme => theme.Id, cancellationToken);
        var themeIds = themes.Keys.ToList();
        var customers = await owner.Tenants.AsNoTracking()
            .Where(tenant => tenant.PartnerId == partnerId && (customerIds == null || customerIds.Contains(tenant.Id)))
            .Select(tenant => new { tenant.Id, tenant.PartnerDefaultThemeId })
            .ToListAsync(cancellationToken);
        var ids = customers.Select(customer => customer.Id).ToList();
        var surveys = await owner.Surveys.Where(survey => ids.Contains(survey.TenantId) && survey.ThemeId != null && themeIds.Contains(survey.ThemeId.Value) && survey.Look == null).ToListAsync(cancellationToken);
        var kept = 0;

        foreach (var survey in surveys)
        {
            var theme = themes[survey.ThemeId!.Value];

            // Withdrawing one theme leaves customers that use it as their default; they still see it.
            if (themeId is not null && customers.Any(customer => customer.Id == survey.TenantId && customer.PartnerDefaultThemeId == theme.Id))
            {
                continue;
            }

            survey.UseTheme(null, now);
            survey.UseLook(theme.Tokens, $"theme:{theme.Id}", now);
            kept++;
        }

        return kept;
    }

    /// <summary>A customer that used the partner's default theme keeps it as a theme of its own when it has none.</summary>
    private static async Task KeepDefaultAsync(AskwerkDbContext owner, Tenant customer, Guid? actorId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (customer.PartnerDefaultThemeId is not { } themeId || actorId is not { } createdBy || await owner.Themes.AnyAsync(theme => theme.TenantId == customer.Id && theme.IsDefault, cancellationToken))
        {
            return;
        }

        if (await owner.Themes.AsNoTracking().FirstOrDefaultAsync(theme => theme.Id == themeId, cancellationToken) is { } theme)
        {
            owner.Themes.Add(Theme.Create(Guid.CreateVersion7(now), customer.Id, theme.Name, theme.Tokens, isDefault: true, createdBy, now));
        }
    }

    private async Task TellOwnersAsync(AskwerkDbContext owner, Tenant partner, string customerName, CancellationToken cancellationToken)
    {
        if (await email.FindAsync(cancellationToken) is not { } found)
        {
            return;
        }

        var addresses = await owner.Memberships.AsNoTracking()
            .Where(membership => membership.TenantId == partner.Id && membership.Role == TenantRole.Owner)
            .Join(owner.Users, membership => membership.UserId, user => user.Id, (membership, user) => user.Email)
            .ToListAsync(cancellationToken);

        foreach (var address in addresses)
        {
            try
            {
                await sender.SendAsync(found.Smtp, EmailTexts.PartnershipEnded(address, partner.Name, customerName, found.Language, EmailTexts.Product(found.Smtp)), cancellationToken);
            }
            catch (EmailRejectedException)
            {
                // The audit entry in the partner's log records it either way.
            }
        }
    }

    /// <summary>Sessions in an organisation the person lost close it on their next request (<see cref="TenantMemberships"/>).</summary>
    private void Forget(IReadOnlyList<(Guid UserId, Guid TenantId)> lost)
    {
        foreach (var (userId, tenantId) in lost)
        {
            memberships.Changed(userId, tenantId);
        }
    }

    private Task AuditAsync(EfAuditWriter audit, Guid tenantId, Guid? actorId, string action, string entityType, Guid entityId, object diff, CancellationToken cancellationToken) =>
        audit.WriteAsync(
            new AuditContent(time.GetUtcNow(), tenantId, actorId is null ? AuditActorKind.System : AuditActorKind.User, actorId?.ToString() ?? "askwerk", action, entityType, entityId.ToString(), JsonSerializer.Serialize(diff), trace.CurrentTraceId),
            cancellationToken);

    private static string Name(TenantRole role) => role.ToString().ToLowerInvariant();
}
