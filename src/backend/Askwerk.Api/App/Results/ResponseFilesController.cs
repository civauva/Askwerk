// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Identity;
using Askwerk.Domain.Auditing;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Askwerk.Api.App.Results;

/// <summary>
/// Files respondents attached to file upload questions (AWK-102), for members of the organisation, who read results:
/// one at a time, or all of a question as a ZIP. Each download is in the audit log.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
[Route("api/app/surveys/{surveyId:guid}")]
public sealed class ResponseFilesController(ResponseFileDownloads downloads) : ControllerBase
{
    /// <summary>Downloads one attached file.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="fileId">The file.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The file as an attachment; 404 when it is not one of this survey's in this organisation.</returns>
    [HttpGet("files/{fileId:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Download(Guid surveyId, Guid fileId, CancellationToken cancellationToken) =>
        await downloads.FileAsync(HttpContext, surveyId, fileId, Actor(), cancellationToken) ?? NotFound();

    /// <summary>Downloads all files of a file upload question as one ZIP.</summary>
    /// <param name="surveyId">The survey.</param>
    /// <param name="questionId">The question's id in the definition.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The ZIP; 404 when the survey has no such question in this organisation.</returns>
    [HttpGet("questions/{questionId}/files")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DownloadAll(Guid surveyId, string questionId, CancellationToken cancellationToken) =>
        await downloads.ZipAsync(HttpContext, surveyId, questionId, Actor(), cancellationToken) ?? NotFound();

    private (AuditActorKind Kind, string Id) Actor() => (AuditActorKind.User, User.UserId().ToString()!);
}
