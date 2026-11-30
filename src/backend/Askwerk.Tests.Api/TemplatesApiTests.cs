// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Domain.Surveys;
using Askwerk.Infrastructure.Templates;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>Survey templates (AWK-17 step 5, W10 C): Askwerk's own and the organisation's, and new surveys from them.</summary>
public sealed class TemplatesApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    private static async Task<JsonElement[]> TemplatesAsync(HttpClient client) =>
        [.. (await client.GetFromJsonAsync<JsonElement>(Url("/api/app/templates"), Cancel)).GetProperty("items").EnumerateArray()];

    [Fact]
    public void AskwerksTemplates_PassThePublishChecksWithoutAnyWarning()
    {
        Assert.All(SystemTemplates.All, template => Assert.Empty(DefinitionChecks.Check(template.Definition, previous: null).Select(issue => $"{template.Id} {issue.Code} {issue.Path}")));
    }

    [Fact]
    public async Task List_OffersAskwerksTemplates_ThenTheOrganisationsOwn()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();

        var before = await TemplatesAsync(owner);
        var saved = await owner.PostAsJsonAsync(Url("/api/app/templates"), new { surveyId, name = "Acme check-in" }, Cancel);
        var after = await TemplatesAsync(owner);

        Assert.Equal(["askwerk:customer-satisfaction", "askwerk:employee-pulse", "askwerk:event-feedback", "askwerk:nps-short"], before.Select(item => item.GetProperty("id").GetString()));
        Assert.All(before, item => Assert.Equal("askwerk", item.GetProperty("scope").GetString()));
        Assert.Equal("Kundenzufriedenheit", before[0].GetProperty("names").GetProperty("de").GetString());
        Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
        var own = after.Last();
        Assert.Equal(("organisation", "Acme check-in", 4), (own.GetProperty("scope").GetString(), own.GetProperty("name").GetString(), own.GetProperty("questions").GetInt32()));
    }

    [Fact]
    public async Task Create_FromATemplate_CopiesItsDefinitionAndLanguages()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var template = (await TemplatesAsync(owner)).Single(item => item.GetProperty("id").GetString() == "askwerk:nps-short");

        var created = await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "NPS Q4", templateId = "askwerk:nps-short" }, Cancel);
        var id = (await JsonAsync(created)).GetProperty("id").GetString();
        var draft = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/draft"), Cancel);
        var definition = draft.GetProperty("definition");

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal("NPS Q4", draft.GetProperty("title").GetString());
        Assert.Equal(template.GetProperty("questions").GetInt32(), definition.GetProperty("pages").EnumerateArray().Sum(page => page.GetProperty("questions").GetArrayLength()));
        Assert.Equal(["de", "en"], definition.GetProperty("languages").EnumerateArray().Select(language => language.GetString()));
    }

    [Fact]
    public async Task Create_FromAnUnknownTemplate_IsRefusedAtTheField()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var created = await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "X", templateId = "askwerk:nothing" }, Cancel);

        Assert.Equal(HttpStatusCode.BadRequest, created.StatusCode);
        Assert.Equal("template-not-found", (await JsonAsync(created)).GetProperty("errors").GetProperty("templateId")[0].GetString());
    }

    [Fact]
    public async Task OwnTemplates_AreDeleted_AskwerksStay_AndViewersCannotSave()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        var saved = await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/templates"), new { surveyId, name = "Mine" }, Cancel));

        var deleteOwn = await owner.DeleteAsync(Url($"/api/app/templates/{saved.GetProperty("id").GetString()}"), Cancel);
        var deleteAskwerks = await owner.DeleteAsync(Url("/api/app/templates/askwerk:nps-short"), Cancel);
        await SurveysApiTests.ScalarAsync(factory, "UPDATE membership SET role = 'Viewer'");
        var viewerSaves = await owner.PostAsJsonAsync(Url("/api/app/templates"), new { surveyId, name = "Not allowed" }, Cancel);

        Assert.Equal([HttpStatusCode.NoContent, HttpStatusCode.NotFound, HttpStatusCode.Forbidden], [deleteOwn.StatusCode, deleteAskwerks.StatusCode, viewerSaves.StatusCode]);
        Assert.Equal(4, (await TemplatesAsync(owner)).Length);
    }

    [Fact]
    public async Task Edit_OpensASurveyOfItsOwn_NeverListedOrPublished_AndNewSurveysTakeItsChangesAndLook()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        var templateId = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/templates"), new { surveyId, name = "Acme check-in" }, Cancel))).GetProperty("id").GetString();

        var editResponse = await owner.PostAsync(Url($"/api/app/templates/{templateId}/edit"), null, Cancel);
        Assert.True(editResponse.IsSuccessStatusCode, $"{editResponse.StatusCode} {await editResponse.Content.ReadAsStringAsync(Cancel)}");
        var edit = await JsonAsync(editResponse);
        var editing = edit.GetProperty("surveyId").GetString();
        var again = await JsonAsync(await owner.PostAsync(Url($"/api/app/templates/{templateId}/edit"), null, Cancel));
        var changed = RunnerApiTests.Definition();
        changed["welcome"]!["title"]!["en"] = "Acme check-in, edited";
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{editing}/draft"), new { definition = changed }, Cancel)).EnsureSuccessStatusCode();
        var look = ThemesApiTests.Werkstatt();
        look["colours"]!["accent"] = "#1f5f8b";
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{editing}/look"), new { tokens = look, lookBase = "preset:werkstatt" }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{editing}/title"), new { title = "Acme visit" }, Cancel)).EnsureSuccessStatusCode();
        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys"), Cancel);
        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{editing}/summary"), Cancel);
        var publish = await owner.PostAsync(Url($"/api/app/surveys/{editing}/publish"), null, Cancel);
        var own = (await TemplatesAsync(owner)).Last();
        var created = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "From it", templateId }, Cancel))).GetProperty("id").GetString();
        var draft = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{created}/draft"), Cancel);
        var createdLook = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{created}/look"), Cancel);

        Assert.Equal(editing, again.GetProperty("surveyId").GetString());
        Assert.Equal([surveyId.ToString()], list.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("id").GetString()));
        Assert.Equal(1, list.GetProperty("counts").GetProperty("all").GetInt32());
        Assert.Equal(templateId, summary.GetProperty("templateId").GetString());
        Assert.Equal(HttpStatusCode.Conflict, publish.StatusCode);
        Assert.Equal("template-not-publishable", (await JsonAsync(publish)).GetProperty("code").GetString());
        Assert.Equal(("Acme visit", editing), (own.GetProperty("name").GetString(), own.GetProperty("surveyId").GetString()));
        Assert.Equal("Acme check-in, edited", own.GetProperty("front").GetProperty("title").GetProperty("en").GetString());
        Assert.Equal("#1f5f8b", own.GetProperty("front").GetProperty("look").GetProperty("colours").GetProperty("accent").GetString());
        Assert.Equal("Acme check-in, edited", draft.GetProperty("definition").GetProperty("welcome").GetProperty("title").GetProperty("en").GetString());
        // A kit has no look of its own to hand on any more (W49c): a survey made from it follows the kit's theme.
        Assert.False(createdLook.GetProperty("own").GetBoolean());
    }

    [Fact]
    public async Task Create_FromAKit_FollowsTheKitsTheme_AndRemembersTheKit()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await ThemeAsync(owner, "Werkstatt", "#d2440f");
        var panorama = await ThemeAsync(owner, "Panorama", "#1f5f8b");
        var kit = await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/templates/new"), new { name = "Employee pulse", language = "en" }, Cancel));
        var kitId = kit.GetProperty("id").GetString();
        var editing = kit.GetProperty("surveyId").GetString();

        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{editing}/theme"), new { themeId = panorama }, Cancel)).EnsureSuccessStatusCode();
        var created = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "Pulse Q4", templateId = kitId }, Cancel))).GetProperty("id").GetString();
        var look = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{created}/look"), Cancel);
        var kitLook = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{editing}/look"), Cancel);

        Assert.Equal((false, panorama), (look.GetProperty("own").GetBoolean(), look.GetProperty("themeId").GetString()));
        Assert.Equal((kitId, "Employee pulse"), (look.GetProperty("madeFromKit").GetProperty("id").GetString(), look.GetProperty("madeFromKit").GetProperty("name").GetString()));
        Assert.Equal((kitId, "Employee pulse", 1), (kitLook.GetProperty("kit").GetProperty("id").GetString(), kitLook.GetProperty("kit").GetProperty("name").GetString(), kitLook.GetProperty("kit").GetProperty("surveysMade").GetInt32()));
        Assert.Equal(JsonValueKind.Null, kitLook.GetProperty("madeFromKit").ValueKind);
    }

    [Fact]
    public async Task Create_FromAKitWithoutATheme_UsesTheDefault_AndAskwerksKitsAreRememberedToo()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var kit = await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/templates/new"), new { name = "Customer check-in", language = "en" }, Cancel));
        var editing = kit.GetProperty("surveyId").GetString();
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{editing}/look"), new { tokens = ThemesApiTests.Werkstatt(), lookBase = "preset:werkstatt" }, Cancel)).EnsureSuccessStatusCode();

        var fromOurs = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "Check-in", templateId = kit.GetProperty("id").GetString() }, Cancel))).GetProperty("id").GetString();
        var fromAskwerks = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "NPS", templateId = "askwerk:nps-short" }, Cancel))).GetProperty("id").GetString();
        var ours = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{fromOurs}/look"), Cancel);
        var askwerks = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{fromAskwerks}/look"), Cancel);

        Assert.Equal((false, JsonValueKind.Null), (ours.GetProperty("own").GetBoolean(), ours.GetProperty("themeId").ValueKind));
        Assert.Equal(("askwerk:nps-short", "NPS, short"), (askwerks.GetProperty("madeFromKit").GetProperty("id").GetString(), askwerks.GetProperty("madeFromKit").GetProperty("name").GetString()));
        Assert.Equal("NPS, kurz", askwerks.GetProperty("madeFromKit").GetProperty("names").GetProperty("de").GetString());
    }

    [Fact]
    public async Task List_GivesEachOfOurKitsItsTheme_AndHowManySurveysWereMadeFromIt()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var panorama = await ThemeAsync(owner, "Panorama", "#1f5f8b");
        var kit = await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/templates/new"), new { name = "Employee pulse", language = "en" }, Cancel));
        var kitId = kit.GetProperty("id").GetString();
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{kit.GetProperty("surveyId").GetString()}/theme"), new { themeId = panorama }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "One", templateId = kitId }, Cancel)).EnsureSuccessStatusCode();
        var deleted = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "Two", templateId = kitId }, Cancel))).GetProperty("id").GetString();
        await SurveysApiTests.ScalarAsync(factory, $"UPDATE survey SET deleted_at = now() WHERE id = '{deleted}'");

        var items = await TemplatesAsync(owner);
        var own = items.Last();
        var askwerks = items.First();

        Assert.Equal(kitId, own.GetProperty("id").GetString());
        Assert.Equal((panorama, "Panorama", "#1f5f8b"), (own.GetProperty("theme").GetProperty("id").GetString(), own.GetProperty("theme").GetProperty("name").GetString(), own.GetProperty("theme").GetProperty("accent").GetString()));
        Assert.Equal(1, own.GetProperty("surveysMade").GetInt32());
        Assert.Equal(JsonValueKind.String, own.GetProperty("changedAt").ValueKind);
        Assert.Equal((JsonValueKind.Null, JsonValueKind.Null), (askwerks.GetProperty("theme").ValueKind, askwerks.GetProperty("surveysMade").ValueKind));
    }

    private static async Task<string> ThemeAsync(HttpClient client, string name, string accent)
    {
        var tokens = ThemesApiTests.Werkstatt();
        tokens["colours"]!["accent"] = accent;
        var created = await client.PostAsJsonAsync(Url("/api/app/themes"), new { name, tokens }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        return (await JsonAsync(created)).GetProperty("id").GetString()!;
    }

    [Fact]
    public async Task Copy_MakesAskwerksTemplateOurs_ReadyToEdit_AndDeletingItTakesItsSurvey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var copied = await owner.PostAsJsonAsync(Url("/api/app/templates/askwerk:nps-short/copy"), new { language = "en" }, Cancel);
        var copy = await JsonAsync(copied);
        var own = (await TemplatesAsync(owner)).Last();
        var deleted = await owner.DeleteAsync(Url($"/api/app/templates/{copy.GetProperty("id").GetString()}"), Cancel);
        var summary = await owner.GetAsync(Url($"/api/app/surveys/{copy.GetProperty("surveyId").GetString()}/summary"), Cancel);

        Assert.Equal(HttpStatusCode.Created, copied.StatusCode);
        Assert.Equal(("organisation", copy.GetProperty("surveyId").GetString()), (own.GetProperty("scope").GetString(), own.GetProperty("surveyId").GetString()));
        Assert.EndsWith(" (copy)", own.GetProperty("name").GetString(), StringComparison.Ordinal);
        Assert.Equal([HttpStatusCode.NoContent, HttpStatusCode.NotFound], [deleted.StatusCode, summary.StatusCode]);
        Assert.Equal(4, (await TemplatesAsync(owner)).Length);
    }

    [Fact]
    public async Task Copy_MakesASampleOurs_WithItsPicturesAsOurFiles_AndAnUnknownIdIsNotFound()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var copied = await owner.PostAsJsonAsync(Url("/api/app/templates/cafe/copy"), new { language = "en" }, Cancel);
        var copy = await JsonAsync(copied);
        var draft = await owner.GetStringAsync(Url($"/api/app/surveys/{copy.GetProperty("surveyId").GetString()}/draft"), Cancel);
        var unknown = await owner.PostAsJsonAsync(Url("/api/app/templates/no-such-sample/copy"), new { language = "en" }, Cancel);

        Assert.Equal(HttpStatusCode.Created, copied.StatusCode);
        Assert.Equal("organisation", (await TemplatesAsync(owner)).Last().GetProperty("scope").GetString());
        Assert.EndsWith(" (copy)", (await TemplatesAsync(owner)).Last().GetProperty("name").GetString(), StringComparison.Ordinal);
        Assert.DoesNotContain("{picture:", draft, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [Fact]
    public async Task New_MakesAnEmptyTemplateOfOurs_ReadyToEdit_AndNeedsAName()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var nameless = await owner.PostAsJsonAsync(Url("/api/app/templates/new"), new { name = " ", language = "de" }, Cancel);
        var made = await owner.PostAsJsonAsync(Url("/api/app/templates/new"), new { name = "Acme check-in", language = "de" }, Cancel);
        var created = await JsonAsync(made);
        var own = (await TemplatesAsync(owner)).Last();
        var draft = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{created.GetProperty("surveyId").GetString()}/draft"), Cancel);

        Assert.Equal(HttpStatusCode.BadRequest, nameless.StatusCode);
        Assert.Equal("name-required", (await JsonAsync(nameless)).GetProperty("errors").GetProperty("name")[0].GetString());
        Assert.Equal(HttpStatusCode.Created, made.StatusCode);
        Assert.Equal(("organisation", "Acme check-in", 0), (own.GetProperty("scope").GetString(), own.GetProperty("name").GetString(), own.GetProperty("questions").GetInt32()));
        Assert.Equal(created.GetProperty("surveyId").GetString(), own.GetProperty("surveyId").GetString());
        Assert.Equal(["de"], draft.GetProperty("definition").GetProperty("languages").EnumerateArray().Select(language => language.GetString()));
    }

    [Fact]
    public async Task Cards_NameTheLook_TheAskwerkLookItStartedFrom_OrTheOrganisationsDefault()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        var plain = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?cards=true"), Cancel)).GetProperty("items")[0].GetProperty("front");
        var tokens = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/look"), Cancel)).GetProperty("tokens");
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/look"), new { tokens, lookBase = "preset:konfetti" }, Cancel)).EnsureSuccessStatusCode();

        var own = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?cards=true"), Cancel)).GetProperty("items")[0].GetProperty("front");

        Assert.True(plain.GetProperty("lookName").ValueKind == JsonValueKind.String || plain.GetProperty("lookPreset").GetString() == "werkstatt");
        Assert.Equal(("konfetti", JsonValueKind.Null), (own.GetProperty("lookPreset").GetString(), own.GetProperty("lookName").ValueKind));
    }

    [Fact]
    public async Task Samples_CarryAFront_WithWhatTheyAsk_LikeTemplates()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var samples = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/samples"), Cancel)).GetProperty("items").EnumerateArray().ToList();

        Assert.All(samples, sample =>
        {
            var front = sample.GetProperty("front");
            Assert.Equal(sample.GetProperty("look").GetString(), front.GetProperty("lookPreset").GetString());
            Assert.Equal(sample.GetProperty("questions").GetInt32(), front.GetProperty("contents").GetProperty("questions").GetInt32());
            Assert.NotEmpty(front.GetProperty("contents").GetProperty("first").EnumerateArray());
        });
    }

    [Fact]
    public async Task Cards_DrawEachSurveysWelcomePageInItsLook()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();

        var plain = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys"), Cancel);
        var cards = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?cards=true"), Cancel);
        var front = cards.GetProperty("items")[0].GetProperty("front");

        Assert.Equal(JsonValueKind.Null, plain.GetProperty("items")[0].GetProperty("front").ValueKind);
        Assert.Equal(("Customer satisfaction", "Thank you!", "de"), (front.GetProperty("title").GetProperty("en").GetString(), front.GetProperty("text").GetProperty("en").GetString(), front.GetProperty("defaultLanguage").GetString()));
        Assert.True(front.GetProperty("look").GetProperty("colours").TryGetProperty("accent", out _));
        var contents = front.GetProperty("contents");
        Assert.Equal((4, "rating"), (contents.GetProperty("questions").GetInt32(), contents.GetProperty("first")[0].GetProperty("type").GetString()));
        Assert.Equal("Satisfied?", contents.GetProperty("first")[0].GetProperty("text").GetProperty("en").GetString());
        Assert.Equal(8, front.GetProperty("code").GetString()!.Length);
        Assert.Equal(JsonValueKind.Null, front.GetProperty("publishedAt").ValueKind);
        Assert.All(await TemplatesAsync(owner), template => Assert.Equal(JsonValueKind.Object, template.GetProperty("front").GetProperty("look").ValueKind));
    }

    [Fact]
    public async Task Cards_ShowTheKeyQuestionsResult_OrTheFirstRatingWhenNoneIsFlagged()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        var definition = RunnerApiTests.Definition();
        definition["pages"]![1]!["questions"]![0]!["key"] = true;
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();

        foreach (var (rating, before) in new[] { (4, "1"), (5, "1"), (2, "0") })
        {
            using var respondent = await factory.CreateReadyClientAsync();
            (await respondent.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en" }, Cancel)).EnsureSuccessStatusCode();
            (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1"), new { answers = new { q1 = new { number = rating } } }, Cancel)).EnsureSuccessStatusCode();
            (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p2"), new { answers = new { q3 = new { option = before } } }, Cancel)).EnsureSuccessStatusCode();
        }

        var flagged = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?cards=true"), Cancel)).GetProperty("items")[0].GetProperty("front").GetProperty("keys");
        var key = flagged[0];
        var answers = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?cards=true"), Cancel)).GetProperty("items")[0].GetProperty("front").GetProperty("answers");

        Assert.Equal(1, flagged.GetArrayLength());
        Assert.Equal(("q3", "yes-no", false, 3), (key.GetProperty("question").GetString(), key.GetProperty("type").GetString(), key.GetProperty("auto").GetBoolean(), key.GetProperty("answered").GetInt32()));
        Assert.Equal(67, key.GetProperty("value").GetDouble());
        Assert.Equal(("1", 2), (key.GetProperty("spread")[0].GetProperty("code").GetString(), key.GetProperty("spread")[0].GetProperty("count").GetInt32()));
        Assert.Equal(3, answers.GetProperty("days")[13].GetInt32());

        // Without a flag, the first rating: its average and every value of the scale.
        definition["pages"]![1]!["questions"]![0]!.AsObject().Remove("key");
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        var auto = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?cards=true"), Cancel)).GetProperty("items")[0].GetProperty("front").GetProperty("keys")[0];

        Assert.Equal(("q1", true, 3.7, 5), (auto.GetProperty("question").GetString(), auto.GetProperty("auto").GetBoolean(), auto.GetProperty("value").GetDouble(), auto.GetProperty("max").GetInt32()));
        Assert.Equal(5, auto.GetProperty("spread").GetArrayLength());
    }
}
