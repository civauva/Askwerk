// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Identity;

/// <summary>
/// A rule for a partner's team member in the partner's customers (W52, AWK-85). A rule without a customer is the role in
/// all customers (no role: only the chosen ones); a rule with a customer is an exception for it (no role: none there).
/// Without rules a member has their role in the partner in every customer, at most admin.
/// </summary>
/// <param name="Id">Stable id.</param>
/// <param name="TenantId">The partner; also the row-level security key.</param>
/// <param name="UserId">The partner's team member.</param>
/// <param name="CustomerId">The customer the exception is for; null for the role in all.</param>
/// <param name="Role">The role; null for no access.</param>
public sealed record PartnerAccess(Guid Id, Guid TenantId, Guid UserId, Guid? CustomerId, TenantRole? Role)
{
    /// <summary>The role a partner's team member gets in one customer.</summary>
    /// <param name="customerId">The customer.</param>
    /// <param name="roleInPartner">The member's role in the partner.</param>
    /// <param name="rules">The member's rules.</param>
    /// <returns>The role, at most admin, or null for no access.</returns>
    public static TenantRole? RoleIn(Guid customerId, TenantRole roleInPartner, IReadOnlyList<PartnerAccess> rules)
    {
        ArgumentNullException.ThrowIfNull(rules);
        var exception = rules.FirstOrDefault(rule => rule.CustomerId == customerId);
        var forAll = rules.FirstOrDefault(rule => rule.CustomerId is null);
        var role = exception is not null ? exception.Role : forAll is not null ? forAll.Role : roleInPartner;

        // Only the customer's own people own it: the partner's team is at most admin there.
        return role is null ? null : Capped(role.Value);
    }

    /// <summary>A role as the partner's team may have it in a customer: owner becomes admin.</summary>
    /// <param name="role">The role.</param>
    /// <returns>The role, at most admin.</returns>
    public static TenantRole Capped(TenantRole role) => role == TenantRole.Owner ? TenantRole.Admin : role;
}
