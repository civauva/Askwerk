// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Tests.Api;

/// <summary>
/// The lead system documentation (W49, AWK-105) shows the example files Askwerk's tests write: every page that quotes
/// one quotes it exactly, so the documentation never drifts from what Askwerk really delivers.
/// </summary>
public sealed class LeadSystemDocsTests
{
    private static string Read(string path) =>
        File.ReadAllText(Path.Combine(Snapshot.FindRepositoryRoot(), path)).ReplaceLineEndings("\n");

    [Theory]
    [InlineData("docs/user/lead-systems/files.md")]
    [InlineData("docs/user/lead-systems/files.de.md")]
    public void ThePagesQuoteTheExampleFilesExactly(string page)
    {
        var text = Read(page);

        Assert.Contains("```csv\n" + Read("docs/user/lead-systems/examples/answers.csv") + "```", text, StringComparison.Ordinal);
        Assert.Contains("```csv\n" + Read("docs/user/lead-systems/examples/links.csv") + "```", text, StringComparison.Ordinal);
    }

    [Fact]
    public void EveryPageHasItsTwinInTheOtherLanguage_AndItsPictures()
    {
        var folder = Path.Combine(Snapshot.FindRepositoryRoot(), "docs", "user", "lead-systems");

        foreach (var english in Directory.GetFiles(folder, "*.md").Where(file => !file.EndsWith(".de.md", StringComparison.Ordinal)))
        {
            Assert.True(File.Exists(english[..^3] + ".de.md"), $"{Path.GetFileName(english)} has no German twin.");
        }

        foreach (var page in Directory.GetFiles(folder, "*.md"))
        {
            foreach (System.Text.RegularExpressions.Match image in System.Text.RegularExpressions.Regex.Matches(File.ReadAllText(page), @"\]\((images/[^)]+)\)"))
            {
                Assert.True(File.Exists(Path.Combine(folder, image.Groups[1].Value)), $"{Path.GetFileName(page)} shows a missing picture: {image.Groups[1].Value}");
            }
        }
    }
}
