// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Pdf;
using Askwerk.Infrastructure.Samples;
using Askwerk.Tests.Integration;
using PdfSharp.Pdf;
using PdfSharp.Pdf.IO;

namespace Askwerk.Tests.Api;

/// <summary>A survey as PDF to print (AWK-17 step 7, W10 E): our own renderer with PDFsharp/MigraDoc 6.2.4, styled from the theme.</summary>
public sealed class SurveyPdfApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    [Fact]
    public void PdfLibrary_IsPinnedToTheLastMitVersion()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);

        while (!File.Exists(Path.Combine(root.FullName, "global.json")))
        {
            root = root.Parent!;
        }

        var packages = File.ReadAllText(Path.Combine(root.FullName, "src", "Directory.Packages.props"));

        Assert.Contains("<PackageVersion Include=\"PDFsharp-MigraDoc\" Version=\"[6.2.4]\" />", packages, StringComparison.Ordinal);
        Assert.Equal(new Version(6, 2, 4), typeof(PdfDocument).Assembly.GetName().Version is { } version ? new Version(version.Major, version.Minor, version.Build) : null);
    }

    [Fact]
    public void Fonts_TheWoffFilesBecomeFontsThePdfCanEmbed()
    {
        var font = PdfFonts.Face("IBM Plex Sans", bold: false);

        Assert.Equal([0x00, 0x01, 0x00, 0x00], font[..4]);
        Assert.True(font.Length > 30_000);
    }

    [Fact]
    public async Task Pdf_OfASurvey_IsPrintable_InTheChosenLanguage()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var definition = RunnerApiTests.Definition();
        definition["pages"]![0]!["questions"]!.AsArray().Add(new JsonObject
        {
            ["id"] = "q9", ["variable"] = "ASPECTS", ["type"] = "matrix", ["text"] = new JsonObject { ["de"] = "Wie bewerten Sie?", ["en"] = "How do you rate?" }, ["required"] = false,
            ["rows"] = new JsonArray(new JsonObject { ["code"] = "a", ["label"] = new JsonObject { ["de"] = "Preis", ["en"] = "Price" } }),
            ["options"] = new JsonArray(new JsonObject { ["code"] = "1", ["label"] = new JsonObject { ["de"] = "Gut", ["en"] = "Good" } }, new JsonObject { ["code"] = "2", ["label"] = new JsonObject { ["de"] = "Schlecht", ["en"] = "Poor" } }),
        });
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition }, Cancel)).EnsureSuccessStatusCode();

        var answer = await owner.GetAsync(Url($"/api/app/surveys/{surveyId}/pdf?language=en"), Cancel);
        var bytes = await answer.Content.ReadAsByteArrayAsync(Cancel);

        Assert.Equal(HttpStatusCode.OK, answer.StatusCode);
        Assert.Equal("application/pdf", answer.Content.Headers.ContentType?.MediaType);
        Assert.Equal("%PDF"u8.ToArray(), bytes[..4]);
        using var pdf = PdfReader.Open(new MemoryStream(bytes), PdfDocumentOpenMode.Import);
        Assert.Equal(("Customer satisfaction", "Acme GmbH"), (pdf.Info.Title, pdf.Info.Author));
        Assert.True(pdf.PageCount >= 1);
        Assert.Equal("Customer satisfaction.pdf", answer.Content.Headers.ContentDisposition?.FileName?.Trim('"'));
    }

    [Fact]
    public async Task Pdf_WithoutAWelcomeTitle_IsNamedAfterTheSurvey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var definition = RunnerApiTests.Definition();
        definition.Remove("welcome");
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner, "Spring donors");
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition }, Cancel)).EnsureSuccessStatusCode();

        var answer = await owner.GetAsync(Url($"/api/app/surveys/{surveyId}/pdf?language=en"), Cancel);
        using var pdf = PdfReader.Open(new MemoryStream(await answer.Content.ReadAsByteArrayAsync(Cancel)), PdfDocumentOpenMode.Import);

        // Without a welcome title the survey's own title is used (AWK-102), not "Welcome".
        Assert.Equal(("Spring donors", "Spring donors.pdf"), (pdf.Info.Title, answer.Content.Headers.ContentDisposition?.FileName?.Trim('"')));
    }

    [Theory]
    [InlineData("Inter Tight")]
    [InlineData("Manrope")]
    [InlineData("Jost")]
    [InlineData("Nunito")]
    [InlineData("Fraunces")]
    [InlineData("Cormorant")]
    [InlineData("Archivo Black")]
    [InlineData("Anton")]
    [InlineData("Shrikhand")]
    [InlineData("Orbitron")]
    [InlineData("Caveat")]
    public void Fonts_TheLookFontsOfTheGallery_AreEmbeddedAsThemselves(string family)
    {
        Assert.Equal(family, PdfFonts.Usable(family));

        foreach (var face in new[] { family, $"{family} Extended" })
        {
            foreach (var bold in new[] { false, true })
            {
                Assert.Equal([0x00, 0x01, 0x00, 0x00], PdfFonts.Face(face, bold)[..4]);
            }
        }
    }

    [Fact]
    public void Fonts_SplitTextIntoLatinAndLatinExtendedRuns()
    {
        Assert.Equal([("Dra", false), ("ž", true), ("an Kosi", false), ("ć", true), (", „Größe“ €", false)], PdfFonts.Runs("Dražan Kosić, „Größe“ €").ToList());
        Assert.Equal([0x00, 0x01, 0x00, 0x00], PdfFonts.Face("IBM Plex Sans Extended", bold: true)[..4]);
    }

    [Fact]
    public void Pdf_EmbedsTheLatinExtendedFace_OnlyWhenTheTextNeedsIt()
    {
        static int Fonts(byte[] bytes)
        {
            using var pdf = PdfReader.Open(new MemoryStream(bytes), PdfDocumentOpenMode.Import);

            return pdf.Pages.Cast<PdfPage>().SelectMany(page => page.Resources.Elements.GetDictionary("/Font")?.Elements.Keys ?? []).Distinct().Count();
        }

        var german = Render(Survey(new Question("q1", "Q1", QuestionType.ShortText, Text("Größe in €?"), Required: false)));
        var polish = Render(Survey(new Question("q1", "Q1", QuestionType.ShortText, Text("Dražan Kosić, Łódź, Čakovec, Győr, Şişli?"), Required: false)));

        Assert.True(Fonts(polish) > Fonts(german), $"{Fonts(polish)} fonts with ł, {Fonts(german)} without");
    }

    [Fact]
    public void Pdf_FitsATallPicture_OnItsPage()
    {
        var tall = AssetImagesApiTests.SolidPng(200, 4000);
        var definition = Survey(new Question("i1", "I1", QuestionType.Image, Text(""), Required: false, Image: new QuestionImage("tall", Size: ImageWidth.Full)));

        var bytes = SurveyPdf.Render(definition, SampleSurveys.Looks["werkstatt"], new SurveyPdfContent("Fit", "Acme GmbH", "https://surveys.acme.at/s/abc", "en", new Dictionary<string, byte[]> { ["tall"] = tall }));
        using var pdf = PdfReader.Open(new MemoryStream(bytes), PdfDocumentOpenMode.Import);

        // Full width (17 cm) would make it 340 cm tall; scaled to fit, it is 20 cm tall and 1 cm wide, on page 1 or 2.
        Assert.True(pdf.PageCount <= 2, $"{pdf.PageCount} pages");
    }

    [Fact]
    public void Pdf_AFileUpload_PrintsAnEmptyBox()
    {
        var printed = Printed(Survey(new Question("q1", "RECEIPT", QuestionType.File, Text("Please attach your donation receipt"), Required: false)));

        Assert.Contains("Please attach your donation receipt", printed, StringComparison.Ordinal);
        Assert.Contains("Height = \"2.5cm\"", printed, StringComparison.Ordinal);
    }

    private static Question Notice(PrivacyMode mode) =>
        new("n", "PRIVACY", QuestionType.Privacy, Text("Information on data protection"), Required: mode == PrivacyMode.Required, Notice: Text("We store your answers.\nWrite to [Organisation]."), Privacy: new PrivacySettings(mode, Text("I agree")));

    /// <summary>The PDF's content as MigraDoc's text form, to read what it prints.</summary>
    private static string Printed(SurveyDefinition definition) =>
        MigraDoc.DocumentObjectModel.IO.DdlWriter.WriteToString(SurveyPdf.Compose(definition, SampleSurveys.Looks["werkstatt"], new SurveyPdfContent("Test", "Acme GmbH", "https://surveys.acme.at/s/abc", "en", new Dictionary<string, byte[]>())));

    [Fact]
    public void Pdf_RequiredNotice_PrintsHeadingNoticeAndATickBox_WithoutANumber()
    {
        var printed = Printed(Survey(Notice(PrivacyMode.Required), new Question("q1", "Q1", QuestionType.ShortText, Text("Your name?"), Required: false)));

        Assert.Contains("Information on data protection", printed, StringComparison.Ordinal);
        Assert.DoesNotContain("Information on data protection *", printed, StringComparison.Ordinal);
        Assert.Contains("We store your answers.", printed, StringComparison.Ordinal);
        Assert.Contains("Write to [Organisation].", printed, StringComparison.Ordinal);
        Assert.Contains("I agree", printed, StringComparison.Ordinal);
        Assert.Contains(@"\textframe", printed, StringComparison.Ordinal);
        Assert.Contains("]{1  }", printed, StringComparison.Ordinal);
        Assert.DoesNotContain("]{2  }", printed, StringComparison.Ordinal);
    }

    [Fact]
    public void Pdf_InformNotice_PrintsNoTickBox()
    {
        var printed = Printed(Survey(Notice(PrivacyMode.Inform)));

        Assert.Contains("We store your answers.", printed, StringComparison.Ordinal);
        Assert.DoesNotContain("I agree", printed, StringComparison.Ordinal);
        Assert.DoesNotContain(@"\textframe", printed, StringComparison.Ordinal);
    }

    private static TranslatedText Text(string en) => new(new Dictionary<string, string> { ["en"] = en, ["de"] = en });

    private static SurveyDefinition Survey(params Question[] questions) => new(1, ["en"], "en", [new Page("p1", questions)]);

    private static byte[] Render(SurveyDefinition definition) =>
        SurveyPdf.Render(definition, SampleSurveys.Looks["werkstatt"], new SurveyPdfContent("Test", "Acme GmbH", "https://surveys.acme.at/s/abc", "en", new Dictionary<string, byte[]>()));

    [Fact]
    public async Task Pdf_IsForTheOrganisationOnly()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        using var stranger = await factory.CreateReadyClientAsync();

        var anonymous = await stranger.GetAsync(Url($"/api/app/surveys/{surveyId}/pdf"), Cancel);
        var unknown = await owner.GetAsync(Url($"/api/app/surveys/{Guid.NewGuid()}/pdf"), Cancel);

        Assert.Equal((HttpStatusCode.Unauthorized, HttpStatusCode.NotFound), (anonymous.StatusCode, unknown.StatusCode));
    }
}
