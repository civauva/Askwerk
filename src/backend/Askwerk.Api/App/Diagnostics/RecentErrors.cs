// SPDX-License-Identifier: AGPL-3.0-only
using System.Collections.Concurrent;
using System.Diagnostics;

namespace Askwerk.Api.App.Diagnostics;

/// <summary>One error-level log entry as Diagnostics shows it (W66).</summary>
/// <param name="At">When (UTC).</param>
/// <param name="Where">The route, the browser app and its page, or the part of Askwerk that logged it.</param>
/// <param name="What">The message, without email addresses, query strings or long numbers.</param>
/// <param name="Detail">The exception's type and message, scrubbed the same way; null without one.</param>
/// <param name="TraceId">The reference people see in error messages; null outside a request or job.</param>
public sealed record RecentError(DateTimeOffset At, string Where, string What, string? Detail, string? TraceId);

/// <summary>
/// Keeps the last 200 error-level log entries of this instance in memory for Diagnostics (observability.md, AWK-119);
/// they are gone after a restart.
/// </summary>
public sealed class RecentErrors(TimeProvider time, IHttpContextAccessor http) : ILoggerProvider
{
    /// <summary>How many are kept.</summary>
    public const int Kept = 200;

    private readonly ConcurrentQueue<RecentError> entries = new();

    /// <summary>The kept entries, newest first.</summary>
    public IReadOnlyList<RecentError> Newest => [.. entries.Reverse()];

    /// <inheritdoc />
    public ILogger CreateLogger(string categoryName) => new Logger(this, categoryName);

    /// <inheritdoc />
    public void Dispose()
    {
    }

    private void Keep(RecentError entry)
    {
        entries.Enqueue(entry);

        while (entries.Count > Kept && entries.TryDequeue(out _))
        {
        }
    }

    private sealed class Logger(RecentErrors owner, string category) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        // The readiness check logs "Unhealthy" while the first start runs: an answer, not a fault; the Database part shows it.
        private readonly bool quiet = category.StartsWith("Microsoft.Extensions.Diagnostics.HealthChecks", StringComparison.Ordinal);

        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Error && !quiet;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel))
            {
                return;
            }

            var values = state as IReadOnlyList<KeyValuePair<string, object?>> ?? [];
            string? Value(string name) => values.FirstOrDefault(pair => pair.Key == name).Value?.ToString();
            var activity = Activity.Current;
            string where;
            string what;
            string? traceId;

            if (category == "Askwerk.Frontend")
            {
                // A browser app's error (AWK-14): its page and its own reference.
                where = (Value("Service") == "askwerk-runner" ? "Surveys" : "Designer") + (Value("Route") is { Length: > 0 } route ? " · " + route : string.Empty);
                what = Value("Message") ?? Value("Name") ?? "Error in the browser";
                traceId = Value("ClientTraceId");
            }
            else
            {
                where = owner.RouteOfRequest() ?? category[(category.LastIndexOf('.') + 1)..];
                what = formatter(state, exception);
                traceId = activity?.TraceId.ToString();
            }

            var detail = exception is null ? null : AskwerkMetrics.Scrub($"{exception.GetType().FullName} · {exception.Message}");
            owner.Keep(new RecentError(owner.NowFor(), where, AskwerkMetrics.Scrub(what), detail, traceId));
        }
    }

    private DateTimeOffset NowFor() => time.GetUtcNow();

    // The route template, never the address with its ids: POST /api/app/surveys/{id}/publish.
    private string? RouteOfRequest()
    {
        var context = http.HttpContext;

        if (context is null)
        {
            return null;
        }

        var template = (context.GetEndpoint() as Microsoft.AspNetCore.Routing.RouteEndpoint)?.RoutePattern.RawText;

        return $"{context.Request.Method} /{(template ?? "…").TrimStart('/')}";
    }
}
