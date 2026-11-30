// SPDX-License-Identifier: AGPL-3.0-only
using System.IO.Compression;
using System.Text.Json;
using Askwerk.Application.Auditing;
using Askwerk.Application.Persistence;
using Askwerk.Application.Storage;
using Askwerk.Application.Telemetry;
using Askwerk.Domain.Auditing;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Net.Http.Headers;

namespace Askwerk.Api.App.Results;

/// <summary>
/// Files respondents attached (AWK-102), taken out by members who read results or by an API key with responses:read.
/// A file is always served as a download, never shown in the page, and every download is in the audit log, like an
/// export. Row-level security keeps every query in the caller's organisation.
/// </summary>
public sealed class ResponseFileDownloads(AskwerkDbContext context, IFileStorage storage, IAuditWriter audit, IUnitOfWork unitOfWork, TimeProvider time, ITraceContext trace)
{
    /// <summary>One file of a survey, as an attachment; null when the survey or the file is not found.</summary>
    /// <param name="http">The request, for its response headers.</param>
    /// <param name="surveyId">The survey.</param>
    /// <param name="fileId">The file.</param>
    /// <param name="actor">Who takes it out, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The file, or null.</returns>
    public async Task<IActionResult?> FileAsync(HttpContext http, Guid surveyId, Guid fileId, (AuditActorKind Kind, string Id) actor, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(http);

        if (!await SurveyExistsAsync(surveyId, cancellationToken)
            || await context.ResponseFiles.AsNoTracking().FirstOrDefaultAsync(file => file.Id == fileId && file.SurveyId == surveyId, cancellationToken) is not { } file
            || storage.OpenRead(file.StorageKey) is not { } bytes)
        {
            return null;
        }

        await audit.WriteAsync(new AuditContent(time.GetUtcNow(), file.TenantId, actor.Kind, actor.Id, "response-file.downloaded", "ResponseFile", file.Id.ToString(), JsonSerializer.Serialize(new { surveyId, responseId = file.ResponseId }), trace.CurrentTraceId), cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        Downloaded(http);

        return new FileStreamResult(bytes, file.ContentType) { FileDownloadName = file.OriginalName };
    }

    /// <summary>All files of one question as a ZIP, oldest first, numbered so equal names stay apart; null when not found.</summary>
    /// <param name="http">The request, for its response headers.</param>
    /// <param name="surveyId">The survey.</param>
    /// <param name="questionId">The question's id in the definition.</param>
    /// <param name="actor">Who takes them out, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The ZIP, or null.</returns>
    public async Task<IActionResult?> ZipAsync(HttpContext http, Guid surveyId, string questionId, (AuditActorKind Kind, string Id) actor, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(http);
        var survey = await context.Surveys.AsNoTracking().FirstOrDefaultAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken);
        var variable = survey is null ? null : await VariableAsync(surveyId, questionId, cancellationToken);

        if (survey is null || variable is null)
        {
            return null;
        }

        var files = await context.ResponseFiles.AsNoTracking()
            .Where(file => file.SurveyId == surveyId && file.QuestionKey == questionId)
            .OrderBy(file => file.CreatedAt).ThenBy(file => file.Id)
            .ToListAsync(cancellationToken);
        var zip = new FileStream(Path.GetTempFileName(), FileMode.Create, FileAccess.ReadWrite, FileShare.None, 64 * 1024, FileOptions.DeleteOnClose | FileOptions.Asynchronous);

        using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, leaveOpen: true))
        {
            for (var index = 0; index < files.Count; index++)
            {
                await using var bytes = storage.OpenRead(files[index].StorageKey);

                if (bytes is null)
                {
                    continue;
                }

                // Pictures and office documents are compressed already; storing them fast keeps the download quick.
                await using var entry = await archive.CreateEntry($"{index + 1:000}-{files[index].OriginalName}", CompressionLevel.Fastest).OpenAsync(cancellationToken);
                await bytes.CopyToAsync(entry, cancellationToken);
            }
        }

        zip.Position = 0;
        await audit.WriteAsync(new AuditContent(time.GetUtcNow(), survey.TenantId, actor.Kind, actor.Id, "response-files.downloaded", "Survey", surveyId.ToString(), JsonSerializer.Serialize(new { question = questionId, files = files.Count }), trace.CurrentTraceId), cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        Downloaded(http);

        return new FileStreamResult(zip, "application/zip") { FileDownloadName = $"{variable}-files.zip" };
    }

    /// <summary>Never sniffed into something the browser would run or show.</summary>
    private static void Downloaded(HttpContext http)
    {
        http.Response.Headers[HeaderNames.XContentTypeOptions] = "nosniff";
        http.Response.Headers.CacheControl = "private, no-store";
    }

    private Task<bool> SurveyExistsAsync(Guid surveyId, CancellationToken cancellationToken) =>
        context.Surveys.AnyAsync(row => row.Id == surveyId && row.DeletedAt == null, cancellationToken);

    /// <summary>The variable of a file upload question in any published version; null when there is none.</summary>
    private async Task<string?> VariableAsync(Guid surveyId, string questionId, CancellationToken cancellationToken)
    {
        var versions = await context.SurveyVersions.AsNoTracking()
            .Where(version => version.SurveyId == surveyId && version.State != SurveyVersionState.Draft)
            .OrderByDescending(version => version.Number)
            .ToListAsync(cancellationToken);

        return versions
            .SelectMany(version => version.ReadDefinition().Pages.SelectMany(page => page.Questions))
            .FirstOrDefault(question => question.Id == questionId && question.Type == QuestionType.File)?.Variable;
    }
}
