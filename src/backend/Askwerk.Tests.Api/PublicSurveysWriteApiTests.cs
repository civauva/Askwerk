// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Domain.Surveys;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// The Public API writes surveys (AWK-125, contract C1): create from Askwerk JSON, export and replace the definition
/// with ETag and If-Match, publish and close, the JSON schema, and the MCP tools create_survey, publish_survey and
/// list_responses.
/// </summary>
public sealed class PublicSurveysWriteApiTests(PostgresServer server)
{
    private static readonly string[] ReadOnly = ["surveys:read"];

    private static readonly string[] Writer = ["surveys:read", "surveys:write", "responses:read"];

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    /// <summary>One page, one rating question in both languages: passes the publish checks.</summary>
    internal static JsonObject Definition(string variable = "SAT_1") => new()
    {
        ["schemaVersion"] = 1,
        ["languages"] = new JsonArray("de", "en"),
        ["defaultLanguage"] = "de",
        ["pages"] = new JsonArray(new JsonObject
        {
            ["id"] = "p1",
            ["questions"] = new JsonArray(new JsonObject
            {
                ["id"] = "q1",
                ["variable"] = variable,
                ["type"] = "rating",
                ["text"] = new JsonObject { ["de"] = "Wie zufrieden sind Sie?", ["en"] = "How satisfied are you?" },
                ["required"] = true,
                ["scale"] = new JsonObject { ["min"] = 1, ["max"] = 5 },
            }),
        }),
    };

    private static async Task<HttpClient> KeyAsync(AskwerkApiFactory factory, HttpClient owner, string[]? scopes = null)
    {
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, scopes ?? Writer);
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);

        return client;
    }

    private static async Task<HttpResponseMessage> CreateAsync(HttpClient api, JsonNode? definition = null, string title = "Customer feedback 2027", string? idempotencyKey = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, Url("/api/v1/surveys")) { Content = JsonContent.Create(new JsonObject { ["title"] = title, ["definition"] = definition ?? Definition() }) };

        if (idempotencyKey is not null)
        {
            request.Headers.Add("Idempotency-Key", idempotencyKey);
        }

        return await api.SendAsync(request, Cancel);
    }

    private static async Task<(string Id, string ETag)> CreatedAsync(HttpClient api, JsonNode? definition = null)
    {
        var created = await CreateAsync(api, definition);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        return ((await JsonAsync(created)).GetProperty("id").GetString()!, created.Headers.ETag!.Tag);
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient api, HttpMethod method, string path, string? ifMatch = null, JsonNode? body = null)
    {
        using var request = new HttpRequestMessage(method, Url(path));

        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        if (ifMatch is not null)
        {
            request.Headers.TryAddWithoutValidation("If-Match", ifMatch);
        }

        return await api.SendAsync(request, Cancel);
    }

    private static async Task<JsonElement> ProblemAsync(HttpResponseMessage response, HttpStatusCode status, string type)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var problem = await JsonAsync(response);
        Assert.Equal($"https://askwerk.org/problems/{type}", problem.GetProperty("type").GetString());
        Assert.False(string.IsNullOrWhiteSpace(problem.GetProperty("title").GetString()));

        return problem;
    }

    [Fact]
    public async Task Create_FromAskwerkJson_MakesADraft_ByTheKeysPerson_AuditedAsTheKey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);

        var created = await CreateAsync(api);

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var survey = await JsonAsync(created);
        var id = survey.GetProperty("id").GetString();
        Assert.Equal($"/api/v1/surveys/{id}", created.Headers.Location?.OriginalString);
        Assert.Matches("^\"1-[0-9]+\"$", created.Headers.ETag?.Tag);
        Assert.Equal(created.Headers.ETag?.Tag, survey.GetProperty("etag").GetString());
        Assert.Equal(("Customer feedback 2027", "draft", "de"), (survey.GetProperty("title").GetString(), survey.GetProperty("status").GetString(), survey.GetProperty("defaultLanguage").GetString()));
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM survey s JOIN api_key k ON k.created_by = s.created_by WHERE s.id = '{id}'"));
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM audit_log WHERE action = 'survey.created' AND actor_kind = 'ApiKey' AND entity_id = '{id}'"));

        // What was sent comes back as the draft, naming its schema.
        var exported = await SendAsync(api, HttpMethod.Get, $"/api/v1/surveys/{id}/definition");
        var definition = JsonNode.Parse(await exported.Content.ReadAsStringAsync(Cancel))!.AsObject();
        Assert.Equal(created.Headers.ETag?.Tag, exported.Headers.ETag?.Tag);
        Assert.Equal(SurveyDefinitionJson.SchemaId, definition["$schema"]!.GetValue<string>());
        definition.Remove("$schema");
        Assert.True(JsonNode.DeepEquals(Definition(), definition), definition.ToJsonString());
    }

    [Fact]
    public async Task Create_WithTheSameIdempotencyKey_GivesTheSameSurvey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);

        var first = await CreateAsync(api, idempotencyKey: "crm-42");
        var again = await CreateAsync(api, idempotencyKey: "crm-42");
        var other = await CreateAsync(api, idempotencyKey: "crm-43");

        Assert.Equal((HttpStatusCode.Created, HttpStatusCode.Created), (first.StatusCode, again.StatusCode));
        var (firstId, againId, otherId) = ((await JsonAsync(first)).GetProperty("id").GetString(), (await JsonAsync(again)).GetProperty("id").GetString(), (await JsonAsync(other)).GetProperty("id").GetString());
        Assert.Equal(firstId, againId);
        Assert.NotEqual(firstId, otherId);
        Assert.Equal(2L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM survey"));
    }

    [Fact]
    public async Task Create_ThatIsNotValid_NamesEachErrorAtItsPlace()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);
        var noText = Definition();
        noText["pages"]![0]!["questions"]![0]!.AsObject().Remove("text");
        var foreignImage = Definition();
        foreignImage["headerImage"] = new JsonObject { ["asset"] = Guid.CreateVersion7().ToString(), ["alt"] = new JsonObject { ["de"] = "Bild", ["en"] = "Picture" } };

        var missing = await ProblemAsync(await CreateAsync(api, noText), HttpStatusCode.BadRequest, "invalid-definition");
        var image = await ProblemAsync(await CreateAsync(api, foreignImage), HttpStatusCode.BadRequest, "invalid-definition");
        var untitled = await ProblemAsync(await CreateAsync(api, title: " "), HttpStatusCode.BadRequest, "invalid-definition");

        Assert.Equal("required", missing.GetProperty("errors").GetProperty("definition.pages[0].questions[0].text")[0].GetString());
        Assert.Equal("asset-not-found", image.GetProperty("errors").GetProperty("definition.headerImage.asset")[0].GetString());
        Assert.Equal("title-required", untitled.GetProperty("errors").GetProperty("title")[0].GetString());
        Assert.Equal(0L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM survey"));
    }

    [Fact]
    public async Task Writes_NeedSurveysWrite()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);
        using var reader = await KeyAsync(factory, owner, ReadOnly);
        var (id, etag) = await CreatedAsync(api);

        await ProblemAsync(await CreateAsync(reader), HttpStatusCode.Forbidden, "scope-missing");
        await ProblemAsync(await SendAsync(reader, HttpMethod.Put, $"/api/v1/surveys/{id}/definition", etag, Definition()), HttpStatusCode.Forbidden, "scope-missing");
        await ProblemAsync(await SendAsync(reader, HttpMethod.Post, $"/api/v1/surveys/{id}/publish"), HttpStatusCode.Forbidden, "scope-missing");
        await ProblemAsync(await SendAsync(reader, HttpMethod.Post, $"/api/v1/surveys/{id}/close"), HttpStatusCode.Forbidden, "scope-missing");
        Assert.Equal(HttpStatusCode.OK, (await SendAsync(reader, HttpMethod.Get, $"/api/v1/surveys/{id}/definition")).StatusCode);
    }

    [Fact]
    public async Task ReplacingTheDraft_NeedsTheETagItWasReadWith()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);
        var (id, etag) = await CreatedAsync(api);
        var path = $"/api/v1/surveys/{id}/definition";

        var replaced = await SendAsync(api, HttpMethod.Put, path, etag, Definition("SAT_2"));
        var stale = await SendAsync(api, HttpMethod.Put, path, etag, Definition("SAT_3"));
        var without = await SendAsync(api, HttpMethod.Put, path, body: Definition("SAT_3"));
        var invalid = await SendAsync(api, HttpMethod.Put, path, replaced.Headers.ETag?.Tag, new JsonObject { ["schemaVersion"] = 1 });

        Assert.Equal(HttpStatusCode.OK, replaced.StatusCode);
        Assert.NotEqual(etag, replaced.Headers.ETag?.Tag);
        await ProblemAsync(stale, HttpStatusCode.PreconditionFailed, "stale");
        await ProblemAsync(without, HttpStatusCode.PreconditionRequired, "if-match-required");
        await ProblemAsync(invalid, HttpStatusCode.BadRequest, "invalid-definition");
        var read = await SendAsync(api, HttpMethod.Get, path);
        Assert.Equal(replaced.Headers.ETag?.Tag, read.Headers.ETag?.Tag);
        Assert.Equal("SAT_2", JsonNode.Parse(await read.Content.ReadAsStringAsync(Cancel))!["pages"]![0]!["questions"]![0]!["variable"]!.GetValue<string>());
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM audit_log WHERE action = 'survey.definition-replaced' AND actor_kind = 'ApiKey' AND entity_id = '{id}'"));
    }

    [Fact]
    public async Task Publish_RunsTheChecks_ThenPublishes_AndTheVersionsCanBeExported()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);
        var empty = Definition();
        empty["pages"]![0]!["questions"] = new JsonArray();
        var (blocked, _) = await CreatedAsync(api, empty);
        var (id, etag) = await CreatedAsync(api);

        var failed = await ProblemAsync(await SendAsync(api, HttpMethod.Post, $"/api/v1/surveys/{blocked}/publish"), HttpStatusCode.Conflict, "publish-checks-failed");
        var stale = await SendAsync(api, HttpMethod.Post, $"/api/v1/surveys/{id}/publish", "\"1-1\"");
        var published = await SendAsync(api, HttpMethod.Post, $"/api/v1/surveys/{id}/publish", etag);

        Assert.Contains(failed.GetProperty("issues").EnumerateArray(), issue => issue.GetProperty("severity").GetString() == "error");
        await ProblemAsync(stale, HttpStatusCode.PreconditionFailed, "stale");
        Assert.Equal(HttpStatusCode.OK, published.StatusCode);
        var body = await JsonAsync(published);
        Assert.Equal(1, body.GetProperty("version").GetInt32());
        Assert.Contains("/s/", body.GetProperty("links")[0].GetString(), StringComparison.Ordinal);
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM audit_log WHERE action = 'survey.published' AND actor_kind = 'ApiKey' AND entity_id = '{id}'"));

        var latest = await SendAsync(api, HttpMethod.Get, $"/api/v1/surveys/{id}/definition?version=published");
        var first = await SendAsync(api, HttpMethod.Get, $"/api/v1/surveys/{id}/definition?version=1");
        var draft = await SendAsync(api, HttpMethod.Get, $"/api/v1/surveys/{id}/definition");
        var none = await SendAsync(api, HttpMethod.Get, $"/api/v1/surveys/{id}/definition?version=7");
        var unpublished = await SendAsync(api, HttpMethod.Get, $"/api/v1/surveys/{blocked}/definition?version=published");

        Assert.Equal((HttpStatusCode.OK, HttpStatusCode.OK), (latest.StatusCode, first.StatusCode));
        Assert.Equal(latest.Headers.ETag?.Tag, first.Headers.ETag?.Tag);
        Assert.Matches("^\"2-[0-9]+\"$", draft.Headers.ETag?.Tag);
        await ProblemAsync(none, HttpStatusCode.NotFound, "version-not-found");
        await ProblemAsync(unpublished, HttpStatusCode.NotFound, "version-not-found");
    }

    [Fact]
    public async Task Close_StopsAPublishedSurvey_AndRefusesADraft()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);
        var (id, _) = await CreatedAsync(api);

        var draft = await SendAsync(api, HttpMethod.Post, $"/api/v1/surveys/{id}/close");
        (await SendAsync(api, HttpMethod.Post, $"/api/v1/surveys/{id}/publish")).EnsureSuccessStatusCode();
        var etag = (await SendAsync(api, HttpMethod.Get, $"/api/v1/surveys/{id}")).Headers.ETag?.Tag;
        var stale = await SendAsync(api, HttpMethod.Post, $"/api/v1/surveys/{id}/close", "\"1-1\"");
        var closed = await SendAsync(api, HttpMethod.Post, $"/api/v1/surveys/{id}/close", etag);

        await ProblemAsync(draft, HttpStatusCode.Conflict, "not-published");
        await ProblemAsync(stale, HttpStatusCode.PreconditionFailed, "stale");
        Assert.Equal(HttpStatusCode.NoContent, closed.StatusCode);
        Assert.Equal("closed", (await api.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{id}"), Cancel)).GetProperty("status").GetString());
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM audit_log WHERE action = 'survey.closed' AND actor_kind = 'ApiKey' AND entity_id = '{id}'"));
    }

    [Fact]
    public async Task AnotherOrganisation_DoesNotSeeOrChangeTheSurvey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var api = await KeyAsync(factory, owner);
        var (id, etag) = await CreatedAsync(api);
        var other = Guid.CreateVersion7();
        await SurveysApiTests.ScalarAsync(factory, $"""
            INSERT INTO tenant (id, name, slug, created_at) VALUES ('{other}', 'Acme Schweiz AG', 'acme-ch', now());
            INSERT INTO membership (id, tenant_id, user_id, role, created_at) SELECT gen_random_uuid(), '{other}', id, 'Owner', now() FROM app_user;
            """);
        (await owner.PutAsJsonAsync(Url("/api/app/session/tenant"), new { tenantId = other }, Cancel)).EnsureSuccessStatusCode();
        using var stranger = await KeyAsync(factory, owner);

        await ProblemAsync(await SendAsync(stranger, HttpMethod.Get, $"/api/v1/surveys/{id}/definition"), HttpStatusCode.NotFound, "survey-not-found");
        await ProblemAsync(await SendAsync(stranger, HttpMethod.Put, $"/api/v1/surveys/{id}/definition", etag, Definition()), HttpStatusCode.NotFound, "survey-not-found");
        await ProblemAsync(await SendAsync(stranger, HttpMethod.Post, $"/api/v1/surveys/{id}/publish"), HttpStatusCode.NotFound, "survey-not-found");
        await ProblemAsync(await SendAsync(stranger, HttpMethod.Post, $"/api/v1/surveys/{id}/close"), HttpStatusCode.NotFound, "survey-not-found");
        Assert.Equal(0L, await SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM survey WHERE id = '{id}' AND published_version IS NOT NULL"));
    }

    [Fact]
    public async Task Schema_IsServedWithoutAKey_AndIsTheCommittedFile()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var anonymous = factory.CreateClient();

        var schema = await anonymous.GetAsync(Url("/api/v1/schemas/survey.json"), Cancel);

        Assert.Equal(HttpStatusCode.OK, schema.StatusCode);
        Assert.Equal("application/schema+json", schema.Content.Headers.ContentType?.MediaType);
        var text = await schema.Content.ReadAsStringAsync(Cancel);
        Assert.Equal(SurveyDefinitionJson.SchemaJson(), text);
        Snapshot.AssertTextMatches("src/frontend/packages/schema/askwerk.schema.json", text);
    }
}
