// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Api.Configuration;
using Askwerk.Api.Identity;
using Askwerk.Application.Releases;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Askwerk.Api.App.Releases;

/// <summary>
/// Versions and release notes (W51, AWK-84): what changed in every version of this Askwerk, newest first, with the
/// screenshots. The notes ship in the image (releases/); the last version each person has seen is on the account.
/// </summary>
[ApiController]
[ApiExplorerSettings(GroupName = "app")]
[Authorize(Policy = Sessions.SignedIn)]
public sealed class ReleasesController(ReleaseLibrary library, AskwerkSettings settings) : ControllerBase
{
    /// <summary>The running version and the notes of every version, newest first.</summary>
    /// <param name="language">de or en; the notes fall back to English where a language is missing.</param>
    /// <returns>The running version and the versions.</returns>
    [HttpGet("api/app/releases")]
    [ProducesResponseType<ReleasesResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public ActionResult<ReleasesResponse> List([FromQuery] string? language)
    {
        var versions = library.Notes(language).Select(notes => new ReleaseResponse(
            notes.Version,
            notes.Date,
            notes.Title,
            notes.FixesOnly,
            [.. notes.Points.Select(point => new ReleasePointResponse(point.Lead, point.Text, [.. point.Images.Select(image => ImageUrl(notes.Version, image))], point.IsFix))]));

        return new ReleasesResponse(new RunningVersion(settings.Version, SemanticVersion.IsDevelopment(settings.Version)), [.. versions]);
    }

    /// <summary>A screenshot of a version's notes; only pictures (png, webp) that are in that version's folder.</summary>
    /// <param name="version">The version, e.g. 1.5.0.</param>
    /// <param name="file">The picture's file name.</param>
    /// <returns>The picture; 404 for anything else.</returns>
    [HttpGet("api/app/releases/{version}/images/{file}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public IActionResult Image(string version, string file)
    {
        var path = library.ImagePath(version, file);

        if (path is null)
        {
            return NotFound();
        }

        // The pictures of a version never change, so the browser may keep them.
        Response.Headers.CacheControl = "private, max-age=86400";

        return PhysicalFile(path, file.EndsWith(".webp", StringComparison.Ordinal) ? "image/webp" : "image/png");
    }

    private static string ImageUrl(string version, string file) => $"/api/app/releases/{Uri.EscapeDataString(version)}/images/{Uri.EscapeDataString(file)}";
}

/// <summary>The running version and the notes of every version.</summary>
/// <param name="Current">The version this Askwerk runs.</param>
/// <param name="Versions">Every version with notes, newest first.</param>
public sealed record ReleasesResponse(RunningVersion Current, IReadOnlyList<ReleaseResponse> Versions);

/// <summary>The version this Askwerk runs.</summary>
/// <param name="Version">ASKWERK_VERSION, e.g. 1.5.0.</param>
/// <param name="Development">Whether it is a development build (0.0.0, -dev): no What's new, no update offer.</param>
public sealed record RunningVersion(string Version, bool Development);

/// <summary>The notes of one version.</summary>
/// <param name="Version">e.g. 1.5.0.</param>
/// <param name="Date">The day it was released.</param>
/// <param name="Title">What the version is about.</param>
/// <param name="FixesOnly">Whether it only fixes things; such a version is listed, it opens no What's new.</param>
/// <param name="Points">What changed.</param>
public sealed record ReleaseResponse(string Version, DateOnly Date, string Title, bool FixesOnly, IReadOnlyList<ReleasePointResponse> Points);

/// <summary>One point of a version's notes.</summary>
/// <param name="Lead">The bold start, or null.</param>
/// <param name="Text">The rest of the point.</param>
/// <param name="Images">Addresses of up to two screenshots.</param>
/// <param name="Fixed">Whether it is a fix.</param>
public sealed record ReleasePointResponse(string? Lead, string Text, IReadOnlyList<string> Images, bool Fixed);
