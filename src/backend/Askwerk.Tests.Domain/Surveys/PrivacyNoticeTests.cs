// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Domain.Surveys;

namespace Askwerk.Tests.Domain.Surveys;

/// <summary>The privacy notice (AWK-101): its placeholders, whether it was agreed to, and which questions only those who agree see.</summary>
public sealed class PrivacyNoticeTests
{
    private const string Notice = """{"id":"n","variable":"PRIVACY","type":"privacy","text":{"en":"Information on data protection"},"notice":{"en":"We store your answers."},"required":false,"privacy":{"mode":"contact","contact":["q-city","q-gone","n"]}}""";

    private const string LongText = """{"id":"q1","variable":"Q1","type":"long-text","text":{"en":"Why?"},"required":false}""";

    private static Question QuestionOf(string json) =>
        JsonSerializer.Deserialize<Question>(json, SurveyDefinitionJson.Options)!;

    private static SurveyDefinition SurveyOf(params string[] questions) =>
        JsonSerializer.Deserialize<SurveyDefinition>(
            $$"""{"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","pages":[{"id":"p1","questions":[{{string.Join(",", questions)}}]}]}""",
            SurveyDefinitionJson.Options)!;

    [Fact]
    public void Placeholders_AreThoseOfTheSchemaTemplateInEveryLanguage()
    {
        using var template = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "privacy-template.json")));

        var fromTemplate = template.RootElement.EnumerateObject()
            .SelectMany(language => language.Value.GetProperty("placeholders").EnumerateArray().Select(placeholder => placeholder.GetString()!))
            .Distinct();

        Assert.Equal(fromTemplate, PrivacyNotice.Placeholders);
    }

    [Fact]
    public void Question_PrivacyType_ReadsAndWritesAsTheSchemaNamesIt()
    {
        var notice = QuestionOf(Notice);

        var json = JsonSerializer.Serialize(notice, SurveyDefinitionJson.Options);

        Assert.Equal((QuestionType.Privacy, PrivacyMode.Contact, "We store your answers."), (notice.Type, notice.Privacy!.Mode, notice.Notice!["en"]));
        Assert.Contains("\"type\":\"privacy\"", json, StringComparison.Ordinal);
        Assert.Contains("\"privacy\":{\"mode\":\"contact\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void Of_SurveyWithANotice_FindsIt()
    {
        var definition = SurveyOf(Notice, LongText);

        Assert.Equal("n", PrivacyNotice.Of(definition)?.Id);
    }

    [Fact]
    public void Of_SurveyWithoutANotice_IsNull()
    {
        Assert.Null(PrivacyNotice.Of(SurveyOf(LongText)));
    }

    [Fact]
    public void ContactQuestionIds_EmailPhoneAndTickedAfterTheNotice_AreTheContactQuestions()
    {
        var definition = SurveyOf(
            Notice,
            """{"id":"q-mail","variable":"MAIL","type":"short-text","format":"email","text":{"en":"Email"},"required":false}""",
            """{"id":"q-phone","variable":"PHONE","type":"short-text","format":"phone","text":{"en":"Phone"},"required":false}""",
            """{"id":"q-web","variable":"WEB","type":"short-text","format":"url","text":{"en":"Website"},"required":false}""",
            """{"id":"q-city","variable":"CITY","type":"short-text","text":{"en":"City"},"required":false}""");

        var ids = PrivacyNotice.ContactQuestionIds(definition, PrivacyNotice.Of(definition)!);

        Assert.Equal(new HashSet<string> { "q-mail", "q-phone", "q-city" }, ids);
    }

    [Fact]
    public void ContactQuestionIds_NoticeNotInTheSurvey_IsEmpty()
    {
        var definition = SurveyOf("""{"id":"q-mail","variable":"MAIL","type":"short-text","format":"email","text":{"en":"Email"},"required":false}""");

        var ids = PrivacyNotice.ContactQuestionIds(definition, QuestionOf(Notice));

        Assert.Empty(ids);
    }

    [Theory]
    [InlineData("""{"option":"agreed"}""", true)]
    [InlineData("""{"option":"no"}""", false)]
    [InlineData("""{"text":"agreed"}""", false)]
    public void Agreed_AnAnswer_IsTrueOnlyForTheOptionAgreed(string answer, bool expected)
    {
        var answers = new Dictionary<string, AnswerValue> { ["n"] = JsonSerializer.Deserialize<AnswerValue>(answer, SurveyDefinitionJson.Options)! };

        Assert.Equal(expected, PrivacyNotice.Agreed(QuestionOf(Notice), answers));
    }

    [Fact]
    public void Agreed_NoAnswer_IsFalse()
    {
        Assert.False(PrivacyNotice.Agreed(QuestionOf(Notice), new Dictionary<string, AnswerValue>()));
    }

    [Fact]
    public void SurveyQuestionsOf_ASurveyWithANotice_LeavesTheNoticeOut()
    {
        var definition = SurveyOf(
            Notice,
            """{"id":"t","variable":"INTRO","type":"text-block","text":{"en":"Hello"},"required":false}""",
            LongText,
            """{"id":"q2","variable":"Q2","type":"nps","text":{"en":"Recommend?"},"required":false}""");

        Assert.Equal(["q1", "q2"], SurveyQuestions.Of(definition).Select(question => question.Id));
    }

    [Fact]
    public void WithEarlierNotice_LatestWithoutANotice_PutsTheEarlierRecordedOneFirst()
    {
        var kept = PrivacyNotice.WithEarlierNotice(SurveyOf(LongText), [SurveyOf(Notice, LongText)]);

        Assert.Equal(["n", "q1"], kept.Pages[0].Questions.Select(question => question.Id));
    }

    [Fact]
    public void WithEarlierNotice_LatestChangedTheNoticeToInform_KeepsTheRecordedOne()
    {
        var inform = Notice.Replace("\"mode\":\"contact\"", "\"mode\":\"inform\"", StringComparison.Ordinal);

        var kept = PrivacyNotice.WithEarlierNotice(SurveyOf(inform, LongText), [SurveyOf(Notice, LongText)]);

        Assert.Equal(["n", "q1"], kept.Pages[0].Questions.Select(question => question.Id));
        Assert.Equal(PrivacyMode.Contact, PrivacyNotice.Of(kept)!.Privacy!.Mode);
    }

    [Fact]
    public void WithEarlierNotice_LatestHasAnotherInformNotice_AddsTheRecordedOneBeforeIt()
    {
        var other = Notice.Replace("\"id\":\"n\"", "\"id\":\"n2\"", StringComparison.Ordinal).Replace("\"mode\":\"contact\"", "\"mode\":\"inform\"", StringComparison.Ordinal);

        var kept = PrivacyNotice.WithEarlierNotice(SurveyOf(other, LongText), [SurveyOf(Notice, LongText)]);

        Assert.Equal(["n", "n2", "q1"], kept.Pages[0].Questions.Select(question => question.Id));
    }

    [Fact]
    public void WithEarlierNotice_LatestRecordsAgreement_StaysAsItIs()
    {
        var latest = SurveyOf(Notice, LongText);

        Assert.Same(latest, PrivacyNotice.WithEarlierNotice(latest, [SurveyOf(Notice.Replace("\"id\":\"n\"", "\"id\":\"old\"", StringComparison.Ordinal))]));
    }
}
