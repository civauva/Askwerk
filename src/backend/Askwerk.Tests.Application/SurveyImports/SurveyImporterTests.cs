// SPDX-License-Identifier: AGPL-3.0-only
using System.Runtime.CompilerServices;
using System.Text;
using Askwerk.Application.SurveyImports;
using Askwerk.Domain.Surveys;

namespace Askwerk.Tests.Application.SurveyImports;

/// <summary>
/// Importing surveys from LimeSurvey (.lss) and Qualtrics (.qsf) (AWK-123, W67): what is taken over as it was, what is
/// simplified and what is left out, each with a line for the import report. The sample files are in Files/.
/// </summary>
public sealed class SurveyImporterTests
{
    [Fact]
    public void LimeSurvey6_TakesOverPagesQuestionsLanguagesAndTexts()
    {
        var import = Read("limesurvey6.lss");

        Assert.Equal(ImportSource.LimeSurvey, import.Source);
        Assert.Equal("6", import.SourceVersion);
        Assert.Equal("Kundenzufriedenheit 2025", import.Title);
        Assert.Equal(["de", "en"], import.Definition.Languages);
        Assert.Equal("de", import.Definition.DefaultLanguage);
        Assert.Equal(["Über Sie", "Ihr letzter Besuch"], import.Definition.Pages.Select(page => page.Title!["de"]));
        Assert.Equal("Your last visit", import.Definition.Pages[1].Title!["en"]);
        Assert.Equal("Willkommen!", import.Definition.Welcome!.Text!["de"]);
        Assert.Equal("Thank you.", import.Definition.EndPage!.Text["en"]);

        var q1 = Question(import, "Q1");
        Assert.Equal(QuestionType.SingleChoice, q1.Type);
        Assert.True(q1.Required);
        Assert.Equal("Wie zufrieden sind Sie?", q1.Text["de"]);
        Assert.Equal("One answer, please.", q1.Help!["en"]);
        Assert.Equal(["A1", "A2", "A3"], q1.Options!.Select(option => option.Code));
        Assert.Equal("Very good", q1.Options![0].Label["en"]);
        Assert.Equal("Q1_OTHER", q1.Other!.Variable);
        Assert.Equal("Sonstiges", q1.Other.Label["de"]);

        var q2 = Question(import, "Q2");
        Assert.Equal(QuestionType.MultipleChoice, q2.Type);
        Assert.True(q2.Randomize);
        Assert.Equal(["SQ001", "SQ002"], q2.Options!.Select(option => option.Code));
        Assert.Equal("Website", q2.Options![1].Label["en"]);

        var q3 = Question(import, "Q3");
        Assert.Equal(QuestionType.YesNo, q3.Type);
        Assert.Equal("Y", q3.Yes!.Code);
        Assert.Equal("N", q3.No!.Code);

        var q5 = Question(import, "Q5");
        Assert.Equal(QuestionType.Matrix, q5.Type);
        Assert.Equal(["SQ001", "SQ002"], q5.Rows!.Select(row => row.Code));
        Assert.Equal(["A1", "A2"], q5.Options!.Select(option => option.Code));

        Assert.Equal(QuestionType.Number, Question(import, "Q11").Type);
        Assert.Equal(["R1", "R2"], Question(import, "Q12").Options!.Select(option => option.Code));
        Assert.Equal(QuestionType.Ranking, Question(import, "Q12").Type);
        Assert.DoesNotContain(DefinitionChecks.Check(import.Definition), issue => issue.Severity == IssueSeverity.Error);
    }

    [Fact]
    public void LimeSurvey6_TurnsSimpleRelevanceIntoShowWhen()
    {
        var import = Read("limesurvey6.lss");
        var q3 = Question(import, "Q3");
        var q1 = Question(import, "Q1");

        var email = Question(import, "EMAIL_ADDRESS");
        Assert.Equal(LogicMatch.All, email.ShowWhen!.Match);
        Assert.Equal(new LogicCondition(q3.Id, LogicOperator.Is, "Y"), Assert.Single(email.ShowWhen.Conditions));

        var q11 = Question(import, "Q11");
        Assert.Equal(LogicMatch.Any, q11.ShowWhen!.Match);
        Assert.Equal([new LogicCondition(q1.Id, LogicOperator.Is, "A2"), new LogicCondition(q1.Id, LogicOperator.Is, "A3")], q11.ShowWhen.Conditions);

        Assert.Null(Question(import, "Q9").ShowWhen);
    }

    [Fact]
    public void LimeSurvey6_SaysWhatWasSimplifiedAndLeftOut()
    {
        var import = Read("limesurvey6.lss");

        Assert.Equal(
            [
                ("EMAIL_ADDRESS", ImportLineKind.Simplified, "variable-renamed"),
                ("Q6", ImportLineKind.Simplified, "dual-scale-first-scale"),
                ("Q7", ImportLineKind.Simplified, "comments-left-out"),
                ("Q8", ImportLineKind.LeftOut, "equation"),
                ("Q9", ImportLineKind.Simplified, "condition-not-taken"),
                ("Q10", ImportLineKind.Simplified, "piping-kept-as-text"),
                ("Q10", ImportLineKind.Simplified, "picture-left-out"),
                ("Q13", ImportLineKind.Simplified, "split-into-questions"),
            ],
            import.Lines.Select(line => (line.Question, line.Kind, line.Code)));

        Assert.Equal(13, import.Questions);
        Assert.Equal(6, import.Taken);
        Assert.Equal(6, import.Simplified);
        Assert.Equal(1, import.LeftOut);
        Assert.Equal("email-address", import.Lines[0].Detail);

        Assert.DoesNotContain(import.Definition.Pages.SelectMany(page => page.Questions), question => question.Variable == "Q8");
        Assert.Equal(["Q13_ADULTS", "Q13_KIDS"], import.Definition.Pages.SelectMany(page => page.Questions).Where(question => question.Variable.StartsWith("Q13", StringComparison.Ordinal)).Select(question => question.Variable));
        Assert.Equal("Wie viele Personen? – Kinder", Question(import, "Q13_KIDS").Text["de"]);
        Assert.Equal(["1", "2"], Question(import, "Q6").Options!.Select(option => option.Code));
        Assert.Equal(QuestionType.TextBlock, Question(import, "Q10").Type);
        Assert.Equal("Danke, {TOKEN:FIRSTNAME}!\nFast geschafft & gleich fertig.", Question(import, "Q10").Text["de"]);
    }

    [Fact]
    public void LimeSurvey3_ReadsTheOlderFormat()
    {
        var import = Read("limesurvey3.lss");

        Assert.Equal("3", import.SourceVersion);
        Assert.Equal("Anreise", import.Title);
        Assert.Equal(["de"], import.Definition.Languages);

        var q1 = Question(import, "Q1");
        Assert.Equal(QuestionType.SingleChoice, q1.Type);
        Assert.Equal(["1", "2", "3", "4", "5"], q1.Options!.Select(option => option.Code));
        Assert.True(q1.Required);

        var dropdown = Question(import, "Q2ND");
        Assert.Equal(QuestionType.Dropdown, dropdown.Type);
        Assert.Equal(["A", "B"], dropdown.Options!.Select(option => option.Code));
        Assert.Equal("Auto", dropdown.Options![0].Label["de"]);
        Assert.Equal(("Q2ND", "variable-renamed"), (import.Lines.Single().Question, import.Lines.Single().Code));
    }

    [Fact]
    public void Qualtrics_TakesOverBlocksPageBreaksQuestionsAndTranslations()
    {
        var import = Read("qualtrics.qsf");

        Assert.Equal(ImportSource.Qualtrics, import.Source);
        Assert.Equal("Event feedback", import.Title);
        Assert.Equal(["en", "de"], import.Definition.Languages);
        Assert.Equal("en", import.Definition.DefaultLanguage);
        Assert.Equal(3, import.Definition.Pages.Count);
        Assert.Equal(["Q1", "Q2"], import.Definition.Pages[0].Questions.Select(question => question.Variable));
        Assert.Equal("About the event", import.Definition.Pages[0].Title!["en"]);
        Assert.Equal(["EMAIL", "Q4"], import.Definition.Pages[1].Questions.Select(question => question.Variable));
        Assert.Equal("More", import.Definition.Pages[2].Title!["en"]);
        Assert.DoesNotContain(import.Definition.Pages.SelectMany(page => page.Questions), question => question.Variable == "Q99");

        var q1 = Question(import, "Q1");
        Assert.Equal(QuestionType.SingleChoice, q1.Type);
        Assert.True(q1.Required);
        Assert.Equal("How did you hear about the event?", q1.Text["en"]);
        Assert.Equal("Wie haben Sie vom Event erfahren?", q1.Text["de"]);
        Assert.Equal(["1", "2"], q1.Options!.Select(option => option.Code));
        Assert.Equal("Freunde", q1.Options![0].Label["de"]);
        Assert.Equal(("3", "Q1_OTHER"), (q1.Other!.Code, q1.Other.Variable));

        var q2 = Question(import, "Q2");
        Assert.Equal(QuestionType.MultipleChoice, q2.Type);
        Assert.True(q2.Randomize);
        Assert.Equal(["20", "10"], q2.Options!.Select(option => option.Code));

        Assert.Equal(TextFormat.Email, Question(import, "EMAIL").Format);

        var q4 = Question(import, "Q4");
        Assert.Equal(QuestionType.Matrix, q4.Type);
        Assert.Equal(["1", "2"], q4.Rows!.Select(row => row.Code));
        Assert.Equal(["1", "2", "3"], q4.Options!.Select(option => option.Code));

        Assert.Equal(QuestionType.Nps, Question(import, "Q5").Type);
        var slider = Question(import, "Q6");
        Assert.Equal(QuestionType.Slider, slider.Type);
        Assert.Equal((0, 100, 10), (slider.Scale!.Min, slider.Scale.Max, slider.Scale.Step));
        Assert.Equal(QuestionType.Ranking, Question(import, "Q7").Type);
        Assert.Equal("Thanks so far & a few more.", Question(import, "Q8").Text["en"]);
        Assert.Equal(new LogicCondition(q1.Id, LogicOperator.Is, "2"), Assert.Single(Question(import, "Q9").ShowWhen!.Conditions));
        Assert.DoesNotContain(DefinitionChecks.Check(import.Definition), issue => issue.Severity == IssueSeverity.Error);
    }

    [Fact]
    public void Qualtrics_SaysWhatWasSimplifiedAndLeftOut()
    {
        var import = Read("qualtrics.qsf");

        Assert.Equal(
            [
                ((string?)null, ImportLineKind.LeftOut, "embedded-data"),
                ("Q10", ImportLineKind.LeftOut, "type-not-supported"),
                ("Q11", ImportLineKind.Simplified, "split-into-questions"),
                (null, ImportLineKind.LeftOut, "quotas"),
            ],
            import.Lines.Select(line => (line.Question, line.Kind, line.Code)));
        Assert.Equal("HeatMap", import.Lines[1].Detail);
        Assert.Equal((11, 9, 1, 1), (import.Questions, import.Taken, import.Simplified, import.LeftOut));
        Assert.Equal(["Q11_1", "Q11_2"], import.Definition.Pages[2].Questions.TakeLast(2).Select(question => question.Variable));
    }

    [Theory]
    [InlineData("<html><body>Not a survey</body></html>", "not-a-survey-export")]
    [InlineData("""{"answers":[]}""", "not-a-survey-export")]
    [InlineData("hello", "not-a-survey-export")]
    [InlineData("<?xml version=\"1.0\"?><document><LimeSurveyDocType>Survey</LimeSurveyDocType><DBVersion>616</DBVersion><groups><rows><row>", "file-damaged")]
    [InlineData("""{"SurveyEntry":{"SurveyName":"x"},"SurveyElements":[""", "file-damaged")]
    [InlineData("<?xml version=\"1.0\"?><document><LimeSurveyDocType>Survey</LimeSurveyDocType><DBVersion>178</DBVersion></document>", "too-old")]
    [InlineData("<?xml version=\"1.0\"?><document><LimeSurveyDocType>Survey</LimeSurveyDocType><DBVersion>616</DBVersion><languages><language>en</language></languages></document>", "no-questions")]
    [InlineData("""{"SurveyEntry":{"SurveyName":"x","SurveyLanguage":"EN"},"SurveyElements":[]}""", "no-questions")]
    public void Files_ThatCannotBeRead_GiveAnErrorAndNoSurvey(string content, string error)
    {
        var result = SurveyImporter.Read(new MemoryStream(Encoding.UTF8.GetBytes(content)), Ids());

        Assert.Null(result.Import);
        Assert.Equal(error, result.Error);
    }

    [Fact]
    public void LimeSurvey_RefusesDtdsAndExternalEntities()
    {
        const string content = """
            <?xml version="1.0"?>
            <!DOCTYPE document [<!ENTITY secret SYSTEM "file:///etc/passwd">]>
            <document><LimeSurveyDocType>Survey</LimeSurveyDocType><DBVersion>616</DBVersion><x>&secret;</x></document>
            """;

        var result = SurveyImporter.Read(new MemoryStream(Encoding.UTF8.GetBytes(content)), Ids());

        Assert.Equal("not-a-survey-export", result.Error);
    }

    private static SurveyImport Read(string file)
    {
        using var stream = File.OpenRead(Path.Combine(FilesDirectory(), file));
        var result = SurveyImporter.Read(stream, Ids());

        Assert.Null(result.Error);
        return result.Import!;
    }

    private static Question Question(SurveyImport import, string variable) =>
        import.Definition.Pages.SelectMany(page => page.Questions).Single(question => question.Variable == variable);

    private static Func<string> Ids()
    {
        var next = 0;
        return () => $"id-{++next}";
    }

    private static string FilesDirectory([CallerFilePath] string path = "") => Path.Combine(Path.GetDirectoryName(path)!, "Files");
}
