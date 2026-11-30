// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Application.Releases;

namespace Askwerk.Tests.Application.Releases;

/// <summary>
/// The release notes (W51, AWK-84): one folder per version in releases/, a notes file per language with a front matter
/// and one point per line. The fixture folder beside this file plays releases/.
/// </summary>
public sealed class ReleaseNotesTests
{
    private static ReleaseLibrary Library() => new(Fixture.Directory);

    [Fact]
    public void Parse_FrontMatterAndPoints_ReadsLeadTextImagesAndFixes()
    {
        var text = "---\nversion: 1.5.0\ndate: 2026-11-14\ntitle: Survey kits and Themes\n---\n- **Kits.** A kit picks a theme. ![](kits.png)\n\n- Fixed: rows keep their space.\n";

        var notes = ReleaseNotesParser.Parse(text);

        Assert.NotNull(notes);
        Assert.Equal(("1.5.0", new DateOnly(2026, 11, 14), "Survey kits and Themes"), (notes.Version, notes.Date, notes.Title));
        Assert.Equal(
            [new ReleasePoint("Kits.", "A kit picks a theme.", ["kits.png"], false), new ReleasePoint(null, "rows keep their space.", [], true)],
            notes.Points,
            new PointComparer());
    }

    [Fact]
    public void Parse_WindowsLineEndings_ReadsTheSame()
    {
        var text = "---\r\nversion: 1.0.0\r\ndate: 2026-01-02\r\ntitle: First\r\n---\r\n- One point\r\n";

        var notes = ReleaseNotesParser.Parse(text);

        Assert.Equal(("1.0.0", "One point"), (notes?.Version, notes?.Points.Single().Text));
    }

    [Theory]
    [InlineData("- **No front matter** at all.")]
    [InlineData("---\nversion: 1.0.0\ntitle: No date\n---\n- A point")]
    [InlineData("---\nversion: 1.0.0\ndate: 14.11.2026\ntitle: A date in another format\n---\n- A point")]
    [InlineData("---\nversion: 1.0.0\ndate: 2026-11-14\n---\n- No title")]
    [InlineData("---\nversion: 1.0.0\ndate: 2026-11-14\ntitle: The front matter never ends\n- A point")]
    public void Parse_IncompleteFrontMatter_IsNull(string text)
    {
        var notes = ReleaseNotesParser.Parse(text);

        Assert.Null(notes);
    }

    [Fact]
    public void Parse_MoreThanTwoImagesOnAPoint_KeepsTheFirstTwo()
    {
        var text = "---\nversion: 1.0.0\ndate: 2026-11-14\ntitle: Pictures\n---\n- Three pictures ![](a.png) ![](b.webp) ![](c.png)\n";

        var notes = ReleaseNotesParser.Parse(text);

        Assert.Equal(["a.png", "b.webp"], notes!.Points.Single().Images);
        Assert.Equal("Three pictures", notes.Points.Single().Text);
    }

    [Theory]
    [InlineData("1.10.0", "1.9.0", 1)]
    [InlineData("1.4.0", "1.4.0", 0)]
    [InlineData("1.4.0", "1.4.1", -1)]
    [InlineData("2.0.0", "1.99.99", 1)]
    [InlineData("1.5.0-rc.1", "1.5.0", -1)]
    public void SemanticVersion_Compare_OrdersByNumbersNotByText(string left, string right, int expected)
    {
        var order = Math.Sign(SemanticVersion.Parse(left).CompareTo(SemanticVersion.Parse(right)));

        Assert.Equal(expected, order);
    }

    [Theory]
    [InlineData("0.0.0-dev", true)]
    [InlineData("0.0.0-test", true)]
    [InlineData("1.6.0-dev", true)]
    [InlineData("not a version", true)]
    [InlineData("1.5.0", false)]
    [InlineData("1.5.0-rc.1", false)]
    public void SemanticVersion_IsDevelopment_ForDevBuildsAndUnknownVersions(string version, bool expected)
    {
        var development = SemanticVersion.IsDevelopment(version);

        Assert.Equal(expected, development);
    }

    [Fact]
    public void Notes_Folder_ListsTheVersionsNewestFirstAndLeavesOutFoldersThatAreNoVersion()
    {
        var notes = Library().Notes("en");

        Assert.Equal(["1.5.0", "1.4.0", "1.3.2"], notes.Select(release => release.Version));
    }

    [Fact]
    public void Notes_InGerman_UsesTheGermanFileAndFallsBackToEnglish()
    {
        var notes = Library().Notes("de");

        Assert.Equal(["Umfrage-Kits und Themes", "Demo surveys", "Fixes"], notes.Select(release => release.Title));
    }

    [Fact]
    public void Notes_GermanFix_IsAFix()
    {
        var notes = Library().Notes("de");

        Assert.True(notes[0].Points[2].IsFix);
        Assert.Equal("Bedienelemente in Tabellenzeilen haben oben und unten Abstand.", notes[0].Points[2].Text);
    }

    [Fact]
    public void Notes_Images_KeepOnlyPicturesThatAreInTheVersionsFolder()
    {
        var notes = Library().Notes("en");

        Assert.Equal(["kits.png", "themes.png"], notes[0].Points[0].Images);
        Assert.Empty(notes[1].Points[1].Images);
    }

    [Fact]
    public void Notes_OnlyFixes_AreAFixVersion()
    {
        var notes = Library().Notes("en");

        Assert.Equal([false, false, true], notes.Select(release => release.FixesOnly));
    }

    [Fact]
    public void Notes_NoFolder_IsEmpty()
    {
        var library = new ReleaseLibrary(Path.Combine(Fixture.Directory, "does-not-exist"));

        var notes = library.Notes("en");

        Assert.Empty(notes);
    }

    [Theory]
    [InlineData("1.5.0", "kits.png", true)]
    [InlineData("1.5.0", "secret.txt", false)]
    [InlineData("1.5.0", "missing.png", false)]
    [InlineData("1.5.0", "../1.4.0/demo.png", false)]
    [InlineData("1.5.0", "..\\1.4.0\\demo.png", false)]
    [InlineData("..", "1.5.0/kits.png", false)]
    [InlineData("drafts", "notes.en.md", false)]
    [InlineData("1.4.0", "demo.png", true)]
    public void ImagePath_OnlyForPicturesInAVersionsFolder(string version, string file, bool found)
    {
        var path = Library().ImagePath(version, file);

        Assert.Equal(found, path is not null);
    }

    /// <summary>Points hold lists, which records compare by reference.</summary>
    private sealed class PointComparer : IEqualityComparer<ReleasePoint>
    {
        public bool Equals(ReleasePoint? x, ReleasePoint? y) =>
            x is not null && y is not null && x.Lead == y.Lead && x.Text == y.Text && x.IsFix == y.IsFix && x.Images.SequenceEqual(y.Images);

        public int GetHashCode(ReleasePoint obj) => obj.Text.GetHashCode(StringComparison.Ordinal);
    }
}

/// <summary>The fixture folder in the source tree, so the API tests can use it too.</summary>
internal static class Fixture
{
    public static string Directory { get; } = Path.Combine(ProjectDirectory(), "Releases", "fixture");

    private static string ProjectDirectory()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);

        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "Askwerk.Tests.Application.csproj")))
        {
            directory = directory.Parent;
        }

        return directory?.FullName ?? throw new InvalidOperationException("Askwerk.Tests.Application.csproj not found above the test binaries.");
    }
}
