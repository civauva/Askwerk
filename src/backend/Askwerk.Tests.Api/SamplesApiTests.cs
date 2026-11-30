// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Api.App.Messages;
using Askwerk.Domain.Surveys;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Pdf;
using Askwerk.Infrastructure.Pictures;
using Askwerk.Infrastructure.Samples;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>Sample surveys (W26): each with its own look, its pictures and sample answers, closed until reopened.</summary>
public sealed class SamplesApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    [Fact]
    public void Samples_PassThePublishChecks_AndTheirLooksPassTheThemeChecks()
    {
        Assert.Equal(["cafe", "pulse", "festival", "board", "inspection", "kiosk", "employees", "night", "lodge", "donors", "benefit-run", "volunteers", "appeal"], SampleSurveys.All.Select(sample => sample.Id));
        Assert.Equal(21, SampleSurveys.Looks.Count);

        foreach (var sample in SampleSurveys.All)
        {
            var assets = SampleSurveys.PictureNames(sample).ToDictionary(name => name, _ => Guid.NewGuid());
            var photos = SampleSurveys.PhotoIds(sample).ToDictionary(id => id, _ => Guid.NewGuid());
            var definition = SampleSurveys.DefinitionWith(sample, assets, photos);

            Assert.DoesNotContain(DefinitionChecks.Check(definition), issue => issue.Severity == IssueSeverity.Error);
            Assert.DoesNotContain("{photo:", JsonSerializer.Serialize(definition, SurveyDefinitionJson.Options), StringComparison.Ordinal);
            Assert.All(SampleSurveys.PhotoIds(sample), id => Assert.NotNull(AskwerkPictures.Find(id)));
            Assert.Empty(ThemeChecks.Check(SampleSurveys.LookWith(sample, photos)));
        }
    }

    [Fact]
    public void FundraisingSamples_AreFour_EachWithItsOwnLook()
    {
        var fundraising = SampleSurveys.All.Where(sample => sample.Kind["en"] == "Fundraising").ToList();
        var donors = SampleSurveys.Find("donors")!.LookPicture!;
        var appeal = SampleSurveys.Find("appeal")!.LookPicture!;

        Assert.Equal(["donors", "benefit-run", "volunteers", "appeal"], fundraising.Select(sample => sample.Id));
        Assert.Equal(["hoffnung", "ziellinie", "spende", "kerzenlicht"], fundraising.Select(sample => sample.Look));
        Assert.Equal(("charity-61705068", SampleLookPlace.Header), (donors.Photo, donors.Place));
        Assert.Equal(("charity-62156601", SampleLookPlace.Header), (appeal.Photo, appeal.Place));
        Assert.Equal((null, null), (SampleSurveys.Find("benefit-run")!.LookPicture, SampleSurveys.Find("volunteers")!.LookPicture));
    }

    [Fact]
    public void PhotoIds_AreTheAskwerkPhotosOfTheDefinitionAndTheLook_EachOnce()
    {
        var sample = WithPhotos(new SampleLookPicture("charity-62156465"));

        var photos = SampleSurveys.PhotoIds(sample);
        var pictures = SampleSurveys.PictureNames(sample);

        Assert.Equal(["charity-61803961", "charity-62156465"], photos);
        Assert.Equal(["team"], pictures);
    }

    [Fact]
    public void DefinitionWith_FillsInThePhotosAndThePictures()
    {
        var sample = WithPhotos(null);
        var hands = Guid.NewGuid();
        var team = Guid.NewGuid();

        var definition = SampleSurveys.DefinitionWith(sample, new Dictionary<string, Guid> { ["team"] = team }, new Dictionary<string, Guid> { ["charity-61803961"] = hands });

        Assert.Equal(
            (hands.ToString(), hands.ToString(), team.ToString()),
            (definition.HeaderImage!.Asset, definition.Pages[0].Questions[0].Image!.Asset, definition.Pages[0].Questions[1].Image!.Asset));
    }

    [Fact]
    public void LookWith_PutsThePhotoBehindThePage_UnderTheLooksBackgroundColour()
    {
        var sample = WithPhotos(new SampleLookPicture("charity-62156465", OverlayOpacity: 0.7, FocalY: 0.4));
        var asset = Guid.NewGuid();
        var preset = SampleSurveys.Looks["hoffnung"];

        var look = SampleSurveys.LookWith(sample, new Dictionary<string, Guid> { ["charity-62156465"] = asset });

        Assert.Equal(new ThemeBackground(BackgroundKind.ImageOverlay, new ThemeImage(asset.ToString(), null, 0.4), BackgroundFit.Cover, preset.Colours.Background, 0.7), look.Background);
        Assert.Equal(preset with { Background = look.Background, Decoration = null }, look);
    }

    [Fact]
    public void LookWith_ShowsAHeaderPhotoAboveThePage()
    {
        var sample = WithPhotos(new SampleLookPicture("charity-62156465", SampleLookPlace.Header, FocalY: 0.6)) with { Look = "werkstatt" };
        var asset = Guid.NewGuid();
        var preset = SampleSurveys.Looks["werkstatt"];

        var look = SampleSurveys.LookWith(sample, new Dictionary<string, Guid> { ["charity-62156465"] = asset });

        Assert.Equal(preset with { Layout = ThemeLayout.HeaderImage, HeaderImage = new ThemeImage(asset.ToString(), null, 0.6) }, look);
    }

    [Fact]
    public void LookWith_SplitOrCoverWelcome_TakesTheHeaderPhoto_AndKeepsItsLayout()
    {
        var sample = WithPhotos(new SampleLookPicture("charity-62156465", SampleLookPlace.Header));
        var asset = Guid.NewGuid();
        var preset = SampleSurveys.Looks["hoffnung"];

        var look = SampleSurveys.LookWith(sample, new Dictionary<string, Guid> { ["charity-62156465"] = asset });

        Assert.Equal(preset with { HeaderImage = new ThemeImage(asset.ToString()) }, look);
        Assert.Equal(WelcomeStyle.Split, look.Pages?.Welcome?.Style);
    }

    [Fact]
    public void LookWith_WithoutAPhoto_IsTheLookItself()
    {
        var sample = WithPhotos(null);

        var look = SampleSurveys.LookWith(sample, new Dictionary<string, Guid>());

        Assert.Same(SampleSurveys.Looks["hoffnung"], look);
    }

    [Fact]
    public void Answers_FollowTheRules_AndAreTheSameForTheSameSeed()
    {
        var sample = SampleSurveys.Find("inspection")!;
        var definition = SampleSurveys.DefinitionWith(sample, new Dictionary<string, Guid>());
        var first = Enumerable.Range(0, 40).Select(_ => SampleSurveys.Answers(sample, definition, new Random(7))).First();
        var again = SampleSurveys.Answers(sample, definition, new Random(7));
        var all = Enumerable.Range(0, 60).Select(seed => SampleSurveys.Answers(sample, definition, new Random(seed)).Answers).ToList();

        Assert.Equal(first.Answers.Keys, again.Answers.Keys);
        // The follow-up shows only when follow-up is needed (yes = "1").
        Assert.All(all, answers => Assert.Equal(answers["needed"].Option == "1", answers.ContainsKey("followup")));
        // Every page the respondent sees would pass the server's checks.
        Assert.All(all, answers => Assert.All(
            SurveyLogic.Route(definition, answers),
            routed => Assert.Empty(AnswerRules.CheckPage(routed.Page with { Questions = routed.Questions }, answers, DateOnly.FromDateTime(DateTime.UtcNow)))));
    }

    [Fact]
    public void Answers_GiveAOneOptionConsent_OnlySometimes()
    {
        var sample = SampleSurveys.Find("donors")!;
        var definition = SampleSurveys.DefinitionWith(sample, new Dictionary<string, Guid>(), SampleSurveys.PhotoIds(sample).ToDictionary(id => id, _ => Guid.NewGuid()));

        var consents = Enumerable.Range(0, 40).Select(seed => SampleSurveys.Answers(sample, definition, new Random(seed)).Answers.ContainsKey("consent")).ToList();

        Assert.Contains(true, consents);
        Assert.Contains(false, consents);
    }

    [Fact]
    public void EveryLook_PrintsEverySample_AsPdf()
    {
        foreach (var sample in SampleSurveys.All)
        {
            var definition = SampleSurveys.DefinitionWith(sample, new Dictionary<string, Guid>());
            var pdf = SurveyPdf.Render(definition, SampleSurveys.Looks[sample.Look], new SurveyPdfContent(sample.Names["en"], "Acme GmbH", "https://surveys.acme.at/s/abc", "en", new Dictionary<string, byte[]>()));

            Assert.Equal("%PDF"u8.ToArray(), pdf[..4]);
        }
    }

    [Fact]
    public void Pdf_PrintsTheMountainsAsABand_AndIsLargerThanWithoutIt()
    {
        var sample = SampleSurveys.Find("lodge")!;
        var definition = SampleSurveys.DefinitionWith(sample, new Dictionary<string, Guid>());
        var content = new SurveyPdfContent("Mountain lodge", "Lodge Falkenstein", "https://surveys.acme.at/s/abc", "en", new Dictionary<string, byte[]>());
        var panorama = SampleSurveys.Looks["panorama"];

        var withBand = SurveyPdf.Render(definition, panorama, content);
        var plain = SurveyPdf.Render(definition, panorama with { Pdf = new ThemePdf(PdfHeader.Plain) }, content);

        Assert.Equal([0x89, 0x50, 0x4e, 0x47], PdfScenes.Mountains()[..4]);
        Assert.True(withBand.Length > plain.Length + 10_000);
    }

    [Fact]
    public void Pdf_PrintsThePicturesOfPictureChoices()
    {
        var sample = SampleSurveys.Find("cafe")!;
        var assets = SampleSurveys.PictureNames(sample).ToDictionary(name => name, _ => Guid.NewGuid());
        var definition = SampleSurveys.DefinitionWith(sample, assets);
        var cakes = new[] { "strudel", "sacher", "cheesecake", "croissant" };
        var pictures = cakes.ToDictionary(name => assets[name].ToString(), name => SampleSurveys.Picture(name).Png);


        var with = SurveyPdf.Render(definition, SampleSurveys.Looks["papier"], PdfContentFor(pictures));
        var without = SurveyPdf.Render(definition, SampleSurveys.Looks["papier"], PdfContentFor(new Dictionary<string, byte[]>()));

        Assert.True(with.Length > without.Length + 20_000);

        static SurveyPdfContent PdfContentFor(Dictionary<string, byte[]> images) => new("Café visit", "Café Falke", "https://surveys.acme.at/s/abc", "en", images);
    }

    [Fact]
    public void Email_FollowsTheLooksHeader_LogoBandOrPlain()
    {
        EmailContent Content() => new("Your opinion", "Please answer.\n\nhttps://surveys.acme.at/s/abc", "https://surveys.acme.at/s/abc", "Start", "Acme GmbH", "https://acme.at/logo.png", null, "", null);
        var konfetti = SampleSurveys.Looks["konfetti"];
        var papier = SampleSurveys.Looks["papier"];

        var (band, _) = EmailRenderer.Render(konfetti, Content(), "en");
        var (plain, _) = EmailRenderer.Render(papier, Content(), "en");
        var (logo, _) = EmailRenderer.Render(SampleSurveys.Looks["werkstatt"], Content(), "en");

        Assert.Contains($"background:{konfetti.Colours.Accent};color:{konfetti.Colours.OnAccent}", band, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("logo.png", plain, StringComparison.Ordinal);
        Assert.Contains("Acme GmbH", plain, StringComparison.Ordinal);
        Assert.Contains("logo.png", logo, StringComparison.Ordinal);
    }

    [Fact]
    public void Pictures_AreDrawn()
    {
        foreach (var name in new[] { "cafe", "garden", "strudel", "sacher", "cheesecake", "croissant", "coffee", "tea", "lemonade", "team" })
        {
            var picture = SampleSurveys.Picture(name);
            Assert.Equal([0x89, 0x50, 0x4e, 0x47], picture.Png[..4]);
        }
    }

    [Fact]
    public void FundraisingSamples_DrawNoPictures_TheyShowAskwerksPhotosOrNone()
    {
        var fundraising = SampleSurveys.All.Where(sample => sample.Kind["en"] == "Fundraising");

        Assert.All(fundraising, sample => Assert.Empty(SampleSurveys.PictureNames(sample)));
    }

    [Fact]
    public async Task Create_MakesAClosedSurveyWithItsLook_PicturesAndSampleAnswers()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/samples"), Cancel);
        var created = await owner.PostAsJsonAsync(Url("/api/app/samples/cafe"), new { title = "Café visit" }, Cancel);
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString();
        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);
        var look = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/look"), Cancel);
        var draft = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/draft"), Cancel);
        var results = await owner.GetAsync(Url($"/api/app/surveys/{id}/results"), Cancel);
        var unknown = await owner.PostAsJsonAsync(Url("/api/app/samples/nothing"), new { title = "x" }, Cancel);

        var cafe = list.GetProperty("items")[0];
        Assert.Equal(("cafe", "atelier", 13), (cafe.GetProperty("id").GetString(), cafe.GetProperty("look").GetString(), list.GetProperty("items").GetArrayLength()));
        Assert.Equal("Which cake did you try?", cafe.GetProperty("preview").GetProperty("question").GetProperty("en").GetString());
        Assert.Equal("hills", cafe.GetProperty("tokens").GetProperty("decoration").GetProperty("pattern").GetString());
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(("closed", 86), (summary.GetProperty("status").GetString(), summary.GetProperty("responses").GetInt32()));
        Assert.Equal((true, "preset:atelier"), (look.GetProperty("own").GetBoolean(), look.GetProperty("lookBase").GetString()));
        var picture = draft.GetProperty("definition").GetProperty("pages")[0].GetProperty("questions")[1].GetProperty("options")[0].GetProperty("image").GetProperty("asset").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await owner.GetAsync(Url($"/api/app/assets/{picture}"), Cancel)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, results.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [Fact]
    public async Task Create_CopiesTheSamplesPhotoIntoTheOrganisationsFiles_AsItsHeaderPicture()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var created = await owner.PostAsJsonAsync(Url("/api/app/samples/donors"), new { title = "Donors" }, Cancel);
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString();
        var look = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/look"), Cancel);
        var tokens = look.GetProperty("tokens");
        var asset = await owner.GetAsync(Url($"/api/app/assets/{tokens.GetProperty("headerImage").GetProperty("asset").GetString()}"), Cancel);

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(("minimal", "split", "preset:hoffnung"), (tokens.GetProperty("layout").GetString(), tokens.GetProperty("pages").GetProperty("welcome").GetProperty("style").GetString(), look.GetProperty("lookBase").GetString()));
        Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
        Assert.Equal(AskwerkPictures.Image(AskwerkPictures.Find("charity-61705068")!), await asset.Content.ReadAsByteArrayAsync(Cancel));
    }

    private static SampleSurvey WithPhotos(SampleLookPicture? look)
    {
        const string json = """
            {"schemaVersion":1,"languages":["en"],"defaultLanguage":"en","headerImage":{"asset":"{photo:charity-61803961}"},"pages":[{"id":"p","questions":[
              {"id":"hands","variable":"HANDS","type":"image","text":{"en":"Hands"},"required":false,"image":{"asset":"{photo:charity-61803961}"}},
              {"id":"team","variable":"TEAM","type":"image","text":{"en":"Team"},"required":false,"image":{"asset":"{picture:team}"}}]}]}
            """;
        var definition = JsonSerializer.Deserialize<SurveyDefinition>(json, SurveyDefinitionJson.Options)!;
        var names = new TranslatedText(new Dictionary<string, string> { ["en"] = "Test" });

        return new SampleSurvey("test", 1, names, names, new Dictionary<string, IReadOnlyList<string>>(), "hoffnung", 0, new Dictionary<string, IReadOnlyDictionary<string, IReadOnlyList<string>>>(), definition, LookPicture: look);
    }
}
