// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Api.App.Deliveries;
using Askwerk.Api.Configuration;
using Askwerk.Api.Startup;
using Askwerk.Application.Storage;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Identity;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Auditing;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;


namespace Askwerk.Api.App.Privacy;

/// <summary>
/// Deletes responses with everything that holds their answers (W65, AWK-113): the answers and uploaded files, bridge
/// writes and webhook deliveries that name them. Used by the nightly retention purge and by erasing a person.
/// </summary>
public static partial class ResponseEraser
{
    /// <summary>Deletes the responses; the caller deletes the returned files from storage once the change is saved.</summary>
    /// <param name="context">The database, with the organisation's rights or the owner's.</param>
    /// <param name="responseIds">The responses.</param>
    /// <param name="cancellationToken">Cancels the deletion.</param>
    /// <returns>How many responses went, and the storage keys of their files.</returns>
    public static async Task<(int Responses, IReadOnlyList<string> Files)> EraseAsync(AskwerkDbContext context, IReadOnlyList<Guid> responseIds, CancellationToken cancellationToken)
    {
        if (responseIds.Count == 0)
        {
            return (0, []);
        }

        var files = await context.ResponseFiles.Where(file => responseIds.Contains(file.ResponseId)).Select(file => file.StorageKey).ToListAsync(cancellationToken);
        var texts = responseIds.Select(id => id.ToString()).ToArray();

        // A delivery's payload names the response it is about; the answers it carried go with it.
        await context.Database.ExecuteSqlAsync($"DELETE FROM webhook_delivery WHERE payload LIKE ANY (SELECT '%' || id || '%' FROM unnest({texts}) AS id)", cancellationToken);
        await context.BridgeWrites.Where(write => responseIds.Contains(write.ResponseId)).ExecuteDeleteAsync(cancellationToken);

        var surveys = await context.Responses.Where(response => responseIds.Contains(response.Id)).Select(response => response.SurveyId).Distinct().ToListAsync(cancellationToken);

        // Answers and file rows follow by cascade.
        var responses = await context.Responses.Where(response => responseIds.Contains(response.Id)).ExecuteDeleteAsync(cancellationToken);
        await Askwerk.Api.App.Results.ResultsController.MarkBehindAsync(context, surveys, cancellationToken);

        return (responses, files);
    }

    /// <summary>Deletes stored files; a file that is already gone or cannot be deleted is left to the log.</summary>
    /// <param name="storage">The file storage.</param>
    /// <param name="files">The storage keys.</param>
    /// <param name="logger">Where a file left behind is reported.</param>
    public static void DeleteFiles(IFileStorage storage, IEnumerable<string> files, ILogger logger)
    {
        foreach (var file in files)
        {
            try
            {
                storage.Delete(file);
            }
            catch (IOException exception)
            {
                LogFileLeft(logger, file, exception);
            }
        }
    }

    /// <summary>The responses older than an organisation keeps them: finished before the cut-off, or started and last changed before it.</summary>
    /// <param name="context">The database.</param>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="months">How many months it keeps responses.</param>
    /// <param name="now">The time.</param>
    /// <returns>The responses that go.</returns>
    public static IQueryable<SurveyResponse> Older(AskwerkDbContext context, Guid tenantId, int months, DateTimeOffset now)
    {
        var cutOff = now.AddMonths(-months);

        return context.Responses.Where(response => response.TenantId == tenantId && (response.CompletedAt ?? response.UpdatedAt) < cutOff);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "The response file {File} could not be deleted; it is left on the disk.")]
    private static partial void LogFileLeft(ILogger logger, string file, Exception exception);
}

/// <summary>
/// The nightly retention purge (W65, AWK-113): for every organisation that keeps responses for a set time, deletes the
/// older ones with their files and records how many in its audit log, as the job response-retention. Runs with the
/// owner's connection, across organisations.
/// </summary>
public sealed partial class ResponseRetention(AskwerkSettings askwerk, IFileStorage storage, TimeProvider time, ILogger<ResponseRetention> logger)
{
    /// <summary>The job's name in the audit log.</summary>
    public const string JobName = "response-retention";

    /// <summary>When the purge runs, in the installation's time zone.</summary>
    public static readonly TimeOnly NightlyAt = new(3, 15);

    /// <summary>Deletes every organisation's responses older than it keeps them.</summary>
    /// <param name="cancellationToken">Cancels the purge.</param>
    /// <returns>How many responses were deleted.</returns>
    public async Task<int> PurgeAsync(CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var tenants = await owner.Tenants.AsNoTracking()
            .Where(tenant => tenant.KeepResponsesMonths != null && tenant.PurgedAt == null)
            .Select(tenant => new { tenant.Id, Months = tenant.KeepResponsesMonths!.Value })
            .ToListAsync(cancellationToken);
        var now = time.GetUtcNow();
        var total = 0;

        foreach (var tenant in tenants)
        {
            var ids = await ResponseEraser.Older(owner, tenant.Id, tenant.Months, now).Select(response => response.Id).ToListAsync(cancellationToken);

            if (ids.Count == 0)
            {
                continue;
            }

            IReadOnlyList<string> files;

            await using (var transaction = await owner.Database.BeginTransactionAsync(cancellationToken))
            {
                (var responses, files) = await ResponseEraser.EraseAsync(owner, ids, cancellationToken);
                var diff = JsonSerializer.Serialize(new { responses, files = files.Count, months = tenant.Months });
                await new EfAuditWriter(owner).WriteAsync(new AuditContent(now, tenant.Id, AuditActorKind.Job, JobName, "responses.purged", "Tenant", tenant.Id.ToString(), diff, null), cancellationToken);
                await new EfUnitOfWork(owner).SaveChangesAsync(cancellationToken);
                await transaction.CommitAsync(cancellationToken);
                total += responses;
            }

            ResponseEraser.DeleteFiles(storage, files, logger);
            LogPurged(logger, ids.Count, tenant.Id);
        }

        return total;
    }

    /// <summary>Runs the purge once a day, after <see cref="NightlyAt"/> in the installation's time zone.</summary>
    /// <param name="lastRun">The local day it last ran, or null.</param>
    /// <param name="cancellationToken">Cancels the purge.</param>
    /// <returns>The local day it ran, or <paramref name="lastRun"/> when it was not due.</returns>
    public async Task<DateOnly?> PurgeWhenDueAsync(DateOnly? lastRun, CancellationToken cancellationToken)
    {
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var zone = FileDeliveryPlans.TimeZone((await owner.InstanceSettings.AsNoTracking().FirstOrDefaultAsync(cancellationToken))?.TimeZone);
        var local = TimeZoneInfo.ConvertTime(time.GetUtcNow(), zone);
        var today = DateOnly.FromDateTime(local.DateTime);

        if (lastRun == today || TimeOnly.FromDateTime(local.DateTime) < NightlyAt)
        {
            return lastRun;
        }

        await PurgeAsync(cancellationToken);

        return today;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Deleted {Count} responses of organisation {TenantId} older than it keeps them.")]
    private static partial void LogPurged(ILogger logger, int count, Guid tenantId);
}

/// <summary>Runs <see cref="ResponseRetention"/> every night; checks every quarter of an hour whether it is due.</summary>
public sealed partial class ResponseRetentionService(IServiceScopeFactory scopes, DatabaseState state, TimeProvider time, ILogger<ResponseRetentionService> logger) : BackgroundService
{
    private static readonly TimeSpan Every = TimeSpan.FromMinutes(15);

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Every, time);
        DateOnly? lastRun = null;

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            if (!state.IsReady)
            {
                continue;
            }

            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var before = lastRun;
                var started = time.GetUtcNow();
                lastRun = await scope.ServiceProvider.GetRequiredService<ResponseRetention>().PurgeWhenDueAsync(lastRun, stoppingToken);

                if (lastRun != before)
                {
                    scope.ServiceProvider.GetRequiredService<Askwerk.Api.App.Diagnostics.AskwerkMetrics>().WorkDone(ResponseRetention.JobName, time.GetUtcNow() - started);
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                LogFailed(logger, exception);
                scopes.CreateScope().ServiceProvider.GetRequiredService<Askwerk.Api.App.Diagnostics.AskwerkMetrics>().WorkFailed(ResponseRetention.JobName, exception.Message);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "The nightly response purge failed; it is tried again in a quarter of an hour.")]
    private static partial void LogFailed(ILogger logger, Exception exception);
}
