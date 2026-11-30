// SPDX-License-Identifier: AGPL-3.0-only
using System.Text.Json;
using Askwerk.Domain.Surveys;

namespace Askwerk.Tests.Domain.Surveys;

/// <summary>Who sees the contact questions (AWK-101): in "May agree to contact" only those who agreed.</summary>
public sealed class SurveyLogicTests
{
    private static readonly Dictionary<string, AnswerValue> Agreed = new() { ["n"] = new AnswerValue(Option: "agreed") };

    private static SurveyDefinition SurveyWithNotice(string mode) =>
        JsonSerializer.Deserialize<SurveyDefinition>(
            $$$"""
            {"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","pages":[
              {"id":"p1","questions":[
                {"id":"n","variable":"PRIVACY","type":"privacy","text":{"en":"Information on data protection"},"notice":{"en":"We store your answers."},"required":false,"privacy":{"mode":"{{{mode}}}","contact":["q-city"]}},
                {"id":"q1","variable":"Q1","type":"nps","text":{"en":"Recommend?"},"required":false}]},
              {"id":"p2","questions":[
                {"id":"q-mail","variable":"MAIL","type":"short-text","format":"email","text":{"en":"Email"},"required":false},
                {"id":"q-city","variable":"CITY","type":"short-text","text":{"en":"City"},"required":false},
                {"id":"q2","variable":"Q2","type":"long-text","text":{"en":"Anything else?"},"required":false}]}]}
            """,
            SurveyDefinitionJson.Options)!;

    private static IEnumerable<string> Way(SurveyDefinition definition, IReadOnlyDictionary<string, AnswerValue> answers) =>
        SurveyLogic.Route(definition, answers).Select(page => $"{page.Page.Id}: {string.Join(",", page.Questions.Select(question => question.Id))}");

    [Fact]
    public void Route_ContactModeNotAgreed_LeavesOutTheContactQuestions()
    {
        Assert.Equal(["p1: n,q1", "p2: q2"], Way(SurveyWithNotice("contact"), new Dictionary<string, AnswerValue>()));
    }

    [Fact]
    public void Route_ContactModeAgreed_ShowsTheContactQuestions()
    {
        Assert.Equal(["p1: n,q1", "p2: q-mail,q-city,q2"], Way(SurveyWithNotice("contact"), Agreed));
    }

    [Theory]
    [InlineData("required")]
    [InlineData("inform")]
    public void Route_OtherModesNotAgreed_ShowEveryQuestion(string mode)
    {
        Assert.Equal(["p1: n,q1", "p2: q-mail,q-city,q2"], Way(SurveyWithNotice(mode), new Dictionary<string, AnswerValue>()));
    }
}
