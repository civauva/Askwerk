// SPDX-License-Identifier: Apache-2.0
namespace Askwerk.Bridge.Recipes;

/// <summary>The shapes a mapping starts from (W51, AWK-107); every step can be changed afterwards.</summary>
public static class RecipeKinds
{
    /// <summary>One table, one row per answer.</summary>
    public const string OneTable = "one-table";

    /// <summary>A head row per response and a row per answer under it.</summary>
    public const string HeadAndRows = "head-rows";

    /// <summary>Find the person, create a contact, a head and the answers.</summary>
    public const string Crm = "crm";

    /// <summary>One row per response, one column per question.</summary>
    public const string Wide = "wide";

    /// <summary>CSV or Excel into a folder, no database.</summary>
    public const string Files = "files";

    /// <summary>A recipe the organisation saved or imported.</summary>
    public const string Own = "own";

    /// <summary>Fetch people (W62, AWK-111): rows of a table become a survey's participants; no steps.</summary>
    public const string People = "people";

    /// <summary>Every start.</summary>
    public static readonly IReadOnlyList<string> All = [OneTable, HeadAndRows, Crm, Wide, Files, Own, People];
}

/// <summary>The step kinds: the whole vocabulary of a mapping.</summary>
public static class StepKinds
{
    /// <summary>Finds a row by a key; if it is missing: skip, stop, go on or create.</summary>
    public const string Find = "find";

    /// <summary>Creates a row; its new key becomes the step's result.</summary>
    public const string Create = "create";

    /// <summary>Changes the mapped columns of a row found before.</summary>
    public const string Update = "update";

    /// <summary>One row per answer, or per question.</summary>
    public const string EachAnswer = "each-answer";

    /// <summary>A value table, e.g. Ja → J.</summary>
    public const string Translate = "translate";

    /// <summary>Creates a row from the columns of an earlier step's row.</summary>
    public const string CopyFrom = "copy";

    /// <summary>CSV or Excel into a folder or by SFTP.</summary>
    public const string WriteFile = "file";

    /// <summary>A statement of one's own; runs only when switched on at the bridge.</summary>
    public const string CustomSql = "sql";

    /// <summary>Every kind.</summary>
    public static readonly IReadOnlyList<string> All = [Find, Create, Update, EachAnswer, Translate, CopyFrom, WriteFile, CustomSql];

    /// <summary>Kinds that add rows to a table, and so are replaced when a response changes.</summary>
    public static readonly IReadOnlyList<string> Adding = [Create, EachAnswer, CopyFrom];

    /// <summary>Kinds that need the database.</summary>
    public static readonly IReadOnlyList<string> OfDatabase = [Find, Create, Update, EachAnswer, CopyFrom, CustomSql];
}

/// <summary>What a Find does when the row is not there.</summary>
public static class Missing
{
    /// <summary>The response is not written and shows as skipped, with the reason.</summary>
    public const string Skip = "skip";

    /// <summary>The response fails.</summary>
    public const string Stop = "stop";

    /// <summary>It goes on; the step's values are empty.</summary>
    public const string Continue = "continue";

    /// <summary>The row is created with the key and the step's columns.</summary>
    public const string Create = "create";

    /// <summary>Every way.</summary>
    public static readonly IReadOnlyList<string> All = [Skip, Stop, Continue, Create];
}

/// <summary>What happens when a response written before changes.</summary>
public static class OnChange
{
    /// <summary>Its rows are removed and written again.</summary>
    public const string Replace = "replace";

    /// <summary>Each response is written once; later changes are left out.</summary>
    public const string Once = "once";
}

/// <summary>
/// Where a value comes from, in Askwerk's own words, so a recipe for one kind of lead system fits every customer who
/// has it. Besides these: <c>step:name.column</c> (a column of an earlier step's row), <c>step:name</c> (a Translate's
/// value, or a Custom SQL's result) and <c>question:CODE</c> or <c>question:CODE:label</c> (one question's answer).
/// </summary>
public static class Sources
{
    /// <summary>The response's id; it finds a response's rows again when it changes.</summary>
    public const string ResponseId = "response.id";

    /// <summary>When the response was completed.</summary>
    public const string CompletedAt = "response.completedAt";

    /// <summary>The response's language.</summary>
    public const string Language = "response.language";

    /// <summary>The survey version answered.</summary>
    public const string Version = "response.version";

    /// <summary>The survey's short code.</summary>
    public const string SurveyCode = "survey.code";

    /// <summary>The survey's title.</summary>
    public const string SurveyTitle = "survey.title";

    /// <summary>The person's id in the lead system.</summary>
    public const string ExternalId = "participant.externalId";

    /// <summary>The person's email address.</summary>
    public const string Email = "participant.email";

    /// <summary>The answer's variable, e.g. SOURCE_2.</summary>
    public const string Variable = "answer.variable";

    /// <summary>The variable of the answer's question, e.g. SOURCE; the lead system's code when mapped.</summary>
    public const string Question = "answer.question";

    /// <summary>The question's text.</summary>
    public const string QuestionText = "answer.questionText";

    /// <summary>The answer's code, number or text.</summary>
    public const string Value = "answer.value";

    /// <summary>The answer's label.</summary>
    public const string Label = "answer.label";

    /// <summary>The answer as text, for questions not mapped yet.</summary>
    public const string Text = "answer.text";

    /// <summary>A fixed text; <c>{response.id}</c> and the other sources in braces are filled in.</summary>
    public const string Fixed = "fixed";

    /// <summary>A column of an earlier step's row, or a step's value.</summary>
    public const string StepPrefix = "step:";

    /// <summary>One question's answer, for wide tables.</summary>
    public const string QuestionPrefix = "question:";

    /// <summary>One of the person's fields, e.g. <c>field:contact</c>: the keys a lead system sent with them besides the External ID (AWK-110).</summary>
    public const string FieldPrefix = "field:";

    /// <summary>Sources of a response.</summary>
    public static readonly IReadOnlyList<string> OfResponse = [ResponseId, CompletedAt, Language, Version, SurveyCode, SurveyTitle, ExternalId, Email, Fixed];

    /// <summary>Sources of an answer; they also see the response's.</summary>
    public static readonly IReadOnlyList<string> OfAnswer = [Variable, Question, QuestionText, Value, Label, Text];
}

/// <summary>A column and where its value comes from.</summary>
/// <param name="Column">The column in the lead system's table (or the file's).</param>
/// <param name="From">A <see cref="Sources"/> value.</param>
/// <param name="Text">The text, for <see cref="Sources.Fixed"/>.</param>
public sealed record ColumnMap(string Column, string From, string? Text = null);

/// <summary>A line of a value table.</summary>
/// <param name="From">The value as Askwerk has it, e.g. Ja.</param>
/// <param name="To">What the lead system wants, e.g. J.</param>
public sealed record TranslateValue(string From, string To);

/// <summary>An Askwerk question and the lead system's code for it.</summary>
/// <param name="Question">The question's variable in Askwerk, e.g. SAT.</param>
/// <param name="Code">The lead system's code; the same when empty.</param>
public sealed record QuestionMap(string Question, string Code);

/// <summary>
/// A step of a mapping. One shape for every kind; each kind uses some of the fields (see <see cref="StepKinds"/>).
/// </summary>
/// <param name="Kind">A <see cref="StepKinds"/> value.</param>
/// <param name="Name">Its result's name, which later steps use, e.g. person.</param>
/// <param name="Title">What the screen calls it, e.g. Find the person.</param>
/// <param name="Table">Find, Create, Copy from, For each answer: the table.</param>
/// <param name="Columns">The columns written; Find: also those set when it creates the row; Write a file: the file's.</param>
/// <param name="Where">Find: the columns it looks by, and their values.</param>
/// <param name="Missing">Find: a <see cref="Recipes.Missing"/> value.</param>
/// <param name="Key">Find: the column read as its result; Create, Copy from, For each answer: the key the database fills.</param>
/// <param name="Of">Update and Copy from: the earlier step; Translate: the source translated.</param>
/// <param name="Values">Translate: the value table.</param>
/// <param name="Otherwise">Translate: keep (the value as it is) or empty, for values not in the table.</param>
/// <param name="Per">For each answer: variable or question; Write a file: response, round or day; Custom SQL: response or answer.</param>
/// <param name="Questions">For each answer: the questions mapped to the lead system's codes; empty writes all as they are.</param>
/// <param name="Others">For each answer with questions mapped: write, text or skip for the others.</param>
/// <param name="Folder">Write a file: the bridge's folder, by name.</param>
/// <param name="Format">Write a file: csv or xlsx.</param>
/// <param name="FileName">Write a file: the name, e.g. answers-{date}.csv.</param>
/// <param name="Rows">Write a file: response or answer, one row each.</param>
/// <param name="Sql">Custom SQL: the statement, with placeholders such as @response.id.</param>
public sealed record MappingStep(
    string Kind,
    string Name,
    string? Title = null,
    string? Table = null,
    IReadOnlyList<ColumnMap>? Columns = null,
    IReadOnlyList<ColumnMap>? Where = null,
    string? Missing = null,
    string? Key = null,
    string? Of = null,
    IReadOnlyList<TranslateValue>? Values = null,
    string? Otherwise = null,
    string? Per = null,
    IReadOnlyList<QuestionMap>? Questions = null,
    string? Others = null,
    string? Folder = null,
    string? Format = null,
    string? FileName = null,
    string? Rows = null,
    string? Sql = null)
{
    /// <summary>The columns, never null.</summary>
    public IReadOnlyList<ColumnMap> ColumnList => Columns ?? [];

    /// <summary>The look-up columns, never null.</summary>
    public IReadOnlyList<ColumnMap> WhereList => Where ?? [];
}

/// <summary>A bridge mapping: its steps, run once per response in one transaction.</summary>
/// <param name="Recipe">The start it came from, a <see cref="RecipeKinds"/> value.</param>
/// <param name="Steps">The steps, in order.</param>
/// <param name="OnChange">An <see cref="Recipes.OnChange"/> value.</param>
/// <param name="People">Fetch people (recipe people): which rows become participants; null for every other recipe.</param>
public sealed record MappingSettings(string Recipe, IReadOnlyList<MappingStep> Steps, string OnChange = Recipes.OnChange.Replace, PeopleIn? People = null);

/// <summary>What a bridge reads from Askwerk's API for a response (the responses endpoint).</summary>
/// <param name="Id">Id.</param>
/// <param name="Status">complete or partial.</param>
/// <param name="Version">Survey version.</param>
/// <param name="Language">Language.</param>
/// <param name="CompletedAt">Completed (UTC).</param>
/// <param name="ChangeSequence">Position.</param>
/// <param name="Participant">The person.</param>
/// <param name="Answers">Answers, long format.</param>
public sealed record BridgeResponse(Guid Id, string Status, int Version, string? Language, DateTimeOffset? CompletedAt, long ChangeSequence, BridgeParticipant? Participant, IReadOnlyList<BridgeAnswer> Answers);

/// <summary>The person who answered.</summary>
/// <param name="Email">Email.</param>
/// <param name="ExternalId">External ID.</param>
/// <param name="Fields">The person's fields; null from an Askwerk before AWK-110.</param>
public sealed record BridgeParticipant(string? Email, string? ExternalId, IReadOnlyDictionary<string, string>? Fields = null);

/// <summary>One answer.</summary>
/// <param name="Variable">Variable.</param>
/// <param name="Value">Value.</param>
/// <param name="Label">Label.</param>
public sealed record BridgeAnswer(string Variable, string? Value, string? Label);

/// <summary>A codebook variable, as far as the recipes need it.</summary>
/// <param name="Variable">Variable.</param>
/// <param name="Question">The question's variable.</param>
/// <param name="QuestionText">The question's text.</param>
public sealed record BridgeVariable(string Variable, string? Question, string? QuestionText);

/// <summary>The survey a response belongs to.</summary>
/// <param name="Code">Its short code.</param>
/// <param name="Title">Its title.</param>
public sealed record BridgeSurvey(string Code, string? Title);

/// <summary>The lead system's tables as the bridge reports them: names and types, never data.</summary>
/// <param name="Name">Table, with its schema, e.g. dbo.answer.</param>
/// <param name="Columns">Its columns.</param>
public sealed record TableInfo(string Name, IReadOnlyList<ColumnInfo> Columns);

/// <summary>A column of a lead system's table.</summary>
/// <param name="Name">Name.</param>
/// <param name="Type">text, number, date or other.</param>
/// <param name="Required">Must be given: not null, no default, not generated.</param>
/// <param name="Generated">The database fills it, e.g. an identity.</param>
public sealed record ColumnInfo(string Name, string Type, bool Required, bool Generated);

/// <summary>What a mapping is checked against: what the bridge reported.</summary>
/// <param name="Tables">The connection's tables; null when not known, so names are not checked.</param>
/// <param name="Folders">The bridge's folders for files; null when not known.</param>
/// <param name="CustomSql">Whether custom SQL is switched on at the bridge.</param>
public sealed record BridgeReach(IReadOnlyList<TableInfo>? Tables, IReadOnlyList<string>? Folders = null, bool CustomSql = false);
