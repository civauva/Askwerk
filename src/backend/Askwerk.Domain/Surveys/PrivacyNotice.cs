// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Surveys;

/// <summary>
/// The privacy notice question (AWK-101): its template's placeholders, whether a respondent agreed, and the contact
/// questions only those who agree see. Twin of packages/schema/src/privacy.ts.
/// </summary>
public static class PrivacyNotice
{
    /// <summary>The option code stored when the respondent switches "I agree" on.</summary>
    public const string AgreedCode = "agreed";

    /// <summary>
    /// Every placeholder the templates leave for the author to fill in, of all languages, in the order of
    /// packages/schema/src/privacy-template.json (a test holds the two equal).
    /// </summary>
    public static IReadOnlyList<string> Placeholders { get; } =
    [
        "[purpose of the contact data, e.g. future donor communication]",
        "[Link to the privacy policy]",
        "[Organisation]",
        "[Link to the data protection web service]",
        "[Zweck der Kontaktdaten, z. B. der künftigen Spendenkommunikation]",
        "[Link zur Datenschutzerklärung]",
        "[Link zum Datenschutz-Webservice]",
    ];

    /// <summary>The privacy notice of a survey, if it has one (the first, when it has more than one).</summary>
    /// <param name="definition">The survey.</param>
    /// <returns>The notice, or null.</returns>
    public static Question? Of(SurveyDefinition definition)
    {
        ArgumentNullException.ThrowIfNull(definition);

        return definition.Pages.SelectMany(page => page.Questions).FirstOrDefault(question => question.Type == QuestionType.Privacy);
    }

    /// <summary>
    /// Whether a notice's answer is stored: "Must agree" and "May agree to contact" store the agreement, "Information
    /// only" nothing (so Results, the export and the codebook leave it out as a column).
    /// </summary>
    /// <param name="notice">The notice.</param>
    /// <returns>True when its answer is stored.</returns>
    public static bool Recorded(Question notice)
    {
        ArgumentNullException.ThrowIfNull(notice);

        return notice.Type == QuestionType.Privacy && notice.Privacy?.Mode is PrivacyMode.Required or PrivacyMode.Contact;
    }

    /// <summary>
    /// The definition Results and the export of all versions follow: the shown one, and when it records no agreement
    /// (no notice, an "Information only" one, or another notice) but an earlier version did, that version's notice keeps
    /// its column: in place of the shown notice with the same id, else first on page 1. A mode changed in a later version
    /// (design: it takes effect with the next version) so never hides the agreements already given.
    /// </summary>
    /// <param name="shown">The latest published definition.</param>
    /// <param name="earlier">The earlier published definitions, oldest first.</param>
    /// <returns>The definition to follow.</returns>
    public static SurveyDefinition WithEarlierNotice(SurveyDefinition shown, IEnumerable<SurveyDefinition> earlier)
    {
        ArgumentNullException.ThrowIfNull(shown);
        ArgumentNullException.ThrowIfNull(earlier);
        var all = shown.Pages.SelectMany(page => page.Questions).ToList();

        if (shown.Pages.Count == 0 || all.Any(question => question.Type == QuestionType.Privacy && Recorded(question)))
        {
            return shown;
        }

        var kept = earlier.Select(Of).LastOrDefault(notice => notice is not null && Recorded(notice));

        if (kept is null || all.Any(question => question.Id == kept.Id && question.Type != QuestionType.Privacy))
        {
            return shown;
        }

        if (all.Any(question => question.Id == kept.Id))
        {
            return shown with { Pages = [.. shown.Pages.Select(page => page with { Questions = [.. page.Questions.Select(question => question.Id == kept.Id ? kept : question)] })] };
        }

        return shown with { Pages = [shown.Pages[0] with { Questions = [kept, .. shown.Pages[0].Questions] }, .. shown.Pages.Skip(1)] };
    }

    /// <summary>Whether the respondent switched "I agree" on: the answer is the option <see cref="AgreedCode"/>.</summary>
    /// <param name="notice">The notice.</param>
    /// <param name="answers">Answers by question id.</param>
    /// <returns>True when agreed.</returns>
    public static bool Agreed(Question notice, IReadOnlyDictionary<string, AnswerValue> answers)
    {
        ArgumentNullException.ThrowIfNull(notice);
        ArgumentNullException.ThrowIfNull(answers);

        return answers.GetValueOrDefault(notice.Id)?.Option == AgreedCode;
    }

    /// <summary>
    /// The questions only asked of those who agree to be contacted: every email and phone question after the notice,
    /// and the ticked ones after it (others are ignored; the publish checks warn). None when the notice is not in the survey.
    /// </summary>
    /// <param name="definition">The survey.</param>
    /// <param name="notice">Its notice.</param>
    /// <returns>Question ids.</returns>
    public static IReadOnlySet<string> ContactQuestionIds(SurveyDefinition definition, Question notice)
    {
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(notice);
        var all = definition.Pages.SelectMany(page => page.Questions).ToList();
        var at = all.FindIndex(question => question.Id == notice.Id);

        if (at < 0)
        {
            return new HashSet<string>(StringComparer.Ordinal);
        }

        var ticked = (notice.Privacy?.Contact ?? []).ToHashSet(StringComparer.Ordinal);

        return all.Skip(at + 1)
            .Where(question => (question.Type == QuestionType.ShortText && question.Format is TextFormat.Email or TextFormat.Phone) || ticked.Contains(question.Id))
            .Select(question => question.Id)
            .ToHashSet(StringComparer.Ordinal);
    }
}
