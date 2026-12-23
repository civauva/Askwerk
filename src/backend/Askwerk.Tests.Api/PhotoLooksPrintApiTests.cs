// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Infrastructure.Storage;
using Askwerk.Tests.Integration;
using PdfSharp.Pdf;
using PdfSharp.Pdf.IO;
using SkiaSharp;

namespace Askwerk.Tests.Api;

/// <summary>
/// The photo looks in email and PDF (AWK-143): their main photo stands still above the content, as JPEG, and a duotone
/// look's photo is in its two colours. Motion, frames and the chat stay on the web; the rest falls back to the column.
/// </summary>
public sealed class PhotoLooksPrintApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static JsonObject Preset(string id)
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);

        while (!File.Exists(Path.Combine(root.FullName, "global.json")))
        {
            root = root.Parent!;
        }

        var preset = JsonNode.Parse(File.ReadAllText(Path.Combine(root.FullName, "src", "frontend", "packages", "schema", "presets", $"{id}.json")))!;

        return preset["tokens"]!.AsObject();
    }

    private static async Task UseLookAsync(HttpClient owner, string preset)
    {
        var theme = await (await owner.PostAsJsonAsync(Url("/api/app/themes"), new { name = preset, tokens = Preset(preset) }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        (await owner.PostAsync(Url($"/api/app/themes/{theme.GetProperty("id").GetString()}/default"), null, Cancel)).EnsureSuccessStatusCode();
    }

    [Theory]
    [InlineData(800, 960)]
    [InlineData(1600, 1600)]
    [InlineData(2400, 2400)]
    public async Task Picture_ComesAtTheWidthThePageNeeds_NotAlwaysWhole(int asked, int width)
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var anyone = factory.CreateClient();

        var picture = await anyone.GetAsync(Url($"/api/app/pictures/landscapes-forest-road?w={asked}"), Cancel);

        Assert.Equal(HttpStatusCode.OK, picture.StatusCode);
        Assert.Equal("image/webp", picture.Content.Headers.ContentType?.MediaType);
        using var image = SKBitmap.Decode(await picture.Content.ReadAsByteArrayAsync(Cancel));
        Assert.Equal(width, image.Width);
    }

    [Fact]
    public async Task Email_OfADuotoneLook_ShowsItsPhotoStill_AsJpegInItsColours()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await UseLookAsync(owner, "duoton");
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);

        var preview = await (await owner.PostAsJsonAsync(Url("/api/app/messages/invitation/preview"), new { surveyId, language = "en" }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var html = preview.GetProperty("html").GetString()!;
        var start = html.IndexOf("/api/app/pictures/landscapes-forest-road?", StringComparison.Ordinal);

        Assert.True(start >= 0, html);
        var address = html[start..html.IndexOf('"', start)].Replace("&amp;", "&", StringComparison.Ordinal);
        Assert.Equal("/api/app/pictures/landscapes-forest-road?w=1600&format=jpeg&dark=1b1446&light=ff5f6d", address);

        // Anyone may fetch it, as a mail client does.
        using var anyone = factory.CreateClient();
        var still = await anyone.GetAsync(Url(address), Cancel);
        Assert.Equal(HttpStatusCode.OK, still.StatusCode);
        Assert.Equal("image/jpeg", still.Content.Headers.ContentType?.MediaType);
        Assert.Equal(new byte[] { 0xFF, 0xD8 }, (await still.Content.ReadAsByteArrayAsync(Cancel))[..2]);
    }

    [Fact]
    public async Task Pdf_OfAPhotoLook_PrintsItsPhoto_AndTheChatPrintsAsTheColumn()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        async Task<int> PicturesAsync(string preset)
        {
            await UseLookAsync(owner, preset);
            var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
            (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
            var answer = await owner.GetAsync(Url($"/api/app/surveys/{surveyId}/pdf?language=en"), Cancel);
            Assert.Equal(HttpStatusCode.OK, answer.StatusCode);
            using var pdf = PdfReader.Open(new MemoryStream(await answer.Content.ReadAsByteArrayAsync(Cancel)), PdfDocumentOpenMode.Import);

            return pdf.Pages.Cast<PdfPage>().Sum(page => page.Resources.Elements.GetDictionary("/XObject")?.Elements.Count ?? 0);
        }

        // The chat has no photo: only the QR code of the link is a picture.
        var chat = await PicturesAsync("gespraech");

        Assert.Equal(chat + 1, await PicturesAsync("landschaft"));
        Assert.Equal(chat + 1, await PicturesAsync("ausschnitt"));
        Assert.Equal(chat + 1, await PicturesAsync("duoton"));
    }

    [Fact]
    public void Still_InDuotone_PutsShadowsInTheDarkColour_AndLightsInTheLightOne()
    {
        static byte[] Solid(SKColor colour)
        {
            using var bitmap = new SKBitmap(40, 20);
            bitmap.Erase(colour);
            using var encoded = bitmap.Encode(SKEncodedImageFormat.Png, 100);

            return encoded.ToArray();
        }

        static SKColor Middle(byte[] jpeg)
        {
            using var bitmap = SKBitmap.Decode(jpeg);

            return bitmap.GetPixel(bitmap.Width / 2, bitmap.Height / 2);
        }

        var images = new SkiaImageProcessor();
        var black = Middle(images.Still(Solid(SKColors.Black), 40, ("#1b1446", "#ff5f6d")));
        var white = Middle(images.Still(Solid(SKColors.White), 40, ("#1b1446", "#ff5f6d")));
        static bool Near(SKColor colour, byte red, byte green, byte blue) => Math.Abs(colour.Red - red) <= 6 && Math.Abs(colour.Green - green) <= 6 && Math.Abs(colour.Blue - blue) <= 6;

        Assert.True(Near(black, 0x1b, 0x14, 0x46), black.ToString());
        Assert.True(Near(white, 0xff, 0x5f, 0x6d), white.ToString());
        Assert.Equal(new byte[] { 0xFF, 0xD8 }, images.Still(Solid(SKColors.Gray), 20)[..2]);
    }
}
