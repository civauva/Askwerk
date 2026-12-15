// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.Json;
using Askwerk.Domain.Surveys;

namespace Askwerk.Application.SurveyImports;

/// <summary>
/// Reads a Qualtrics survey file (.qsf): the survey flow gives the order of the blocks, each block and each page break
/// starts a page, trash is skipped. Question types map as in design/AWK-123-import/outline.md.
/// </summary>
internal static class QualtricsReader
{
    public static ImportResult Read(JsonElement root, Func<string> newId)
    {
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("SurveyEntry", out var entry) || entry.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("SurveyElements", out var elements) || elements.ValueKind != JsonValueKind.Array)
        {
            return ImportResult.Failed("not-a-survey-export");
        }

        var all = elements.EnumerateArray().Where(element => element.ValueKind == JsonValueKind.Object).ToList();
        var questions = all.Where(element => Text(element, "Element") == "SQ" && element.TryGetProperty("Payload", out var payload) && payload.ValueKind == JsonValueKind.Object)
            .GroupBy(element => Text(element.GetProperty("Payload"), "QuestionID") ?? Text(element, "PrimaryAttribute") ?? "")
            .ToDictionary(group => group.Key, group => group.First().GetProperty("Payload"), StringComparer.Ordinal);

        if (questions.Count == 0)
        {
            return ImportResult.Failed("no-questions");
        }

        var defaultLanguage = ImportBuilder.LanguageCode(Text(entry, "SurveyLanguage") is { Length: > 0 } language ? language : "en");
        var languages = new List<string> { defaultLanguage };

        foreach (var payload in questions.Values)
        {
            if (payload.TryGetProperty("Language", out var translations) && translations.ValueKind == JsonValueKind.Object)
            {
                foreach (var translation in translations.EnumerateObject())
                {
                    var code = ImportBuilder.LanguageCode(translation.Name);

                    if (!languages.Contains(code))
                    {
                        languages.Add(code);
                    }
                }
            }
        }

        var builder = new ImportBuilder(newId, languages);
        var survey = new Survey(builder, questions, Blocks(all));
        var pages = survey.Walk(all.FirstOrDefault(element => Text(element, "Element") == "FL"));

        if (all.Any(element => Text(element, "Element") == "QO"))
        {
            builder.LeaveOut(null, "quotas");
        }

        var definition = new SurveyDefinition(1, languages, defaultLanguage, pages);
        return new ImportResult(builder.Finish(ImportSource.Qualtrics, "", ImportBuilder.Plain(Text(entry, "SurveyName") ?? "", out _), definition), null);
    }

    private static Dictionary<string, JsonElement> Blocks(List<JsonElement> all)
    {
        var blocks = new Dictionary<string, JsonElement>(StringComparer.Ordinal);

        foreach (var element in all.Where(element => Text(element, "Element") == "BL" && element.TryGetProperty("Payload", out _)))
        {
            var payload = element.GetProperty("Payload");
            var list = payload.ValueKind switch
            {
                JsonValueKind.Array => payload.EnumerateArray().ToList(),
                JsonValueKind.Object => payload.EnumerateObject().Select(property => property.Value).ToList(),
                _ => [],
            };

            foreach (var block in list.Where(block => block.ValueKind == JsonValueKind.Object && Text(block, "ID") is not null))
            {
                blocks.TryAdd(Text(block, "ID")!, block);
            }
        }

        return blocks;
    }

    private static string? Text(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value)
            ? value.ValueKind switch
            {
                JsonValueKind.String => value.GetString(),
                JsonValueKind.Number => value.GetRawText(),
                JsonValueKind.True => "true",
                JsonValueKind.False => "false",
                _ => null,
            }
            : null;

    private static JsonElement? Child(JsonElement element, params string[] path)
    {
        var current = element;

        foreach (var name in path)
        {
            if (current.ValueKind != JsonValueKind.Object || !current.TryGetProperty(name, out current))
            {
                return null;
            }
        }

        return current;
    }

    private static IEnumerable<string> Order(JsonElement payload, string orderName, string itemsName)
    {
        if (Child(payload, orderName) is { ValueKind: JsonValueKind.Array } order)
        {
            return order.EnumerateArray().Select(id => id.ValueKind == JsonValueKind.String ? id.GetString()! : id.GetRawText());
        }

        return Child(payload, itemsName) is { ValueKind: JsonValueKind.Object } items ? items.EnumerateObject().Select(item => item.Name) : [];
    }

    /// <summary>Builds the pages in the order of the survey flow.</summary>
    private sealed class Survey(ImportBuilder builder, Dictionary<string, JsonElement> questions, Dictionary<string, JsonElement> blocks)
    {
        private readonly List<Page> pages = [];
        private readonly HashSet<string> seenBlocks = new(StringComparer.Ordinal);

        /// <summary>Questions taken over so far, by their QuestionID, for conditions on earlier questions.</summary>
        private readonly Dictionary<string, Question> earlier = new(StringComparer.Ordinal);

        public List<Page> Walk(JsonElement? flow)
        {
            if (flow is { } root && Child(root, "Payload") is { } payload)
            {
                WalkFlow(payload);
            }
            else
            {
                foreach (var id in blocks.Keys)
                {
                    Block(id);
                }
            }

            return pages;
        }

        private void WalkFlow(JsonElement node)
        {
            if (Child(node, "Flow") is not { ValueKind: JsonValueKind.Array } flow)
            {
                return;
            }

            foreach (var item in flow.EnumerateArray())
            {
                switch (Text(item, "Type"))
                {
                    case "Block" or "Standard" or "Default":
                        Block(Text(item, "ID") ?? "");
                        break;
                    case "EmbeddedData":
                        builder.LeaveOut(null, "embedded-data");
                        break;
                    case "Randomizer":
                        builder.LeaveOut(null, "randomizer");
                        WalkFlow(item);
                        break;
                    case "Branch":
                        builder.LeaveOut(null, "branch");
                        WalkFlow(item);
                        break;
                    default:
                        WalkFlow(item);
                        break;
                }
            }
        }

        private void Block(string id)
        {
            if (!blocks.TryGetValue(id, out var block) || Text(block, "Type") == "Trash" || !seenBlocks.Add(id))
            {
                return;
            }

            var description = Text(block, "Description");
            var title = description is { Length: > 0 } and not "Default Question Block" ? builder.Text(new Dictionary<string, string?> { [builder.Languages[0]] = description }, null) : null;
            var current = new List<Question>();
            var first = true;

            void Close()
            {
                if (current.Count > 0)
                {
                    pages.Add(new Page(builder.NewId(), current, first ? title : null));
                    first = false;
                }

                current = [];
            }

            if (Child(block, "BlockElements") is { ValueKind: JsonValueKind.Array } items)
            {
                foreach (var item in items.EnumerateArray())
                {
                    if (Text(item, "Type") == "Page Break")
                    {
                        Close();
                    }
                    else if (Text(item, "Type") == "Question" && Text(item, "QuestionID") is { } questionId && questions.TryGetValue(questionId, out var payload))
                    {
                        builder.Begin();
                        current.AddRange(Questions(questionId, payload));
                    }
                }
            }

            Close();
        }

        private TranslatedText? Translated(JsonElement payload, string? variable, params string[] path)
        {
            var texts = new Dictionary<string, string?>(StringComparer.Ordinal)
            {
                [builder.Languages[0]] = Child(payload, path) is { ValueKind: JsonValueKind.String } text ? text.GetString() : null,
            };

            if (Child(payload, "Language") is { ValueKind: JsonValueKind.Object } translations)
            {
                foreach (var translation in translations.EnumerateObject())
                {
                    var code = ImportBuilder.LanguageCode(translation.Name);

                    if (code != builder.Languages[0] && Child(translation.Value, path) is { ValueKind: JsonValueKind.String } translated)
                    {
                        texts.TryAdd(code, translated.GetString());
                    }
                }
            }

            return builder.Text(texts, variable);
        }

        private List<(string Id, string Code, TranslatedText Label, bool Other)> Choices(JsonElement payload, string itemsName = "Choices", string orderName = "ChoiceOrder", bool recode = true)
        {
            var result = new List<(string, string, TranslatedText, bool)>();

            foreach (var id in Order(payload, orderName, itemsName))
            {
                if (Child(payload, itemsName, id) is not { ValueKind: JsonValueKind.Object } choice)
                {
                    continue;
                }

                var code = recode && Child(payload, "RecodeValues", id) is { } value ? (value.ValueKind == JsonValueKind.String ? value.GetString()! : value.GetRawText()) : id;
                var label = Translated(payload, null, itemsName, id, "Display") ?? builder.Words(code, code);
                result.Add((id, code, label, Text(choice, "TextEntry") is "true"));
            }

            return result;
        }

        private IEnumerable<Question> Questions(string questionId, JsonElement payload)
        {
            var code = Text(payload, "DataExportTag") is { Length: > 0 } tag ? tag : questionId;
            var kind = Text(payload, "QuestionType") ?? "";
            var selector = Text(payload, "Selector") ?? "";

            var type = (kind, selector) switch
            {
                ("MC", "NPS") => QuestionType.Nps,
                ("MC", "MAVR" or "MAHR" or "MACOL" or "MSB") => QuestionType.MultipleChoice,
                ("MC", "DL" or "SB") => QuestionType.Dropdown,
                ("MC", _) => QuestionType.SingleChoice,
                ("TE", "FORM") => (QuestionType?)null,
                ("TE", "ML" or "ESTB") => QuestionType.LongText,
                ("TE", _) => Text(Child(payload, "Validation", "Settings") ?? default, "ContentType") == "ValidNumber" ? QuestionType.Number : QuestionType.ShortText,
                ("Matrix", "Likert") when Text(payload, "SubSelector") is "SingleAnswer" or null => QuestionType.Matrix,
                ("Slider", _) => QuestionType.Slider,
                ("RO", _) => QuestionType.Ranking,
                ("DB", "TB") => QuestionType.TextBlock,
                ("FileUpload", _) => QuestionType.File,
                _ => (QuestionType?)null,
            };

            if (kind == "TE" && selector == "FORM" || kind == "Slider" && Choices(payload).Count > 1)
            {
                return Split(code, payload, kind == "TE" ? QuestionType.ShortText : QuestionType.Slider);
            }

            if (type is null)
            {
                builder.LeaveOut(code, "type-not-supported", kind == "Matrix" || kind == "DB" ? $"{kind} {selector}" : kind);
                return [];
            }

            var variable = builder.Variable(code);
            var question = new Question(
                builder.NewId(),
                variable,
                type.Value,
                Translated(payload, variable, "QuestionText") ?? builder.Words(code, code),
                type != QuestionType.TextBlock && Text(Child(payload, "Validation", "Settings") ?? default, "ForceResponse") == "ON");

            switch (type)
            {
                case QuestionType.SingleChoice or QuestionType.MultipleChoice or QuestionType.Dropdown:
                    var choices = Choices(payload);
                    question = question with { Options = [.. choices.Where(choice => !choice.Other).Select(choice => new AnswerOption(choice.Code, choice.Label))] };

                    if (choices.FirstOrDefault(choice => choice.Other) is { Code: not null } other)
                    {
                        question = question with { Other = new OtherOption(other.Code, other.Label, builder.Variable(variable + "_OTHER", report: false)) };
                    }

                    break;
                case QuestionType.Ranking:
                    question = question with { Options = [.. Choices(payload).Select(choice => new AnswerOption(choice.Code, choice.Label))] };
                    break;
                case QuestionType.Matrix:
                    question = question with
                    {
                        Rows = [.. Choices(payload).Select(choice => new AnswerOption(choice.Code, choice.Label))],
                        Options = [.. Choices(payload, "Answers", "AnswerOrder", recode: false).Select(choice => new AnswerOption(choice.Code, choice.Label))],
                    };
                    break;
                case QuestionType.Slider:
                    question = question with { Scale = Scale(payload) };
                    break;
                case QuestionType.ShortText:
                    question = question with
                    {
                        Format = Text(Child(payload, "Validation", "Settings") ?? default, "ContentType") switch
                        {
                            "ValidEmail" => TextFormat.Email,
                            "ValidPhone" or "ValidUSPhone" => TextFormat.Phone,
                            "ValidURL" => TextFormat.Url,
                            _ => null,
                        },
                    };
                    break;
            }

            if (Text(Child(payload, "Randomization") ?? default, "Type") == "All" && type is QuestionType.SingleChoice or QuestionType.MultipleChoice or QuestionType.Dropdown)
            {
                question = question with { Randomize = true };
            }

            if (Child(payload, "DisplayLogic") is { ValueKind: JsonValueKind.Object } logic)
            {
                if (Condition(logic) is { } showWhen)
                {
                    question = question with { ShowWhen = showWhen };
                }
                else
                {
                    builder.Simplify(variable, "condition-not-taken");
                }
            }

            earlier[questionId] = question;
            return [question];
        }

        private IEnumerable<Question> Split(string code, JsonElement payload, QuestionType type)
        {
            var variable = builder.Variable(code, report: false);
            builder.Simplify(variable, "split-into-questions");
            var parent = Translated(payload, variable, "QuestionText");

            foreach (var choice in Choices(payload, recode: false))
            {
                var texts = builder.Languages.ToDictionary(
                    language => language,
                    language => string.Join(" – ", new[] { parent?.GetValueOrDefault(language), choice.Label.GetValueOrDefault(language) }.Where(text => text is { Length: > 0 })),
                    StringComparer.Ordinal);

                yield return new Question(
                    builder.NewId(),
                    builder.Variable(variable + "_" + choice.Code, report: false),
                    type,
                    new TranslatedText(texts.Where(text => text.Value.Length > 0).ToDictionary(text => text.Key, text => text.Value, StringComparer.Ordinal)),
                    false,
                    Scale: type == QuestionType.Slider ? Scale(payload) : null);
            }
        }

        private static RatingScale Scale(JsonElement payload)
        {
            static int Number(JsonElement? value, int fallback) =>
                value is { ValueKind: JsonValueKind.Number } number && number.TryGetDecimal(out var parsed) ? (int)parsed
                : value is { ValueKind: JsonValueKind.String } text && int.TryParse(text.GetString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var written) ? written
                : fallback;

            var min = Number(Child(payload, "Configuration", "CSSliderMin"), 0);
            var max = Number(Child(payload, "Configuration", "CSSliderMax"), 100);
            max = max > min ? max : min + 100;
            var lines = Number(Child(payload, "Configuration", "GridLines"), 0);
            int? step = lines > 0 && (max - min) % lines == 0 ? (max - min) / lines : null;
            return new RatingScale(min, max, Step: step);
        }

        /// <summary>Display logic as Show when, if it is one group of choice conditions joined by only And or only Or.</summary>
        private LogicGroup? Condition(JsonElement logic)
        {
            var groups = logic.EnumerateObject().Where(property => property.Value.ValueKind == JsonValueKind.Object).ToList();

            if (groups.Count != 1)
            {
                return null;
            }

            var items = groups[0].Value.EnumerateObject().Where(property => property.Value.ValueKind == JsonValueKind.Object).Select(property => property.Value).ToList();
            var joiners = items.Skip(1).Select(item => Text(item, "Conjuction") ?? Text(item, "Conjunction") ?? "And").Distinct().ToList();

            if (items.Count == 0 || joiners.Count > 1)
            {
                return null;
            }

            var conditions = new List<LogicCondition>();

            foreach (var item in items)
            {
                if (Of(item) is not { } condition)
                {
                    return null;
                }

                conditions.Add(condition);
            }

            return new LogicGroup(joiners.FirstOrDefault() == "Or" ? LogicMatch.Any : LogicMatch.All, conditions);
        }

        private LogicCondition? Of(JsonElement item)
        {
            if (Text(item, "LogicType") != "Question" || Text(item, "QuestionID") is not { } questionId || !earlier.TryGetValue(questionId, out var question))
            {
                return null;
            }

            var op = Text(item, "Operator");
            var locator = Text(item, "ChoiceLocator") ?? Text(item, "LeftOperand") ?? "";
            var parts = locator.Split('/');
            var choiceId = parts.Length >= 5 && parts[3] == "SelectableChoice" ? parts[4] : null;
            var payload = questions[questionId];
            var code = choiceId is null ? null : Child(payload, "RecodeValues", choiceId) is { } recode ? (recode.ValueKind == JsonValueKind.String ? recode.GetString() : recode.GetRawText()) : choiceId;

            return (question.Type, op) switch
            {
                (QuestionType.SingleChoice or QuestionType.Dropdown, "Selected" or "NotSelected") when code is not null && question.Options!.Any(option => option.Code == code) =>
                    new LogicCondition(question.Id, op == "Selected" ? LogicOperator.Is : LogicOperator.IsNot, code),
                (QuestionType.MultipleChoice, "Selected") when code is not null && question.Options!.Any(option => option.Code == code) =>
                    new LogicCondition(question.Id, LogicOperator.Includes, code),
                (QuestionType.MultipleChoice, "NotSelected") when code is not null && question.Options!.Any(option => option.Code == code) =>
                    new LogicCondition(question.Id, LogicOperator.IncludesNone, Values: new[] { code }),
                (_, "NotEmpty") => new LogicCondition(question.Id, LogicOperator.Answered),
                (_, "Empty") => new LogicCondition(question.Id, LogicOperator.NotAnswered),
                _ => null,
            };
        }
    }
}
