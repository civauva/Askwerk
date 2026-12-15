// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Surveys;

namespace Askwerk.Application.SurveyImports;

/// <summary>The tool a survey file was exported from (AWK-123).</summary>
public enum ImportSource
{
    /// <summary>A LimeSurvey survey structure (.lss, XML).</summary>
    LimeSurvey,

    /// <summary>A Qualtrics survey file (.qsf, JSON).</summary>
    Qualtrics,
}

/// <summary>Whether a line of the import report says something was simplified or left out.</summary>
public enum ImportLineKind
{
    /// <summary>Taken over, but not exactly as it was.</summary>
    Simplified,

    /// <summary>Not taken over.</summary>
    LeftOut,
}

/// <summary>One line of the import report (W67 B and C). The app writes the sentence from the code, in its language.</summary>
/// <param name="Question">The variable of the question it is about; null for the survey as a whole.</param>
/// <param name="Kind">Simplified or left out.</param>
/// <param name="Code">What happened, e.g. "dual-scale-first-scale" or "type-not-supported".</param>
/// <param name="Detail">The name in the file, e.g. the original question code or type, when the sentence needs it.</param>
public sealed record ImportLine(string? Question, ImportLineKind Kind, string Code, string? Detail = null);

/// <summary>A survey read from a file: the draft definition and what the report says about it.</summary>
/// <param name="Source">The tool it came from.</param>
/// <param name="SourceVersion">The tool's major version when the file says it ("6"), else empty.</param>
/// <param name="Title">The survey's title in its default language.</param>
/// <param name="Definition">The definition for the new draft.</param>
/// <param name="Questions">Questions in the file (text displays included).</param>
/// <param name="Taken">Questions taken over as they were.</param>
/// <param name="Simplified">Questions taken over with at least one simplification.</param>
/// <param name="LeftOut">Questions not taken over.</param>
/// <param name="Lines">The report, in the order of the file.</param>
public sealed record SurveyImport(
    ImportSource Source,
    string SourceVersion,
    string Title,
    SurveyDefinition Definition,
    int Questions,
    int Taken,
    int Simplified,
    int LeftOut,
    IReadOnlyList<ImportLine> Lines);

/// <summary>A survey, or why the file could not be read.</summary>
/// <param name="Import">The survey; null when the file could not be read.</param>
/// <param name="Error">not-a-survey-export, file-damaged, too-old or no-questions; null when it was read.</param>
public sealed record ImportResult(SurveyImport? Import, string? Error)
{
    /// <summary>A file that could not be read.</summary>
    /// <param name="error">Why.</param>
    /// <returns>The result.</returns>
    public static ImportResult Failed(string error) => new(null, error);
}
