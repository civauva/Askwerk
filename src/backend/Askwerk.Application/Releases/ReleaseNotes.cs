// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Application.Releases;

/// <summary>The release notes of one version in one language (W51, AWK-84), as written in releases/&lt;version&gt;/notes.&lt;language&gt;.md.</summary>
/// <param name="Version">The version, e.g. 1.5.0.</param>
/// <param name="Date">The day it was released.</param>
/// <param name="Title">One line that says what the version is about.</param>
/// <param name="Points">What changed, in the order written.</param>
public sealed record ReleaseNotes(string Version, DateOnly Date, string Title, IReadOnlyList<ReleasePoint> Points)
{
    /// <summary>Whether every point is a fix: such a version is only listed in the history, it opens no What's new.</summary>
    public bool FixesOnly => Points.Count > 0 && Points.All(point => point.IsFix);
}
