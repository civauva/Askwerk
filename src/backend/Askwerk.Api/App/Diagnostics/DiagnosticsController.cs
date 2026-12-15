// SPDX-License-Identifier: AGPL-3.0-only
using System.Diagnostics;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Api.Startup;
using Askwerk.Infrastructure.Diagnostics;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Diagnostics;

/// <summary>
/// This Askwerk → Diagnostics (W66, AWK-119): a first look for whoever runs Askwerk, without a monitoring system. The
/// parts, the last hour, background work and recent errors of this instance since it started. Installation
/// administrators only; nothing personal is shown.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/installation/diagnostics")]
public sealed class DiagnosticsController(
    AskwerkDbContext context,
    AskwerkSettings askwerk,
    DatabaseState database,
    EmailSettingsProvider email,
    AskwerkMetrics metrics,
    RecentErrors errors,
    IConfiguration configuration,
    TimeProvider time) : ControllerBase
{
    /// <summary>Background work that has not run for this long is something to look at.</summary>
    public static readonly TimeSpan RoundLate = TimeSpan.FromMinutes(5);

    private static readonly string[] Groups = ["invitations", "webhooks", "file-deliveries", "exports", "closing-dates", "nightly"];

    /// <summary>Everything the Diagnostics screen shows.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The diagnostics; 403 for anyone but an installation administrator.</returns>
    [HttpGet]
    [ProducesResponseType<DiagnosticsView>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        var userId = User.UserId();

        if (userId is null || !await context.Users.AnyAsync(user => user.Id == userId && user.IsInstallationAdmin && user.DeactivatedAt == null, cancellationToken))
        {
            return Forbid();
        }

        var now = time.GetUtcNow();
        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);

        // The database: ready, and how long a round trip takes.
        var watch = Stopwatch.StartNew();
        await owner.Database.ExecuteSqlRawAsync("SELECT 1", cancellationToken);
        var databaseMs = (int)watch.ElapsedMilliseconds;

        // What waits now, per kind, across every organisation.
        var waiting = await owner.Jobs.AsNoTracking()
            .Where(job => job.DoneAt == null)
            .GroupBy(job => job.Kind)
            .Select(group => new { Kind = group.Key, Count = group.Count(), Oldest = group.Where(job => job.RunAt <= now).Min(job => (DateTimeOffset?)job.RunAt) })
            .ToListAsync(cancellationToken);

        var work = Groups.Select(group =>
        {
            var mine = waiting.Where(row => AskwerkMetrics.GroupOf(row.Kind) == group).ToList();
            var oldest = mine.Select(row => row.Oldest).Where(at => at is not null).Min();
            var last = metrics.LastFailure(group);

            return new WorkRow(
                group,
                group == "nightly" ? null : mine.Sum(row => row.Count),
                oldest is { } at ? (int)Math.Max(0, (now - at).TotalSeconds) : null,
                metrics.Day(group, failed: false),
                metrics.Day(group, failed: true),
                last?.At,
                last?.What);
        }).ToList();

        var emailSettings = await email.FindAsync(cancellationToken);
        var sent = metrics.Day("email-sent", failed: false);
        var failedEmails = metrics.Day("email-failed", failed: false);
        long? free = null;

        try
        {
            free = new DriveInfo(Path.GetFullPath(askwerk.DataDirectory)).AvailableFreeSpace;
        }
        catch (Exception exception) when (exception is IOException or ArgumentException or UnauthorizedAccessException)
        {
            // Not a local drive: free space is unknown.
        }

        var endpoint = configuration["OTEL_EXPORTER_OTLP_ENDPOINT"];
        var monitoring = Uri.TryCreate(endpoint, UriKind.Absolute, out var otlp) ? $"{otlp.Scheme}://{otlp.Authority}" : null;
        var lastRound = metrics.LastRound;

        var parts = new PartsView(
            new DatabasePart(database.IsReady ? "ok" : "warn", databaseMs),
            new JobsPart(lastRound is { } round && now - round < RoundLate ? "ok" : "warn", lastRound),
            new EmailPart(emailSettings is null ? "off" : failedEmails > 0 ? "warn" : "ok", emailSettings is not null, sent + failedEmails, failedEmails),
            new StoragePart(free is < 1L << 30 ? "warn" : "ok", free),
            new MonitoringPart(monitoring is null ? "off" : "ok", monitoring));

        var times = metrics.RequestTimes();
        var hour = new LastHourView(
            AskwerkMetrics.StepMinutes,
            metrics.LastHour("requests"),
            times is { } t ? (int)Math.Round(t.Median) : null,
            times is { } s ? (int)Math.Round(s.Slowest) : null,
            metrics.LastHour("server-errors"),
            metrics.LastHour("responses-started"),
            metrics.LastHour("responses-finished"),
            metrics.LastHour("sign-in-failures"),
            metrics.LastHour("lockouts"),
            metrics.LastHour("frontend-designer"),
            metrics.LastHour("frontend-runner"));

        // Things to look at: a part that is not well, server errors this hour, background work that failed today.
        var issues = new[] { parts.Database.State, parts.Jobs.State, parts.Email.State, parts.Storage.State }.Count(state => state == "warn")
            + (hour.ServerErrors.Sum() > 0 ? 1 : 0)
            + work.Count(row => row.Failed > 0);

        return Ok(new DiagnosticsView(askwerk.Version, metrics.StartedAt, now, issues, parts, hour, work, errors.Newest));
    }

    /// <summary>
    /// Recent errors (W71, AWK-129): requests refused or failed in the last 30 days, newest first, at most 200. The
    /// search finds a reference (the start of the trace id), a code, what was done, a person, a key or an organisation.
    /// </summary>
    /// <param name="search">What to look for; empty for all.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The errors; 403 for anyone but an installation administrator.</returns>
    [HttpGet("errors")]
    [ProducesResponseType<RequestErrorsView>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Errors(string? search, CancellationToken cancellationToken)
    {
        var userId = User.UserId();

        if (userId is null || !await context.Users.AnyAsync(user => user.Id == userId && user.IsInstallationAdmin && user.DeactivatedAt == null, cancellationToken))
        {
            return Forbid();
        }

        await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
        var since = time.GetUtcNow() - RequestErrorLog.Kept;
        var rows = owner.RequestErrors.AsNoTracking().Where(row => row.At >= since);

        if (search?.Trim() is { Length: > 0 } text)
        {
            var pattern = $"%{text.Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal)}%";
            var reference = text.ToLowerInvariant();
            var users = owner.Users.Where(user => EF.Functions.ILike(user.DisplayName, pattern) || EF.Functions.ILike(user.Email, pattern)).Select(user => (Guid?)user.Id);
            var keys = owner.ApiKeys.Where(key => EF.Functions.ILike(key.Name, pattern)).Select(key => (Guid?)key.Id);
            var clients = owner.OAuthClients.Where(client => EF.Functions.ILike(client.Name, pattern)).Select(client => (Guid?)client.Id);
            var tenants = owner.Tenants.Where(tenant => EF.Functions.ILike(tenant.Name, pattern)).Select(tenant => (Guid?)tenant.Id);
            var surveys = owner.Surveys.Where(survey => EF.Functions.ILike(survey.Title, pattern)).Select(survey => (Guid?)survey.Id);
            rows = rows.Where(row => row.TraceId.StartsWith(reference)
                || EF.Functions.ILike(row.Code ?? string.Empty, pattern)
                || EF.Functions.ILike(row.Action, pattern)
                || EF.Functions.ILike(row.Route, pattern)
                || users.Contains(row.ActorId) || keys.Contains(row.ActorId) || clients.Contains(row.ActorId)
                || tenants.Contains(row.TenantId) || surveys.Contains(row.SubjectId));
        }

        var found = await rows.OrderByDescending(row => row.At).Take(200).ToListAsync(cancellationToken);
        var actorIds = found.Select(row => row.ActorId).OfType<Guid>().Distinct().ToList();
        var tenantIds = found.Select(row => row.TenantId).OfType<Guid>().Distinct().ToList();
        var subjectIds = found.Select(row => row.SubjectId).OfType<Guid>().Distinct().ToList();
        var people = await owner.Users.AsNoTracking().Where(user => actorIds.Contains(user.Id)).ToDictionaryAsync(user => user.Id, user => user.DisplayName, cancellationToken);
        var keyNames = await owner.ApiKeys.AsNoTracking().Where(key => actorIds.Contains(key.Id)).ToDictionaryAsync(key => key.Id, key => key.Name, cancellationToken);
        var clientNames = await owner.OAuthClients.AsNoTracking().Where(client => actorIds.Contains(client.Id)).ToDictionaryAsync(client => client.Id, client => client.Name, cancellationToken);
        var tenantNames = await owner.Tenants.AsNoTracking().Where(tenant => tenantIds.Contains(tenant.Id)).ToDictionaryAsync(tenant => tenant.Id, tenant => tenant.Name, cancellationToken);
        var surveyTitles = await owner.Surveys.AsNoTracking().Where(survey => subjectIds.Contains(survey.Id)).ToDictionaryAsync(survey => survey.Id, survey => survey.Title, cancellationToken);
        var log = errors.Newest;

        string? Name(RequestErrorRow row) => row.ActorId is not { } id ? null
            : row.ActorKind switch
            {
                "user" => people.GetValueOrDefault(id),
                "api-key" => keyNames.GetValueOrDefault(id),
                "oauth-client" => clientNames.GetValueOrDefault(id),
                _ => null,
            };

        return Ok(new RequestErrorsView(found.Select(row => new RequestErrorItem(
            row.At,
            row.ActorKind,
            Name(row),
            row.TenantId is { } tenant ? tenantNames.GetValueOrDefault(tenant) : null,
            row.Method,
            row.Route,
            row.Action,
            row.SubjectId is { } subject ? surveyTitles.GetValueOrDefault(subject) : null,
            row.Status,
            row.Code,
            row.TraceId,
            row.Status >= 500 ? log.FirstOrDefault(entry => entry.TraceId == row.TraceId)?.Detail : null)).ToList()));
    }
}

/// <summary>Recent errors (W71): requests refused or failed in the last 30 days.</summary>
/// <param name="Items">Newest first, at most 200.</param>
public sealed record RequestErrorsView(IReadOnlyList<RequestErrorItem> Items);

/// <summary>One refused or failed request (W71).</summary>
/// <param name="At">When (UTC).</param>
/// <param name="ActorKind">user, api-key, oauth-client or anonymous.</param>
/// <param name="Actor">The person's name, or the key's or client's; null when anonymous or since removed.</param>
/// <param name="Organisation">The organisation the caller worked in, if any.</param>
/// <param name="Method">The HTTP method.</param>
/// <param name="Route">The route template, e.g. api/app/surveys/{surveyId}/invitations.</param>
/// <param name="Action">The controller and action, e.g. Participants.Invite; empty outside a controller.</param>
/// <param name="Subject">The survey's title when the call was about one.</param>
/// <param name="Status">The HTTP status.</param>
/// <param name="Code">The refusal's stable code, e.g. not-published; null for server errors.</param>
/// <param name="TraceId">The trace id; its first 8 characters are the reference people see.</param>
/// <param name="Detail">For a server error: the exception line from the log of this instance, if still there.</param>
public sealed record RequestErrorItem(DateTimeOffset At, string ActorKind, string? Actor, string? Organisation, string Method, string Route, string Action, string? Subject, int Status, string? Code, string TraceId, string? Detail);

/// <summary>The Diagnostics screen (W66).</summary>
/// <param name="Version">Askwerk's version.</param>
/// <param name="StartedAt">When this instance started (UTC); every count is since then.</param>
/// <param name="Now">When this was read (UTC).</param>
/// <param name="Issues">How many things to look at; 0 is "Everything is working".</param>
/// <param name="Parts">Database, background work, email, file storage, monitoring.</param>
/// <param name="LastHour">The last hour in steps.</param>
/// <param name="Work">Background work per kind.</param>
/// <param name="Errors">The last 200 errors, newest first.</param>
public sealed record DiagnosticsView(string Version, DateTimeOffset StartedAt, DateTimeOffset Now, int Issues, PartsView Parts, LastHourView LastHour, IReadOnlyList<WorkRow> Work, IReadOnlyList<RecentError> Errors);

/// <summary>The parts of Askwerk; each state is ok, warn or off.</summary>
/// <param name="Database">The database.</param>
/// <param name="Jobs">Background work.</param>
/// <param name="Email">Email.</param>
/// <param name="Storage">File storage.</param>
/// <param name="Monitoring">An OpenTelemetry backend.</param>
public sealed record PartsView(DatabasePart Database, JobsPart Jobs, EmailPart Email, StoragePart Storage, MonitoringPart Monitoring);

/// <summary>The database.</summary>
/// <param name="State">ok when ready, warn while it is being set up.</param>
/// <param name="Milliseconds">How long a round trip took.</param>
public sealed record DatabasePart(string State, int Milliseconds);

/// <summary>Background work.</summary>
/// <param name="State">warn when it has not looked for work for 5 minutes.</param>
/// <param name="LastRound">When it last looked (UTC); null before the first round.</param>
public sealed record JobsPart(string State, DateTimeOffset? LastRound);

/// <summary>Email.</summary>
/// <param name="State">off when not set up, warn when one failed in the last 24 hours.</param>
/// <param name="Configured">Whether a mail server is set up.</param>
/// <param name="Total">Sent and failed in the last 24 hours.</param>
/// <param name="Failed">Failed in the last 24 hours.</param>
public sealed record EmailPart(string State, bool Configured, long Total, long Failed);

/// <summary>File storage.</summary>
/// <param name="State">warn below 1 GB free.</param>
/// <param name="FreeBytes">Free space where Askwerk keeps its files; null when unknown.</param>
public sealed record StoragePart(string State, long? FreeBytes);

/// <summary>Monitoring.</summary>
/// <param name="State">off without an OTLP endpoint.</param>
/// <param name="Endpoint">The endpoint's scheme, host and port; null when logs only go to the console.</param>
public sealed record MonitoringPart(string State, string? Endpoint);

/// <summary>The last hour, oldest step first.</summary>
/// <param name="StepMinutes">Minutes per step.</param>
/// <param name="Requests">API requests.</param>
/// <param name="MedianMs">The median request time; null without requests.</param>
/// <param name="SlowestMs">The time the slowest 5 % took longer than; null without requests.</param>
/// <param name="ServerErrors">Requests answered 5xx.</param>
/// <param name="ResponsesStarted">Responses started.</param>
/// <param name="ResponsesFinished">Responses finished.</param>
/// <param name="SignInFailures">Failed sign-ins.</param>
/// <param name="Lockouts">Accounts locked.</param>
/// <param name="DesignerErrors">Errors in the designer app.</param>
/// <param name="RunnerErrors">Errors in the survey app.</param>
public sealed record LastHourView(int StepMinutes, long[] Requests, int? MedianMs, int? SlowestMs, long[] ServerErrors, long[] ResponsesStarted, long[] ResponsesFinished, long[] SignInFailures, long[] Lockouts, long[] DesignerErrors, long[] RunnerErrors);

/// <summary>One row of Background work.</summary>
/// <param name="Key">invitations, webhooks, file-deliveries, exports, closing-dates or nightly.</param>
/// <param name="Waiting">Jobs waiting now; null for nightly work.</param>
/// <param name="OldestSeconds">How long the oldest due job has waited; null when none is due.</param>
/// <param name="Done">Done in the last 24 hours.</param>
/// <param name="Failed">Failed in the last 24 hours (each failed try).</param>
/// <param name="LastFailureAt">When the last failure was; null without one in 24 hours.</param>
/// <param name="LastFailure">What went wrong, without personal data.</param>
public sealed record WorkRow(string Key, int? Waiting, int? OldestSeconds, long Done, long Failed, DateTimeOffset? LastFailureAt, string? LastFailure);
