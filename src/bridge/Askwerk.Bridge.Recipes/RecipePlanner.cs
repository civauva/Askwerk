// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Askwerk.Bridge.Recipes;

/// <summary>An operation of writing one response; all of a response's operations run in one transaction.</summary>
public abstract record RowStep;

/// <summary>Removes the rows a response wrote before, by the column holding its id.</summary>
/// <param name="Table">The table.</param>
/// <param name="Column">The column that holds the response's id.</param>
/// <param name="Value">The response's id.</param>
public sealed record DeleteRows(string Table, string Column, object Value) : RowStep;

/// <summary>Removes the rows under the response's earlier parent rows, which hold the response's id.</summary>
/// <param name="Table">The table.</param>
/// <param name="Column">Its column that points to the parent.</param>
/// <param name="ParentTable">The parent's table.</param>
/// <param name="ParentKey">The parent's key column.</param>
/// <param name="ParentColumn">The parent's column with the response's id.</param>
/// <param name="Value">The response's id.</param>
public sealed record DeleteRowsIn(string Table, string Column, string ParentTable, string ParentKey, string ParentColumn, object Value) : RowStep;

/// <summary>Removes rows by keys written before: the rows themselves, or the rows pointing to them.</summary>
/// <param name="Table">The table.</param>
/// <param name="Column">The key column, or the column pointing to the parent.</param>
/// <param name="Keys">The keys, as text.</param>
public sealed record DeleteKeys(string Table, string Column, IReadOnlyList<string> Keys) : RowStep;

/// <summary>Finds a row; its columns become the step's values.</summary>
/// <param name="Step">The step's name.</param>
/// <param name="Table">The table.</param>
/// <param name="Where">The columns it looks by, with their values.</param>
/// <param name="Select">The columns read.</param>
/// <param name="Missing">What happens when it is not there.</param>
/// <param name="Create">The row created when it is missing (<see cref="Missing.Create"/>).</param>
/// <param name="Key">The column read as the step's result; with Create, the key the database fills, if generated.</param>
public sealed record FindRow(string Step, string Table, IReadOnlyList<KeyValuePair<string, object?>> Where, IReadOnlyList<string> Select, string Missing, IReadOnlyList<KeyValuePair<string, object?>> Create, string? Key) : RowStep;

/// <summary>Adds a row.</summary>
/// <param name="Table">The table.</param>
/// <param name="Values">Column and value, in the mapping's order.</param>
/// <param name="ReturnsKey">The generated key column whose value later steps use, if any.</param>
/// <param name="Step">The step whose row it is, for its values and keys.</param>
public sealed record InsertRow(string Table, IReadOnlyList<KeyValuePair<string, object?>> Values, string? ReturnsKey = null, string? Step = null) : RowStep;

/// <summary>Changes a row found before; left out when it was not found.</summary>
/// <param name="Table">The table.</param>
/// <param name="Values">The columns changed.</param>
/// <param name="KeyColumn">The column it is found by.</param>
/// <param name="KeyValue">Its value, from the Find.</param>
public sealed record UpdateRow(string Table, IReadOnlyList<KeyValuePair<string, object?>> Values, string KeyColumn, object? KeyValue) : RowStep;

/// <summary>Runs a statement of one's own, with its placeholders as parameters.</summary>
/// <param name="Step">The step's name; a single value it returns is the step's value.</param>
/// <param name="Sql">The statement as typed.</param>
/// <param name="Parameters">Each placeholder as typed (e.g. @response.id) and its value.</param>
public sealed record RunSql(string Step, string Sql, IReadOnlyList<KeyValuePair<string, object?>> Parameters) : RowStep;

/// <summary>A row for a file; files are written once the response's transaction is committed.</summary>
/// <param name="Step">The step.</param>
/// <param name="Folder">The bridge's folder.</param>
/// <param name="Format">csv or xlsx.</param>
/// <param name="FileName">The file's name, filled in.</param>
/// <param name="Values">Column and value.</param>
public sealed record FileRow(string Step, string Folder, string Format, string FileName, IReadOnlyList<KeyValuePair<string, object?>> Values) : RowStep;

/// <summary>A value that is known only while writing: a column of an earlier step's row, or a step's value.</summary>
/// <param name="Step">The step.</param>
/// <param name="Column">The column; null for the step's value.</param>
public sealed record StepValue(string Step, string? Column)
{
    /// <inheritdoc />
    public override string ToString() => Column is null ? $"→ {Step}" : $"→ {Step}.{Column}";
}

/// <summary>A text put together from parts, some known only while writing.</summary>
/// <param name="Parts">Texts and <see cref="StepValue"/>s.</param>
public sealed record Composed(IReadOnlyList<object?> Parts)
{
    /// <inheritdoc />
    public override string ToString() => string.Concat(Parts.Select(part => part is StepValue step ? $"[{step}]" : Convert.ToString(part, CultureInfo.InvariantCulture)));
}

/// <summary>Why a mapping cannot be used yet.</summary>
/// <param name="Field">Where: steps, onChange, a step's name, or name.column.</param>
/// <param name="Code">A stable code.</param>
public sealed record RecipeProblem(string Field, string Code);

/// <summary>
/// The step engine (W51, AWK-107): checks a mapping against what the bridge reaches, and turns one response into the
/// operations that write it. Each step's result has a name the later steps use. A response's earlier rows go first, so
/// a changed response replaces them; or, when a mapping writes each response once, it is not written again.
/// </summary>
public static partial class RecipePlanner
{
    private static readonly string[] Reserved = ["response", "survey", "participant", "answer", "question", "step", "fixed", "date", "time"];

    /// <summary>What is wrong with a mapping, if anything.</summary>
    /// <param name="settings">The mapping.</param>
    /// <param name="reach">What the bridge reported; table and folder names are checked when known.</param>
    /// <returns>The problems; empty when it can run.</returns>
    public static IReadOnlyList<RecipeProblem> Check(MappingSettings settings, BridgeReach? reach = null)
    {
        ArgumentNullException.ThrowIfNull(settings);
        reach ??= new BridgeReach(null);

        if (settings.Recipe == RecipeKinds.People)
        {
            return PeoplePlanner.Check(settings.People, reach);
        }

        var problems = new List<RecipeProblem>();
        var steps = settings.Steps ?? [];

        if (steps.Count == 0)
        {
            problems.Add(new("steps", "steps-required"));
            return problems;
        }

        if (settings.OnChange is not (OnChange.Replace or OnChange.Once))
        {
            problems.Add(new("onChange", "on-change-invalid"));
        }

        if (!steps.Any(step => step.Kind is StepKinds.Create or StepKinds.CopyFrom or StepKinds.EachAnswer or StepKinds.Update or StepKinds.WriteFile or StepKinds.CustomSql || step is { Kind: StepKinds.Find, Missing: Missing.Create }))
        {
            problems.Add(new("steps", "write-required"));
        }

        for (var index = 0; index < steps.Count; index++)
        {
            CheckStep(problems, steps, index, reach, settings.OnChange);
        }

        return problems;
    }

    /// <summary>The operations that write one response.</summary>
    /// <param name="settings">The mapping; checked.</param>
    /// <param name="response">The response.</param>
    /// <param name="survey">Its survey.</param>
    /// <param name="codebook">The survey's variables, by name.</param>
    /// <param name="written">The keys written for this response before, per step; null when none.</param>
    /// <param name="at">Now, for file names.</param>
    /// <returns>The operations, in order.</returns>
    public static IReadOnlyList<RowStep> Plan(MappingSettings settings, BridgeResponse response, BridgeSurvey survey, IReadOnlyDictionary<string, BridgeVariable> codebook, IReadOnlyDictionary<string, IReadOnlyList<string>>? written = null, DateTimeOffset? at = null)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(response);
        ArgumentNullException.ThrowIfNull(survey);
        ArgumentNullException.ThrowIfNull(codebook);
        var operations = new List<RowStep>();
        var steps = settings.Steps;
        var context = new Context(response, survey, codebook, steps, at ?? DateTimeOffset.UtcNow);

        // The rows written before go first, the rows pointing to others before those they point to.
        if (settings.OnChange == OnChange.Replace)
        {
            for (var index = steps.Count - 1; index >= 0; index--)
            {
                if (Removal(steps, index, response.Id, written) is { } removal)
                {
                    operations.Add(removal);
                }
            }
        }

        foreach (var step in steps)
        {
            switch (step.Kind)
            {
                case StepKinds.Find:
                    operations.Add(new FindRow(
                        step.Name,
                        step.Table!,
                        [.. step.WhereList.Select(column => Pair(column, context.Of(column, null)))],
                        Selected(steps, step),
                        step.Missing ?? Missing.Skip,
                        step.Missing == Missing.Create ? [.. step.WhereList.Concat(step.ColumnList).Select(column => Pair(column, context.Of(column, null)))] : [],
                        step.Key));
                    break;

                case StepKinds.Create or StepKinds.CopyFrom:
                    operations.Add(new InsertRow(step.Table!, [.. step.ColumnList.Select(column => Pair(column, context.Of(column, null)))], Blank(step.Key), step.Name));
                    break;

                case StepKinds.Update:
                    var found = Step(steps, step.Of);
                    operations.Add(new UpdateRow(found!.Table!, [.. step.ColumnList.Select(column => Pair(column, context.Of(column, null)))], found.Key!, new StepValue(found.Name, found.Key)));
                    break;

                case StepKinds.EachAnswer:
                    foreach (var answer in context.AnswersOf(step))
                    {
                        operations.Add(new InsertRow(step.Table!, [.. step.ColumnList.Select(column => Pair(column, context.Of(column, answer)))], Blank(step.Key), step.Name));
                    }

                    break;

                case StepKinds.WriteFile:
                    var name = context.Filled(string.IsNullOrWhiteSpace(step.FileName) ? $"answers-{{date}}.{step.Format ?? "csv"}" : step.FileName, null);
                    var rows = step.Rows == "answer" ? context.AnswersOf(step).Select(answer => (Answer?)answer) : [null];

                    foreach (var answer in rows)
                    {
                        operations.Add(new FileRow(step.Name, step.Folder!, step.Format ?? "csv", Convert.ToString(name, CultureInfo.InvariantCulture) ?? "answers.csv", [.. step.ColumnList.Select(column => Pair(column, context.Of(column, answer)))]));
                    }

                    break;

                case StepKinds.CustomSql:
                    var runs = step.Per == "answer" ? context.AnswersOf(step).Select(answer => (Answer?)answer) : [null];

                    foreach (var answer in runs)
                    {
                        operations.Add(new RunSql(step.Name, step.Sql!, [.. Placeholders(step.Sql).Select(placeholder => new KeyValuePair<string, object?>("@" + placeholder, context.Source(placeholder, answer, null)))]));
                    }

                    break;
            }
        }

        return operations;
    }

    /// <summary>
    /// The survey's questions a step does not map yet, per step: For each answer with questions mapped, and tables with a
    /// column per question. They are written as the step says (as text, for instance) until they are mapped.
    /// </summary>
    /// <param name="settings">The mapping.</param>
    /// <param name="codebook">The survey's variables.</param>
    /// <returns>Step name and the questions it leaves out; only steps with some.</returns>
    public static IReadOnlyDictionary<string, IReadOnlyList<string>> Unmapped(MappingSettings settings, IReadOnlyDictionary<string, BridgeVariable> codebook)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(codebook);
        var questions = codebook.Values.Select(variable => variable.Question ?? variable.Variable).Distinct(StringComparer.Ordinal).ToList();
        var unmapped = new Dictionary<string, IReadOnlyList<string>>();

        foreach (var step in settings.Steps)
        {
            IEnumerable<string>? known = step.Kind == StepKinds.EachAnswer && step.Questions is { Count: > 0 } mapped
                ? mapped.Select(question => question.Question)
                : step.ColumnList.Any(column => column.From.StartsWith(Sources.QuestionPrefix, StringComparison.Ordinal))
                    ? step.ColumnList.Where(column => column.From.StartsWith(Sources.QuestionPrefix, StringComparison.Ordinal)).Select(column => column.From[Sources.QuestionPrefix.Length..].Split(':')[0])
                    : null;

            if (known is not null && questions.Except(known, StringComparer.Ordinal).ToList() is { Count: > 0 } left)
            {
                unmapped[step.Name] = left;
            }
        }

        return unmapped;
    }

    /// <summary>The placeholders of a statement of one's own, without their @: response.id, step:person.id, …</summary>
    /// <param name="sql">The statement.</param>
    /// <returns>Each placeholder once, in order.</returns>
    public static IReadOnlyList<string> Placeholders(string? sql) =>
        [.. PlaceholderPattern().Matches(sql ?? "").Select(match => match.Groups[1].Value).Distinct(StringComparer.Ordinal)];

    /// <summary>The pattern of a placeholder in a statement of one's own.</summary>
    /// <returns>The pattern.</returns>
    [GeneratedRegex(@"(?<![\w@])@((?:response|survey|participant|answer)\.[A-Za-z]+|step:[a-z][a-z0-9_]*(?:\.[A-Za-z0-9_]+)?|question:[A-Za-z0-9_]+(?::label)?)")]
    public static partial Regex PlaceholderPattern();

    [GeneratedRegex(@"\{([^{}]+)\}")]
    private static partial Regex Braces();

    [GeneratedRegex("^[a-z][a-z0-9_]{0,39}$")]
    private static partial Regex NamePattern();

    private static RowStep? Removal(IReadOnlyList<MappingStep> steps, int index, Guid responseId, IReadOnlyDictionary<string, IReadOnlyList<string>>? written)
    {
        var step = steps[index];

        if (!StepKinds.Adding.Contains(step.Kind) || string.IsNullOrWhiteSpace(step.Table))
        {
            return null;
        }

        if (step.ColumnList.FirstOrDefault(column => column.From == Sources.ResponseId) is { } byId)
        {
            return new DeleteRows(step.Table, byId.Column, responseId);
        }

        if (ParentOf(steps, index) is var (column, parent))
        {
            if (parent.ColumnList.FirstOrDefault(candidate => candidate.From == Sources.ResponseId) is { } parentById)
            {
                return new DeleteRowsIn(step.Table, column, parent.Table!, parent.Key!, parentById.Column, responseId);
            }

            return written?.GetValueOrDefault(parent.Name) is { Count: > 0 } parentKeys ? new DeleteKeys(step.Table, column, parentKeys) : null;
        }

        return !string.IsNullOrWhiteSpace(step.Key) && written?.GetValueOrDefault(step.Name) is { Count: > 0 } keys ? new DeleteKeys(step.Table, step.Key, keys) : null;
    }

    // The column of a step pointing to the new key of an earlier step that adds rows, and that step.
    private static (string Column, MappingStep Parent)? ParentOf(IReadOnlyList<MappingStep> steps, int index)
    {
        foreach (var column in steps[index].ColumnList)
        {
            if (Reference(column.From) is { Column: { } key } reference
                && steps.Take(index).FirstOrDefault(step => step.Name == reference.Step) is { } parent
                && StepKinds.Adding.Contains(parent.Kind)
                && string.Equals(parent.Key, key, StringComparison.OrdinalIgnoreCase))
            {
                return (column.Column, parent);
            }
        }

        return null;
    }

    private static bool Replaceable(IReadOnlyList<MappingStep> steps, int index)
    {
        var step = steps[index];

        return step.ColumnList.Any(column => column.From == Sources.ResponseId) || ParentOf(steps, index) is not null || !string.IsNullOrWhiteSpace(step.Key);
    }

    private static List<string> Selected(IReadOnlyList<MappingStep> steps, MappingStep find)
    {
        var columns = new List<string>();

        if (!string.IsNullOrWhiteSpace(find.Key))
        {
            columns.Add(find.Key);
        }

        foreach (var from in steps.SelectMany(Uses))
        {
            if (Reference(from) is { Column: { } column } reference && reference.Step == find.Name && !columns.Contains(column, StringComparer.OrdinalIgnoreCase))
            {
                columns.Add(column);
            }
        }

        return columns;
    }

    // Every source a step uses, placeholders in texts and statements too.
    private static IEnumerable<string> Uses(MappingStep step)
    {
        foreach (var column in step.ColumnList.Concat(step.WhereList))
        {
            yield return column.From;

            if (column.From == Sources.Fixed)
            {
                foreach (Match match in Braces().Matches(column.Text ?? ""))
                {
                    yield return match.Groups[1].Value.Trim();
                }
            }
        }

        if (step.Kind == StepKinds.Translate && step.Of is { } of)
        {
            yield return of;
        }

        if (step.Kind == StepKinds.WriteFile)
        {
            foreach (Match match in Braces().Matches(step.FileName ?? ""))
            {
                yield return match.Groups[1].Value.Trim();
            }
        }

        foreach (var placeholder in Placeholders(step.Sql))
        {
            yield return placeholder;
        }
    }

    private static (string Step, string? Column)? Reference(string from)
    {
        if (!from.StartsWith(Sources.StepPrefix, StringComparison.Ordinal))
        {
            return null;
        }

        var rest = from[Sources.StepPrefix.Length..];
        var dot = rest.IndexOf('.', StringComparison.Ordinal);

        return dot < 0 ? (rest, null) : (rest[..dot], rest[(dot + 1)..]);
    }

    private static MappingStep? Step(IReadOnlyList<MappingStep> steps, string? name) => steps.FirstOrDefault(step => step.Name == name);

    private static string? Blank(string? text) => string.IsNullOrWhiteSpace(text) ? null : text;

    private static KeyValuePair<string, object?> Pair(ColumnMap column, object? value) => new(column.Column, value);

    private static void CheckStep(List<RecipeProblem> problems, IReadOnlyList<MappingStep> steps, int index, BridgeReach reach, string onChange)
    {
        var step = steps[index];
        var field = string.IsNullOrWhiteSpace(step.Name) ? $"steps.{index}" : step.Name;
        void Add(string code, string? column = null) => problems.Add(new(column is null ? field : $"{field}.{column}", code));

        if (!StepKinds.All.Contains(step.Kind))
        {
            Add("step-kind-invalid");
            return;
        }

        if (!NamePattern().IsMatch(step.Name ?? "") || Reserved.Contains(step.Name))
        {
            Add("step-name-invalid");
        }
        else if (steps.Take(index).Any(other => other.Name == step.Name))
        {
            Add("step-name-twice");
        }

        var answerScoped = step.Kind == StepKinds.EachAnswer || step is { Kind: StepKinds.WriteFile, Rows: "answer" } || step is { Kind: StepKinds.CustomSql, Per: "answer" };
        var earlier = steps.Take(index).ToList();
        TableInfo? table = null;

        if (StepKinds.OfDatabase.Contains(step.Kind) && step.Kind is not (StepKinds.Update or StepKinds.CustomSql))
        {
            table = CheckTable(problems, field, step.Table, reach);
        }

        switch (step.Kind)
        {
            case StepKinds.Find:
                if (step.WhereList.Count == 0)
                {
                    Add("where-required");
                }

                if (!Missing.All.Contains(step.Missing ?? Missing.Skip))
                {
                    Add("missing-invalid");
                }

                if (table is not null && !string.IsNullOrWhiteSpace(step.Key) && !Has(table, step.Key))
                {
                    Add("column-unknown", step.Key);
                }

                CheckColumns(problems, field, step.WhereList, table, earlier, answerScoped, requireAll: false);
                CheckColumns(problems, field, step.ColumnList, table, earlier, answerScoped, requireAll: false);

                if (step.Missing == Missing.Create && table is not null)
                {
                    RequireAll(problems, field, table, step.WhereList.Concat(step.ColumnList));
                }

                break;

            case StepKinds.Create or StepKinds.CopyFrom or StepKinds.EachAnswer:
                if (step.Kind == StepKinds.CopyFrom && Step(earlier, step.Of) is not { Kind: StepKinds.Find or StepKinds.Create or StepKinds.CopyFrom })
                {
                    Add("of-invalid");
                }

                CheckColumns(problems, field, step.ColumnList, table, earlier, answerScoped, requireAll: true);

                if (!string.IsNullOrWhiteSpace(step.Key) && table is not null && table.Columns.FirstOrDefault(column => Same(column.Name, step.Key)) is not { Generated: true })
                {
                    Add("key-not-generated", step.Key);
                }

                if (step.Kind == StepKinds.EachAnswer)
                {
                    if (!step.ColumnList.Any(column => column.From is Sources.Value or Sources.Label or Sources.Variable or Sources.Text || column.From.StartsWith(Sources.StepPrefix, StringComparison.Ordinal) && Step(earlier, Reference(column.From)?.Step) is { Kind: StepKinds.Translate }))
                    {
                        Add("answer-column-required");
                    }

                    if (step.Per is not (null or "variable" or "question"))
                    {
                        Add("per-invalid");
                    }

                    if (step.Others is not (null or "write" or "text" or "skip"))
                    {
                        Add("others-invalid");
                    }
                }

                if (onChange == OnChange.Replace && !Replaceable(steps, index))
                {
                    Add("replace-impossible");
                }

                break;

            case StepKinds.Update:
                if (Step(earlier, step.Of) is not { Kind: StepKinds.Find } found)
                {
                    Add("of-invalid");
                    break;
                }

                if (string.IsNullOrWhiteSpace(found.Key))
                {
                    Add("key-required");
                }

                table = reach.Tables is null ? null : Find(reach.Tables, found.Table ?? "");
                CheckColumns(problems, field, step.ColumnList, table, earlier, answerScoped, requireAll: false);

                if (step.ColumnList.Count == 0)
                {
                    Add("columns-required");
                }

                break;

            case StepKinds.Translate:
                if (string.IsNullOrWhiteSpace(step.Of) || step.Of.StartsWith(Sources.StepPrefix, StringComparison.Ordinal) || !Known(step.Of, earlier, answerScoped: true))
                {
                    Add("of-invalid");
                }

                if (step.Values is not { Count: > 0 })
                {
                    Add("values-required");
                }

                if (step.Otherwise is not (null or "keep" or "empty"))
                {
                    Add("otherwise-invalid");
                }

                break;

            case StepKinds.WriteFile:
                if (string.IsNullOrWhiteSpace(step.Folder))
                {
                    Add("folder-required");
                }
                else if (reach.Folders is not null && !reach.Folders.Contains(step.Folder, StringComparer.OrdinalIgnoreCase))
                {
                    Add("folder-unknown");
                }

                if (step.Format is not (null or "csv" or "xlsx"))
                {
                    Add("format-invalid");
                }

                if (step.Per is not (null or "response" or "round" or "day"))
                {
                    Add("per-invalid");
                }

                if (step.Rows is not (null or "response" or "answer"))
                {
                    Add("rows-invalid");
                }

                if (step.ColumnList.Count == 0)
                {
                    Add("columns-required");
                }

                CheckColumns(problems, field, step.ColumnList, null, earlier, answerScoped, requireAll: false);

                foreach (var placeholder in Braces().Matches(step.FileName ?? "").Select(match => match.Groups[1].Value.Trim()).Where(placeholder => placeholder is not ("date" or "time")))
                {
                    if (!Known(placeholder, earlier, answerScoped: false))
                    {
                        Add("placeholder-invalid");
                    }
                }

                break;

            case StepKinds.CustomSql:
                if (!reach.CustomSql)
                {
                    Add("sql-off");
                }

                if (string.IsNullOrWhiteSpace(step.Sql))
                {
                    Add("sql-required");
                }

                foreach (var placeholder in Placeholders(step.Sql))
                {
                    if (!Known(placeholder, earlier, answerScoped))
                    {
                        Add("placeholder-invalid");
                    }
                }

                break;
        }
    }

    private static TableInfo? CheckTable(List<RecipeProblem> problems, string field, string? name, BridgeReach reach)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            problems.Add(new(field, "table-required"));
            return null;
        }

        if (reach.Tables is null)
        {
            return null;
        }

        if (Find(reach.Tables, name) is not { } table)
        {
            problems.Add(new(field, "table-unknown"));
        }

        return Find(reach.Tables, name);
    }

    private static void CheckColumns(List<RecipeProblem> problems, string field, IReadOnlyList<ColumnMap> columns, TableInfo? table, IReadOnlyList<MappingStep> earlier, bool answerScoped, bool requireAll)
    {
        foreach (var column in columns)
        {
            if (string.IsNullOrWhiteSpace(column.Column))
            {
                problems.Add(new(field, "column-required"));
                continue;
            }

            if (!Known(column.From, earlier, answerScoped) || column.From == Sources.Fixed && Braces().Matches(column.Text ?? "").Any(match => !Known(match.Groups[1].Value.Trim(), earlier, answerScoped)))
            {
                problems.Add(new($"{field}.{column.Column}", Known(column.From, earlier, answerScoped: true) && !answerScoped ? "source-not-here" : "source-invalid"));
            }

            if (columns.Count(other => Same(other.Column, column.Column)) > 1)
            {
                problems.Add(new($"{field}.{column.Column}", "column-twice"));
            }

            if (table is null)
            {
                continue;
            }

            var found = table.Columns.FirstOrDefault(known => Same(known.Name, column.Column));

            if (found is null)
            {
                problems.Add(new($"{field}.{column.Column}", "column-unknown"));
            }
            else if (found.Generated)
            {
                problems.Add(new($"{field}.{column.Column}", "column-generated"));
            }
        }

        if (requireAll && table is not null)
        {
            if (columns.Count == 0)
            {
                problems.Add(new(field, "columns-required"));
            }

            RequireAll(problems, field, table, columns);
        }
    }

    private static void RequireAll(List<RecipeProblem> problems, string field, TableInfo table, IEnumerable<ColumnMap> columns)
    {
        var given = columns.Select(column => column.Column).ToList();

        foreach (var required in table.Columns.Where(known => known.Required && !given.Contains(known.Name, StringComparer.OrdinalIgnoreCase)))
        {
            problems.Add(new($"{field}.{required.Name}", "column-required"));
        }
    }

    // Whether a source is known at this point: Askwerk's words, an earlier step's result, or one question's answer.
    private static bool Known(string from, IReadOnlyList<MappingStep> earlier, bool answerScoped)
    {
        if (Sources.OfResponse.Contains(from)
            || from.StartsWith(Sources.QuestionPrefix, StringComparison.Ordinal) && from.Length > Sources.QuestionPrefix.Length
            || from.StartsWith(Sources.FieldPrefix, StringComparison.Ordinal) && !string.IsNullOrWhiteSpace(from[Sources.FieldPrefix.Length..]))
        {
            return true;
        }

        if (Sources.OfAnswer.Contains(from))
        {
            return answerScoped;
        }

        if (Reference(from) is not { } reference || Step(earlier, reference.Step) is not { } step)
        {
            return false;
        }

        return step.Kind switch
        {
            StepKinds.Find => reference.Column is not null,
            StepKinds.Create or StepKinds.CopyFrom => reference.Column is not null && (Same(reference.Column, step.Key ?? "") || step.ColumnList.Any(column => Same(column.Column, reference.Column))),
            StepKinds.Translate => reference.Column is null && (answerScoped || !Sources.OfAnswer.Contains(step.Of ?? "")),
            StepKinds.CustomSql => reference.Column is null && step.Per != "answer",
            _ => false,
        };
    }

    private static bool Has(TableInfo table, string column) => table.Columns.Any(known => Same(known.Name, column));

    private static TableInfo? Find(IReadOnlyList<TableInfo> tables, string name) => tables.FirstOrDefault(table => Same(table.Name, name));

    private static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    // An answer as a step sees it: per variable, or per question with its values joined; mapped, or as text.
    private sealed record Answer(string Variable, string? Question, string? QuestionText, string? Value, string? Label, string? Text);

    private sealed class Context(BridgeResponse response, BridgeSurvey survey, IReadOnlyDictionary<string, BridgeVariable> codebook, IReadOnlyList<MappingStep> steps, DateTimeOffset at)
    {
        public IEnumerable<Answer> AnswersOf(MappingStep step)
        {
            var answers = response.Answers.Select(answer => (Answer: answer, Variable: codebook.GetValueOrDefault(answer.Variable))).ToList();
            IEnumerable<Answer> rows = step.Per == "question"
                ? answers.GroupBy(pair => pair.Variable?.Question ?? pair.Answer.Variable, StringComparer.Ordinal).Select(group => new Answer(
                    group.Key,
                    group.Key,
                    group.First().Variable?.QuestionText,
                    string.Join(", ", group.Select(pair => pair.Answer.Value).Where(value => !string.IsNullOrEmpty(value))),
                    string.Join(", ", group.Select(pair => pair.Answer.Label ?? pair.Answer.Value).Where(value => !string.IsNullOrEmpty(value))),
                    null))
                : answers.Select(pair => new Answer(pair.Answer.Variable, pair.Variable?.Question ?? pair.Answer.Variable, pair.Variable?.QuestionText, pair.Answer.Value, pair.Answer.Label ?? pair.Answer.Value, null));

            if (step.Questions is not { Count: > 0 } mapped)
            {
                return rows;
            }

            var codes = mapped.GroupBy(question => question.Question, StringComparer.Ordinal).ToDictionary(group => group.Key, group => group.First().Code, StringComparer.Ordinal);

            return rows.Select(row => codes.TryGetValue(row.Question ?? row.Variable, out var code)
                    ? row with { Question = string.IsNullOrWhiteSpace(code) ? row.Question : code }
                    : step.Others switch
                    {
                        "skip" => null,
                        "text" => row with { Value = null, Label = null, Text = row.Label ?? row.Value },
                        _ => row,
                    })
                .Where(row => row is not null)
                .Select(row => row!);
        }

        public object? Of(ColumnMap column, Answer? answer) =>
            column.From == Sources.Fixed ? Filled(column.Text ?? "", answer) : Source(column.From, answer, column.Text);

        public object? Filled(string text, Answer? answer)
        {
            var parts = new List<object?>();
            var last = 0;

            foreach (Match match in Braces().Matches(text))
            {
                parts.Add(text[last..match.Index]);
                var name = match.Groups[1].Value.Trim();
                parts.Add(name == "date" ? at.UtcDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : name == "time" ? at.UtcDateTime.ToString("HHmmss", CultureInfo.InvariantCulture) : Source(name, answer, null) switch
                {
                    DateTimeOffset moment => moment.UtcDateTime.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture),
                    var value => value,
                });
                last = match.Index + match.Length;
            }

            parts.Add(text[last..]);

            if (parts.Any(part => part is StepValue))
            {
                return new Composed(parts.Where(part => part is not (null or ""))
                    .Select(part => part is StepValue ? part : Convert.ToString(part, CultureInfo.InvariantCulture)).ToList());
            }

            var builder = new StringBuilder();

            foreach (var part in parts)
            {
                builder.Append(Convert.ToString(part, CultureInfo.InvariantCulture));
            }

            return builder.ToString();
        }

        public object? Source(string from, Answer? answer, string? text) => from switch
        {
            Sources.ResponseId => response.Id,
            Sources.CompletedAt => response.CompletedAt,
            Sources.Language => response.Language,
            Sources.Version => response.Version,
            Sources.SurveyCode => survey.Code,
            Sources.SurveyTitle => survey.Title,
            Sources.ExternalId => response.Participant?.ExternalId,
            Sources.Email => response.Participant?.Email,
            Sources.Variable => answer?.Variable,
            Sources.Question => answer?.Question,
            Sources.QuestionText => answer?.QuestionText,
            Sources.Value => answer?.Value,
            Sources.Label => answer?.Label,
            Sources.Text => answer?.Text,
            Sources.Fixed => text ?? "",
            _ when from.StartsWith(Sources.QuestionPrefix, StringComparison.Ordinal) => QuestionValue(from[Sources.QuestionPrefix.Length..]),
            _ when from.StartsWith(Sources.FieldPrefix, StringComparison.Ordinal) => response.Participant?.Fields?.GetValueOrDefault(from[Sources.FieldPrefix.Length..]),
            _ when Reference(from) is { } reference => Step(steps, reference.Step) is { Kind: StepKinds.Translate } translate
                ? Translated(translate, answer)
                : new StepValue(reference.Step, reference.Column),
            _ => null,
        };

        private string? Translated(MappingStep translate, Answer? answer)
        {
            if (Convert.ToString(Source(translate.Of ?? "", answer, null), CultureInfo.InvariantCulture) is not { Length: > 0 } value)
            {
                return null;
            }

            var line = (translate.Values ?? []).FirstOrDefault(candidate => string.Equals(candidate.From.Trim(), value.Trim(), StringComparison.OrdinalIgnoreCase));

            return line is not null ? line.To : translate.Otherwise == "empty" ? null : value;
        }

        private string? QuestionValue(string spec)
        {
            var parts = spec.Split(':');
            var code = parts[0];
            var label = parts.Length > 1 && parts[1] == "label";
            var values = response.Answers
                .Where(answer => (codebook.GetValueOrDefault(answer.Variable)?.Question ?? answer.Variable) == code)
                .Select(answer => label ? answer.Label ?? answer.Value : answer.Value)
                .Where(value => !string.IsNullOrEmpty(value))
                .ToList();

            return values.Count == 0 ? null : string.Join(", ", values);
        }
    }
}
