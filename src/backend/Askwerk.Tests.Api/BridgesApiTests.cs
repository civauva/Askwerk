// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// The bridge (W50, AWK-106; W51, AWK-107): a small program beside the lead system pairs with a code, reports the tables
/// it reaches and writes answers there by steps set up in Askwerk; it reports each response's fate, writes the skipped
/// ones again when asked, and each save is a version with a way back. These tests play the bridge's side over HTTP.
/// </summary>
public sealed class BridgesApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static object Report(bool reachable = true) => new
    {
        connections = new[]
        {
            new
            {
                name = "crm",
                provider = "sqlserver",
                version = "16.0",
                reachable,
                error = (string?)null,
                tables = new[]
                {
                    new
                    {
                        name = "dbo.answer",
                        columns = new[]
                        {
                            new { name = "id", type = "number", required = false, generated = true },
                            new { name = "response_id", type = "text", required = true, generated = false },
                            new { name = "person_nr", type = "text", required = false, generated = false },
                            new { name = "question", type = "text", required = true, generated = false },
                            new { name = "value", type = "text", required = false, generated = false },
                        },
                    },
                },
            },
        },
        customSql = false,
    };

    private static object Settings(string table = "dbo.answer", string value = "answer.value") => new
    {
        recipe = "one-table",
        steps = new[]
        {
            new
            {
                kind = "each-answer",
                name = "answers",
                table,
                columns = new object[]
                {
                    new { column = "response_id", from = "response.id" },
                    new { column = "person_nr", from = "participant.externalId" },
                    new { column = "question", from = "answer.question" },
                    new { column = "value", from = value },
                },
            },
        },
    };

    // The bridge's side: start pairing, the owner types the code in, the bridge fetches its key.
    internal static async Task<(HttpClient Bridge, string BridgeId)> PairedAsync(AskwerkApiFactory factory, HttpClient owner)
    {
        var bridge = await factory.CreateReadyClientAsync();
        var started = await bridge.PostAsJsonAsync(Url("/api/v1/bridge/pair"), new { version = "0.1.0" }, Cancel);
        Assert.Equal(HttpStatusCode.Created, started.StatusCode);
        var pairing = await started.Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var secret = pairing.GetProperty("secret").GetString();
        var code = pairing.GetProperty("code").GetString()!;
        Assert.Matches("^[A-Z2-9]{3}-[A-Z2-9]{3}-[A-Z2-9]{2}$", code);

        Assert.Equal(HttpStatusCode.Accepted, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/pair/key"), new { secret }, Cancel)).StatusCode);
        var paired = await owner.PostAsJsonAsync(Url("/api/app/bridges"), new { code = code.ToLowerInvariant().Replace("-", " ", StringComparison.Ordinal), name = "Head office" }, Cancel);
        Assert.Equal(HttpStatusCode.Created, paired.StatusCode);
        var view = await paired.Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var fetched = await bridge.PostAsJsonAsync(Url("/api/v1/bridge/pair/key"), new { secret }, Cancel);
        Assert.Equal(HttpStatusCode.OK, fetched.StatusCode);
        var key = await fetched.Content.ReadFromJsonAsync<JsonElement>(Cancel);

        // The key comes once; the code cannot pair a second bridge.
        Assert.Equal(HttpStatusCode.Gone, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/pair/key"), new { secret }, Cancel)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(Url("/api/app/bridges"), new { code, name = "Twice" }, Cancel)).StatusCode);
        Assert.Equal(view.GetProperty("id").GetString(), key.GetProperty("bridgeId").GetString());

        bridge.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key.GetProperty("key").GetString());
        bridge.DefaultRequestHeaders.Add("Askwerk-Bridge-Version", "0.1.0");

        return (bridge, view.GetProperty("id").GetString()!);
    }

    [Fact]
    public async Task ABridge_Pairs_Reports_AndWritesByAMappingCheckedAgainstItsTables()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var _ = owner;
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{surveyId}/response"), new { language = "en" }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p1"), new { answers = new { q1 = new { number = 4 } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p2"), new { answers = new { q3 = new { option = "1" } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{surveyId}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();

        var (bridge, bridgeId) = await PairedAsync(factory, owner);
        using var __ = bridge;
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PutAsJsonAsync(Url("/api/v1/bridge/report"), Report(), Cancel)).StatusCode);

        var listed = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/bridges"), Cancel);
        var shown = listed.GetProperty("bridges")[0];
        Assert.True(shown.GetProperty("running").GetBoolean());
        Assert.Equal("0.1.0", shown.GetProperty("version").GetString());
        Assert.Equal("dbo.answer", shown.GetProperty("connections")[0].GetProperty("tables")[0].GetProperty("name").GetString());

        // A table the bridge does not reach is refused at the field; the preview says why, too.
        var wrong = await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name = "Answers", connection = "crm", settings = Settings("dbo.answers"), surveyIds = new[] { surveyId } }, Cancel);
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        Assert.Contains("table-unknown", await wrong.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);

        var preview = await (await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings/preview"), new { bridgeId, connection = "crm", settings = Settings(), surveyId }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        Assert.Equal(1, preview.GetProperty("completed").GetInt32());
        Assert.Empty(preview.GetProperty("problems").EnumerateArray());
        var responseId = preview.GetProperty("response").GetProperty("id").GetString()!;
        var table = preview.GetProperty("tables")[0];
        Assert.Equal(("answers", "insert", "dbo.answer"), (table.GetProperty("step").GetString(), table.GetProperty("kind").GetString(), table.GetProperty("table").GetString()));
        Assert.Equal(["response_id", "person_nr", "question", "value"], table.GetProperty("columns").EnumerateArray().Select(column => column.GetString()));
        var rows = table.GetProperty("rows").EnumerateArray().Select(row => row.EnumerateArray().Select(cell => cell.GetString()).ToList()).ToList();
        Assert.Contains(rows, row => row[2] == "SAT" && row[3] == "4");
        Assert.Contains(rows, row => row[2] == "BEFORE" && row[3] == "1");

        var created = await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings"), new { bridgeId, name = "Answers", connection = "crm", settings = Settings(), surveyIds = new[] { surveyId }, note = "from the recipe One table" }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var mappingId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{mappingId}/test"), null, Cancel)).StatusCode);

        var work = await bridge.GetFromJsonAsync<JsonElement>(Url("/api/v1/bridge/work"), Cancel);
        var mapping = work.GetProperty("mappings")[0];
        Assert.Equal(1, mapping.GetProperty("version").GetInt32());
        Assert.Equal("dbo.answer", mapping.GetProperty("settings").GetProperty("steps")[0].GetProperty("table").GetString());
        Assert.False(mapping.GetProperty("replay").GetBoolean());
        Assert.True(mapping.GetProperty("surveys")[0].GetProperty("published").GetBoolean());
        Assert.NotEqual(JsonValueKind.Null, mapping.GetProperty("testRequestedAt").ValueKind);

        // The test rolls back, so it moves nothing on; the real run moves the position on, never back.
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), new { mappingId, test = true, status = "ok", message = "1 response written and rolled back.", written = 1, failed = 0 }, Cancel)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), new { mappingId, test = false, status = "ok", message = "1 response written.", written = 1, failed = 0, positions = new Dictionary<string, long> { [surveyId] = 7 } }, Cancel)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), new { mappingId, test = false, status = "nothing", written = 0, failed = 0, positions = new Dictionary<string, long> { [surveyId] = 3 } }, Cancel)).StatusCode);

        var after = (await bridge.GetFromJsonAsync<JsonElement>(Url("/api/v1/bridge/work"), Cancel)).GetProperty("mappings")[0];
        Assert.Equal(7, after.GetProperty("positions").GetProperty(surveyId).GetInt64());
        Assert.Equal(JsonValueKind.Null, after.GetProperty("testRequestedAt").ValueKind);
        var detail = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{mappingId}"), Cancel);
        // Runs with nothing to do are not kept, so the log shows what happened.
        Assert.Equal([("ok", false), ("ok", true)], detail.GetProperty("runs").EnumerateArray().Select(run => (run.GetProperty("status").GetString(), run.GetProperty("test").GetBoolean())));
        Assert.Equal("nothing", detail.GetProperty("mapping").GetProperty("lastStatus").GetString());

        // Each response's fate: a skipped one shows with its reason and is written again when asked; then its keys count.
        var skipped = new { id = responseId, surveyId, status = "skipped", message = "no row in person with number 999999", rows = 0 };
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), new { mappingId, test = false, status = "failed", message = "1 skipped.", written = 0, failed = 1, version = 1, responses = new[] { skipped } }, Cancel)).StatusCode);
        detail = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{mappingId}"), Cancel);
        var write = detail.GetProperty("writes")[0];
        Assert.Equal(("skipped", "no row in person with number 999999", 1), (write.GetProperty("status").GetString(), write.GetProperty("message").GetString(), write.GetProperty("version").GetInt32()));
        Assert.Equal(1, detail.GetProperty("stats").GetProperty("skipped").GetInt32());
        Assert.Empty((await (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/written"), new { mappingId, responseIds = new[] { responseId } }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("items").EnumerateArray());

        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/bridges/mappings/{mappingId}/replay"), null, Cancel)).StatusCode);
        Assert.True((await bridge.GetFromJsonAsync<JsonElement>(Url("/api/v1/bridge/work"), Cancel)).GetProperty("mappings")[0].GetProperty("replay").GetBoolean());
        var replay = (await bridge.GetFromJsonAsync<JsonElement>(Url($"/api/v1/bridge/replay/{mappingId}"), Cancel)).GetProperty("items");
        Assert.Equal(responseId, replay[0].GetProperty("response").GetProperty("id").GetString());
        Assert.Contains(replay[0].GetProperty("response").GetProperty("answers").EnumerateArray(), answer => answer.GetProperty("variable").GetString() == "SAT");
        var keys = new Dictionary<string, string[]> { ["answers"] = ["17", "18"] };
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/results"), new { mappingId, test = false, status = "ok", message = "1 response written.", written = 1, failed = 0, version = 1, replay = true, responses = new[] { new { id = responseId, surveyId, status = "written", message = (string?)null, rows = 2, keys } } }, Cancel)).StatusCode);
        Assert.False((await bridge.GetFromJsonAsync<JsonElement>(Url("/api/v1/bridge/work"), Cancel)).GetProperty("mappings")[0].GetProperty("replay").GetBoolean());
        var written = (await (await bridge.PostAsJsonAsync(Url("/api/v1/bridge/written"), new { mappingId, responseIds = new[] { responseId } }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("items")[0];
        Assert.Equal(["17", "18"], written.GetProperty("keys").GetProperty("answers").EnumerateArray().Select(key => key.GetString()));
        Assert.Equal(1, (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{mappingId}"), Cancel)).GetProperty("stats").GetProperty("writtenToday").GetInt32());

        // Each save is a version; going back saves the old one again as the newest.
        var changed = await owner.PutAsJsonAsync(Url($"/api/app/bridges/mappings/{mappingId}"), new { bridgeId, name = "Answers", connection = "crm", settings = Settings(value: "answer.label"), surveyIds = new[] { surveyId } }, Cancel);
        Assert.Equal(2, (await changed.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("version").GetInt32());
        var restored = await owner.PostAsync(Url($"/api/app/bridges/mappings/{mappingId}/versions/1/restore"), null, Cancel);
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        var versions = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/bridges/mappings/{mappingId}"), Cancel)).GetProperty("versions");
        Assert.Equal([(3, "back to v1"), (2, ""), (1, "from the recipe One table")], versions.EnumerateArray().Select(version => (version.GetProperty("number").GetInt32(), version.GetProperty("note").GetString())));
        Assert.Equal("answer.value", versions[0].GetProperty("settings").GetProperty("steps")[0].GetProperty("columns")[3].GetProperty("from").GetString());
        Assert.NotNull(versions[0].GetProperty("savedBy").GetString());

        // A mapping kept as a recipe, for the next customer with the same lead system.
        var recipe = await owner.PostAsJsonAsync(Url("/api/app/bridges/recipes"), new { name = "Donor CRM, answers", settings = Settings() }, Cancel);
        Assert.Equal(HttpStatusCode.Created, recipe.StatusCode);
        var recipes = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/bridges/recipes"), Cancel);
        Assert.Equal(("Donor CRM, answers", "own"), (recipes[0].GetProperty("name").GetString(), recipes[0].GetProperty("settings").GetProperty("recipe").GetString()));
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(Url("/api/app/bridges/recipes"), new { name = "Empty", settings = new { recipe = "own", steps = Array.Empty<object>() } }, Cancel)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync(Url($"/api/app/bridges/recipes/{recipes[0].GetProperty("id").GetString()}"), Cancel)).StatusCode);

        // Removing the bridge stops its key at once.
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync(Url($"/api/app/bridges/{bridgeId}"), Cancel)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await bridge.GetAsync(Url("/api/v1/bridge/work"), Cancel)).StatusCode);
    }

    [Fact]
    public async Task ThePersonsFields_AreValues_TheEditorOffers_AndThePreviewFillsIn()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var _ = owner;
        var surveyId = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{surveyId}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        // A lead system that knows a person by several keys (AWK-110) sends the others as fields.
        var maria = new { email = "maria@acme.at", name = "Maria Huber", externalId = "100482", token = "AX-2026-100482", fields = new Dictionary<string, string> { ["contact"] = "880112", ["client"] = "3" } };
        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{surveyId}/invitations"), new { participants = new[] { maria }, send = false }, Cancel)).EnsureSuccessStatusCode();
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{surveyId}/response"), new { language = "en", token = maria.token }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p1"), new { answers = new { q1 = new { number = 4 } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p2"), new { answers = new { q3 = new { option = "1" } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{surveyId}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();
        var (bridge, bridgeId) = await PairedAsync(factory, owner);
        using var __ = bridge;
        Assert.Equal(HttpStatusCode.NoContent, (await bridge.PutAsJsonAsync(Url("/api/v1/bridge/report"), Report(), Cancel)).StatusCode);

        var settings = new { recipe = "one-table", steps = new[] { new { kind = "each-answer", name = "answers", table = "dbo.answer", columns = new object[] { new { column = "response_id", from = "response.id" }, new { column = "person_nr", from = "field:contact" }, new { column = "question", from = "answer.question" }, new { column = "value", from = "answer.value" } } } } };
        var preview = await (await owner.PostAsJsonAsync(Url("/api/app/bridges/mappings/preview"), new { bridgeId, connection = "crm", settings, surveyId }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var work = (await bridge.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/responses?since=0"), Cancel));

        Assert.Empty(preview.GetProperty("problems").EnumerateArray());
        Assert.Equal(["client", "contact"], preview.GetProperty("fields").EnumerateArray().Select(field => field.GetString()));
        var rows = preview.GetProperty("tables")[0].GetProperty("rows").EnumerateArray().Select(row => row.EnumerateArray().Select(cell => cell.GetString()).ToList()).ToList();
        Assert.All(rows, row => Assert.Equal("880112", row[1]));
        Assert.Equal("3", work.GetProperty("items")[0].GetProperty("participant").GetProperty("fields").GetProperty("client").GetString());
    }

    [Fact]
    public async Task OtherKeys_AreNotBridges_AndAWrongCodeIsRefused()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var _ = owner;
        var key = await (await owner.PostAsync(Url("/api/app/api-keys/trial"), null, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        using var integration = await factory.CreateReadyClientAsync();
        integration.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key.GetProperty("secret").GetString());

        var work = await integration.GetAsync(Url("/api/v1/bridge/work"), Cancel);
        var wrong = await owner.PostAsJsonAsync(Url("/api/app/bridges"), new { code = "AAA-AAA-AA", name = "Nowhere" }, Cancel);
        var unknown = await integration.PostAsJsonAsync(Url("/api/v1/bridge/pair/key"), new { secret = "awp_nothing" }, Cancel);

        Assert.Equal(HttpStatusCode.Forbidden, work.StatusCode);
        Assert.Contains("not-a-bridge", await work.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        Assert.Contains("code-invalid", await wrong.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }
}
