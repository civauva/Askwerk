// SPDX-License-Identifier: AGPL-3.0-only
using System.Globalization;
using System.Text.RegularExpressions;

namespace Askwerk.Application.Releases;

/// <summary>A version as major.minor.patch with an optional pre-release part (1.5.0, 1.5.0-rc.1), ordered by its numbers.</summary>
/// <param name="Major">Major number.</param>
/// <param name="Minor">Minor number.</param>
/// <param name="Patch">Patch number.</param>
/// <param name="PreRelease">The part after "-", or empty for a release.</param>
public sealed partial record SemanticVersion(int Major, int Minor, int Patch, string PreRelease) : IComparable<SemanticVersion>
{
    /// <summary>Reads a version; null when the text is not one.</summary>
    /// <param name="text">e.g. 1.5.0 or 1.5.0-rc.1.</param>
    /// <returns>The version, or null.</returns>
    public static SemanticVersion? TryParse(string? text)
    {
        var match = Pattern().Match(text ?? "");

        if (!match.Success)
        {
            return null;
        }

        int Number(int group) => int.Parse(match.Groups[group].Value, CultureInfo.InvariantCulture);

        return new SemanticVersion(Number(1), Number(2), Number(3), match.Groups[4].Value);
    }

    /// <summary>Reads a version that must be one.</summary>
    /// <param name="text">e.g. 1.5.0.</param>
    /// <returns>The version.</returns>
    public static SemanticVersion Parse(string text) => TryParse(text) ?? throw new FormatException($"'{text}' is not a version.");

    /// <summary>
    /// Whether a running version is a development build: 0.0.0 (no version given), a version ending in -dev, or no version
    /// at all. A development build shows no What's new and offers no update.
    /// </summary>
    /// <param name="version">The running version (ASKWERK_VERSION).</param>
    /// <returns>True for a development build.</returns>
    public static bool IsDevelopment(string? version)
    {
        var parsed = TryParse(version);

        return parsed is null || parsed is { Major: 0, Minor: 0, Patch: 0 } || parsed.PreRelease.EndsWith("dev", StringComparison.Ordinal);
    }

    /// <inheritdoc />
    public int CompareTo(SemanticVersion? other)
    {
        if (other is null)
        {
            return 1;
        }

        var numbers = (Major, Minor, Patch).CompareTo((other.Major, other.Minor, other.Patch));

        if (numbers != 0)
        {
            return numbers;
        }

        // A release comes after its pre-releases (1.5.0-rc.1 < 1.5.0).
        if (PreRelease.Length == 0 || other.PreRelease.Length == 0)
        {
            return other.PreRelease.Length.CompareTo(PreRelease.Length);
        }

        return string.CompareOrdinal(PreRelease, other.PreRelease);
    }

    /// <summary>Whether the left version is older.</summary>
    /// <param name="left">A version.</param>
    /// <param name="right">Another version.</param>
    /// <returns>True when left comes before right.</returns>
    public static bool operator <(SemanticVersion left, SemanticVersion right) => Compare(left, right) < 0;

    /// <summary>Whether the left version is newer.</summary>
    /// <param name="left">A version.</param>
    /// <param name="right">Another version.</param>
    /// <returns>True when left comes after right.</returns>
    public static bool operator >(SemanticVersion left, SemanticVersion right) => Compare(left, right) > 0;

    /// <summary>Whether the left version is older or the same.</summary>
    /// <param name="left">A version.</param>
    /// <param name="right">Another version.</param>
    /// <returns>True when left does not come after right.</returns>
    public static bool operator <=(SemanticVersion left, SemanticVersion right) => Compare(left, right) <= 0;

    /// <summary>Whether the left version is newer or the same.</summary>
    /// <param name="left">A version.</param>
    /// <param name="right">Another version.</param>
    /// <returns>True when left does not come before right.</returns>
    public static bool operator >=(SemanticVersion left, SemanticVersion right) => Compare(left, right) >= 0;

    /// <inheritdoc />
    public override string ToString() => PreRelease.Length == 0 ? $"{Major}.{Minor}.{Patch}" : $"{Major}.{Minor}.{Patch}-{PreRelease}";

    private static int Compare(SemanticVersion left, SemanticVersion right)
    {
        ArgumentNullException.ThrowIfNull(left);

        return left.CompareTo(right);
    }

    [GeneratedRegex(@"^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-([0-9A-Za-z.-]{1,40}))?$")]
    private static partial Regex Pattern();
}
