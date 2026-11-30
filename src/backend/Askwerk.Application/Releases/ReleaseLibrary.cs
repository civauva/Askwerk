// SPDX-License-Identifier: AGPL-3.0-only
using System.Collections.Concurrent;
using System.Text.RegularExpressions;

namespace Askwerk.Application.Releases;

/// <summary>
/// The release notes shipped with Askwerk (W51, AWK-84): releases/ holds one folder per version, named after it, with
/// notes.en.md, notes.de.md and the screenshots. The folder is part of the image and does not change while Askwerk
/// runs, so each language is read once.
/// </summary>
/// <param name="directory">The releases folder; a missing folder means no notes.</param>
public sealed partial class ReleaseLibrary(string directory)
{
    private const string FallbackLanguage = "en";
    private readonly ConcurrentDictionary<string, IReadOnlyList<ReleaseNotes>> byLanguage = new();

    /// <summary>Every version's notes in a language (English where that language is missing), newest first.</summary>
    /// <param name="language">de or en; anything else reads English.</param>
    /// <returns>The notes; versions without readable notes are left out.</returns>
    public IReadOnlyList<ReleaseNotes> Notes(string? language)
    {
        var chosen = language is "de" or "en" ? language : FallbackLanguage;

        return byLanguage.GetOrAdd(chosen, Read);
    }

    /// <summary>The full path of a screenshot, or null unless it is a picture (png, webp) in a version's folder.</summary>
    /// <param name="version">The version, the folder's name.</param>
    /// <param name="file">The picture's file name, without any folder.</param>
    /// <returns>The path, or null.</returns>
    public string? ImagePath(string version, string file)
    {
        if (SemanticVersion.TryParse(version) is null || !ImageName().IsMatch(file))
        {
            return null;
        }

        var folder = Path.Combine(directory, version);

        if (!Directory.Exists(folder))
        {
            return null;
        }

        // Only a name listed in the version's own folder, compared as text: nothing from the request becomes a path.
        return Directory.EnumerateFiles(folder).FirstOrDefault(path => string.Equals(Path.GetFileName(path), file, StringComparison.Ordinal));
    }

    private List<ReleaseNotes> Read(string language)
    {
        if (!Directory.Exists(directory))
        {
            return [];
        }

        var notes = new List<(SemanticVersion Order, ReleaseNotes Notes)>();

        foreach (var folder in Directory.EnumerateDirectories(directory))
        {
            var name = Path.GetFileName(folder);
            var version = SemanticVersion.TryParse(name);
            var file = new[] { language, FallbackLanguage }.Select(each => Path.Combine(folder, $"notes.{each}.md")).FirstOrDefault(File.Exists);

            if (version is null || file is null || ReleaseNotesParser.Parse(File.ReadAllText(file)) is not { } parsed)
            {
                continue;
            }

            // The folder names the version; pictures that are not in it are left out.
            var points = parsed.Points.Select(point => point with { Images = [.. point.Images.Where(image => ImagePath(name, image) is not null)] }).ToList();
            notes.Add((version, parsed with { Version = name, Points = points }));
        }

        return [.. notes.OrderByDescending(each => each.Order).Select(each => each.Notes)];
    }

    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(png|webp)$")]
    private static partial Regex ImageName();
}
