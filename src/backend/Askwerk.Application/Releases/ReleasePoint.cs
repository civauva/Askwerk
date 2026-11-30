// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Application.Releases;

/// <summary>One point of the release notes: a line that starts with "- ".</summary>
/// <param name="Lead">The bold start (**…**), or null.</param>
/// <param name="Text">The rest of the line, without the pictures and without "Fixed:".</param>
/// <param name="Images">File names of up to two screenshots in the version's folder.</param>
/// <param name="IsFix">Whether the line started with "Fixed:" (or "Behoben:").</param>
public sealed record ReleasePoint(string? Lead, string Text, IReadOnlyList<string> Images, bool IsFix);
