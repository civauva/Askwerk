// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace Askwerk.Api.Identity;

/// <summary>
/// Whether a session's person still belongs to the session's organisation (W52, AWK-85). A partner's team loses access to a
/// customer without signing out: the next request works without that organisation. Read once per 30 seconds per person and
/// organisation; a change made here applies at once.
/// </summary>
public sealed class TenantMemberships(IMemoryCache cache)
{
    private static readonly TimeSpan KeepFor = TimeSpan.FromSeconds(30);

    /// <summary>Whether the person is a member of the organisation.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="context">A database whose session has that person (row-level security shows their own memberships).</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>True when a membership exists.</returns>
    public async Task<bool> IsMemberAsync(Guid userId, Guid tenantId, AskwerkDbContext context, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(context);

        if (cache.TryGetValue(Key(userId, tenantId), out bool member))
        {
            return member;
        }

        member = await context.Memberships.AnyAsync(membership => membership.UserId == userId && membership.TenantId == tenantId, cancellationToken);
        cache.Set(Key(userId, tenantId), member, KeepFor);

        return member;
    }

    /// <summary>The person's membership in the organisation changed: the next request reads it again.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="tenantId">The organisation.</param>
    public void Changed(Guid userId, Guid tenantId) => cache.Remove(Key(userId, tenantId));

    private static string Key(Guid userId, Guid tenantId) => $"tenant-member:{userId:N}:{tenantId:N}";
}
