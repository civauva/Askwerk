// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.RegularExpressions;

namespace Askwerk.Application.Releases;

/// <summary>
/// Reads a release notes file (releases/README.md): a front matter between two "---" lines with version, date
/// (YYYY-MM-DD) and title, then one point per line starting with "- ": an optional **bold** lead, the text, up to two
/// pictures as ![](file.png), and "Fixed:" (or "Behoben:") in front of a fix. Nothing else of Markdown is read.
/// </summary>
public static partial class ReleaseNotesParser
{
    private const int MaxImages = 2;
    private static readonly string[] FixPrefixes = ["Fixed:", "Behoben:"];

    /// <summary>Reads the notes; null when the front matter is missing or incomplete.</summary>
    /// <param name="text">The file's content.</param>
    /// <returns>The notes, or null.</returns>
    public static ReleaseNotes? Parse(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var lines = text.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n');

        if (lines[0].Trim() != "---")
        {
            return null;
        }

        var end = Array.FindIndex(lines, 1, line => line.Trim() == "---");

        if (end < 0)
        {
            return null;
        }

        var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var pair in lines[1..end].Select(line => line.Split(':', 2)).Where(pair => pair.Length == 2))
        {
            fields[pair[0].Trim()] = pair[1].Trim();
        }

        if (!fields.TryGetValue("version", out var version)
            || !fields.TryGetValue("title", out var title)
            || title.Length == 0
            || !fields.TryGetValue("date", out var dateText)
            || !DateOnly.TryParseExact(dateText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
        {
            return null;
        }

        var points = lines[(end + 1)..]
            .Where(line => line.StartsWith("- ", StringComparison.Ordinal))
            .Select(line => Point(line[2..]))
            .ToList();

        return new ReleaseNotes(version, date, title, points);
    }

    private static ReleasePoint Point(string line)
    {
        var images = Image().Matches(line).Select(match => match.Groups[1].Value).Take(MaxImages).ToList();
        var text = Image().Replace(line, "").Trim();
        var prefix = FixPrefixes.FirstOrDefault(each => text.StartsWith(each, StringComparison.Ordinal));
        string? lead = null;

        if (prefix is not null)
        {
            text = text[prefix.Length..].Trim();
        }

        var bold = Bold().Match(text);

        if (bold.Success)
        {
            lead = bold.Groups[1].Value.Trim();
            text = text[bold.Length..].Trim();
        }

        return new ReleasePoint(lead, Spaces().Replace(text, " "), images, prefix is not null);
    }

    [GeneratedRegex(@"!\[[^\]]*\]\(([^)\s]*)\)")]
    private static partial Regex Image();

    [GeneratedRegex(@"^\*\*(.+?)\*\*")]
    private static partial Regex Bold();

    [GeneratedRegex(@"\s{2,}")]
    private static partial Regex Spaces();
}
