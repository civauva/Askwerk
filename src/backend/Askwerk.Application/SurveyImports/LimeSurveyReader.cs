// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Askwerk.Domain.Surveys;

namespace Askwerk.Application.SurveyImports;

/// <summary>
/// Reads a LimeSurvey survey structure (.lss): LimeSurvey 3 (texts on the rows, one row per language) and 4 to 6
/// (texts in the *_l10ns tables). Groups become pages; question types map as in design/AWK-123-import/outline.md.
/// </summary>
internal static partial class LimeSurveyReader
{
    private const int OldestVersion = 300;

    public static ImportResult Read(XDocument document, Func<string> newId)
    {
        var root = document.Root!;

        if (root.Name.LocalName != "document" || Value(root, "LimeSurveyDocType") != "Survey")
        {
            return ImportResult.Failed("not-a-survey-export");
        }

        var version = int.TryParse(Value(root, "DBVersion"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var number) ? number : 0;

        if (version < OldestVersion)
        {
            return ImportResult.Failed("too-old");
        }

        var file = new LimeFile(root, version >= 400 || root.Element("question_l10ns") is not null);

        if (file.Questions.Count == 0)
        {
            return ImportResult.Failed("no-questions");
        }

        var builder = new ImportBuilder(newId, file.Languages);
        var reader = new Survey(file, builder);
        var definition = reader.Build();
        var title = file.Setting("surveyls_title").GetValueOrDefault(file.Languages[0]) is { Length: > 0 } written ? ImportBuilder.Plain(written, out _) : "";

        return new ImportResult(builder.Finish(ImportSource.LimeSurvey, Major(version), title, definition), null);
    }

    private static string Major(int version) => version switch
    {
        < 400 => "3",
        < 480 => "4",
        < 600 => "5",
        _ => "6",
    };

    private static string? Value(XElement element, string name) => element.Element(name)?.Value.Trim();

    private static IEnumerable<XElement> Rows(XElement root, string table) => root.Element(table)?.Element("rows")?.Elements("row") ?? [];

    private static int Int(XElement row, string name) =>
        int.TryParse(Value(row, name), NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) ? value : 0;

    [GeneratedRegex(@"^!?\s*is_empty\(\s*([A-Za-z]\w*?)(?:\.NAOK)?\s*\)$", RegexOptions.CultureInvariant)]
    private static partial Regex EmptyCheck();

    [GeneratedRegex(@"^([A-Za-z]\w*?)(?:\.NAOK)?\s*(==|!=|>=|<=|\beq\b|\bne\b|\bge\b|\ble\b)\s*(?:""([^""]*)""|'([^']*)'|(-?\d+(?:\.\d+)?))$", RegexOptions.CultureInvariant)]
    private static partial Regex Comparison();

    [GeneratedRegex(@"\s+(?:and|or)\s+|&&|\|\|", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Joiner();

    private sealed record Group(int Id, int Order, Dictionary<string, string?> Names, string? Relevance);

    private sealed record Item(int Id, int Parent, int Group, string Type, string Code, int Order, int Scale, string Mandatory, string Other, string? Relevance, Dictionary<string, string?> Texts, Dictionary<string, string?> Helps);

    private sealed record Answer(int Question, string Code, int Order, int Scale, Dictionary<string, string?> Texts);

    /// <summary>The tables of the file, with every text already gathered per language.</summary>
    private sealed class LimeFile
    {
        private readonly XElement root;
        private readonly Dictionary<string, string> languageOf = new(StringComparer.Ordinal);

        public LimeFile(XElement root, bool l10n)
        {
            this.root = root;
            var surveyRow = Rows(root, "surveys").FirstOrDefault();
            var baseLanguage = surveyRow is null ? null : Value(surveyRow, "language");
            var written = root.Element("languages")?.Elements("language").Select(language => language.Value.Trim()).Where(language => language.Length > 0).ToList() ?? [];

            if (baseLanguage is { Length: > 0 })
            {
                written.Insert(0, baseLanguage);
                written.AddRange((Value(surveyRow!, "additional_languages") ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries));
            }

            var languages = new List<string>();

            foreach (var language in written)
            {
                var code = ImportBuilder.LanguageCode(language);
                languageOf[language] = code;

                if (!languages.Contains(code))
                {
                    languages.Add(code);
                }
            }

            Languages = languages.Count > 0 ? languages : ["en"];
            Groups = l10n ? GroupsWithL10n() : GroupsOnRows();
            var items = l10n ? ItemsWithL10n() : ItemsOnRows();
            Questions = [.. items.Where(item => item.Parent == 0)];
            Subquestions = items.Where(item => item.Parent != 0).ToLookup(item => item.Parent);
            Answers = (l10n ? AnswersWithL10n() : AnswersOnRows()).ToLookup(answer => answer.Question);
            Attributes = Rows(root, "question_attributes")
                .GroupBy(row => Int(row, "qid"))
                .ToDictionary(group => group.Key, group => group.GroupBy(row => Value(row, "attribute") ?? "").ToDictionary(attribute => attribute.Key, attribute => Value(attribute.First(), "value") ?? "", StringComparer.Ordinal));
        }

        public List<string> Languages { get; }

        public IReadOnlyList<Group> Groups { get; }

        public IReadOnlyList<Item> Questions { get; }

        public ILookup<int, Item> Subquestions { get; }

        public ILookup<int, Answer> Answers { get; }

        public Dictionary<int, Dictionary<string, string>> Attributes { get; }

        public Dictionary<string, string?> Setting(string name) =>
            Gather(Rows(root, "surveys_languagesettings"), "surveyls_language", name);

        private string? Language(string? written) => written is null ? null : languageOf.GetValueOrDefault(written, ImportBuilder.LanguageCode(written));

        private Dictionary<string, string?> Gather(IEnumerable<XElement> rows, string languageField, string textField)
        {
            var texts = new Dictionary<string, string?>(StringComparer.Ordinal);

            foreach (var row in rows)
            {
                if (Language(Value(row, languageField)) is { } language && !texts.ContainsKey(language))
                {
                    texts[language] = row.Element(textField)?.Value;
                }
            }

            return texts;
        }

        private List<Group> GroupsWithL10n()
        {
            var names = Rows(root, "group_l10ns").ToLookup(row => Int(row, "gid"));
            return [.. Rows(root, "groups").Select(row => new Group(Int(row, "gid"), Int(row, "group_order"), Gather(names[Int(row, "gid")], "language", "group_name"), Value(row, "grelevance")))];
        }

        private List<Group> GroupsOnRows() =>
            [.. Rows(root, "groups").GroupBy(row => Int(row, "gid")).Select(group => new Group(group.Key, Int(group.First(), "group_order"), Gather(group, "language", "group_name"), Value(group.First(), "grelevance")))];

        private List<Item> ItemsWithL10n()
        {
            var texts = Rows(root, "question_l10ns").ToLookup(row => Int(row, "qid"));
            return [.. Rows(root, "questions").Concat(Rows(root, "subquestions")).Select(row => ItemOf(row, texts[Int(row, "qid")]))];
        }

        private List<Item> ItemsOnRows() =>
            [.. Rows(root, "questions").Concat(Rows(root, "subquestions")).GroupBy(row => Int(row, "qid")).Select(group => ItemOf(group.First(), group))];

        private Item ItemOf(XElement row, IEnumerable<XElement> texts)
        {
            var list = texts.ToList();
            return new Item(
                Int(row, "qid"),
                Int(row, "parent_qid"),
                Int(row, "gid"),
                Value(row, "type") ?? "",
                Value(row, "title") ?? "",
                Int(row, "question_order"),
                Int(row, "scale_id"),
                Value(row, "mandatory") ?? "N",
                Value(row, "other") ?? "N",
                Value(row, "relevance"),
                Gather(list, "language", "question"),
                Gather(list, "language", "help"));
        }

        private List<Answer> AnswersWithL10n()
        {
            var texts = Rows(root, "answer_l10ns").ToLookup(row => Int(row, "aid"));
            return [.. Rows(root, "answers").Select(row => new Answer(Int(row, "qid"), Value(row, "code") ?? "", Int(row, "sortorder"), Int(row, "scale_id"), Gather(texts[Int(row, "aid")], "language", "answer")))];
        }

        private List<Answer> AnswersOnRows() =>
            [.. Rows(root, "answers")
                .GroupBy(row => (Int(row, "qid"), Value(row, "code") ?? "", Int(row, "scale_id")))
                .Select(group => new Answer(group.Key.Item1, group.Key.Item2, Int(group.First(), "sortorder"), group.Key.Item3, Gather(group, "language", "answer")))];
    }

    /// <summary>Builds the definition from the file's groups and questions, in their order.</summary>
    private sealed class Survey(LimeFile file, ImportBuilder builder)
    {
        /// <summary>Questions taken over so far, by their code in the file, for conditions on earlier questions.</summary>
        private readonly Dictionary<string, Question> earlier = new(StringComparer.Ordinal);

        public SurveyDefinition Build()
        {
            var pages = new List<Page>();
            var byGroup = file.Questions.ToLookup(question => question.Group);

            foreach (var group in file.Groups.OrderBy(group => group.Order).ThenBy(group => group.Id))
            {
                var questions = new List<Question>();

                foreach (var item in byGroup[group.Id].OrderBy(question => question.Order).ThenBy(question => question.Id))
                {
                    builder.Begin();
                    questions.AddRange(Questions(item));
                }

                var showWhen = Condition(group.Relevance, out var understood);

                if (!understood)
                {
                    builder.Simplify(null, "page-condition-not-taken", ImportBuilder.Plain(group.Names.GetValueOrDefault(builder.Languages[0]) ?? "", out _));
                }

                if (questions.Count > 0)
                {
                    pages.Add(new Page(builder.NewId(), questions, builder.Text(group.Names, null), showWhen));
                }
            }

            var welcome = builder.Text(file.Setting("surveyls_welcometext"), null);
            var end = builder.Text(file.Setting("surveyls_endtext"), null);

            return new SurveyDefinition(
                1,
                builder.Languages,
                builder.Languages[0],
                pages,
                end is null ? null : new EndPage(end),
                Welcome: welcome is null ? null : new WelcomePage(builder.Text(file.Setting("surveyls_title"), null), welcome));
        }

        private List<Question> Questions(Item item)
        {
            switch (item.Type)
            {
                case "*":
                    builder.LeaveOut(item.Code, "equation");
                    return [];
                case "I":
                    builder.LeaveOut(item.Code, "language-switch");
                    return [];
                case ":" or ";":
                    builder.LeaveOut(item.Code, "array-numbers-texts");
                    return [];
                case "K" or "Q":
                    return Split(item, item.Type == "K" ? QuestionType.Number : QuestionType.ShortText);
            }

            var type = item.Type switch
            {
                "L" or "Z" or "O" or "5" or "G" => QuestionType.SingleChoice,
                "!" => QuestionType.Dropdown,
                "M" or "P" => QuestionType.MultipleChoice,
                "Y" => QuestionType.YesNo,
                "S" => QuestionType.ShortText,
                "T" or "U" => QuestionType.LongText,
                "N" => QuestionType.Number,
                "D" => QuestionType.Date,
                "F" or "A" or "B" or "C" or "E" or "H" or "1" => QuestionType.Matrix,
                "R" => QuestionType.Ranking,
                "X" => QuestionType.TextBlock,
                "|" => QuestionType.File,
                _ => (QuestionType?)null,
            };

            if (type is null)
            {
                builder.LeaveOut(item.Code, "type-not-supported", item.Type);
                return [];
            }

            var variable = builder.Variable(item.Code);
            var question = new Question(
                builder.NewId(),
                variable,
                type.Value,
                builder.Text(item.Texts, variable) ?? builder.Words(item.Code, item.Code),
                type != QuestionType.TextBlock && item.Mandatory == "Y",
                Help: builder.Text(item.Helps, variable));

            question = item.Type switch
            {
                "L" or "Z" or "!" or "R" => question with { Options = Answers(item.Id, 0) },
                "O" => Simplified(question with { Options = Answers(item.Id, 0) }, "comments-left-out"),
                "5" => question with { Options = Numbers(1, 5) },
                "G" => question with { Options = [new AnswerOption("F", builder.Words("Female", "Weiblich")), new AnswerOption("M", builder.Words("Male", "Männlich"))] },
                "M" => question with { Options = Subquestions(item.Id) },
                "P" => Simplified(question with { Options = Subquestions(item.Id) }, "comments-left-out"),
                "Y" => question with { Yes = new YesNoAnswer("Y"), No = new YesNoAnswer("N") },
                "F" => question with { Rows = Subquestions(item.Id), Options = Answers(item.Id, 0) },
                "H" => Simplified(question with { Rows = Subquestions(item.Id), Options = Answers(item.Id, 0) }, "array-by-column-turned"),
                "1" => Simplified(question with { Rows = Subquestions(item.Id), Options = Answers(item.Id, 0) }, "dual-scale-first-scale"),
                "A" => question with { Rows = Subquestions(item.Id), Options = Numbers(1, 5) },
                "B" => question with { Rows = Subquestions(item.Id), Options = Numbers(1, 10) },
                "C" => question with { Rows = Subquestions(item.Id), Options = [Fixed("Y", "Yes", "Ja"), Fixed("U", "Uncertain", "Unsicher"), Fixed("N", "No", "Nein")] },
                "E" => question with { Rows = Subquestions(item.Id), Options = [Fixed("I", "Increase", "Mehr"), Fixed("S", "Same", "Gleich"), Fixed("D", "Decrease", "Weniger")] },
                "D" => question with { Mode = DateModeOf(file.Attributes.GetValueOrDefault(item.Id)?.GetValueOrDefault("date_format")) },
                _ => question,
            };

            if (item.Other == "Y" && type is QuestionType.SingleChoice or QuestionType.Dropdown or QuestionType.MultipleChoice)
            {
                question = question with { Other = new OtherOption("OTHER", builder.Words("Other", "Sonstiges"), builder.Variable(variable + "_OTHER", report: false)) };
            }

            if (file.Attributes.GetValueOrDefault(item.Id)?.GetValueOrDefault("random_order") == "1")
            {
                question = question with { Randomize = true };
            }

            var showWhen = Condition(item.Relevance, out var understood);

            if (!understood)
            {
                builder.Simplify(variable, "condition-not-taken");
            }

            question = question with { ShowWhen = showWhen };
            earlier[item.Code] = question;
            return [question];
        }

        private Question Simplified(Question question, string code)
        {
            builder.Simplify(question.Variable, code);
            return question;
        }

        private List<Question> Split(Item item, QuestionType type)
        {
            var variable = builder.Variable(item.Code, report: false);
            builder.Simplify(variable, "split-into-questions");
            var parent = builder.Text(item.Texts, variable);
            var result = new List<Question>();

            foreach (var sub in file.Subquestions[item.Id].Where(sub => sub.Scale == 0).OrderBy(sub => sub.Order))
            {
                var label = builder.Text(sub.Texts, variable);
                var texts = builder.Languages.ToDictionary(
                    language => language,
                    language => string.Join(" – ", new[] { parent?.GetValueOrDefault(language), label?.GetValueOrDefault(language) }.Where(text => text is { Length: > 0 })),
                    StringComparer.Ordinal);

                result.Add(new Question(
                    builder.NewId(),
                    builder.Variable(variable + "_" + sub.Code, report: false),
                    type,
                    new TranslatedText(texts.Where(text => text.Value.Length > 0).ToDictionary(text => text.Key, text => text.Value, StringComparer.Ordinal)),
                    item.Mandatory == "Y"));
            }

            return result;
        }

        private List<AnswerOption> Answers(int question, int scale) =>
            [.. file.Answers[question].Where(answer => answer.Scale == scale).OrderBy(answer => answer.Order).Select(answer => new AnswerOption(answer.Code, builder.Text(answer.Texts, null) ?? builder.Words(answer.Code, answer.Code)))];

        private List<AnswerOption> Subquestions(int question) =>
            [.. file.Subquestions[question].Where(sub => sub.Scale == 0).OrderBy(sub => sub.Order).Select(sub => new AnswerOption(sub.Code, builder.Text(sub.Texts, null) ?? builder.Words(sub.Code, sub.Code)))];

        private List<AnswerOption> Numbers(int from, int to) =>
            [.. Enumerable.Range(from, to - from + 1).Select(value => value.ToString(CultureInfo.InvariantCulture)).Select(code => new AnswerOption(code, builder.Words(code, code)))];

        private AnswerOption Fixed(string code, string english, string german) => new(code, builder.Words(english, german));

        private static DateMode? DateModeOf(string? format)
        {
            if (format is not { Length: > 0 } || !format.Contains('H', StringComparison.Ordinal))
            {
                return null;
            }

            return format.Contains('d', StringComparison.Ordinal) || format.Contains('Y', StringComparison.Ordinal) ? DateMode.DateTime : DateMode.Time;
        }

        /// <summary>A relevance equation as Show when, if it is simple: comparisons joined by only "and" or only "or".</summary>
        private LogicGroup? Condition(string? relevance, out bool understood)
        {
            understood = true;
            var expression = (relevance ?? "").Trim();

            if (expression is "" or "1")
            {
                return null;
            }

            var joiners = Joiner().Matches(expression).Select(match => match.Value.Trim().ToLowerInvariant()).Select(joiner => joiner is "&&" ? "and" : joiner is "||" ? "or" : joiner).Distinct().ToList();

            if (joiners.Count > 1 || expression.Contains('(', StringComparison.Ordinal) && !EmptyCheck().IsMatch(expression))
            {
                understood = false;
                return null;
            }

            var conditions = new List<LogicCondition>();

            foreach (var part in Joiner().Split(expression).Select(part => part.Trim()))
            {
                if (Of(part) is not { } condition)
                {
                    understood = false;
                    return null;
                }

                conditions.Add(condition);
            }

            return new LogicGroup(joiners.FirstOrDefault() == "or" ? LogicMatch.Any : LogicMatch.All, conditions);
        }

        private LogicCondition? Of(string part)
        {
            if (EmptyCheck().Match(part) is { Success: true } empty)
            {
                return earlier.TryGetValue(empty.Groups[1].Value, out var asked)
                    ? new LogicCondition(asked.Id, part.StartsWith('!') ? LogicOperator.Answered : LogicOperator.NotAnswered)
                    : null;
            }

            if (Comparison().Match(part) is not { Success: true } comparison)
            {
                return null;
            }

            var name = comparison.Groups[1].Value;
            var op = comparison.Groups[2].Value switch
            {
                "eq" => "==",
                "ne" => "!=",
                "ge" => ">=",
                "le" => "<=",
                var written => written,
            };
            var text = comparison.Groups[3].Success ? comparison.Groups[3].Value : comparison.Groups[4].Success ? comparison.Groups[4].Value : null;
            var number = comparison.Groups[5].Success ? decimal.Parse(comparison.Groups[5].Value, CultureInfo.InvariantCulture) : (decimal?)null;

            if (earlier.TryGetValue(name, out var question))
            {
                var code = text ?? comparison.Groups[5].Value;

                return (question.Type, op) switch
                {
                    (QuestionType.SingleChoice or QuestionType.Dropdown, "==" or "!=") when question.Options!.Any(option => option.Code == code) =>
                        new LogicCondition(question.Id, op == "==" ? LogicOperator.Is : LogicOperator.IsNot, code),
                    (QuestionType.YesNo, "==" or "!=") when code is "Y" or "N" =>
                        new LogicCondition(question.Id, op == "==" ? LogicOperator.Is : LogicOperator.IsNot, code),
                    (QuestionType.Number, ">=" or "<=") when number is not null =>
                        new LogicCondition(question.Id, op == ">=" ? LogicOperator.AtLeast : LogicOperator.AtMost, Number: number),
                    _ => null,
                };
            }

            // A multiple choice answer: Q2_SQ001 == "Y" means the option was ticked.
            var underscore = name.LastIndexOf('_');

            if (underscore > 0 && earlier.TryGetValue(name[..underscore], out var multiple) && multiple.Type == QuestionType.MultipleChoice)
            {
                var option = name[(underscore + 1)..];

                if (multiple.Options!.Any(each => each.Code == option) && text is "Y" or "")
                {
                    var ticked = (op == "==") == (text == "Y");
                    return op is "==" or "!="
                        ? new LogicCondition(multiple.Id, ticked ? LogicOperator.Includes : LogicOperator.IncludesNone, ticked ? option : null, ticked ? null : [option])
                        : null;
                }
            }

            return null;
        }
    }
}
