// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Application.Persistence;
using Askwerk.Domain.Auditing;
using Askwerk.Infrastructure.Auditing;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Infrastructure.Persistence;

/// <summary>
/// Stores pending changes and their audit entries in one transaction. Each audit chain is locked with a
/// transaction-scoped advisory lock while its next entries are appended, so concurrent writers cannot fork it.
/// </summary>
public sealed class EfUnitOfWork(AskwerkDbContext context) : IUnitOfWork
{
    /// <inheritdoc />
    public async Task SaveChangesAsync(CancellationToken cancellationToken)
    {
        // Inside a caller's transaction (e.g. deleting rows and recording it, AWK-113) the caller commits.
        await using var transaction = context.Database.CurrentTransaction is null ? await context.Database.BeginTransactionAsync(cancellationToken) : null;

        foreach (var chain in context.PendingAudit.GroupBy(content => content.TenantId))
        {
            await AppendChainAsync(chain.Key, chain.ToList(), cancellationToken);
        }

        context.PendingAudit.Clear();
        await context.SaveChangesAsync(cancellationToken);
        if (transaction is not null)
        {
            await transaction.CommitAsync(cancellationToken);
        }
    }

    private async Task AppendChainAsync(Guid? tenantId, IReadOnlyList<AuditContent> contents, CancellationToken cancellationToken)
    {
        var lockKey = "audit:" + (tenantId?.ToString() ?? "instance");
        await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtext({lockKey}))", cancellationToken);

        // The app role may read only its organisation's chain (row-level security, AWK-109): the head of any chain
        // comes from a function that tells only the last sequence number and hash.
        var head = await context.Database
            .SqlQuery<ChainHead>($"SELECT sequence AS \"Sequence\", hash AS \"Hash\" FROM askwerk_audit_head({tenantId})")
            .FirstOrDefaultAsync(cancellationToken);
        var (sequence, hash) = (head?.Sequence, head?.Hash);

        foreach (var content in contents)
        {
            var entry = AuditChain.Append(sequence, hash, content);
            var row = AuditLogRow.From(entry);

            // A plain INSERT without RETURNING: PostgreSQL checks rows an INSERT returns against the read policy, and
            // the app role may append to the installation's chain without reading it. Nothing needs the new id.
            await context.Database.ExecuteSqlAsync(
                $"""
                INSERT INTO audit_log (tenant_id, sequence, occurred_at, actor_kind, actor_id, action, entity_type, entity_id, diff, trace_id, previous_hash, hash)
                VALUES ({row.TenantId}, {row.Sequence}, {row.OccurredAt}, {row.ActorKind}, {row.ActorId}, {row.Action}, {row.EntityType}, {row.EntityId}, {row.Diff}, {row.TraceId}, {row.PreviousHash}, {row.Hash})
                """,
                cancellationToken);
            (sequence, hash) = (entry.Sequence, entry.Hash);
        }
    }

    private sealed record ChainHead(long Sequence, string Hash);
}
