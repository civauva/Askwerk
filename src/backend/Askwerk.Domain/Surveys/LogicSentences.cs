// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;

namespace Askwerk.Domain.Surveys;

/// <summary>
/// Logic in words for the PDF (AWK-31, W19): "question 3 is at most 2 and question 4 is Yes", in English or German.
/// Questions are named as respondents see them, never by their variable (AWK-100). The German words are a clause after
/// "wenn", so the verb comes last: "Frage 3 nicht Nie ist".
/// </summary>
public static class LogicSentences
{
    /// <summary>A group as a sentence part, with the questions as respondents see them and option labels.</summary>
    /// <param name="group">The conditions.</param>
    /// <param name="definition">The survey, for the questions and their options.</param>
    /// <param name="text">Picks a translated text in the reader's language.</param>
    /// <param name="german">German words, otherwise English.</param>
    /// <param name="name">How a question is named, for example "question 3"; its text in quotes when not given.</param>
    /// <returns>The conditions in words.</returns>
    public static string Of(LogicGroup group, SurveyDefinition definition, Func<TranslatedText?, string> text, bool german, Func<Question, string>? name = null)
    {
        ArgumentNullException.ThrowIfNull(group);
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(text);
        var questions = definition.Pages.SelectMany(page => page.Questions).ToDictionary(question => question.Id);
        var joiner = group.Match == LogicMatch.Any ? (german ? " oder " : " or ") : (german ? " und " : " and ");

        string Named(Question question) => name?.Invoke(question) ?? (german ? $"„{text(question.Text)}“" : $"“{text(question.Text)}”");

        return string.Join(joiner, group.Conditions.Select(condition => Condition(condition, questions.GetValueOrDefault(condition.Question), text, german, Named)));
    }

    private static string Condition(LogicCondition condition, Question? question, Func<TranslatedText?, string> text, bool german, Func<Question, string> name)
    {
        var subject = question is null ? (german ? "eine entfernte Frage" : "a removed question") : name(question);
        string Label(string code) => Option(question, code, text, german);
        string List(IReadOnlyList<string>? codes) => string.Join(", ", (codes ?? []).Select(Label));
        string Number(decimal? value) => value?.ToString(CultureInfo.InvariantCulture) ?? "";
        string Value() => condition.Number is { } number ? Number(number) : Label(condition.Value ?? "");

        if (german)
        {
            return condition.Op switch
            {
                LogicOperator.Is => $"{subject} {Value()} ist",
                LogicOperator.IsNot => $"{subject} nicht {Value()} ist",
                LogicOperator.IsOneOf => $"{subject} eines von {List(condition.Values)} ist",
                LogicOperator.Includes => $"{subject} {Label(condition.Value ?? "")} enthält",
                LogicOperator.IncludesAny => $"{subject} eines von {List(condition.Values)} enthält",
                LogicOperator.IncludesNone => $"{subject} keines von {List(condition.Values)} enthält",
                LogicOperator.AtLeast => $"{subject} mindestens {Number(condition.Number)} ist",
                LogicOperator.AtMost => $"{subject} höchstens {Number(condition.Number)} ist",
                LogicOperator.Between => $"{subject} zwischen {Number(condition.Number)} und {Number(condition.To)} liegt",
                LogicOperator.Answered => $"{subject} beantwortet ist",
                _ => $"{subject} nicht beantwortet ist",
            };
        }

        var words = condition.Op switch
        {
            LogicOperator.Is => $"is {Value()}",
            LogicOperator.IsNot => $"is not {Value()}",
            LogicOperator.IsOneOf => $"is one of {List(condition.Values)}",
            LogicOperator.Includes => $"includes {Label(condition.Value ?? "")}",
            LogicOperator.IncludesAny => $"includes any of {List(condition.Values)}",
            LogicOperator.IncludesNone => $"includes none of {List(condition.Values)}",
            LogicOperator.AtLeast => $"is at least {Number(condition.Number)}",
            LogicOperator.AtMost => $"is at most {Number(condition.Number)}",
            LogicOperator.Between => $"is between {Number(condition.Number)} and {Number(condition.To)}",
            LogicOperator.Answered => "is answered",
            _ => "is not answered",
        };

        return $"{subject} {words}";
    }

    private static string Option(Question? question, string code, Func<TranslatedText?, string> text, bool german)
    {
        if (question?.Type == QuestionType.YesNo)
        {
            var yes = question.Yes?.Code ?? "1";
            var answer = code == yes ? question.Yes : question.No;
            var label = text(answer?.Label);

            return label.Length > 0 ? label : code == yes ? (german ? "Ja" : "Yes") : (german ? "Nein" : "No");
        }

        var option = question?.Options?.FirstOrDefault(each => each.Code == code);
        var shown = option is null ? (question?.Other?.Code == code ? text(question.Other.Label) : "") : text(option.Label);

        return shown.Length > 0 ? shown : code;
    }
}
