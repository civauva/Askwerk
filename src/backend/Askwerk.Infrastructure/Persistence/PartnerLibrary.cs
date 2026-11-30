// SPDX-License-Identifier: AGPL-3.0-only
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Infrastructure.Persistence;

/// <summary>
/// What a customer organisation may read of its partner (W52, AWK-85), through the database's own functions: the partner's
/// offered themes and kits and its name, read-only, for the organisation on the connection and nothing else.
/// </summary>
public static class PartnerLibrary
{
    /// <summary>The current organisation's partner's offered themes, and the one it uses as its default.</summary>
    /// <param name="context">A context in the customer organisation.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The themes; none outside a customer.</returns>
    public static Task<List<PartnerTheme>> ThemesAsync(AskwerkDbContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);

        return context.Database
            .SqlQueryRaw<PartnerTheme>("SELECT id AS \"Id\", name AS \"Name\", tokens::text AS \"Tokens\", offered AS \"Offered\", is_default AS \"IsDefault\", partner_name AS \"PartnerName\", updated_at AS \"UpdatedAt\" FROM partner_themes() ORDER BY name")
            .ToListAsync(cancellationToken);
    }

    /// <summary>The current organisation's partner's offered survey kits, each with its current definition.</summary>
    /// <param name="context">A context in the customer organisation.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The kits; none outside a customer.</returns>
    public static Task<List<PartnerKit>> KitsAsync(AskwerkDbContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);

        return context.Database
            .SqlQueryRaw<PartnerKit>("SELECT id AS \"Id\", name AS \"Name\", definition::text AS \"Definition\", theme_id AS \"ThemeId\", created_at AS \"CreatedAt\", changed_at AS \"ChangedAt\", partner_name AS \"PartnerName\" FROM partner_kits() ORDER BY created_at")
            .ToListAsync(cancellationToken);
    }

    /// <summary>Whether Contacts are on for the organisation on the connection (W59): its partner's choice, else its own.</summary>
    /// <param name="context">A context in the organisation.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>On or off.</returns>
    public static Task<bool> ContactsOnAsync(AskwerkDbContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);

        return context.Database.SqlQueryRaw<bool>("SELECT contacts_on() AS \"Value\"").SingleAsync(cancellationToken);
    }

    /// <summary>Whether Contacts are on for each of the signed-in user's organisations (W59).</summary>
    /// <param name="context">A context with the signed-in user.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Organisation and whether Contacts are on.</returns>
    public static async Task<Dictionary<Guid, bool>> ContactsOfMyOrganisationsAsync(AskwerkDbContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);

        return (await context.Database
            .SqlQueryRaw<OrganisationContacts>("SELECT tenant_id AS \"TenantId\", contacts_on AS \"ContactsOn\" FROM my_organisations_contacts()")
            .ToListAsync(cancellationToken))
            .ToDictionary(row => row.TenantId, row => row.ContactsOn);
    }

    /// <summary>The partner of each of the signed-in user's organisations that has one.</summary>
    /// <param name="context">A context with the signed-in user.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>Organisation, partner and the partner's name.</returns>
    public static Task<List<OrganisationPartner>> PartnersOfMyOrganisationsAsync(AskwerkDbContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);

        return context.Database
            .SqlQueryRaw<OrganisationPartner>("SELECT DISTINCT tenant_id AS \"TenantId\", partner_id AS \"PartnerId\", partner_name AS \"PartnerName\" FROM partners_of_my_organisations()")
            .ToListAsync(cancellationToken);
    }
}

/// <summary>A theme a partner gives its customer (W52).</summary>
/// <param name="Id">The theme.</param>
/// <param name="Name">Its name.</param>
/// <param name="Tokens">Its tokens as JSON.</param>
/// <param name="Offered">Whether the partner offers it to all its customers.</param>
/// <param name="IsDefault">Whether the customer uses it as its default.</param>
/// <param name="PartnerName">The partner's name.</param>
/// <param name="UpdatedAt">When it last changed.</param>
public sealed record PartnerTheme(Guid Id, string Name, string Tokens, bool Offered, bool IsDefault, string PartnerName, DateTimeOffset UpdatedAt);

/// <summary>A survey kit a partner offers its customers (W52).</summary>
/// <param name="Id">The kit.</param>
/// <param name="Name">Its name.</param>
/// <param name="Definition">Its current definition as JSON.</param>
/// <param name="ThemeId">The theme it picked, if any.</param>
/// <param name="CreatedAt">When it was saved.</param>
/// <param name="ChangedAt">When it last changed.</param>
/// <param name="PartnerName">The partner's name.</param>
public sealed record PartnerKit(Guid Id, string Name, string Definition, Guid? ThemeId, DateTimeOffset CreatedAt, DateTimeOffset ChangedAt, string PartnerName);

/// <summary>An organisation's partner (W52).</summary>
/// <param name="TenantId">The organisation.</param>
/// <param name="PartnerId">Its partner.</param>
/// <param name="PartnerName">The partner's name.</param>
public sealed record OrganisationPartner(Guid TenantId, Guid PartnerId, string PartnerName);

/// <summary>Whether Contacts are on for an organisation (W59).</summary>
/// <param name="TenantId">The organisation.</param>
/// <param name="ContactsOn">On or off.</param>
public sealed record OrganisationContacts(Guid TenantId, bool ContactsOn);
