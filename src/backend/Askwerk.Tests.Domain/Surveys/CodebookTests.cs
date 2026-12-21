// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Domain.Surveys;

namespace Askwerk.Tests.Domain.Surveys;

/// <summary>The codebook every export follows (AWK-24, data-model.md rule 3): variables, types and value labels of a version.</summary>
public sealed class CodebookTests
{
    private const string Questions = """
        [
          {"id":"q1","variable":"SOURCE","type":"single","text":{"en":"Where from?"},"required":false,
           "options":[{"code":"1","label":{"en":"Search"}},{"code":"2","label":{"en":"Ads"}}],"other":{"code":"OTHER","label":{"en":"Other:"},"variable":"SOURCE_OTHER"}},
          {"id":"q2","variable":"CH","type":"multiple","text":{"en":"Choose?"},"required":false,"options":[{"code":"a","label":{"en":"A"}},{"code":"b","label":{"en":"B"}}]},
          {"id":"q3","variable":"SAT","type":"rating","text":{"en":"Satisfied?"},"required":false,"scale":{"min":1,"max":5},"dontKnow":true},
          {"id":"q4","variable":"ASP","type":"matrix","text":{"en":"Rate?"},"required":false,
           "rows":[{"code":"x","label":{"en":"X"}},{"code":"y","label":{"en":"Y"}}],"options":[{"code":"1","label":{"en":"Good"}},{"code":"2","label":{"en":"Poor"}}]},
          {"id":"q5","variable":"RK","type":"ranking","text":{"en":"Order?"},"required":false,"options":[{"code":"a","label":{"en":"A"}},{"code":"b","label":{"en":"B"}}]},
          {"id":"q6","variable":"INTRO","type":"text-block","text":{"en":"Hello"},"required":false},
          {"id":"q7","variable":"TXT","type":"long-text","text":{"en":"Anything else?"},"required":false}
        ]
        """;

    private static readonly Codebook Book = Codebook.Of(
        JsonSerializer.Deserialize<SurveyDefinition>($$"""{"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","pages":[{"id":"p1","questions":{{Questions}}}]}""", SurveyDefinitionJson.Options)!,
        "en");

    private static CodebookVariable Variable(string name) => Book.Variables.Single(variable => variable.Name == name);

    private static string?[] Cells(string question, AnswerValue? value, bool labels) =>
        [.. Book.Variables.Where(variable => variable.QuestionKey == question).Select(variable => Book.Cell(variable, value, labels))];

    [Fact]
    public void Variables_OnePerAnswer_InTheSurveysOrder_WithoutTextBlocks()
    {
        Assert.Equal(["SOURCE", "SOURCE_OTHER", "CH_a", "CH_b", "SAT", "ASP_x", "ASP_y", "RK_a", "RK_b", "TXT"], Book.Variables.Select(variable => variable.Name));
        Assert.Equal(
            ["Where from?", "Where from? – Other:", "Choose? – A", "Choose? – B", "Satisfied?", "Rate? – X", "Rate? – Y", "Order? – A", "Order? – B", "Anything else?"],
            Book.Variables.Select(variable => variable.Label));
        Assert.Equal([false, false, true, true, true, true, true, true, true, false], Book.Variables.Select(variable => variable.Numeric));
    }

    [Fact]
    public void ValueLabels_ForChoices_DichotomiesAndDontKnow()
    {
        Assert.Equal([new ValueLabel("1", "Search"), new ValueLabel("2", "Ads"), new ValueLabel("OTHER", "Other:")], Variable("SOURCE").Values);
        Assert.Equal([new ValueLabel("1", "A"), new ValueLabel("0", "Not chosen")], Variable("CH_a").Values);
        Assert.Equal([new ValueLabel("-99", "Don't know")], Variable("SAT").Values);
        Assert.Equal([new ValueLabel("1", "Good"), new ValueLabel("2", "Poor")], Variable("ASP_x").Values);
        Assert.Empty(Variable("TXT").Values);
    }

    [Fact]
    public void Cells_AsCodes_OrAsLabels()
    {
        Assert.Equal(["OTHER", "trade fair"], Cells("q1", new AnswerValue(Option: "OTHER", Other: "trade fair"), labels: false));
        Assert.Equal(["Other:", "trade fair"], Cells("q1", new AnswerValue(Option: "OTHER", Other: "trade fair"), labels: true));
        Assert.Equal(["1", "0"], Cells("q2", new AnswerValue(Options: ["a"]), labels: false));
        Assert.Equal(["A", null], Cells("q2", new AnswerValue(Options: ["a"]), labels: true));
        Assert.Equal(["4"], Cells("q3", new AnswerValue(Number: 4m), labels: false));
        Assert.Equal(["-99"], Cells("q3", new AnswerValue(DontKnow: true), labels: false));
        Assert.Equal(["Don't know"], Cells("q3", new AnswerValue(DontKnow: true), labels: true));
        Assert.Equal(["2", null], Cells("q4", new AnswerValue(Rows: new Dictionary<string, string> { ["x"] = "2" }), labels: false));
        Assert.Equal(["Poor", null], Cells("q4", new AnswerValue(Rows: new Dictionary<string, string> { ["x"] = "2" }), labels: true));
        Assert.Equal(["2", "1"], Cells("q5", new AnswerValue(Order: ["b", "a"]), labels: false));
        Assert.Equal(["Shorter queues"], Cells("q7", new AnswerValue(Text: "Shorter queues"), labels: true));
    }

    [Fact]
    public void Cells_OfAnUnansweredQuestion_AreEmpty()
    {
        Assert.Equal([null, null], Cells("q2", null, labels: false));
        Assert.Equal([null], Cells("q3", null, labels: true));
    }

    [Fact]
    public void FileUpload_HoldsTheNames_AndASecondVariableWithTheLinks()
    {
        var definition = JsonSerializer.Deserialize<SurveyDefinition>(
            """{"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","pages":[{"id":"p1","questions":[{"id":"q1","variable":"RECEIPT","type":"file","text":{"en":"Your receipt"},"required":false}]}]}""",
            SurveyDefinitionJson.Options)!;
        var book = Codebook.Of(definition, "en", id => $"https://surveys.example.org/files/{id:N}");
        var value = new AnswerValue(Files: [new AnswerFile(Guid.Parse("0199a0b0-0000-7000-8000-000000000001"), "Spende-Maerz.pdf", 240), new AnswerFile(Guid.Parse("0199a0b0-0000-7000-8000-000000000002"), "IMG_2041.jpg", 3100)]);

        var cells = book.Variables.Select(variable => book.Cell(variable, value, labels: true)).ToList();

        Assert.Equal(["RECEIPT", "RECEIPT_links"], book.Variables.Select(variable => variable.Name));
        Assert.Equal(["Your receipt", "Your receipt – Links"], book.Variables.Select(variable => variable.Label));
        Assert.Equal([VariablePart.Answer, VariablePart.Links], book.Variables.Select(variable => variable.Part));
        Assert.Equal(
            ["Spende-Maerz.pdf; IMG_2041.jpg", "https://surveys.example.org/files/0199a0b0000070008000000000000001; https://surveys.example.org/files/0199a0b0000070008000000000000002"],
            cells);
    }

    [Fact]
    public void WithPerson_AddsAFieldColumnEach_AndWhetherAChangeableStartWasChanged()
    {
        var definition = JsonSerializer.Deserialize<SurveyDefinition>(
            """
            {"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","pages":[{"id":"p1","questions":[
              {"id":"q1","variable":"PHONE","type":"short-text","text":{"en":"Phone?"},"required":false,"startsWith":{"field":"Telefonnummer"}},
              {"id":"q2","variable":"REGION","type":"short-text","text":{"en":"Region?"},"required":false,"startsWith":{"field":"Region","hidden":true}}
            ]}]}
            """,
            SurveyDefinitionJson.Options)!;
        var book = Codebook.Of(definition, "en").WithPerson([("Mannr", "Mannr", true), ("first_name", "first_name", false), ("Mann-r", "Mann-r", false)]);

        Assert.Equal(["PHONE", "REGION", "PHONE_changed", "p_Mannr", "p_first_name", "p_Mann_r"], book.Variables.Select(variable => variable.Name));
        var changed = book.Variables.Single(variable => variable.Name == "PHONE_changed");
        Assert.Equal("Phone? – starting answer changed", changed.Label);
        Assert.Equal("Changed", book.Cell(changed, new AnswerValue(Option: "1"), labels: true));
        Assert.Equal("0", book.Cell(changed, new AnswerValue(Option: "0"), labels: false));
        var mannr = book.Variables.Single(variable => variable.Name == "p_Mannr");
        Assert.True(mannr.Numeric);
        Assert.Equal("611", book.Cell(mannr, new AnswerValue(Text: "611"), labels: true));
        Assert.Null(book.Cell(mannr, null, labels: true));
    }

    [Fact]
    public void Changed_ComparesTheAnswerWithItsStart()
    {
        Assert.False(PersonFields.Changed(new AnswerValue(Text: "0664/1"), new AnswerValue(Text: " 0664/1 ")));
        Assert.True(PersonFields.Changed(new AnswerValue(Text: "0664/1"), new AnswerValue(Text: "0650/2")));
        Assert.True(PersonFields.Changed(new AnswerValue(Option: "s"), null));
        Assert.False(PersonFields.Changed(new AnswerValue(Number: 3), new AnswerValue(Number: 3)));
    }

    [Fact]
    public void Used_ReadsStartsAndRulesFromJson()
    {
        var definition = JsonSerializer.Deserialize<SurveyDefinition>(
            """
            {"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","pages":[{"id":"p1","title":{"en":"Your year with us"},"questions":[{"id":"q1","text":{"en":"How was your year with us? {person:first_name}"},"type":"rating","scale":{"max":5,"min":1},"required":false,"variable":"Q1"},{"id":"q2","text":{"en":"Your phone number"},"type":"short-text","required":false,"variable":"Q2","startsWith":{"field":"Telefonnummer"}}]},{"id":"p2","showWhen":{"match":"all","conditions":[{"op":"is","value":"611","question":"person:Mannr"}]},"questions":[{"id":"q3","text":{"en":"What should your branch do next?"},"type":"long-text","required":false,"variable":"Q3"}]}]}
            """,
            SurveyDefinitionJson.Options)!;

        Assert.Equal(["Mannr", "Telefonnummer", "first_name"], PersonFields.Used(definition));
    }
}

/// <summary>Answers sent to the Public API in the long format it returns (AWK-138).</summary>
public sealed class CodebookReadTests
{
    private const string Questions = """
        [
          {"id":"q1","variable":"SOURCE","type":"single","text":{"en":"Where from?"},"required":false,
           "options":[{"code":"1","label":{"en":"Search"}},{"code":"2","label":{"en":"Ads"}}],"other":{"code":"OTHER","label":{"en":"Other:"},"variable":"SOURCE_OTHER"}},
          {"id":"q2","variable":"CH","type":"multiple","text":{"en":"Choose?"},"required":false,"options":[{"code":"a","label":{"en":"A"}},{"code":"b","label":{"en":"B"}}]},
          {"id":"q3","variable":"SAT","type":"rating","text":{"en":"Satisfied?"},"required":false,"scale":{"min":1,"max":5},"dontKnow":true},
          {"id":"q4","variable":"ASP","type":"matrix","text":{"en":"Rate?"},"required":false,
           "rows":[{"code":"x","label":{"en":"X"}},{"code":"y","label":{"en":"Y"}}],"options":[{"code":"1","label":{"en":"Good"}},{"code":"2","label":{"en":"Poor"}}]},
          {"id":"q5","variable":"RK","type":"ranking","text":{"en":"Order?"},"required":false,"options":[{"code":"a","label":{"en":"A"}},{"code":"b","label":{"en":"B"}}]},
          {"id":"q7","variable":"TXT","type":"long-text","text":{"en":"Anything else?"},"required":false},
          {"id":"q8","variable":"VISIT","type":"date","text":{"en":"When?"},"required":false},
          {"id":"q9","variable":"DOC","type":"file","text":{"en":"Your file"},"required":false}
        ]
        """;

    private static readonly SurveyDefinition Definition = JsonSerializer.Deserialize<SurveyDefinition>($$"""{"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","pages":[{"id":"p1","questions":{{Questions}}}]}""", SurveyDefinitionJson.Options)!;

    private static readonly Codebook Book = Codebook.Of(Definition, "en");

    private static CodebookReading Read(params (string Variable, string? Value)[] cells) =>
        Book.Read(cells.Select(cell => new KeyValuePair<string, string?>(cell.Variable, cell.Value)));

    [Fact]
    public void Read_EveryKindOfAnswer_ComesBackAsTheSurveyStoresIt()
    {
        var read = Read(("SOURCE", "OTHER"), ("SOURCE_OTHER", "trade fair"), ("CH_a", "1"), ("CH_b", "0"), ("SAT", "4"), ("ASP_x", "1"), ("ASP_y", "2"), ("RK_a", "2"), ("RK_b", "1"), ("TXT", "More evenings"), ("VISIT", "2026-12-02"));

        Assert.Empty(read.Problems);
        Assert.Equal("OTHER", read.Answers["q1"].Option);
        Assert.Equal("trade fair", read.Answers["q1"].Other);
        Assert.Equal(["a"], read.Answers["q2"].Options!);
        Assert.Equal(4m, read.Answers["q3"].Number);
        Assert.Equal("1", read.Answers["q4"].Rows!["x"]);
        Assert.Equal("2", read.Answers["q4"].Rows!["y"]);
        Assert.Equal(["b", "a"], read.Answers["q5"].Order!);
        Assert.Equal("More evenings", read.Answers["q7"].Text);
        Assert.Equal("2026-12-02", read.Answers["q8"].Date);
    }

    [Fact]
    public void Read_WhatTheApiReturns_ReadsBackTheSameAnswers()
    {
        var given = new AnswerValue(Option: "2");
        var cells = Book.Variables.Where(variable => variable.QuestionKey == "q1").Select(variable => new KeyValuePair<string, string?>(variable.Name, Book.Cell(variable, given, labels: false)));

        Assert.Equal("2", Book.Read(cells).Answers["q1"].Option);
    }

    [Fact]
    public void Read_DontKnow_WhenTheQuestionOffersIt()
    {
        var read = Read(("SAT", "-99"));

        Assert.True(read.Answers["q3"].DontKnow);
    }

    [Fact]
    public void Read_Problems_AreNamedAtTheVariable()
    {
        var read = Read(("NOPE", "1"), ("SAT", "four"), ("CH_a", "yes"), ("RK_a", "0"), ("DOC", "cv.pdf"), ("DOC_links", "x"), ("TXT", "a"), ("TXT", "b"));

        Assert.Equal("variable-unknown", read.Problems["NOPE"]);
        Assert.Equal("value-invalid", read.Problems["SAT"]);
        Assert.Equal("value-invalid", read.Problems["CH_a"]);
        Assert.Equal("value-invalid", read.Problems["RK_a"]);
        Assert.Equal("variable-read-only", read.Problems["DOC"]);
        Assert.Equal("variable-read-only", read.Problems["DOC_links"]);
        Assert.Equal("variable-twice", read.Problems["TXT"]);
    }

    [Fact]
    public void Read_EmptyValues_AreLeftOut()
    {
        var read = Read(("TXT", ""), ("SAT", null));

        Assert.Empty(read.Problems);
        Assert.Empty(read.Answers);
    }
}
