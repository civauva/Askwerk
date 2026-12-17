// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.RegularExpressions;

namespace Askwerk.Domain.Surveys;

/// <summary>
/// Participant fields in surveys (AWK-132, W73): a person's details and the fields from your system in texts
/// ({person:Branrede|Dear donor}), in logic (a condition on "person:Mannr"), as a starting answer, and in results.
/// Twin of packages/schema/src/person-fields.ts.
/// </summary>
public static partial class PersonFields
{
    /// <summary>The prefix of a condition's question when it tests a person's field.</summary>
    public const string Prefix = "person:";

    /// <summary>The prefix of an export answer that says whether a starting answer was changed.</summary>
    public const string ChangedPrefix = "changed:";

    /// <summary>The built-in details, in the order the person's page shows them; the same keys as the message placeholders.</summary>
    public static readonly IReadOnlyList<string> DetailKeys = ["first_name", "last_name", "birthdate", "street", "zip", "city", "external_id", "customer_id"];

    /// <summary>The question types that take a starting answer.</summary>
    public static readonly IReadOnlySet<QuestionType> StartingAnswerTypes = new HashSet<QuestionType>
    {
        QuestionType.SingleChoice, QuestionType.Dropdown, QuestionType.YesNo, QuestionType.Slider, QuestionType.Rating, QuestionType.Nps,
        QuestionType.ShortText, QuestionType.LongText, QuestionType.Number, QuestionType.Date,
    };

    /// <summary>Whether a condition's question names a person's field.</summary>
    /// <param name="question">The condition's question.</param>
    /// <returns>True for "person:Key".</returns>
    public static bool IsPersonField(string question) => question.StartsWith(Prefix, StringComparison.Ordinal);

    /// <summary>A text with its field placeholders filled in: the value, else the text when empty, else nothing.</summary>
    /// <param name="text">The text.</param>
    /// <param name="values">The person's values by key; none for an anonymous link.</param>
    /// <returns>The filled text.</returns>
    public static string Fill(string text, IReadOnlyDictionary<string, string>? values) =>
        Token().Replace(text, match =>
        {
            var value = values?.GetValueOrDefault(match.Groups[1].Value.Trim())?.Trim() ?? "";
            return value.Length > 0 ? value : match.Groups[2].Success ? match.Groups[2].Value : "";
        });

    /// <summary>A field value as a logic answer: its text as option and text, and its number when it is one; null when empty.</summary>
    /// <param name="value">The value.</param>
    /// <returns>The answer.</returns>
    public static AnswerValue? Answer(string? value)
    {
        var text = value?.Trim() ?? "";

        if (text.Length == 0)
        {
            return null;
        }

        var number = NumberPattern().IsMatch(text) ? decimal.Parse(text.Replace(',', '.'), CultureInfo.InvariantCulture) : (decimal?)null;
        return new AnswerValue(Option: text, Text: text, Number: number);
    }

    /// <summary>A person's values as logic answers under "person:Key".</summary>
    /// <param name="values">The values; none for an anonymous link.</param>
    /// <returns>Answers by "person:Key".</returns>
    public static Dictionary<string, AnswerValue> Answers(IReadOnlyDictionary<string, string>? values)
    {
        var answers = new Dictionary<string, AnswerValue>(StringComparer.Ordinal);

        foreach (var (key, value) in values ?? new Dictionary<string, string>())
        {
            if (Answer(value) is { } answer)
            {
                answers[Prefix + key] = answer;
            }
        }

        return answers;
    }

    /// <summary>
    /// A question's starting answer from a field value: the text for texts, the number for numbers, the option whose code
    /// or label matches for choices; empty when it does not suit the question.
    /// </summary>
    /// <param name="question">The question.</param>
    /// <param name="value">The field value as a logic answer.</param>
    /// <returns>The answer.</returns>
    public static AnswerValue StartingAnswer(Question question, AnswerValue value)
    {
        ArgumentNullException.ThrowIfNull(question);
        ArgumentNullException.ThrowIfNull(value);
        var text = value.Text ?? "";

        switch (question.Type)
        {
            case QuestionType.SingleChoice or QuestionType.Dropdown:
                var option = question.Options?.FirstOrDefault(each => each.Code == text || each.Label.Values.Any(label => string.Equals(label.Trim(), text, StringComparison.OrdinalIgnoreCase)));
                return option is null ? new AnswerValue() : new AnswerValue(Option: option.Code);
            case QuestionType.YesNo:
                var yes = question.Yes?.Code ?? "1";
                var no = question.No?.Code ?? "0";
                return text == yes ? new AnswerValue(Option: yes) : text == no ? new AnswerValue(Option: no) : new AnswerValue();
            case QuestionType.Number or QuestionType.Rating or QuestionType.Nps or QuestionType.Slider:
                return value.Number is { } number ? new AnswerValue(Number: number) : new AnswerValue();
            case QuestionType.Date:
                return new AnswerValue(Date: text);
            default:
                return new AnswerValue(Text: text);
        }
    }

    /// <summary>Whether an answer differs from the starting answer it began with: another option, number, text or date.</summary>
    /// <param name="started">The starting answer.</param>
    /// <param name="answer">The stored answer; none when the person emptied it.</param>
    /// <returns>True when changed.</returns>
    public static bool Changed(AnswerValue started, AnswerValue? answer)
    {
        ArgumentNullException.ThrowIfNull(started);
        return answer is null || answer.DontKnow == true || answer.Option != started.Option || answer.Number != started.Number
            || (answer.Text ?? "").Trim() != (started.Text ?? "").Trim() || (answer.Date ?? "") != (started.Date ?? "");
    }

    /// <summary>The field keys a definition uses: in texts, conditions and starting answers. A personal link loads only these.</summary>
    /// <param name="definition">The survey.</param>
    /// <returns>The keys, sorted.</returns>
    public static IReadOnlyList<string> Used(SurveyDefinition definition)
    {
        ArgumentNullException.ThrowIfNull(definition);
        var keys = new SortedSet<string>(StringComparer.Ordinal);

        foreach (var text in Texts(definition))
        {
            foreach (var each in text.Values)
            {
                foreach (Match match in Token().Matches(each))
                {
                    keys.Add(match.Groups[1].Value.Trim());
                }
            }
        }

        void Group(LogicGroup? group)
        {
            foreach (var condition in group?.Conditions ?? [])
            {
                if (IsPersonField(condition.Question))
                {
                    keys.Add(condition.Question[Prefix.Length..]);
                }
            }
        }

        foreach (var page in definition.Pages)
        {
            Group(page.ShowWhen);
            Group(page.After?.When);

            foreach (var question in page.Questions)
            {
                Group(question.ShowWhen);

                if (question.StartsWith is { } start && !string.IsNullOrWhiteSpace(start.Field))
                {
                    keys.Add(start.Field.Trim());
                }
            }
        }

        return [.. keys];
    }

    /// <summary>Every text of a definition a respondent may read.</summary>
    /// <param name="definition">The survey.</param>
    /// <returns>The texts.</returns>
    public static IEnumerable<TranslatedText> Texts(SurveyDefinition definition)
    {
        ArgumentNullException.ThrowIfNull(definition);
        var welcome = definition.Welcome;
        TranslatedText?[] top = [definition.EndPage?.Text, welcome?.Title, welcome?.Text, welcome?.Eyebrow, welcome?.Quote, welcome?.Signature];

        foreach (var text in top.OfType<TranslatedText>())
        {
            yield return text;
        }

        foreach (var page in definition.Pages)
        {
            if (page.Title is { } title)
            {
                yield return title;
            }

            foreach (var question in page.Questions)
            {
                TranslatedText?[] own = [question.Text, question.Help, question.Notice, question.Placeholder, question.Scale?.MinLabel, question.Scale?.MaxLabel, question.Other?.Label];
                var options = (question.Options ?? []).SelectMany(option => new[] { option.Label, option.Note });
                var rows = (question.Rows ?? []).Select(row => row.Label);

                foreach (var text in own.Concat(options).Concat(rows).OfType<TranslatedText>())
                {
                    yield return text;
                }
            }
        }
    }

    [GeneratedRegex(@"\{person:([^{}|]+)(?:\|([^{}]*))?\}")]
    private static partial Regex Token();

    [GeneratedRegex(@"^-?\d+(?:[.,]\d+)?$")]
    private static partial Regex NumberPattern();
}
