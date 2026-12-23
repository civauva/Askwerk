// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Text.RegularExpressions;
using Askwerk.Api.App.Messages;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Samples;

namespace Askwerk.Tests.Api;

/// <summary>
/// The invitation email in Outlook (AWK-92): Outlook for Windows draws with Word and ignores padding and borders on
/// links, so answers and the start button get their boxes from table cells, and the links inside them carry none.
/// </summary>
public sealed partial class EmailRendererTests
{
    private static EmailContent Content(params string[] answers) => new(
        "Your opinion counts",
        "Hello,\n\nwe would like to know.\n\nhttps://example.org/s/abc\n\nThank you.",
        "https://example.org/s/abc",
        "Start the survey",
        "Five Paws",
        null,
        null,
        "",
        answers.Length == 0 ? null : new EmailQuestion("How did you start helping?", answers.Select((label, index) => (label, $"https://example.org/s/abc?a={index}")).ToList()));

    [GeneratedRegex("<a [^>]*style=\"[^\"]*(padding|border)[^\"]*\"", RegexOptions.IgnoreCase)]
    private static partial Regex LinkWithBox();

    /// <summary>The most answer links any one table row holds.</summary>
    private static int MostAnswersInOneRow(string html) =>
        html.Split("<tr", StringSplitOptions.None).Max(row => row.Split("?a=", StringSplitOptions.None).Length - 1);

    [Fact]
    public void NoLink_CarriesPaddingOrABorder()
    {
        foreach (var look in new[] { "spende", "werkstatt", "konfetti", "kerzenlicht" })
        {
            var (html, _) = EmailRenderer.Render(SampleSurveys.Looks[look], Content("Through friends or neighbours", "From a notice"), "en");

            Assert.DoesNotMatch(LinkWithBox(), html);
        }
    }

    [Fact]
    public void TheStartButton_IsATableCellWithItsColour()
    {
        var look = SampleSurveys.Looks["spende"];
        var (html, _) = EmailRenderer.Render(look, Content(), "en");

        Assert.Matches(new Regex($"<td [^>]*bgcolor=\"{Regex.Escape(look.Colours.Accent!)}\"[^>]*>\\s*<a [^>]*>Start the survey</a>", RegexOptions.IgnoreCase), html);
    }

    [Fact]
    public void ALookFont_FallsBackToAFontOfItsKind_ThatMailProgramsHave()
    {
        static string Email(string family) => WebUtility.HtmlDecode(EmailRenderer.Render(SampleSurveys.Looks["werkstatt"] with { Fonts = new ThemeFonts(new ThemeFont("Anton"), new ThemeFont(family)) }, Content(), "en").Html);

        Assert.Contains("font-family:'Anton', Impact, 'Arial Black', Arial, sans-serif", Email("Anton"));
        Assert.Contains("font-family:'Fraunces', Georgia, 'Times New Roman', serif", Email("Fraunces"));
        Assert.Contains("font-family:'Caveat', 'Comic Sans MS', 'Segoe Print', cursive", Email("Caveat"));
        Assert.Contains("font-family:'Manrope', Arial, Helvetica, sans-serif", Email("Manrope"));
    }

    [Fact]
    public void LongAnswers_StandOnePerRow_ShortOnesShareARow()
    {
        var look = SampleSurveys.Looks["spende"];
        var (long_, _) = EmailRenderer.Render(look, Content("Through friends or neighbours", "From a notice", "Through our website", "I live right next door", "I just wanted to help"), "en");
        var (short_, _) = EmailRenderer.Render(look, Content("1", "2", "3", "4", "5"), "en");
        var (none, _) = EmailRenderer.Render(look, Content(), "en");

        Assert.Equal(1, MostAnswersInOneRow(long_));
        Assert.Equal(5, MostAnswersInOneRow(short_));
        Assert.Equal(0, MostAnswersInOneRow(none));
    }
}
