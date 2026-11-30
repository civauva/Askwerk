// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Surveys;

/// <summary>
/// The survey's name as respondents see it (AWK-100): the welcome title, as the runner shows it; without one, the
/// survey's own title (AWK-102). Used by the PDF and the messages.
/// </summary>
public static class SurveyTitles
{
    /// <summary>The welcome title in the language, else in the survey's default language; null when there is none.</summary>
    /// <param name="definition">The survey.</param>
    /// <param name="language">The reader's language.</param>
    /// <returns>The title, or null.</returns>
    public static string? Own(SurveyDefinition definition, string language)
    {
        ArgumentNullException.ThrowIfNull(definition);
        var title = definition.Welcome?.Title;

        return title is not null && title.TryGetValue(language, out var value) && !string.IsNullOrWhiteSpace(value) ? value.Trim()
            : title is not null && title.TryGetValue(definition.DefaultLanguage, out var fallback) && !string.IsNullOrWhiteSpace(fallback) ? fallback.Trim()
            : null;
    }

    /// <summary>The title respondents see: the welcome title, else the survey's title, else "Welcome".</summary>
    /// <param name="definition">The survey.</param>
    /// <param name="language">The reader's language.</param>
    /// <param name="title">The survey's title.</param>
    /// <returns>The title.</returns>
    public static string Shown(SurveyDefinition definition, string language, string? title) =>
        Own(definition, language) ?? (string.IsNullOrWhiteSpace(title) ? (language == "de" ? "Willkommen" : "Welcome") : title.Trim());
}
