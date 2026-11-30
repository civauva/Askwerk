// SPDX-License-Identifier: AGPL-3.0-only
using System.IO.Compression;

namespace Askwerk.Domain.Surveys;

/// <summary>A file whose content was recognised.</summary>
/// <param name="Kind">pictures, pdf or office.</param>
/// <param name="ContentType">The media type found from the content.</param>
/// <param name="Extension">The usual extension, without the dot.</param>
public sealed record DetectedFile(string Kind, string ContentType, string Extension);

/// <summary>
/// What a file upload question takes (AWK-102): pictures (JPEG, PNG, WebP, HEIC), PDF, office documents (DOCX, XLSX,
/// PPTX), up to 10 MB a file. A file is told by its content, never by its name or the type the browser claims.
/// </summary>
public static class FileUploads
{
    /// <summary>The largest file, in bytes.</summary>
    public const long MaxBytes = 10 * 1024 * 1024;

    private static readonly string[] HeifBrands = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];

    /// <summary>Gets the kinds of files a question may take; the same list as fileKinds in packages/schema.</summary>
    public static IReadOnlyList<string> Kinds { get; } = ["pictures", "pdf", "office"];

    /// <summary>Gets how many files a question may take; the same list as fileCounts in packages/schema.</summary>
    public static IReadOnlyList<int> Counts { get; } = [1, 2, 3, 5, 10];

    /// <summary>The kinds a question takes: its own, or pictures and PDF.</summary>
    /// <param name="question">A file upload question.</param>
    /// <returns>The kinds.</returns>
    public static IReadOnlyList<string> KindsOf(Question question)
    {
        ArgumentNullException.ThrowIfNull(question);

        return question.Upload?.Kinds ?? ["pictures", "pdf"];
    }

    /// <summary>How many files a question takes: its own count, or one.</summary>
    /// <param name="question">A file upload question.</param>
    /// <returns>The count.</returns>
    public static int CountOf(Question question)
    {
        ArgumentNullException.ThrowIfNull(question);

        return question.Upload?.Count ?? 1;
    }

    /// <summary>What a file is, from its content; null for anything that is not an allowed kind.</summary>
    /// <param name="file">The whole file.</param>
    /// <returns>The kind and media type; null when not recognised.</returns>
    public static DetectedFile? Detect(byte[] file)
    {
        ArgumentNullException.ThrowIfNull(file);
        var head = file.AsSpan(0, Math.Min(file.Length, 16));

        if (head.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF]))
        {
            return new DetectedFile("pictures", "image/jpeg", "jpg");
        }

        if (head.StartsWith((ReadOnlySpan<byte>)[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
        {
            return new DetectedFile("pictures", "image/png", "png");
        }

        if (head.Length >= 12 && head[..4].SequenceEqual("RIFF"u8) && head[8..12].SequenceEqual("WEBP"u8))
        {
            return new DetectedFile("pictures", "image/webp", "webp");
        }

        // HEIC from phones: an ISO media file whose brand is one of HEIF's.
        if (head.Length >= 12 && head[4..8].SequenceEqual("ftyp"u8) && HeifBrands.Contains(System.Text.Encoding.ASCII.GetString(head[8..12])))
        {
            return new DetectedFile("pictures", "image/heic", "heic");
        }

        if (head.StartsWith("%PDF-"u8))
        {
            return new DetectedFile("pdf", "application/pdf", "pdf");
        }

        return head.StartsWith((ReadOnlySpan<byte>)[0x50, 0x4B, 0x03, 0x04]) ? DetectOffice(file) : null;
    }

    /// <summary>
    /// An office document is a zip container: it must open as one, hold [Content_Types].xml and the main part of
    /// Word, Excel or PowerPoint, and no macros. Only the directory is read; nothing is unpacked.
    /// </summary>
    private static DetectedFile? DetectOffice(byte[] file)
    {
        try
        {
            using var archive = new ZipArchive(new MemoryStream(file, writable: false), ZipArchiveMode.Read);
            var names = archive.Entries.Select(entry => entry.FullName).ToHashSet(StringComparer.Ordinal);

            if (!names.Contains("[Content_Types].xml") || names.Any(name => name.EndsWith("vbaProject.bin", StringComparison.OrdinalIgnoreCase)))
            {
                return null;
            }

            if (names.Contains("word/document.xml"))
            {
                return new DetectedFile("office", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx");
            }

            if (names.Contains("xl/workbook.xml"))
            {
                return new DetectedFile("office", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx");
            }

            return names.Contains("ppt/presentation.xml")
                ? new DetectedFile("office", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx")
                : null;
        }
        catch (InvalidDataException)
        {
            return null;
        }
    }
}
