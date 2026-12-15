// SPDX-License-Identifier: Apache-2.0
using Askwerk.Bridge;
using Askwerk.Bridge.Recipes;

namespace Askwerk.Tests.Bridge;

/// <summary>The step engine (W50, W51): a mapping is checked against the tables, then a response becomes operations.</summary>
public sealed class RecipePlannerTests
{
    private static readonly Guid ResponseId = Guid.Parse("0199f1c2-0000-7000-8000-0000000000aa");

    private static readonly BridgeSurvey Survey = new("kz26b7mq", "Spring donor survey");

    private static readonly BridgeResponse Erika = new(
        ResponseId,
        "complete",
        1,
        "de",
        new DateTimeOffset(2026, 11, 27, 8, 0, 0, TimeSpan.Zero),
        12,
        new BridgeParticipant(null, "100200"),
        [new BridgeAnswer("SAT", "9", "9"), new BridgeAnswer("SOURCE_1", "1", "Werbung"), new BridgeAnswer("SOURCE_2", "1", "Freunde"), new BridgeAnswer("POST", "1", "Ja"), new BridgeAnswer("NEW_1", "4", "Sehr gut")]);

    private static readonly Dictionary<string, BridgeVariable> Codebook = new()
    {
        ["SAT"] = new("SAT", "SAT", "Wie zufrieden?"),
        ["SOURCE_1"] = new("SOURCE_1", "SOURCE", "Woher?"),
        ["SOURCE_2"] = new("SOURCE_2", "SOURCE", "Woher?"),
        ["POST"] = new("POST", "POST", "Post?"),
        ["NEW_1"] = new("NEW_1", "NEW_1", "Neu"),
    };

    private static readonly TableInfo Answers = new("dbo.answer", [
        new("id", "number", false, true),
        new("response_id", "text", true, false),
        new("person_id", "text", false, false),
        new("question", "text", true, false),
        new("value", "text", false, false),
        new("note", "text", false, false),
    ]);

    private static readonly TableInfo Person = new("person", [new("id", "number", false, true), new("number", "text", true, false), new("mailing_id", "number", false, false)]);

    private static readonly TableInfo Contact = new("contact", [new("id", "number", false, true), new("person_id", "number", true, false), new("type", "number", true, false), new("memo", "text", false, false)]);

    private static readonly TableInfo Head = new("answer_head", [new("id", "number", false, true), new("contact_id", "number", true, false), new("completed_on", "date", false, false)]);

    private static readonly TableInfo Row = new("answer_row", [new("head_id", "number", true, false), new("question", "text", true, false), new("value", "text", false, false), new("free_text", "text", false, false)]);

    private static MappingSettings OneTable() => new(RecipeKinds.OneTable, [
        new MappingStep(StepKinds.EachAnswer, "answers", Table: "dbo.answer", Columns: [
            new("response_id", Sources.ResponseId),
            new("person_id", Sources.ExternalId),
            new("question", Sources.Question),
            new("value", Sources.Value),
            new("note", Sources.Fixed, "askwerk"),
        ]),
    ]);

    private static MappingSettings Crm(string onChange = OnChange.Replace) => new(RecipeKinds.Crm, [
        new MappingStep(StepKinds.Find, "person", Table: "person", Where: [new("number", Sources.ExternalId)], Missing: Missing.Skip, Key: "id"),
        new MappingStep(StepKinds.Create, "contact", Table: "contact", Key: "id", Columns: [new("person_id", "step:person.id"), new("type", Sources.Fixed, "19"), new("memo", Sources.Fixed, "Askwerk {response.id}")]),
        new MappingStep(StepKinds.Create, "head", Table: "answer_head", Key: "id", Columns: [new("contact_id", "step:contact.id"), new("completed_on", Sources.CompletedAt)]),
        new MappingStep(StepKinds.Translate, "yn", Of: Sources.Label, Values: [new("Ja", "J"), new("Nein", "N")], Otherwise: "keep"),
        new MappingStep(StepKinds.EachAnswer, "rows", Table: "answer_row", Per: "question", Questions: [new("SAT", ""), new("SOURCE", ""), new("POST", "")], Others: "text", Columns: [
            new("head_id", "step:head.id"),
            new("question", Sources.Question),
            new("value", "step:yn"),
            new("free_text", Sources.Text),
        ]),
    ], onChange);

    [Fact]
    public void OneTable_ReplacesTheResponsesRows_WithOneRowPerAnswer()
    {
        Assert.Empty(RecipePlanner.Check(OneTable(), new BridgeReach([Answers])));

        var steps = RecipePlanner.Plan(OneTable(), Erika, Survey, Codebook);

        Assert.Equal(new DeleteRows("dbo.answer", "response_id", ResponseId), steps[0]);
        var rows = steps.Skip(1).Cast<InsertRow>().ToList();
        Assert.Equal(5, rows.Count);
        Assert.Equal([ResponseId, "100200", "SOURCE", "1", "askwerk"], rows[2].Values.Select(value => value.Value));
    }

    [Fact]
    public void ParticipantFields_AreValues_SoASecondKeyFindsThePerson()
    {
        // A lead system that knows a person by several keys (AWK-110): the External ID and a field find the person,
        // another field goes into a column. A field the person lacks is empty.
        var withFields = Erika with { Participant = new BridgeParticipant(null, "100200", new Dictionary<string, string> { ["client"] = "3", ["contact"] = "880112" }) };
        var settings = new MappingSettings(RecipeKinds.Crm, [
            new MappingStep(StepKinds.Find, "person", Table: "person", Where: [new("number", Sources.ExternalId), new("mailing_id", "field:client")], Missing: Missing.Skip, Key: "id"),
            new MappingStep(StepKinds.Create, "contact", Table: "contact", Key: "id", Columns: [new("person_id", "step:person.id"), new("type", Sources.Fixed, "19"), new("memo", Sources.Fixed, "{field:contact}/{field:missing}")]),
        ]);

        Assert.Empty(RecipePlanner.Check(settings, new BridgeReach([Person, Contact])));
        var steps = RecipePlanner.Plan(settings, withFields, Survey, Codebook);

        Assert.Equal(["100200", "3"], Assert.Single(steps.OfType<FindRow>()).Where.Select(where => where.Value));
        Assert.Equal("880112/", steps.OfType<InsertRow>().Single().Values[2].Value);
        Assert.Contains(new RecipeProblem("person.number", "source-invalid"), RecipePlanner.Check(settings with { Steps = [settings.Steps[0] with { Where = [new("number", "field:")] }, settings.Steps[1]] }, new BridgeReach([Person, Contact])));
    }

    [Fact]
    public void Crm_FindsThePerson_AndItsKeyFlowsIntoTheContact_TheHeadAndTheRows()
    {
        Assert.Empty(RecipePlanner.Check(Crm(), new BridgeReach([Person, Contact, Head, Row])));

        var steps = RecipePlanner.Plan(Crm(), Erika, Survey, Codebook, written: new Dictionary<string, IReadOnlyList<string>> { ["contact"] = ["9931"], ["head"] = ["17"] });

        // The old rows go first, those pointing to others before those they point to.
        Assert.Equal(["answer_row", "answer_head", "contact"], steps.OfType<DeleteKeys>().Select(delete => delete.Table));
        Assert.Equal(["17"], steps.OfType<DeleteKeys>().First().Keys);
        Assert.Equal("head_id", steps.OfType<DeleteKeys>().First().Column);

        var find = Assert.Single(steps.OfType<FindRow>());
        Assert.Equal(["id"], find.Select);
        Assert.Equal("100200", find.Where[0].Value);
        var inserts = steps.OfType<InsertRow>().ToList();
        Assert.Equal(new StepValue("person", "id"), inserts[0].Values[0].Value);
        Assert.Equal($"Askwerk {ResponseId}", inserts[0].Values[2].Value);
        Assert.Equal("id", inserts[0].ReturnsKey);
        Assert.Equal(new StepValue("contact", "id"), inserts[1].Values[0].Value);

        // Per question: the options' labels joined; Ja → J; a question not mapped yet is written as text.
        var rows = inserts.Skip(2).Select(insert => insert.Values.Select(value => value.Value).ToList()).ToList();
        Assert.Equal(4, rows.Count);
        Assert.Equal(["SOURCE", "Werbung, Freunde"], rows[1].Skip(1).Take(2));
        Assert.Equal("J", rows[2][2]);
        Assert.Equal([new StepValue("head", "id"), "NEW_1", null, "Sehr gut"], rows[3]);
    }

    [Fact]
    public void Once_WritesNoRemoval_AndReplaceNeedsAWayToFindTheOldRows()
    {
        Assert.Empty(RecipePlanner.Plan(Crm(OnChange.Once), Erika, Survey, Codebook).OfType<DeleteKeys>());

        var noKey = Crm() with { Steps = [.. Crm().Steps.Select(step => step.Name == "contact" ? step with { Key = null } : step)] };

        Assert.Contains(new RecipeProblem("contact", "replace-impossible"), RecipePlanner.Check(noKey));
        Assert.Contains(new RecipeProblem("head.contact_id", "source-invalid"), RecipePlanner.Check(noKey));
        Assert.DoesNotContain(RecipePlanner.Check(noKey with { OnChange = OnChange.Once, Steps = [.. noKey.Steps.Take(2)] }), problem => problem.Code == "replace-impossible");
    }

    [Fact]
    public void Unmapped_ListsTheQuestionsAStepDoesNotMapYet()
    {
        var unmapped = RecipePlanner.Unmapped(Crm(), Codebook);

        Assert.Equal(["NEW_1"], unmapped["rows"]);
        Assert.Single(unmapped);
    }

    [Fact]
    public void Check_NamesWhatIsMissing_InStableCodes()
    {
        var reach = new BridgeReach([Answers, Person, Contact, Head, Row], ["drop"], CustomSql: false);
        MappingSettings With(params MappingStep[] steps) => new(RecipeKinds.Own, steps);

        Assert.Contains(new RecipeProblem("steps", "steps-required"), RecipePlanner.Check(With()));
        Assert.Contains(new RecipeProblem("answers.question", "column-required"), RecipePlanner.Check(With(new MappingStep(StepKinds.EachAnswer, "answers", Table: "dbo.answer", Columns: [new("response_id", Sources.ResponseId), new("value", Sources.Value)])), reach));
        Assert.Contains(new RecipeProblem("answers", "table-unknown"), RecipePlanner.Check(With(new MappingStep(StepKinds.EachAnswer, "answers", Table: "dbo.answers", Columns: [new("value", Sources.Value)])), reach));
        Assert.Contains(new RecipeProblem("answers.id", "column-generated"), RecipePlanner.Check(OneTable() with { Steps = [OneTable().Steps[0] with { Columns = [.. OneTable().Steps[0].ColumnList, new("id", Sources.Value)] }] }, reach));
        Assert.Contains(new RecipeProblem("head.value", "source-not-here"), RecipePlanner.Check(With(new MappingStep(StepKinds.Create, "head", Table: "answer_head", Key: "id", Columns: [new("contact_id", Sources.Fixed, "1"), new("value", Sources.Value)]))));
        Assert.Contains(new RecipeProblem("contact.person_id", "source-invalid"), RecipePlanner.Check(With(new MappingStep(StepKinds.Create, "contact", Table: "contact", Key: "id", Columns: [new("person_id", "step:person.id"), new("type", Sources.Fixed, "1")]))));
        Assert.Contains(new RecipeProblem("contact", "key-not-generated"), RecipePlanner.Check(With(new MappingStep(StepKinds.Create, "contact", Table: "contact", Key: "person_id", Columns: [new("person_id", Sources.ExternalId), new("type", Sources.Fixed, "1")])), reach).Select(problem => problem with { Field = problem.Field.Split('.')[0] }));
        Assert.Contains(new RecipeProblem("raw", "sql-off"), RecipePlanner.Check(With(new MappingStep(StepKinds.CustomSql, "raw", Sql: "update x set y = @response.id")), reach));
        Assert.Contains(new RecipeProblem("out", "folder-unknown"), RecipePlanner.Check(With(new MappingStep(StepKinds.WriteFile, "out", Folder: "nowhere", Columns: [new("id", Sources.ResponseId)])), reach));
        Assert.Contains(new RecipeProblem("response", "step-name-invalid"), RecipePlanner.Check(With(new MappingStep(StepKinds.WriteFile, "response", Folder: "drop", Columns: [new("id", Sources.ResponseId)])), reach));
        Assert.Contains(new RecipeProblem("steps", "write-required"), RecipePlanner.Check(With(new MappingStep(StepKinds.Find, "person", Table: "person", Where: [new("number", Sources.ExternalId)])), reach));
    }

    [Fact]
    public void Files_GetARowPerResponseOrAnswer_UnderANameWithTheDate()
    {
        var settings = new MappingSettings(RecipeKinds.Files, [
            new MappingStep(StepKinds.WriteFile, "csv", Folder: "drop", Format: "csv", Rows: "answer", FileName: "answers-{survey.code}-{date}.csv", Columns: [new("response", Sources.ResponseId), new("question", Sources.Variable), new("value", Sources.Value)]),
        ]);

        Assert.Empty(RecipePlanner.Check(settings, new BridgeReach(null, ["drop"])));
        var rows = RecipePlanner.Plan(settings, Erika, Survey, Codebook, at: new DateTimeOffset(2026, 11, 30, 9, 0, 0, TimeSpan.Zero)).Cast<FileRow>().ToList();

        Assert.Equal(5, rows.Count);
        Assert.Equal("answers-kz26b7mq-2026-11-30.csv", rows[0].FileName);
        Assert.Equal([ResponseId, "SAT", "9"], rows[0].Values.Select(value => value.Value));
    }

    [Fact]
    public void CustomSql_TakesItsPlaceholdersAsParameters()
    {
        var settings = new MappingSettings(RecipeKinds.Own, [
            new MappingStep(StepKinds.Find, "person", Table: "person", Where: [new("number", Sources.ExternalId)], Key: "id"),
            new MappingStep(StepKinds.CustomSql, "raw", Sql: "update person set last_survey = @response.completedAt where id = @step:person.id; select 1"),
        ]);

        Assert.Empty(RecipePlanner.Check(settings, new BridgeReach([Person], CustomSql: true)));
        var sql = Assert.Single(RecipePlanner.Plan(settings, Erika, Survey, Codebook).OfType<RunSql>());

        Assert.Equal(["@response.completedAt", "@step:person.id"], sql.Parameters.Select(parameter => parameter.Key));
        Assert.Equal(new StepValue("person", "id"), sql.Parameters[1].Value);
    }

    [Fact]
    public void Excel_ReadsBackWhatItWrote_SoAFileCanGrow()
    {
        var file = Xlsx.Write([["response", "value"], ["0199", "Sehr gut & mehr"], ["0200", null, "x"]]);
        var rows = Xlsx.Read(file);

        Assert.Equal(3, rows.Count);
        Assert.Equal("Sehr gut & mehr", rows[1][1]);
        Assert.Equal([null, null, "x"], rows[2].Skip(0).Select((value, index) => index == 0 ? null : value));
        Assert.Equal("a;\"b;c\";\"say \"\"hi\"\"\"\r\n", Csv.Line(["a", "b;c", "say \"hi\""]));
    }
}
