// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// The Responses grid (AWK-137, W76): any column sorts on the server with empty answers last, responses group with
/// counts and averages, and the list narrows to one group.
/// </summary>
public sealed class ResponsesGridApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static string?[] Column(JsonElement page, string variable) =>
        [.. page.GetProperty("items").EnumerateArray().Select(row => row.GetProperty("answers").TryGetProperty(variable, out var value) ? value.GetString() : null)];

    [Fact]
    public async Task AnyColumnSorts_OnTheServer_WithEmptyAnswersLast_AndPagesFollowTheSort()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        var responses = $"/api/app/surveys/{id}/responses?language=en";

        var highest = await owner.GetFromJsonAsync<JsonElement>(Url($"{responses}&sort=q:q1"), Cancel);
        var lowest = await owner.GetFromJsonAsync<JsonElement>(Url($"{responses}&sort=q:q1&order=oldest"), Cancel);
        var yesNo = await owner.GetFromJsonAsync<JsonElement>(Url($"{responses}&sort=q:q3&order=oldest"), Cancel);
        var yesNoDown = await owner.GetFromJsonAsync<JsonElement>(Url($"{responses}&sort=q:q3"), Cancel);
        var first = await owner.GetFromJsonAsync<JsonElement>(Url($"{responses}&sort=q:q1&limit=2"), Cancel);
        var second = await owner.GetFromJsonAsync<JsonElement>(Url($"{responses}&sort=q:q1&limit=2&cursor={first.GetProperty("next").GetString()}"), Cancel);
        var byLanguage = await owner.GetFromJsonAsync<JsonElement>(Url($"{responses}&sort=language&order=oldest"), Cancel);
        var bogus = await owner.GetAsync(Url($"{responses}&sort=q:nothing"), Cancel);

        Assert.Equal(["5", "4", "2"], Column(highest, "SAT"));
        Assert.Equal(["2", "4", "5"], Column(lowest, "SAT"));
        // Choices in the question's order (Yes, No), the unanswered one last both ways.
        Assert.Equal(["Yes", "No", null], Column(yesNo, "BEFORE"));
        Assert.Equal(["No", "Yes", null], Column(yesNoDown, "BEFORE"));
        Assert.Equal(["5", "4"], Column(first, "SAT"));
        Assert.Equal("o2", first.GetProperty("next").GetString());
        Assert.Equal(["2"], Column(second, "SAT"));
        Assert.Equal(JsonValueKind.Null, second.GetProperty("next").ValueKind);
        Assert.Equal("de", byLanguage.GetProperty("items")[0].GetProperty("language").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, bogus.StatusCode);
    }

    [Fact]
    public async Task Responses_Group_WithCountsAndAverages_AndTheListNarrowsToOneGroup()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        var at = $"/api/app/surveys/{id}";

        var byAnswer = await owner.GetFromJsonAsync<JsonElement>(Url($"{at}/responses/groups?group=q:q3&language=en"), Cancel);
        var byStatus = await owner.GetFromJsonAsync<JsonElement>(Url($"{at}/responses/groups?group=status"), Cancel);
        var byDay = await owner.GetFromJsonAsync<JsonElement>(Url($"{at}/responses/groups?group=day&tz=Europe/Vienna"), Cancel);
        var yes = await owner.GetFromJsonAsync<JsonElement>(Url($"{at}/responses?group=q:q3&groupValue=1&language=en"), Cancel);
        var none = await owner.GetFromJsonAsync<JsonElement>(Url($"{at}/responses?group=q:q3&language=en"), Cancel);
        var byText = await owner.GetAsync(Url($"{at}/responses/groups?group=q:q4"), Cancel);

        var groups = byAnswer.GetProperty("items").EnumerateArray().Select(group => (
            group.GetProperty("value").GetString(),
            group.GetProperty("label").GetString(),
            group.GetProperty("count").GetInt32(),
            group.GetProperty("averages").TryGetProperty("SAT", out var sat) ? sat.GetDouble() : (double?)null)).ToArray();
        Assert.Equal([("1", "Yes", 1, 4.0), ("0", "No", 1, 5.0), (null, null, 1, 2.0)], groups);
        Assert.Equal([("complete", 2, 4.5), ("partial", 1, 2.0)], byStatus.GetProperty("items").EnumerateArray().Select(group => (group.GetProperty("value").GetString(), group.GetProperty("count").GetInt32(), group.GetProperty("averages").GetProperty("SAT").GetDouble())).ToArray());
        Assert.Equal(3, byDay.GetProperty("items").EnumerateArray().Sum(group => group.GetProperty("count").GetInt32()));
        Assert.Matches(@"^\d{4}-\d{2}-\d{2}$", byDay.GetProperty("items")[0].GetProperty("value").GetString()!);
        Assert.Equal((1, "4"), (yes.GetProperty("total").GetInt32(), Column(yes, "SAT")[0]));
        Assert.Equal((1, "2"), (none.GetProperty("total").GetInt32(), Column(none, "SAT")[0]));
        Assert.Equal(HttpStatusCode.BadRequest, byText.StatusCode);
    }
}
