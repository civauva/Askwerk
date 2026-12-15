// SPDX-License-Identifier: AGPL-3.0-only
using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using System.Text.RegularExpressions;

namespace Askwerk.Api.App.Diagnostics;

/// <summary>
/// Askwerk's own meters (observability.md, AWK-119): requests, responses, sign-in, background work, webhooks and email.
/// Every value goes to the <c>Askwerk.Core</c> meter, exported over OTLP when an endpoint is set, and into small
/// in-memory windows the Diagnostics screen reads: the last hour in 5-minute steps and the last 24 hours of background
/// work. They count since this instance started.
/// </summary>
public sealed partial class AskwerkMetrics : IDisposable
{
    /// <summary>Meter name; exported like every other <c>Askwerk.*</c> meter.</summary>
    public const string MeterName = "Askwerk.Core";

    /// <summary>Minutes in one step of the last hour.</summary>
    public const int StepMinutes = 5;

    /// <summary>Steps in the last hour.</summary>
    public const int Steps = 12;

    private const int DurationsKept = 20_000;

    private readonly TimeProvider time;
    private readonly Meter meter = new(MeterName);
    private readonly Counter<long> requests;
    private readonly Histogram<double> requestDuration;
    private readonly Counter<long> responses;
    private readonly Counter<long> signIns;
    private readonly Counter<long> work;
    private readonly Histogram<double> workDuration;
    private readonly Histogram<double> workWait;
    private readonly Counter<long> webhooks;
    private readonly Histogram<double> webhookDuration;
    private readonly Counter<long> emails;
    private readonly Counter<long> frontendErrors;
    private readonly ConcurrentDictionary<(string Series, long Step), long> hour = new();
    private readonly ConcurrentQueue<(long Step, double Milliseconds)> durations = new();
    private readonly ConcurrentDictionary<(string Group, bool Failed, long Hour), long> day = new();
    private readonly ConcurrentDictionary<string, (DateTimeOffset At, string What)> lastFailures = new();
    private long lastRoundTicks;

    /// <summary>Creates the meter and its instruments.</summary>
    /// <param name="time">The clock.</param>
    public AskwerkMetrics(TimeProvider time)
    {
        this.time = time;
        StartedAt = time.GetUtcNow();
        requests = meter.CreateCounter<long>("askwerk.http.requests", description: "API requests by outcome.");
        requestDuration = meter.CreateHistogram<double>("askwerk.http.duration", "ms", "API request duration.");
        responses = meter.CreateCounter<long>("askwerk.responses", description: "Survey responses started and finished.");
        signIns = meter.CreateCounter<long>("askwerk.sign_in.failures", description: "Failed sign-ins and lockouts.");
        work = meter.CreateCounter<long>("askwerk.jobs", description: "Background work done and failed, per kind.");
        workDuration = meter.CreateHistogram<double>("askwerk.jobs.duration", "ms", "How long background work took.");
        workWait = meter.CreateHistogram<double>("askwerk.jobs.wait", "ms", "How long background work waited after it was due.");
        webhooks = meter.CreateCounter<long>("askwerk.webhooks.deliveries", description: "Webhook deliveries by outcome.");
        webhookDuration = meter.CreateHistogram<double>("askwerk.webhooks.duration", "ms", "How long the receiver took to answer.");
        emails = meter.CreateCounter<long>("askwerk.emails", description: "Emails sent and failed.");
        frontendErrors = meter.CreateCounter<long>("askwerk.frontend.errors", description: "Errors reported by the browser apps.");
    }

    /// <summary>When this instance started.</summary>
    public DateTimeOffset StartedAt { get; }

    /// <summary>When background work last looked for due jobs; null before the first round.</summary>
    public DateTimeOffset? LastRound => Interlocked.Read(ref lastRoundTicks) is var ticks and > 0 ? new DateTimeOffset(ticks, TimeSpan.Zero) : null;

    /// <summary>One API request.</summary>
    /// <param name="milliseconds">How long it took.</param>
    /// <param name="status">The HTTP status code.</param>
    public void Request(double milliseconds, int status)
    {
        var failed = status >= 500;
        requests.Add(1, new KeyValuePair<string, object?>("outcome", failed ? "server-error" : "ok"));
        requestDuration.Record(milliseconds);
        var step = Step();
        Add("requests", step);

        if (failed)
        {
            Add("server-errors", step);
        }

        durations.Enqueue((step, milliseconds));

        while (durations.Count > DurationsKept && durations.TryDequeue(out _))
        {
        }
    }

    /// <summary>A respondent started a response.</summary>
    public void ResponseStarted()
    {
        responses.Add(1, new KeyValuePair<string, object?>("state", "started"));
        Add("responses-started", Step());
    }

    /// <summary>A respondent finished a response.</summary>
    public void ResponseFinished()
    {
        responses.Add(1, new KeyValuePair<string, object?>("state", "finished"));
        Add("responses-finished", Step());
    }

    /// <summary>A sign-in failed: a wrong password or code.</summary>
    public void SignInFailed()
    {
        signIns.Add(1, new KeyValuePair<string, object?>("kind", "failed"));
        Add("sign-in-failures", Step());
    }

    /// <summary>An account was locked after failed sign-ins.</summary>
    public void LockedOut()
    {
        signIns.Add(1, new KeyValuePair<string, object?>("kind", "locked-out"));
        Add("lockouts", Step());
    }

    /// <summary>A browser app reported an error.</summary>
    /// <param name="service">askwerk-designer or askwerk-runner.</param>
    public void FrontendError(string service)
    {
        frontendErrors.Add(1, new KeyValuePair<string, object?>("service", service));
        Add(service == "askwerk-runner" ? "frontend-runner" : "frontend-designer", Step());
    }

    /// <summary>The job runner looked for due work.</summary>
    public void JobRound() => Interlocked.Exchange(ref lastRoundTicks, time.GetUtcNow().UtcTicks);

    /// <summary>A piece of background work finished.</summary>
    /// <param name="kind">The job kind or the nightly job's name.</param>
    /// <param name="duration">How long it took.</param>
    /// <param name="wait">How long it waited after it was due, for queued jobs.</param>
    public void WorkDone(string kind, TimeSpan duration, TimeSpan? wait = null)
    {
        var tags = new KeyValuePair<string, object?>("kind", kind);
        work.Add(1, tags, new KeyValuePair<string, object?>("outcome", "done"));
        workDuration.Record(duration.TotalMilliseconds, tags);

        if (wait is { } waited)
        {
            workWait.Record(Math.Max(0, waited.TotalMilliseconds), tags);
        }

        Count(GroupOf(kind), failed: false);
    }

    /// <summary>A piece of background work failed; it may run again.</summary>
    /// <param name="kind">The job kind or the nightly job's name.</param>
    /// <param name="what">What went wrong; email addresses and query strings are removed.</param>
    public void WorkFailed(string kind, string what)
    {
        work.Add(1, new KeyValuePair<string, object?>("kind", kind), new KeyValuePair<string, object?>("outcome", "failed"));
        var group = GroupOf(kind);
        Count(group, failed: true);
        lastFailures[group] = (time.GetUtcNow(), Scrub(what));
    }

    /// <summary>One webhook delivery attempt.</summary>
    /// <param name="delivered">Whether the receiver answered 2xx.</param>
    /// <param name="milliseconds">How long it took.</param>
    /// <param name="url">The receiver; only its scheme and host are kept.</param>
    /// <param name="status">The receiver's status code, if it answered.</param>
    public void Webhook(bool delivered, double milliseconds, string url, int? status)
    {
        webhooks.Add(1, new KeyValuePair<string, object?>("outcome", delivered ? "delivered" : "failed"));
        webhookDuration.Record(milliseconds);

        if (delivered)
        {
            Count(Webhooks, failed: false);
            return;
        }

        var host = Uri.TryCreate(url, UriKind.Absolute, out var uri) ? $"{uri.Scheme}://{uri.Host}" : "the receiver";
        Count(Webhooks, failed: true);
        lastFailures[Webhooks] = (time.GetUtcNow(), status is { } code ? $"{host} answered {code}" : $"{host} did not answer");
    }

    /// <summary>One email sent or failed.</summary>
    /// <param name="sent">Whether the mail server took it.</param>
    public void Email(bool sent)
    {
        emails.Add(1, new KeyValuePair<string, object?>("outcome", sent ? "sent" : "failed"));
        Count(sent ? "email-sent" : "email-failed", failed: false);
    }

    /// <summary>A series of the last hour, oldest step first.</summary>
    /// <param name="series">requests, server-errors, responses-started, responses-finished, sign-in-failures, lockouts, frontend-designer, frontend-runner.</param>
    /// <returns>Twelve counts.</returns>
    public long[] LastHour(string series)
    {
        var now = Step();

        return [.. Enumerable.Range(0, Steps).Select(index => hour.GetValueOrDefault((series, now - Steps + 1 + index)))];
    }

    /// <summary>The median and the slowest 5 % of the last hour's requests, in milliseconds.</summary>
    /// <returns>Both, or null when there were none.</returns>
    public (double Median, double Slowest)? RequestTimes()
    {
        var first = Step() - Steps + 1;
        var values = durations.Where(each => each.Step >= first).Select(each => each.Milliseconds).Order().ToArray();

        if (values.Length == 0)
        {
            return null;
        }

        return (values[values.Length / 2], values[Math.Min(values.Length - 1, (int)Math.Ceiling(values.Length * 0.95) - 1)]);
    }

    /// <summary>Done or failed in the last 24 hours, for a group of the Background work table.</summary>
    /// <param name="group">The group, see <see cref="GroupOf"/>.</param>
    /// <param name="failed">Failed, or done.</param>
    /// <returns>The count.</returns>
    public long Day(string group, bool failed)
    {
        var now = Hour();

        return day.Where(each => each.Key.Group == group && each.Key.Failed == failed && each.Key.Hour > now - 24).Sum(each => each.Value);
    }

    /// <summary>The last failure of a group, if it was in the last 24 hours.</summary>
    /// <param name="group">The group.</param>
    /// <returns>When and what, or null.</returns>
    public (DateTimeOffset At, string What)? LastFailure(string group) =>
        lastFailures.TryGetValue(group, out var last) && last.At > time.GetUtcNow().AddHours(-24) ? last : null;

    /// <summary>The Background work row a job kind or nightly job belongs to.</summary>
    /// <param name="kind">The job kind or the nightly job's name.</param>
    /// <returns>invitations, webhooks, file-deliveries, exports, closing-dates, nightly or other.</returns>
    public static string GroupOf(string kind) => kind switch
    {
        "send-invitations" or "send-reminders" or "auto-reminders" => "invitations",
        "webhook.deliver" => Webhooks,
        "file-delivery" => "file-deliveries",
        "prepare-export" or "delete-export" => "exports",
        "close-survey" => "closing-dates",
        "response-retention" or "audit-check" or "backup-schedule" => "nightly",
        _ => "other",
    };

    /// <summary>Removes what may be personal from a message: email addresses, query strings and long numbers.</summary>
    /// <param name="message">The message.</param>
    /// <returns>The message without them, at most 300 characters.</returns>
    public static string Scrub(string message)
    {
        ArgumentNullException.ThrowIfNull(message);
        var scrubbed = LongNumber().Replace(Query().Replace(EmailAddress().Replace(message, "[email]"), string.Empty), "[number]").Trim();

        return scrubbed.Length > 300 ? scrubbed[..300] + "…" : scrubbed;
    }

    /// <inheritdoc />
    public void Dispose() => meter.Dispose();

    private const string Webhooks = "webhooks";

    private long Step() => time.GetUtcNow().ToUnixTimeSeconds() / (StepMinutes * 60);

    private long Hour() => time.GetUtcNow().ToUnixTimeSeconds() / 3600;

    private void Add(string series, long step)
    {
        hour.AddOrUpdate((series, step), 1, (_, count) => count + 1);

        // Steps older than the hour are not read again.
        if (hour.Count > 400)
        {
            foreach (var old in hour.Keys.Where(key => key.Step < step - Steps))
            {
                hour.TryRemove(old, out _);
            }
        }
    }

    private void Count(string group, bool failed)
    {
        var now = Hour();
        day.AddOrUpdate((group, failed, now), 1, (_, count) => count + 1);

        if (day.Count > 600)
        {
            foreach (var old in day.Keys.Where(key => key.Hour <= now - 24))
            {
                day.TryRemove(old, out _);
            }
        }
    }

    [GeneratedRegex(@"[^\s<>""'@]+@[^\s<>""'@]+\.[^\s<>""'@]+")]
    private static partial Regex EmailAddress();

    [GeneratedRegex(@"\?[^\s""'<>]*")]
    private static partial Regex Query();

    [GeneratedRegex(@"\d{6,}")]
    private static partial Regex LongNumber();
}
