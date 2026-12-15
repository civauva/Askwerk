// SPDX-License-Identifier: AGPL-3.0-only
using System.Diagnostics;
using System.Reflection;
using System.Text.RegularExpressions;
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Api.Integrations;
using Askwerk.Infrastructure.Diagnostics;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Diagnostics;

/// <summary>
/// Keeps every API request Askwerk refused or failed for 30 days (W71, AWK-129), so Diagnostics → Recent errors finds
/// the reference of an error toast: who, what, the stable code and the trace. Signed out (401), not found (404) and
/// too many calls (429) are ordinary answers and not kept. Writes with the owner's connection; a failure to write is
/// logged as a warning and never changes the answer.
/// </summary>
public sealed partial class RequestErrorLog(AskwerkSettings askwerk, TimeProvider time, ILogger<RequestErrorLog> logger)
{
    /// <summary>How long entries are kept.</summary>
    public static readonly TimeSpan Kept = TimeSpan.FromDays(30);

    /// <summary>Where the result filter leaves the refusal's code for the log.</summary>
    internal const string CodeKey = "AskwerkRefusalCode";

    private static readonly int[] Refusals = [StatusCodes.Status400BadRequest, StatusCodes.Status403Forbidden, StatusCodes.Status409Conflict, StatusCodes.Status412PreconditionFailed, StatusCodes.Status413PayloadTooLarge, StatusCodes.Status415UnsupportedMediaType, StatusCodes.Status422UnprocessableEntity];

    /// <summary>Whether a request with this path and status is kept.</summary>
    /// <param name="path">The request path.</param>
    /// <param name="status">The answer's status.</param>
    /// <returns>True for refusals and server errors of the API, except the browser's own telemetry.</returns>
    public static bool Keeps(PathString path, int status) =>
        (path.StartsWithSegments("/api") || path.StartsWithSegments("/mcp"))
        && !path.StartsWithSegments("/api/app/telemetry")
        && (status >= 500 || Refusals.Contains(status));

    /// <summary>Records the request, if it is one to keep.</summary>
    /// <param name="context">The finished request.</param>
    /// <returns>A task.</returns>
    public async Task RecordAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        var status = context.Response.StatusCode;

        if (!Keeps(context.Request.Path, status) || Activity.Current?.TraceId.ToHexString() is not { } traceId)
        {
            return;
        }

        var endpoint = context.GetEndpoint();
        var action = endpoint?.Metadata.GetMetadata<ControllerActionDescriptor>() is { } descriptor ? $"{descriptor.ControllerName}.{descriptor.ActionName}" : string.Empty;
        var route = (endpoint as RouteEndpoint)?.RoutePattern.RawText?.TrimStart('/') ?? "…";
        var user = context.User;
        var (kind, actor) = user.UserId() is { } userId ? ("user", (Guid?)userId)
            : user.OAuthClientId() is { } clientId ? ("oauth-client", clientId)
            : user.ApiKeyId() is { } keyId ? ("api-key", keyId)
            : ("anonymous", null);
        var now = time.GetUtcNow();
        var row = new RequestErrorRow
        {
            Id = Guid.CreateVersion7(now),
            At = now,
            TenantId = user.TenantId(),
            ActorKind = kind,
            ActorId = actor,
            Method = context.Request.Method,
            Route = route.Length > 300 ? route[..300] : route,
            Action = action,
            SubjectId = Subject(context),
            Status = status,
            Code = status >= 500 ? null : context.Items[CodeKey] as string,
            TraceId = traceId,
        };

        try
        {
            await using var owner = AskwerkDbContext.Create(askwerk.OwnerConnectionString);
            owner.RequestErrors.Add(row);
            await owner.SaveChangesAsync(CancellationToken.None);
            await owner.RequestErrors.Where(old => old.At < now - Kept).ExecuteDeleteAsync(CancellationToken.None);
        }
#pragma warning disable CA1031 // Keeping the error must never change the answer, whatever fails.
        catch (Exception exception)
#pragma warning restore CA1031
        {
            LogNotKept(logger, status, exception.GetType().Name);
        }
    }

    // The survey the call was about, else the thing named by the route's id.
    private static Guid? Subject(HttpContext context)
    {
        var values = context.Request.RouteValues;

        foreach (var name in new[] { "surveyId", "id" })
        {
            if (values.TryGetValue(name, out var value) && Guid.TryParse(value?.ToString(), out var id))
            {
                return id;
            }
        }

        return null;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "A refused or failed request ({Status}) was not kept for Diagnostics: {Error}")]
    private static partial void LogNotKept(ILogger logger, int status, string error);
}

/// <summary>Leaves the stable code of a refusal (W71) where <see cref="RequestErrorLog"/> finds it.</summary>
public sealed partial class RefusalCodeFilter : IAsyncAlwaysRunResultFilter
{
    /// <inheritdoc />
    public Task OnResultExecutionAsync(ResultExecutingContext context, ResultExecutionDelegate next)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(next);

        if (CodeOf(context.Result) is { } code)
        {
            context.HttpContext.Items[RequestErrorLog.CodeKey] = code;
        }

        return next();
    }

    /// <summary>The stable code of a refusal: a problem's code, a validation problem's first error, or a Code member.</summary>
    /// <param name="result">The action's result.</param>
    /// <returns>The code, or null when there is none or it is not a code (e.g. a sentence from model validation: invalid).</returns>
    internal static string? CodeOf(IActionResult? result)
    {
        var code = result switch
        {
            PublicApi.ProblemResult problem => problem.Code,
            ObjectResult { StatusCode: >= 400, Value: ValidationProblemDetails validation } => validation.Errors.Values.SelectMany(errors => errors).FirstOrDefault() ?? "invalid",
            ObjectResult { StatusCode: >= 400, Value: ProblemDetails problem } => problem.Extensions.TryGetValue("code", out var value) ? value?.ToString() : null,
            ObjectResult { StatusCode: >= 400, Value: { } value } => value.GetType().GetProperty("Code", BindingFlags.Public | BindingFlags.Instance)?.GetValue(value) as string,
            _ => null,
        };

        return code is null ? null : CodePattern().IsMatch(code) ? code : "invalid";
    }

    [GeneratedRegex("^[a-z0-9][a-z0-9.-]{0,79}$")]
    private static partial Regex CodePattern();
}
