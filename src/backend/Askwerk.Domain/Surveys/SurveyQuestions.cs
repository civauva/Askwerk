// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Surveys;

/// <summary>
/// The questions of a survey, counted the same everywhere (AWK-100): the publish dialog, the welcome page, the
/// invitation and Results. Text blocks, pictures and the privacy notice are not questions; questions shown only by
/// logic are. Twin of surveyQuestions in packages/schema/src/counts.ts.
/// </summary>
public static class SurveyQuestions
{
    /// <summary>The questions of a survey in order.</summary>
    /// <param name="definition">The survey.</param>
    /// <returns>Its questions.</returns>
    public static IReadOnlyList<Question> Of(SurveyDefinition definition)
    {
        ArgumentNullException.ThrowIfNull(definition);

        return [.. definition.Pages.SelectMany(page => page.Questions).Where(question => question.Type is not (QuestionType.TextBlock or QuestionType.Image or QuestionType.Privacy))];
    }
}
