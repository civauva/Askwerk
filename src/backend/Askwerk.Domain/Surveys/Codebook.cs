// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text;

namespace Askwerk.Domain.Surveys;

/// <summary>Which part of an answer a variable holds.</summary>
public enum VariablePart
{
    /// <summary>The whole answer: the chosen code, the number, the text or the date.</summary>
    Answer,

    /// <summary>One option: chosen or not (multiple choice), or its place (ranking).</summary>
    Option,

    /// <summary>One row of a matrix: the option chosen in it.</summary>
    Row,

    /// <summary>The text typed for "Other, please specify".</summary>
    Other,

    /// <summary>File uploads (AWK-102): the links to the files, beside the variable with their names.</summary>
    Links,

    /// <summary>A person's field (AWK-132): its value for the response's person.</summary>
    Person,

    /// <summary>A starting answer (AWK-132): 1 when the person changed it, 0 when they kept it.</summary>
    Changed,
}

/// <summary>A code and what it means.</summary>
/// <param name="Code">The code as exported.</param>
/// <param name="Label">Its label.</param>
public sealed record ValueLabel(string Code, string Label);

/// <summary>One column of an export.</summary>
/// <param name="Name">Variable name, stable across versions of the question.</param>
/// <param name="Label">The question's text, with the option or row for parts.</param>
/// <param name="QuestionKey">The question's id in the definition.</param>
/// <param name="Part">Which part of the answer it holds.</param>
/// <param name="PartCode">The option or row code for parts.</param>
/// <param name="Numeric">Whether every value is a number.</param>
/// <param name="Values">Value labels, in the survey's order.</param>
public sealed record CodebookVariable(string Name, string Label, string QuestionKey, VariablePart Part, string? PartCode, bool Numeric, IReadOnlyList<ValueLabel> Values);

/// <summary>
/// The codebook of a survey version (data-model.md, rule 3; AWK-24): one variable per answer part, with types and
/// value labels in one language. Every export follows it: multiple choice becomes one 1/0 variable per option, a
/// matrix one variable per row, ranking one place per option, "Other" text its own variable. "Don't know" is -99.
/// </summary>
public sealed class Codebook
{
    /// <summary>The code "Don't know" is exported as.</summary>
    public const string DontKnowCode = "-99";

    private static readonly TranslatedText NotChosen = new(new Dictionary<string, string> { ["de"] = "Nicht gewählt", ["en"] = "Not chosen" });
    private static readonly TranslatedText DontKnow = new(new Dictionary<string, string> { ["de"] = "Weiß nicht", ["en"] = "Don't know" });
    private static readonly TranslatedText Agreed = new(new Dictionary<string, string> { ["de"] = "Zugestimmt", ["en"] = "Agreed" });
    private static readonly TranslatedText MustAgree = new(new Dictionary<string, string> { ["de"] = "Datenschutzhinweis: Muss zustimmen", ["en"] = "Privacy notice: must agree" });
    private static readonly TranslatedText MayAgree = new(new Dictionary<string, string> { ["de"] = "Datenschutzhinweis: Kann der Kontaktaufnahme zustimmen", ["en"] = "Privacy notice: may agree to contact" });

    private static readonly TranslatedText ChangedLabel = new(new Dictionary<string, string> { ["de"] = "Startantwort geändert", ["en"] = "starting answer changed" });
    private static readonly TranslatedText ChangedYes = new(new Dictionary<string, string> { ["de"] = "Geändert", ["en"] = "Changed" });
    private static readonly TranslatedText ChangedNo = new(new Dictionary<string, string> { ["de"] = "Behalten", ["en"] = "Kept" });

    private static readonly TranslatedText LinksLabel = new(new Dictionary<string, string> { ["de"] = "Links", ["en"] = "Links" });

    private readonly Dictionary<string, Question> questions;
    private readonly string language;
    private readonly string fallback;
    private readonly Func<Guid, string> fileLink;

    private Codebook(IReadOnlyList<CodebookVariable> variables, Dictionary<string, Question> questions, string language, string fallback, Func<Guid, string> fileLink)
    {
        Variables = variables;
        this.questions = questions;
        this.language = language;
        this.fallback = fallback;
        this.fileLink = fileLink;
    }

    /// <summary>The language of the labels.</summary>
    public string Language => language;

    /// <summary>The variables, in the survey's order.</summary>
    public IReadOnlyList<CodebookVariable> Variables { get; }

    /// <summary>The codebook of a definition, with labels in a language.</summary>
    /// <param name="definition">The version's definition.</param>
    /// <param name="language">The language for labels; the default language fills gaps.</param>
    /// <param name="fileLink">File uploads (AWK-102): the link to an uploaded file; its id when not given.</param>
    /// <returns>The codebook.</returns>
    public static Codebook Of(SurveyDefinition definition, string language, Func<Guid, string>? fileLink = null)
    {
        ArgumentNullException.ThrowIfNull(definition);
        var fallback = definition.DefaultLanguage;
        string In(TranslatedText? text) => AnswerText.In(text, language, fallback);
        var variables = new List<CodebookVariable>();
        var questions = new Dictionary<string, Question>(StringComparer.Ordinal);

        foreach (var question in definition.Pages.SelectMany(page => page.Questions).Where(question => question.Type is not (QuestionType.TextBlock or QuestionType.Image) && (question.Type != QuestionType.Privacy || PrivacyNotice.Recorded(question))))
        {
            questions[question.Id] = question;
            var text = In(question.Text);
            var dontKnow = question.DontKnow == true ? new[] { new ValueLabel(DontKnowCode, In(DontKnow)) } : [];
            var options = (question.Options ?? []).Select(option => new ValueLabel(option.Code, In(option.Label))).ToList();
            CodebookVariable Part(VariablePart part, string code, string label, bool numeric, IReadOnlyList<ValueLabel> values) =>
                new($"{question.Variable}_{Safe(code)}", $"{text} – {label}", question.Id, part, code, numeric, values);

            switch (question.Type)
            {
                case QuestionType.Privacy:
                    // One variable (AWK-101): 1 = agreed, empty otherwise; its label names the type and the mode.
                    var kind = In(question.Privacy?.Mode == PrivacyMode.Required ? MustAgree : MayAgree);
                    variables.Add(new CodebookVariable(question.Variable, $"{text} – {kind}", question.Id, VariablePart.Answer, null, true, [new ValueLabel("1", In(Agreed))]));
                    break;
                case QuestionType.MultipleChoice:
                    variables.AddRange(options.Select(option => Part(VariablePart.Option, option.Code, option.Label, true, [new ValueLabel("1", option.Label), new ValueLabel("0", In(NotChosen)), .. dontKnow])));
                    break;
                case QuestionType.Ranking:
                    variables.AddRange(options.Select(option => Part(VariablePart.Option, option.Code, option.Label, true, dontKnow)));
                    break;
                case QuestionType.File:
                    // Two variables (AWK-102): the names of the files, and the links to them.
                    variables.Add(new CodebookVariable(question.Variable, text, question.Id, VariablePart.Answer, null, false, []));
                    variables.Add(new CodebookVariable($"{question.Variable}_links", $"{text} – {In(LinksLabel)}", question.Id, VariablePart.Links, null, false, []));
                    break;
                case QuestionType.Matrix:
                    variables.AddRange((question.Rows ?? []).Select(row => Part(VariablePart.Row, row.Code, In(row.Label), options.All(option => IsNumber(option.Code)), [.. options, .. dontKnow])));
                    break;
                default:
                    var values = AnswerText.Options(question).Select(option => new ValueLabel(option.Code, In(option.Label))).ToList();
                    var numeric = question.Type is QuestionType.Rating or QuestionType.Nps or QuestionType.Slider or QuestionType.Number
                        || (values.Count > 0 && values.All(value => IsNumber(value.Code)));
                    variables.Add(new CodebookVariable(question.Variable, text, question.Id, VariablePart.Answer, null, numeric, [.. values, .. dontKnow]));
                    break;
            }

            if (question.Other is { } other && question.Type is not (QuestionType.Matrix or QuestionType.Ranking))
            {
                variables.Add(new CodebookVariable(other.Variable, $"{text} – {In(other.Label)}", question.Id, VariablePart.Other, other.Code, false, []));
            }
        }

        return new Codebook(variables, questions, language, fallback, fileLink ?? (id => id.ToString()));
    }

    /// <summary>One cell: the variable's value in an answer, as a code or as its label.</summary>
    /// <param name="variable">One of <see cref="Variables"/>.</param>
    /// <param name="value">The answer; null when the question was not answered.</param>
    /// <param name="labels">Labels instead of codes.</param>
    /// <returns>The cell; null when empty.</returns>
    public string? Cell(CodebookVariable variable, AnswerValue? value, bool labels)
    {
        ArgumentNullException.ThrowIfNull(variable);

        if (value is null)
        {
            return null;
        }

        // A person's field and a changed starting answer (AWK-132) are not answers to a question.
        if (variable.Part == VariablePart.Person)
        {
            return string.IsNullOrWhiteSpace(value.Text) ? null : value.Text;
        }

        if (variable.Part == VariablePart.Changed)
        {
            return value.Option is { } changed ? (labels ? variable.Values.FirstOrDefault(each => each.Code == changed)?.Label ?? changed : changed) : null;
        }

        if (value.DontKnow == true)
        {
            return variable.Part == VariablePart.Other ? null : labels ? AnswerText.In(DontKnow, language, fallback) : DontKnowCode;
        }

        var question = questions[variable.QuestionKey];
        string Label(string code) => variable.Values.FirstOrDefault(each => each.Code == code)?.Label ?? code;

        return variable.Part switch
        {
            VariablePart.Other => string.IsNullOrWhiteSpace(value.Other) ? null : value.Other,
            VariablePart.Links => value.Files is { Count: > 0 } links ? string.Join("; ", links.Select(file => fileLink(file.Id))) : null,
            _ when question.Type == QuestionType.File => value.Files is { Count: > 0 } files ? string.Join("; ", files.Select(file => file.Name)) : null,
            VariablePart.Row => value.Rows?.GetValueOrDefault(variable.PartCode!) is { } code ? (labels ? Label(code) : code) : null,
            VariablePart.Option when question.Type == QuestionType.Ranking =>
                value.Order?.ToList().IndexOf(variable.PartCode!) is >= 0 and var place ? (place + 1).ToString(CultureInfo.InvariantCulture) : null,
            VariablePart.Option => value.Options is null
                ? null
                : value.Options.Contains(variable.PartCode!) ? (labels ? Label("1") : "1") : (labels ? null : "0"),
            _ when question.Type == QuestionType.Privacy => value.Option == PrivacyNotice.AgreedCode ? (labels ? Label("1") : "1") : null,
            _ => Whole(question, value, labels, Label),
        };
    }

    /// <summary>
    /// Reads answers sent in the long format the Public API returns (AWK-138): variable and code, as in <see cref="Cell"/>.
    /// Each variable becomes part of its question's answer; what cannot be read is a problem at the variable. Empty values
    /// are left out. Whether an answer fits its question (range, length, codes) is checked afterwards with the rules.
    /// </summary>
    /// <param name="cells">Variable and value, as the API returns them.</param>
    /// <returns>Answers by question id, and problems by variable: variable-unknown, variable-twice, variable-read-only or value-invalid.</returns>
    public CodebookReading Read(IEnumerable<KeyValuePair<string, string?>> cells)
    {
        ArgumentNullException.ThrowIfNull(cells);
        var byName = Variables.Where(variable => variable.Part is not (VariablePart.Person or VariablePart.Changed)).ToDictionary(variable => variable.Name, StringComparer.Ordinal);
        var problems = new Dictionary<string, string>(StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var parts = new Dictionary<string, Parts>(StringComparer.Ordinal);

        foreach (var (name, value) in cells)
        {
            if (!byName.TryGetValue(name, out var variable))
            {
                problems[name] = Variables.Any(each => each.Name == name) ? "variable-read-only" : "variable-unknown";
                continue;
            }

            if (!seen.Add(name))
            {
                problems[name] = "variable-twice";
                continue;
            }

            var question = questions[variable.QuestionKey];

            if (question.Type == QuestionType.File || variable.Part == VariablePart.Links)
            {
                problems[name] = "variable-read-only";
                continue;
            }

            if (string.IsNullOrWhiteSpace(value))
            {
                continue;
            }

            if (!parts.TryGetValue(question.Id, out var answer))
            {
                answer = new Parts();
                parts[question.Id] = answer;
            }

            if (value == DontKnowCode && question.DontKnow == true && variable.Part != VariablePart.Other)
            {
                answer.DontKnow = true;
                continue;
            }

            if (ReadPart(question, variable, value, answer) is { } problem)
            {
                problems[name] = problem;
            }
        }

        var answers = parts.Where(each => !each.Value.IsEmpty).ToDictionary(each => each.Key, each => each.Value.ToValue(), StringComparer.Ordinal);

        return new CodebookReading(answers, problems);
    }

    private static string? ReadPart(Question question, CodebookVariable variable, string value, Parts answer)
    {
        switch (variable.Part)
        {
            case VariablePart.Other:
                answer.Other = value;

                if (question.Type == QuestionType.MultipleChoice)
                {
                    answer.Options.Add(variable.PartCode!);
                }
                else
                {
                    answer.Option ??= variable.PartCode;
                }

                return null;
            case VariablePart.Option when question.Type == QuestionType.Ranking:
                if (!int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var place) || place < 1)
                {
                    return "value-invalid";
                }

                answer.Places[variable.PartCode!] = place;
                return null;
            case VariablePart.Option:
                switch (value)
                {
                    case "1":
                        answer.Options.Add(variable.PartCode!);
                        return null;
                    case "0":
                        answer.Touched = true;
                        return null;
                    default:
                        return "value-invalid";
                }

            case VariablePart.Row:
                answer.Rows[variable.PartCode!] = value;
                return null;
        }

        switch (question.Type)
        {
            case QuestionType.Privacy:
                if (value != "1")
                {
                    return "value-invalid";
                }

                answer.Option = PrivacyNotice.AgreedCode;
                return null;
            case QuestionType.Rating or QuestionType.Nps or QuestionType.Slider or QuestionType.Number:
                if (!decimal.TryParse(value, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var number))
                {
                    return "value-invalid";
                }

                answer.Number = number;
                return null;
            case QuestionType.ShortText or QuestionType.LongText:
                answer.Text = value;
                return null;
            case QuestionType.Date:
                answer.Date = value;
                return null;
            default:
                answer.Option = value;
                return null;
        }
    }

    /// <summary>The parts of one question's answer while it is read.</summary>
    private sealed class Parts
    {
        public string? Option { get; set; }

        public List<string> Options { get; } = [];

        public string? Other { get; set; }

        public decimal? Number { get; set; }

        public string? Text { get; set; }

        public string? Date { get; set; }

        public Dictionary<string, string> Rows { get; } = new(StringComparer.Ordinal);

        public Dictionary<string, int> Places { get; } = new(StringComparer.Ordinal);

        public bool DontKnow { get; set; }

        public bool Touched { get; set; }

        public bool IsEmpty => !Touched && Option is null && Options.Count == 0 && Other is null && Number is null && Text is null && Date is null && Rows.Count == 0 && Places.Count == 0 && !DontKnow;

        public AnswerValue ToValue() => DontKnow
            ? new AnswerValue(DontKnow: true)
            : new AnswerValue(
                Option,
                Options.Count > 0 || Touched ? Options : null,
                Other,
                Number,
                Text,
                Date,
                Rows.Count > 0 ? Rows : null,
                Places.Count > 0 ? [.. Places.OrderBy(place => place.Value).Select(place => place.Key)] : null);
    }

    private static string? Whole(Question question, AnswerValue value, bool labels, Func<string, string> label) =>
        value.Option is { } option ? (labels ? label(option) : option)
        : value.Number is { } number ? AnswerText.Number(number)
        : !string.IsNullOrWhiteSpace(value.Date) ? value.Date
        : question.Type is QuestionType.ShortText or QuestionType.LongText && !string.IsNullOrWhiteSpace(value.Text) ? value.Text
        : null;

    private static bool IsNumber(string code) => decimal.TryParse(code, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out _);

    /// <summary>A code as part of a variable name: letters, digits and underscores only.</summary>
    /// <summary>
    /// The codebook with a person's fields (AWK-132, W73 D): one variable per field after the questions, named p_ and the
    /// field, and for each starting answer the person can change a 1/0 variable named after the question and _changed.
    /// Their answers are keyed "person:Key" and "changed:QuestionId".
    /// </summary>
    /// <param name="fields">The fields: key, label and whether every value is a number.</param>
    /// <returns>The codebook with the person's variables.</returns>
    public Codebook WithPerson(IReadOnlyList<(string Key, string Label, bool Numeric)> fields)
    {
        ArgumentNullException.ThrowIfNull(fields);
        var variables = Variables.ToList();
        var taken = variables.Select(variable => variable.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);

        foreach (var question in questions.Values.Where(question => question.StartsWith is { Hidden: not true }))
        {
            var name = $"{question.Variable}_changed";

            if (taken.Add(name))
            {
                var text = AnswerText.In(question.Text, language, fallback);
                variables.Add(new CodebookVariable(name, $"{text} – {AnswerText.In(ChangedLabel, language, fallback)}", PersonFields.ChangedPrefix + question.Id, VariablePart.Changed, null, true, [new ValueLabel("1", AnswerText.In(ChangedYes, language, fallback)), new ValueLabel("0", AnswerText.In(ChangedNo, language, fallback))]));
            }
        }

        foreach (var (key, label, numeric) in fields)
        {
            var name = $"p_{Safe(key)}";

            for (var suffix = 2; !taken.Add(name); suffix++)
            {
                name = $"p_{Safe(key)}_{suffix}";
            }

            variables.Add(new CodebookVariable(name, label, PersonFields.Prefix + key, VariablePart.Person, key, numeric, []));
        }

        return new Codebook(variables, questions, language, fallback, fileLink);
    }

    private static string Safe(string code)
    {
        var name = new StringBuilder(code.Length);

        foreach (var character in code)
        {
            name.Append(char.IsAsciiLetterOrDigit(character) ? character : '_');
        }

        return name.ToString();
    }
}

/// <summary>Answers read from the long format (AWK-138).</summary>
/// <param name="Answers">Answers by question id.</param>
/// <param name="Problems">Problems by variable name.</param>
public sealed record CodebookReading(IReadOnlyDictionary<string, AnswerValue> Answers, IReadOnlyDictionary<string, string> Problems);
