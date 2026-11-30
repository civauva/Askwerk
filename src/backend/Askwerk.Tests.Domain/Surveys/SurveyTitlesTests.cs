// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Surveys;

namespace Askwerk.Tests.Domain.Surveys;

/// <summary>Respondents see the welcome title (AWK-100), else the survey's title (AWK-102).</summary>
public sealed class SurveyTitlesTests
{
    private static SurveyDefinition Survey(WelcomePage? welcome) => new(1, ["de", "en"], "de", [new Page("p1", [])], Welcome: welcome);

    [Fact]
    public void Shown_TheWelcomeTitle_InTheLanguage_ElseTheDefaultLanguage()
    {
        var survey = Survey(new WelcomePage(Title: new TranslatedText(new Dictionary<string, string> { ["de"] = "Ihre Meinung" })));

        Assert.Equal("Ihre Meinung", SurveyTitles.Shown(survey, "en", "Q4 pulse"));
        Assert.Equal("Ihre Meinung", SurveyTitles.Own(survey, "de"));
    }

    [Fact]
    public void Shown_WithoutAWelcomeTitle_IsTheSurveysTitle()
    {
        Assert.Equal("Q4 pulse", SurveyTitles.Shown(Survey(null), "en", " Q4 pulse "));
        Assert.Equal("Willkommen", SurveyTitles.Shown(Survey(null), "de", " "));
        Assert.Null(SurveyTitles.Own(Survey(null), "de"));
    }
}
