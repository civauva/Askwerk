// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.App.Exports;
using Askwerk.Api.Integrations;
using Askwerk.Api.Identity;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Askwerk.Api.App.Results;

/// <summary>Public API: a file a respondent attached to a file upload question (AWK-102), the target of an export's links.</summary>
[ApiController]
[ApiExplorerSettings(GroupName = PublicApi.Group)]
[Authorize(Policy = PublicApi.ResponsesRead)]
[Route("api/v1/surveys/{surveyId:guid}")]
[Produces("application/json")]
public sealed class PublicResponseFilesController(ResponseFileDownloads downloads) : ControllerBase
{
    /// <summary>Downloads a file a respondent attached.</summary>
    /// <remarks>
    /// Scope responses:read. The link is in an export's &lt;VARIABLE&gt;_links column and in the answer's files. The
    /// file comes as an attachment with the media type found from its content; the download is in the audit log.
    /// </remarks>
    /// <param name="surveyId">The survey.</param>
    /// <param name="fileId">The file.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The file.</returns>
    /// <response code="200">The file, as an attachment.</response>
    /// <response code="401">unauthorized: no valid API key.</response>
    /// <response code="403">scope-missing: the key lacks responses:read.</response>
    /// <response code="404">file-not-found.</response>
    [HttpGet("files/{fileId:guid}")]
    [ProducesResponseType(typeof(Stream), StatusCodes.Status200OK, "application/octet-stream")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound, "application/problem+json")]
    public async Task<IActionResult> Download(Guid surveyId, Guid fileId, CancellationToken cancellationToken) =>
        await downloads.FileAsync(HttpContext, surveyId, fileId, new ExportActor(null, User.ApiKeyId(), User.OAuthClientId()).Audit, cancellationToken)
        ?? PublicApi.Problem(HttpContext, StatusCodes.Status404NotFound, "file-not-found");
}
