// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

namespace Askwerk.Api.App.Surveys;

/// <summary>
/// An archived survey is read-only (AWK-95): every change to it is answered with 409 archived before the action runs.
/// The survey is the route's surveyId, or its id. Reading, results, exports and Duplicate stay open.
/// </summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class RefusedWhenArchivedAttribute : ActionFilterAttribute
{
    /// <summary>The code of the refusal.</summary>
    public const string Code = "archived";

    /// <inheritdoc />
    public override async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(next);

        if (SurveyOf(context) is { } surveyId)
        {
            var database = context.HttpContext.RequestServices.GetRequiredService<AskwerkDbContext>();

            // Row-level security keeps this to the organisation: another organisation's survey stays a 404.
            if (await database.Surveys.AnyAsync(survey => survey.Id == surveyId && survey.DeletedAt == null && survey.Status == SurveyStatus.Archived, context.HttpContext.RequestAborted))
            {
                context.Result = new ConflictObjectResult(new PublishProblem(Code, [], System.Diagnostics.Activity.Current?.TraceId.ToHexString()));

                return;
            }
        }

        await next();
    }

    private static Guid? SurveyOf(ActionExecutingContext context)
    {
        var values = context.RouteData.Values;
        var value = values.TryGetValue("surveyId", out var surveyId) ? surveyId : values.GetValueOrDefault("id");

        return Guid.TryParse(value?.ToString(), out var id) ? id : null;
    }
}
