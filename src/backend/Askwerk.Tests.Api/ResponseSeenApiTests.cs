// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// A response as the person saw it (AWK-139, W77): the version they answered in its look, their answers, and the pages
/// with when each was saved, why the logic skipped one, and which a partial response never reached.
/// </summary>
public sealed class ResponseSeenApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static string Id(JsonElement page, int index) => page.GetProperty("items")[index].GetProperty("id").GetString()!;

    private static (string, string, bool, bool)[] Pages(JsonElement seen) =>
        [.. seen.GetProperty("pages").EnumerateArray().Select(page => (
            page.GetProperty("id").GetString()!,
            page.GetProperty("state").GetString()!,
            page.GetProperty("savedAt").ValueKind == JsonValueKind.String,
            page.GetProperty("why").ValueKind == JsonValueKind.String))];

    [Fact]
    public async Task AResponse_AsTheyHaveSeenIt_HasTheSurveyItsAnswersAndWhenEachPageWasSaved()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        var list = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses?order=oldest"), Cancel);

        var complete = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses/{Id(list, 0)}/seen"), Cancel);
        var partial = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses/{Id(list, 2)}/seen"), Cancel);
        var other = await owner.GetAsync(Url($"/api/app/surveys/{id}/responses/{Guid.NewGuid()}/seen"), Cancel);

        Assert.Equal("p1", complete.GetProperty("survey").GetProperty("definition").GetProperty("pages")[0].GetProperty("id").GetString());
        Assert.Equal(JsonValueKind.Object, complete.GetProperty("survey").GetProperty("theme").ValueKind);
        Assert.Equal(("de", 4), (complete.GetProperty("response").GetProperty("language").GetString(), complete.GetProperty("response").GetProperty("answers").GetProperty("q1").GetProperty("number").GetInt32()));
        Assert.Equal([("p1", "shown", true, false), ("p2", "shown", true, false)], Pages(complete));
        Assert.Equal(1, complete.GetProperty("version").GetInt32());
        Assert.Equal(JsonValueKind.Null, complete.GetProperty("name").ValueKind);
        Assert.Equal((JsonValueKind.String, JsonValueKind.Null), (complete.GetProperty("completedAt").ValueKind, partial.GetProperty("completedAt").ValueKind));
        // The third stopped after the first page: the second was never reached.
        Assert.Equal([("p1", "shown", true, false), ("p2", "not-reached", false, false)], Pages(partial));
        Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
    }

    [Fact]
    public async Task APageTheLogicSkipped_SaysWhy_AndAnOlderResponseShowsItsPagesWithoutTimes()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        var definition = RunnerApiTests.Definition();
        var pages = definition["pages"]!.AsArray();
        pages[1]!["showWhen"] = new JsonObject { ["match"] = "all", ["conditions"] = new JsonArray(new JsonObject { ["question"] = "q1", ["op"] = "at-most", ["number"] = 2 }) };
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();

        using (var respondent = await factory.CreateReadyClientAsync())
        {
            (await respondent.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en" }, Cancel)).EnsureSuccessStatusCode();
            (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1"), new { answers = new { q1 = new { number = 5 } } }, Cancel)).EnsureSuccessStatusCode();
            (await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();
        }

        var list = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses"), Cancel);
        var seen = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses/{Id(list, 0)}/seen"), Cancel);
        await SurveysApiTests.ScalarAsync(factory, $"UPDATE response SET page_times = NULL WHERE survey_id = '{id}'");
        var older = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses/{Id(list, 0)}/seen"), Cancel);

        Assert.Equal([("p1", "shown", true, false), ("p2", "skipped", false, true)], Pages(seen));
        Assert.Contains("Satisfied?", seen.GetProperty("pages")[1].GetProperty("why").GetString(), StringComparison.Ordinal);
        Assert.Equal([("p1", "shown", false, false), ("p2", "skipped", false, true)], Pages(older));
    }
}
