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
}
