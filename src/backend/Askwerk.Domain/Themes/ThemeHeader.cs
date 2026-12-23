// SPDX-License-Identifier: AGPL-3.0-only
namespace Askwerk.Domain.Themes;

/// <summary>Whether a look shows its header picture in email and PDF (AWK-17, W55).</summary>
public static class ThemeHeader
{
    /// <summary>
    /// The header-image and split-image layouts show the look's header picture, and so do the split and cover welcome
    /// styles (W55), which email and PDF draw as the header picture above title and text.
    /// </summary>
    /// <param name="theme">The look.</param>
    /// <returns>True when the look's header picture belongs above the content.</returns>
    public static bool ShowsImage(ThemeTokens theme)
    {
        ArgumentNullException.ThrowIfNull(theme);

        return theme.Layout is ThemeLayout.HeaderImage or ThemeLayout.SplitImage || theme.Pages?.Welcome?.Style is WelcomeStyle.Split or WelcomeStyle.Cover;
    }

    /// <summary>The asset of the look's header picture when the look shows it.</summary>
    /// <param name="theme">The look.</param>
    /// <returns>The asset, or null.</returns>
    public static string? ImageOf(ThemeTokens theme) => ShowsImage(theme) ? theme.HeaderImage?.Asset : null;

    /// <summary>
    /// The picture email and PDF draw above the content (AWK-143): the header picture as before, and for a photo look its
    /// main photo wherever the survey shows it (behind the page, inside the title), standing still.
    /// </summary>
    /// <param name="theme">The look.</param>
    /// <returns>The asset, or null.</returns>
    public static string? StillOf(ThemeTokens theme)
    {
        ArgumentNullException.ThrowIfNull(theme);

        return ImageOf(theme) ?? (theme.Photo is null ? null : theme.HeaderImage?.Asset ?? theme.Background?.Image?.Asset);
    }

    /// <summary>
    /// A duotone look's two colours for the still picture (AWK-143): its shadows in the overlay (else the background) and
    /// its lights in the accent; null when the look keeps the photo's own colours.
    /// </summary>
    /// <param name="theme">The look.</param>
    /// <returns>Dark and light as #rrggbb, or null.</returns>
    public static (string Dark, string Light)? DuotoneOf(ThemeTokens theme)
    {
        ArgumentNullException.ThrowIfNull(theme);

        return theme.Photo?.Effect == PhotoEffect.Duotone && (theme.Background?.Overlay ?? theme.Colours.Background) is { } dark && theme.Colours.Accent is { } light ? (dark, light) : null;
    }

    /// <summary>The id of one of Askwerk's own pictures (AWK-143), which looks name "picture:&lt;id&gt;"; null for an uploaded file.</summary>
    /// <param name="asset">The asset as the look names it.</param>
    /// <returns>The picture's id, or null.</returns>
    public static string? PictureId(string? asset) => asset is not null && asset.StartsWith("picture:", StringComparison.Ordinal) ? asset["picture:".Length..] : null;
}
