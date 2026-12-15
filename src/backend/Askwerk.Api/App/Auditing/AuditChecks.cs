// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.App.Deliveries;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Api.Startup;
using Askwerk.Application.Email;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Auditing;

/// <summary>
/// Checks audit chains for entries changed, removed or inserted in the database (W64, AWK-112): on "Verify now" and
/// every night at 03:30. A break is recorded in the chain itself by the job and emailed once to the installation
/// administrators, and for an organisation's log also to its owners. Runs with the owner's connection: it reads
/// every chain, and writes the check and the entry whatever organisation the chain belongs to.
/// </summary>
public sealed partial class AuditChecker(AskwerkSettings askwerk, EmailSettingsProvider email, IEmailSender sender, TimeProvider time, ILogger<AuditChecker> logger)
{
    /// <summary>The job's name in the log.</summary>
    public const string JobName = "audit-check";

    /// <summary>When the nightly check runs, in the installation's time zone.</summary>
    public static readonly TimeOnly NightlyAt = new(3, 30);

    /// <summary>Checks one chain now, records the result and reports a new break.</summary>
    /// <param name="tenantId">The organisation, or null for the installation's chain.</param>
    /// <param name="cancellationToken">Cancels the check.</param>
    /// <returns>The recorded check.</returns>
    public async Task<AuditCheckRow> CheckAsync(Guid? tenantId, CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        return await CheckAsync(owner, tenantId, cancellationToken);
    }

    /// <summary>Checks every chain whose last check is older than tonight's (or that was never checked), once it is due.</summary>
    /// <param name="cancellationToken">Cancels the round.</param>
    /// <returns>How many chains were checked.</returns>
    public async Task<int> CheckDueAsync(CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var instance = await owner.InstanceSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        var zone = FileDeliveryPlans.TimeZone(instance?.TimeZone);
        var now = time.GetUtcNow();
        var local = TimeZoneInfo.ConvertTime(now, zone);
        var today = new DateTimeOffset(local.Date + NightlyAt.ToTimeSpan(), zone.GetUtcOffset(local.Date + NightlyAt.ToTimeSpan()));
        var due = local >= today ? today : today.AddDays(-1);
        var chains = await owner.AuditLog.Select(row => row.TenantId).Distinct().ToListAsync(cancellationToken);
        var checks = await owner.AuditChecks.AsNoTracking().ToListAsync(cancellationToken);
        var stale = chains.Where(chain => checks.FirstOrDefault(check => check.TenantId == chain) is not { } check || check.CheckedAt < due).ToList();

        foreach (var chain in stale)
        {
            await CheckAsync(owner, chain, cancellationToken);
        }

        return stale.Count;
    }

    private async Task<AuditCheckRow> CheckAsync(AskwerkDbContext owner, Guid? tenantId, CancellationToken cancellationToken)
    {
        var chain = await new AuditLogReader(owner).ReadChainAsync(tenantId, cancellationToken);
        var result = AuditChain.Verify(chain);
        var check = await owner.AuditChecks.FirstOrDefaultAsync(row => row.TenantId == tenantId, cancellationToken);

        if (check is null)
        {
            check = new AuditCheckRow { Id = Guid.CreateVersion7(time.GetUtcNow()), TenantId = tenantId };
            owner.AuditChecks.Add(check);
        }

        check.CheckedAt = time.GetUtcNow();
        check.Entries = chain.Count;
        check.BrokenAt = result.BrokenAtSequence;
        var report = result.BrokenAtSequence is { } broken && check.ToldAbout != broken;

        if (report)
        {
            check.ToldAbout = result.BrokenAtSequence;
            await new EfAuditWriter(owner).WriteAsync(
                new AuditContent(time.GetUtcNow(), tenantId, AuditActorKind.Job, JobName, "audit.broken", tenantId is null ? "Instance" : "Tenant", tenantId?.ToString() ?? "installation", JsonSerializer.Serialize(new { brokenAt = result.BrokenAtSequence }, JsonSerializerOptions.Web), null),
                cancellationToken);
        }

        await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);

        if (report)
        {
            await TellAsync(owner, tenantId, result.BrokenAtSequence!.Value, CancellationToken.None);
        }

        return check;
    }

    private async Task TellAsync(AskwerkDbContext owner, Guid? tenantId, long brokenAt, CancellationToken cancellationToken)
    {
        try
        {
            if (await email.FindAsync(cancellationToken) is not { } mail)
            {
                return;
            }

            var admins = await owner.Users.Where(user => user.IsInstallationAdmin && user.DeactivatedAt == null).Select(user => user.Email).ToListAsync(cancellationToken);
            var owners = tenantId is null
                ? []
                : await owner.Memberships.Where(row => row.TenantId == tenantId && row.Role == TenantRole.Owner)
                    .Join(owner.Users.Where(user => user.DeactivatedAt == null), row => row.UserId, user => user.Id, (_, user) => user.Email)
                    .ToListAsync(cancellationToken);
            var log = tenantId is null ? null : await owner.Tenants.Where(row => row.Id == tenantId).Select(row => row.Name).FirstOrDefaultAsync(cancellationToken);
            var baseAddress = mail.BaseAddress.TrimEnd('/');

            foreach (var to in owners)
            {
                await sender.SendAsync(mail.Smtp, EmailTexts.AuditLogBroken(to, log, brokenAt, baseAddress + "/audit", mail.Language, EmailTexts.Product(mail.Smtp)), cancellationToken);
            }

            foreach (var to in admins.Except(owners, StringComparer.OrdinalIgnoreCase))
            {
                await sender.SendAsync(mail.Smtp, EmailTexts.AuditLogBroken(to, log, brokenAt, baseAddress + (tenantId is null ? "/installation/audit" : "/audit"), mail.Language, EmailTexts.Product(mail.Smtp)), cancellationToken);
            }
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            LogNotTold(logger, error);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "People could not be told that an audit log was changed.")]
    private static partial void LogNotTold(ILogger logger, Exception exception);
}

/// <summary>Runs the nightly audit check (W64): looks every quarter of an hour whether a chain is due.</summary>
public sealed partial class AuditCheckService(IServiceScopeFactory scopes, DatabaseState state, TimeProvider time, ILogger<AuditCheckService> logger) : BackgroundService
{
    private static readonly TimeSpan Every = TimeSpan.FromMinutes(15);

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Every, time);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            if (!state.IsReady)
            {
                continue;
            }

            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var started = time.GetUtcNow();

                if (await scope.ServiceProvider.GetRequiredService<AuditChecker>().CheckDueAsync(stoppingToken) > 0)
                {
                    scope.ServiceProvider.GetRequiredService<Askwerk.Api.App.Diagnostics.AskwerkMetrics>().WorkDone("audit-check", time.GetUtcNow() - started);
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                LogFailed(logger, exception);
                scopes.CreateScope().ServiceProvider.GetRequiredService<Askwerk.Api.App.Diagnostics.AskwerkMetrics>().WorkFailed("audit-check", exception.Message);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "The nightly audit check failed; it is tried again in a quarter of an hour.")]
    private static partial void LogFailed(ILogger logger, Exception exception);
}
