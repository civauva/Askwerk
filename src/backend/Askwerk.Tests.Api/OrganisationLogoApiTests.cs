// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// The organisation's logo (AWK-102): owners and admins set it under Organisation; members see it in the sidebar; and it
/// is the logo of surveys, emails and PDFs whose theme has none.
/// </summary>
public sealed class OrganisationLogoApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<string> UploadedAsync(HttpClient owner, string name = "logo.png")
    {
        var answer = await ThemesApiTests.UploadAsync(owner, ThemesApiTests.Png, name, "image/png");
        answer.EnsureSuccessStatusCode();

        return (await answer.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;
    }

    [Fact]
    public async Task TheLogo_IsSet_ShownToMembers_AndRemoved()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var logo = await UploadedAsync(owner);

        var set = await owner.PutAsJsonAsync(Url("/api/app/organisation/logo"), new { assetId = logo }, Cancel);
        var details = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/organisation"), Cancel);
        var me = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel);
        var organisation = me.GetProperty("organisations")[0];
        var served = await owner.GetAsync(Url($"/api/app/organisation/logos/{organisation.GetProperty("id").GetString()}"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, set.StatusCode);
        Assert.Equal(logo, details.GetProperty("logo").GetString());
        Assert.Equal(logo, organisation.GetProperty("logo").GetString());
        Assert.Equal(HttpStatusCode.OK, served.StatusCode);
        Assert.Equal("image/png", served.Content.Headers.ContentType?.MediaType);
        Assert.Equal(ThemesApiTests.Png, await served.Content.ReadAsByteArrayAsync(Cancel));

        var removed = await owner.DeleteAsync(Url("/api/app/organisation/logo"), Cancel);
        var after = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/organisation"), Cancel);
        var gone = await owner.GetAsync(Url($"/api/app/organisation/logos/{organisation.GetProperty("id").GetString()}"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        Assert.Equal(JsonValueKind.Null, after.GetProperty("logo").ValueKind);
        Assert.Equal(HttpStatusCode.NotFound, gone.StatusCode);
    }

    [Fact]
    public async Task OnlyItsOwnImages_AndOnlyOwnersAndAdmins_SetTheLogo()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var logo = await UploadedAsync(owner);

        var unknown = await owner.PutAsJsonAsync(Url("/api/app/organisation/logo"), new { assetId = Guid.NewGuid() }, Cancel);
        await SurveysApiTests.ScalarAsync(factory, "UPDATE membership SET role = 'Editor'");
        var editor = await owner.PutAsJsonAsync(Url("/api/app/organisation/logo"), new { assetId = logo }, Cancel);

        Assert.Equal(HttpStatusCode.BadRequest, unknown.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, editor.StatusCode);
    }

    [Fact]
    public async Task SurveysWithoutAThemeLogo_ShowTheOrganisationsLogo_AThemeLogoWins()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        var logo = await UploadedAsync(owner);
        (await owner.PutAsJsonAsync(Url("/api/app/organisation/logo"), new { assetId = logo }, Cancel)).EnsureSuccessStatusCode();
        using var respondent = await factory.CreateReadyClientAsync();
        async Task<string?> LogoSeenAsync() => (await respondent.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{surveyId}"), Cancel)).GetProperty("survey").GetProperty("theme").TryGetProperty("logo", out var seen) && seen.ValueKind == JsonValueKind.Object ? seen.GetProperty("asset").GetString() : null;

        var organisations = await LogoSeenAsync();
        var asset = await respondent.GetAsync(Url($"/api/app/run/{surveyId}/assets/{logo}"), Cancel);
        var own = await UploadedAsync(owner, name: "own.png");
        var tokens = ThemesApiTests.Werkstatt();
        tokens["logo"] = new JsonObject { ["asset"] = own };
        var themeId = (await (await owner.PostAsJsonAsync(Url("/api/app/themes"), new { name = "Event", tokens }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString();
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/theme"), new { themeId }, Cancel)).EnsureSuccessStatusCode();
        var themes = await LogoSeenAsync();
        var look = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/look"), Cancel);

        Assert.Equal(logo, organisations);
        Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
        Assert.Equal(own, themes);
        // The look editor works on the theme itself: the organisation's logo is never written into a survey's look.
        Assert.Equal(own, look.GetProperty("tokens").GetProperty("logo").GetProperty("asset").GetString());
    }
}
