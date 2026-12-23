// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Application.Storage;
using SkiaSharp;

namespace Askwerk.Infrastructure.Storage;

/// <summary>Images with SkiaSharp (MIT; decisions.md, AWK-17): decoding checks a file really is an image.</summary>
public sealed class SkiaImageProcessor : IImageProcessor
{
    /// <summary>Largest picture accepted, in pixels (e.g. 8000 × 5000).</summary>
    public const long MaxPixels = 40_000_000;

    /// <inheritdoc />
    public ImageSize? Measure(byte[] image)
    {
        ArgumentNullException.ThrowIfNull(image);
        using var data = SKData.CreateCopy(image);
        using var codec = SKCodec.Create(data);

        // A small file can unpack into a huge picture; above 40 megapixels it is refused before decoding.
        if (codec is null || codec.Info.Width == 0 || codec.Info.Height == 0 || (long)codec.Info.Width * codec.Info.Height > MaxPixels)
        {
            return null;
        }

        // Every pixel must decode; a cut-off or tampered file is not an image.
        using var bitmap = new SKBitmap(codec.Info);

        return codec.GetPixels(bitmap.Info, bitmap.GetPixels()) == SKCodecResult.Success ? new ImageSize(codec.Info.Width, codec.Info.Height) : null;
    }

    /// <inheritdoc />
    public byte[] Resize(byte[] image, int width, string contentType)
    {
        ArgumentNullException.ThrowIfNull(image);
        using var source = SKBitmap.Decode(image) ?? throw new ArgumentException("Not an image.", nameof(image));
        var height = Math.Max(1, (int)Math.Round(source.Height * (double)width / source.Width));
        using var resized = source.Resize(new SKImageInfo(width, height, source.ColorType, source.AlphaType), new SKSamplingOptions(SKCubicResampler.Mitchell))
            ?? throw new InvalidOperationException("The image could not be resized.");
        using var encoded = resized.Encode(contentType switch
        {
            "image/jpeg" => SKEncodedImageFormat.Jpeg,
            "image/webp" => SKEncodedImageFormat.Webp,
            _ => SKEncodedImageFormat.Png,
        }, 85);

        return encoded.ToArray();
    }

    /// <inheritdoc />
    public byte[] Still(byte[] image, int width, (string Dark, string Light)? duotone = null)
    {
        ArgumentNullException.ThrowIfNull(image);
        using var source = SKBitmap.Decode(image) ?? throw new ArgumentException("Not an image.", nameof(image));
        var across = Math.Min(width, source.Width);
        var height = Math.Max(1, (int)Math.Round(source.Height * (double)across / source.Width));
        using var surface = SKSurface.Create(new SKImageInfo(across, height, SKColorType.Rgba8888, SKAlphaType.Premul))
            ?? throw new InvalidOperationException("The image could not be drawn.");
        using var paint = new SKPaint();

        if (duotone is var (dark, light) && SKColor.TryParse(dark, out var shadow) && SKColor.TryParse(light, out var lights))
        {
            // Each pixel's brightness picks its colour between the two: black gives the dark one, white the light one.
            float[] Row(byte from, byte to) => [(to - from) / 255f * 0.2126f, (to - from) / 255f * 0.7152f, (to - from) / 255f * 0.0722f, 0, from / 255f];
            paint.ColorFilter = SKColorFilter.CreateColorMatrix([.. Row(shadow.Red, lights.Red), .. Row(shadow.Green, lights.Green), .. Row(shadow.Blue, lights.Blue), 0, 0, 0, 1, 0]);
        }

        using (var picture = SKImage.FromBitmap(source))
        {
            surface.Canvas.Clear(SKColors.White);
            surface.Canvas.DrawImage(picture, new SKRect(0, 0, across, height), new SKSamplingOptions(SKCubicResampler.Mitchell), paint);
        }

        using var still = surface.Snapshot();
        using var encoded = still.Encode(SKEncodedImageFormat.Jpeg, 85);

        return encoded.ToArray();
    }
}
