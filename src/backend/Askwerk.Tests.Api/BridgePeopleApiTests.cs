// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// Fetch people (W62, AWK-111): a bridge reads people from a table and Askwerk invites them into the mapping's one survey.
/// The bridge sends the rows it read to its own endpoint, which takes people only for its people mappings; a test
/// counts and invites nobody; Run now and the schedule tell the bridge when. These tests play the bridge over HTTP.
/// </summary>
public sealed class BridgePeopleApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static object Column(string name, string type = "text") => new { name, type, required = false, generated = false };

    private static object Report() => new
    {
        connections = new[]
        {
            new
            {
                name = "crm",
                provider = "postgresql",
                version = "17",
                reachable = true,
                error = (string?)null,
                tables = new[] { new { name = "public.contacts", columns = new[] { Column("person_no"), Column("first_name"), Column("last_name"), Column("list_no", "number"), Column("contact_no", "number") } } },
            },
        },
        customSql = false,
    };

    private static object People(string table = "public.contacts", string schedule = "manual") => new
    {
        recipe = "people",
        steps = Array.Empty<object>(),
        people = new
        {
            table,
            where = new[] { new { column = "list_no", values = new[] { "4" } } },
            externalId = "person_no",
            firstName = "first_name",
            lastName = "last_name",
            fields = new[] { new { column = "contact_no", name = "contact_no" } },
            schedule,
        },
    };

    private static object Person(int row, string? externalId, string first = "Anna", string last = "Berger", string contact = "880112") =>
        new { row, externalId, firstName = first, lastName = last, fields = new Dictionary<string, string> { ["contact_no"] = contact } };

    private static async Task<(AskwerkApiFactory Factory, HttpClient Owner, string SurveyId, HttpClient Bridge, string BridgeId)> ReadyAsync(PostgresServer server)
    {
        var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        var (bridge, bridgeId) = await BridgesApiTests.PairedAsync(factory, owner);
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PutAsJsonAsync(Url("/api/v1/bridge/report"), Report(), Cancel)).StatusCode);

        return (factory, owner, surveyId, bridge, bridgeId);
    }

    private static async Task<JsonElement> WorkAsync(HttpClient bridge) =>
        (await bridge.GetFromJsonAsync<JsonElement>(Url("/api/v1/bridge/work"), Cancel)).GetProperty("mappings")[0];

    [Fact]
    public async Task APeopleMapping_InvitesTheRowsItsBridgeSends_IntoItsOneSurvey_AndATestInvitesNobody()
    {
        var (factory, owner, surveyId, bridge, bridgeId) = await ReadyAsync(server);
        await using var _ = factory;
        using var __ = owner;
        using var ___ = bridge;

        // Checked against what the bridge reported; a people mapping has exactly one survey.
        var unknown = await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name = "Donors", connection = "crm", settings = People("public.nothing"), surveyIds = new[] { surveyId } }, Cancel);
        Assert.Equal(HttpStatusCode.BadRequest, unknown.StatusCode);
        Assert.Contains("table-unknown", await unknown.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
        var two = await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name = "Donors", connection = "crm", settings = People(), surveyIds = new[] { surveyId, Guid.NewGuid().ToString() } }, Cancel);
        Assert.Equal(HttpStatusCode.BadRequest, two.StatusCode);
        Assert.Contains("one-survey", await two.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
        var created = await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name = "Donors", connection = "crm", settings = People(), surveyIds = new[] { surveyId } }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var mappingId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;

        // Manual: nothing to do until Run now.
        var work = await WorkAsync(bridge);
        Assert.Equal(("people", JsonValueKind.Null), (work.GetProperty("job").GetString(), work.GetProperty("runRequestedAt").ValueKind));
        Assert.Equal("public.contacts", work.GetProperty("settings").GetProperty("people").GetProperty("table").GetString());
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{mappingId}/run"), null, Cancel)).StatusCode);
        Assert.NotEqual(JsonValueKind.Null, (await WorkAsync(bridge)).GetProperty("runRequestedAt").ValueKind);

        // A test counts and invites nobody; a row without an External ID is refused with its number.
        var rows = new[] { Person(1, "100482"), Person(2, "100517", "Josef", "Huber", "880113"), Person(3, null) };
        var tested = await bridge.PostAsJsonAsync(Url("/api/v1/bridge/people"), new { mappingId, test = true, people = rows }, Cancel);
        Assert.Equal(HttpStatusCode.OK, tested.StatusCode);
        var counted = await tested.Content.ReadFromJsonAsync<JsonElement>(Cancel);
        Assert.Equal((2, 0), (counted.GetProperty("invited").GetInt32(), counted.GetProperty("updated").GetInt32()));
        var refusal = Assert.Single(counted.GetProperty("refused").EnumerateArray());
        Assert.Equal((3, "external-id-required"), (refusal.GetProperty("row").GetInt32(), refusal.GetProperty("code").GetString()));
        Assert.Equal(0, (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/participants"), Cancel)).GetProperty("total").GetInt32());

        // A run invites them by letter (no email): links only. Again, they keep their links and are updated.
        var run = await (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/people"), new { mappingId, test = false, people = rows }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var again = await (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/people"), new { mappingId, test = false, people = rows[..2] }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        Assert.Equal((2, 0), (run.GetProperty("invited").GetInt32(), run.GetProperty("updated").GetInt32()));
        Assert.Equal((0, 2), (again.GetProperty("invited").GetInt32(), again.GetProperty("updated").GetInt32()));
        var people = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/participants"), Cancel);
        Assert.Equal(["100482", "100517"], people.GetProperty("items").EnumerateArray().Select(person => person.GetProperty("externalId").GetString()).Order(StringComparer.Ordinal));
        Assert.Contains("contact_no", people.GetProperty("fieldKeys").EnumerateArray().Select(key => key.GetString()));

        // The run's result: the counts show in the activity, and Run now is done.
        var result = new { mappingId, test = false, status = "warning", message = "3 rows: 2 invited, 1 refused.", written = 2, failed = 1, people = new { matched = 3, invited = 2, updated = 0, refused = new[] { new { row = 3, code = "external-id-required" } } } };
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), result, Cancel)).StatusCode);
        var testResult = new { mappingId, test = true, status = "ok", message = "Test: 3 rows match.", written = 0, failed = 0, people = new { matched = 3, invited = 2, updated = 0, sample = new[] { new { externalId = "100482", firstName = "Anna", lastName = "Berger", fields = new Dictionary<string, string> { ["contact_no"] = "880112" } } } } };
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), testResult, Cancel)).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await WorkAsync(bridge)).GetProperty("runRequestedAt").ValueKind);
        var detail = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{mappingId}"), Cancel);
        var runs = detail.GetProperty("runs");
        Assert.Equal("100482", runs[0].GetProperty("people").GetProperty("sample")[0].GetProperty("externalId").GetString());
        Assert.Equal((3, 2), (runs[1].GetProperty("people").GetProperty("matched").GetInt32(), runs[1].GetProperty("people").GetProperty("invited").GetInt32()));
    }

    [Fact]
    public async Task OnlyAPeopleMapping_OfThisBridge_TakesPeople_AndAScheduleAsksForARun()
    {
        var (factory, owner, surveyId, bridge, bridgeId) = await ReadyAsync(server);
        await using var _ = factory;
        using var __ = owner;
        using var ___ = bridge;
        var hourly = await (await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name = "Donors", connection = "crm", settings = People(schedule: "hourly"), surveyIds = new[] { surveyId } }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var mappingId = hourly.GetProperty("id").GetString()!;

        // Hourly and never run: due now.
        Assert.NotEqual(JsonValueKind.Null, (await WorkAsync(bridge)).GetProperty("runRequestedAt").ValueKind);
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), new { mappingId, test = false, status = "ok", message = "1 rows", written = 1, failed = 0, people = new { matched = 1, invited = 1, updated = 0 } }, Cancel)).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await WorkAsync(bridge)).GetProperty("runRequestedAt").ValueKind);

        var unknown = await bridge.PostAsJsonAsync(Url("/api/v1/bridge/people"), new { mappingId = Guid.NewGuid(), test = false, people = new[] { Person(1, "100482") } }, Cancel);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        var tooMany = await bridge.PostAsJsonAsync(Url("/api/v1/bridge/people"), new { mappingId, test = false, people = Enumerable.Range(1, 1001).Select(row => Person(row, $"P{row}")).ToArray() }, Cancel);
        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{Guid.NewGuid()}/run"), null, Cancel)).StatusCode);
    }
}
