// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Themes;

namespace Askwerk.Tests.Domain.Themes;

/// <summary>Which looks put their header picture above email and PDF (AWK-17, W55).</summary>
public sealed class ThemeHeaderTests
{
    private static readonly ThemeImage Photo = new("photo-asset");

    [Fact]
    public void ImageOf_CardLayoutWithoutWelcomeStyle_IsNull()
    {
        var theme = DefaultTheme.Werkstatt with { HeaderImage = Photo };

        Assert.Null(ThemeHeader.ImageOf(theme));
    }

    [Fact]
    public void ImageOf_HeaderImageLayout_IsThePhoto()
    {
        var theme = DefaultTheme.Werkstatt with { Layout = ThemeLayout.HeaderImage, HeaderImage = Photo };

        Assert.Equal("photo-asset", ThemeHeader.ImageOf(theme));
    }

    [Theory]
    [InlineData(WelcomeStyle.Split)]
    [InlineData(WelcomeStyle.Cover)]
    public void ImageOf_SplitOrCoverWelcome_IsThePhoto(WelcomeStyle style)
    {
        var theme = DefaultTheme.Werkstatt with { Layout = ThemeLayout.Minimal, HeaderImage = Photo, Pages = new ThemePages(Welcome: new WelcomeLook(Style: style)) };

        Assert.Equal("photo-asset", ThemeHeader.ImageOf(theme));
    }

    [Theory]
    [InlineData(WelcomeStyle.Card)]
    [InlineData(WelcomeStyle.Ticket)]
    [InlineData(WelcomeStyle.Letter)]
    public void ImageOf_OtherWelcomeStyles_IsNull(WelcomeStyle style)
    {
        var theme = DefaultTheme.Werkstatt with { Layout = ThemeLayout.Minimal, HeaderImage = Photo, Pages = new ThemePages(Welcome: new WelcomeLook(Style: style)) };

        Assert.Null(ThemeHeader.ImageOf(theme));
    }
}
