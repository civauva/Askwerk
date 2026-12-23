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

    [Fact]
    public void StillOf_APhotoLook_IsItsMainPhoto_WhereverTheSurveyShowsIt_AWK143()
    {
        var behind = DefaultTheme.Werkstatt with { Layout = ThemeLayout.Minimal, Background = new ThemeBackground(BackgroundKind.ImageOverlay, new ThemeImage("picture:landscapes-wilderness"), Overlay: "#0a140f"), Photo = new ThemePhoto() };
        var inTitle = DefaultTheme.Werkstatt with { Layout = ThemeLayout.Minimal, HeaderImage = Photo, Photo = new ThemePhoto(Letters: true) };

        Assert.Equal("picture:landscapes-wilderness", ThemeHeader.StillOf(behind));
        Assert.Equal("photo-asset", ThemeHeader.StillOf(inTitle));
        Assert.Null(ThemeHeader.StillOf(DefaultTheme.Werkstatt with { Layout = ThemeLayout.Minimal, HeaderImage = Photo }));
    }

    [Fact]
    public void DuotoneOf_TakesTheOverlayAndTheAccent_OnlyForADuotoneLook_AWK143()
    {
        var duotone = DefaultTheme.Werkstatt with { Background = new ThemeBackground(BackgroundKind.ImageOverlay, Photo, Overlay: "#1b1446"), Photo = new ThemePhoto(Effect: PhotoEffect.Duotone) };

        Assert.Equal(("#1b1446", DefaultTheme.Werkstatt.Colours.Accent!), ThemeHeader.DuotoneOf(duotone));
        Assert.Null(ThemeHeader.DuotoneOf(duotone with { Photo = new ThemePhoto(Effect: PhotoEffect.Darken) }));
    }

    [Fact]
    public void PictureId_IsOnlyForAskwerksOwnPictures_AWK143()
    {
        Assert.Equal("landscapes-aegina", ThemeHeader.PictureId("picture:landscapes-aegina"));
        Assert.Null(ThemeHeader.PictureId("3f2a9c1e-0000-0000-0000-000000000000"));
        Assert.Null(ThemeHeader.PictureId(null));
    }
}
