// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Integrations;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Askwerk.Api.App.Participants;

/// <summary>
/// Contacts can be off for an organisation (W59): then the address book is answered with 409 contacts-off, in the
/// public API as a problem. The contacts are kept; switching Contacts on again brings them back.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class RefusedWhenContactsOffAttribute : ActionFilterAttribute
{
    /// <summary>The code of the refusal.</summary>
    public const string Code = "contacts-off";

    /// <inheritdoc />
    public override async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(next);
        var database = context.HttpContext.RequestServices.GetRequiredService<AskwerkDbContext>();

        if (!await PartnerLibrary.ContactsOnAsync(database, context.HttpContext.RequestAborted))
        {
            context.Result = context.HttpContext.Request.Path.StartsWithSegments("/api/v1", StringComparison.OrdinalIgnoreCase)
                ? PublicApi.Problem(context.HttpContext, StatusCodes.Status409Conflict, Code)
                : new ConflictObjectResult(new ParticipantProblem(Code, System.Diagnostics.Activity.Current?.TraceId.ToHexString()));

            return;
        }

        await next();
    }
}
