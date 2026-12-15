// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Infrastructure.Auditing;

/// <summary>
/// The last integrity check of one audit chain (W64, AWK-112): when it ran, how many entries it read and where the
/// chain breaks. One row per chain; the installation's chain has no tenant.
/// </summary>
public sealed class AuditCheckRow
{
    /// <summary>Database key.</summary>
    public Guid Id { get; set; }

    /// <summary>The organisation, or null for the installation's chain.</summary>
    public Guid? TenantId { get; set; }

    /// <summary>When the check ran (UTC).</summary>
    public DateTimeOffset CheckedAt { get; set; }

    /// <summary>How many entries were checked.</summary>
    public int Entries { get; set; }

    /// <summary>The first entry that does not match, or null when the chain is intact.</summary>
    public long? BrokenAt { get; set; }

    /// <summary>The break that people were last told about, so each break is reported once.</summary>
    public long? ToldAbout { get; set; }
}
