// SPDX-License-Identifier: AGPL-3.0-only
using System.Text;
using System.Text.Json;
using System.Xml;
using System.Xml.Linq;

namespace Askwerk.Application.SurveyImports;

/// <summary>Reads a LimeSurvey (.lss) or Qualtrics (.qsf) survey export into a draft definition with a report (AWK-123).</summary>
public static class SurveyImporter
{
    /// <summary>The largest file read: 10 MB.</summary>
    public const long MaxBytes = 10 * 1024 * 1024;

    /// <summary>Reads one survey file; the format is told from its content, not its name.</summary>
    /// <param name="file">The file.</param>
    /// <param name="newId">Makes the ids of pages and questions.</param>
    /// <returns>The survey with its report, or why the file could not be read.</returns>
    public static ImportResult Read(Stream file, Func<string> newId)
    {
        ArgumentNullException.ThrowIfNull(file);
        ArgumentNullException.ThrowIfNull(newId);

        using var memory = new MemoryStream();
        file.CopyTo(memory);
        var bytes = memory.ToArray();
        var text = new UTF8Encoding(false).GetString(bytes).TrimStart('﻿', ' ', '\t', '\r', '\n');

        return text.Length == 0 ? ImportResult.Failed("not-a-survey-export") : text[0] switch
        {
            '<' => Xml(text, newId),
            '{' => Json(text, newId),
            _ => ImportResult.Failed("not-a-survey-export"),
        };
    }

    private static ImportResult Xml(string text, Func<string> newId)
    {
        // No DTDs, no external entities, nothing fetched: a survey file never needs them.
        var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersFromEntities = 0, IgnoreComments = true };
        XDocument document;

        try
        {
            using var reader = XmlReader.Create(new StringReader(text), settings);
            document = XDocument.Load(reader);
        }
        catch (XmlException)
        {
            return ImportResult.Failed(text.Contains("<!DOCTYPE", StringComparison.OrdinalIgnoreCase) || !text.Contains("<LimeSurveyDocType>", StringComparison.Ordinal) ? "not-a-survey-export" : "file-damaged");
        }

        return LimeSurveyReader.Read(document, newId);
    }

    private static ImportResult Json(string text, Func<string> newId)
    {
        try
        {
            using var document = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = 128, AllowTrailingCommas = true });
            return QualtricsReader.Read(document.RootElement, newId);
        }
        catch (JsonException)
        {
            return ImportResult.Failed(text.Contains("\"SurveyEntry\"", StringComparison.Ordinal) ? "file-damaged" : "not-a-survey-export");
        }
    }
}
