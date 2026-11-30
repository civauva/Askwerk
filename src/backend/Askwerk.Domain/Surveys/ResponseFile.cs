// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Surveys;

/// <summary>
/// A file a respondent attached to a file upload question (AWK-102). Its bytes live in file storage under
/// <see cref="StorageKey"/>; the row holds what was checked about it. It belongs to the response: deleting the
/// response deletes the row (the foreign key cascades) and the bytes.
/// </summary>
public sealed class ResponseFile
{
    // For EF Core.
    private ResponseFile()
    {
        QuestionKey = "";
        OriginalName = "";
        ContentType = "";
        Sha256 = "";
        StorageKey = "";
    }

    /// <summary>Gets the id.</summary>
    public Guid Id { get; private set; }

    /// <summary>Gets the organisation; row-level security key.</summary>
    public Guid TenantId { get; private set; }

    /// <summary>Gets the survey.</summary>
    public Guid SurveyId { get; private set; }

    /// <summary>Gets the response the file belongs to.</summary>
    public Guid ResponseId { get; private set; }

    /// <summary>Gets the question's id in the definition.</summary>
    public string QuestionKey { get; private set; }

    /// <summary>Gets the file name as uploaded, for display only.</summary>
    public string OriginalName { get; private set; }

    /// <summary>Gets the media type found from the content, not the one the browser claimed.</summary>
    public string ContentType { get; private set; }

    /// <summary>Gets the size in bytes.</summary>
    public long Size { get; private set; }

    /// <summary>Gets the SHA-256 of the content, hex.</summary>
    public string Sha256 { get; private set; }

    /// <summary>Gets where file storage keeps the bytes.</summary>
    public string StorageKey { get; private set; }

    /// <summary>Gets when it was uploaded.</summary>
    public DateTimeOffset CreatedAt { get; private set; }

    /// <summary>A checked upload.</summary>
    /// <param name="id">New id.</param>
    /// <param name="tenantId">The organisation.</param>
    /// <param name="surveyId">The survey.</param>
    /// <param name="responseId">The response.</param>
    /// <param name="questionKey">The question's id in the definition.</param>
    /// <param name="originalName">Name as uploaded; only the last part of a path is kept.</param>
    /// <param name="contentType">Media type found from the content.</param>
    /// <param name="size">Size in bytes.</param>
    /// <param name="sha256">Hash of the content.</param>
    /// <param name="storageKey">Key in file storage.</param>
    /// <param name="now">The time.</param>
    /// <returns>The file.</returns>
    public static ResponseFile Create(Guid id, Guid tenantId, Guid surveyId, Guid responseId, string questionKey, string? originalName, string contentType, long size, string sha256, string storageKey, DateTimeOffset now)
    {
        var name = (originalName ?? "").Replace('\\', '/');
        name = new string([.. name[(name.LastIndexOf('/') + 1)..].Where(character => !char.IsControl(character))]).Trim();

        return new ResponseFile
        {
            Id = id,
            TenantId = tenantId,
            SurveyId = surveyId,
            ResponseId = responseId,
            QuestionKey = questionKey,
            OriginalName = name.Length == 0 ? "file" : name[..Math.Min(name.Length, 200)],
            ContentType = contentType,
            Size = size,
            Sha256 = sha256,
            StorageKey = storageKey,
            CreatedAt = now,
        };
    }
}
