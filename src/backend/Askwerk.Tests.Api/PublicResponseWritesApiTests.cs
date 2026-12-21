// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Api.App.Jobs;
using Askwerk.Tests.Integration;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// Public API: one response read, and responses sent by another system (AWK-138, B2), scopes responses:read and
/// responses:write; and the events a response's start, its pages and new people raise.
/// </summary>
public sealed class PublicResponseWritesApiTests(PostgresServer server)
{
    private static readonly string[] Writer = ["surveys:read", "responses:read", "responses:write", "participants:write", "webhooks:manage"];
    private static readonly string[] ReadOnly = ["surveys:read", "responses:read"];
    private static readonly string[] NewEvents = ["response.started", "response.updated", "response.completed", "participant.created"];

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    private static async Task<(string Id, HttpClient Owner, HttpClient Key)> SetUpAsync(AskwerkApiFactory factory, string[]? scopes = null)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, scopes ?? Writer);
        var key = factory.CreateClient();
        key.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);

        return (id, owner, key);
    }

    private static List<(string? Variable, string? Value)> Answers(JsonElement response) =>
        response.GetProperty("answers").EnumerateArray().Select(answer => (answer.GetProperty("variable").GetString(), answer.GetProperty("value").GetString())).ToList();

    [Fact]
    public async Task AResponseSent_IsStoredLikeAnAnswer_AndReadBackTheSame()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, owner, key) = await SetUpAsync(factory);
        using var _ = owner;
        using var __ = key;

        var sent = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { language = "en", complete = true, answers = new object[] { new { variable = "SAT", value = "4" }, new { variable = "SOURCE_2", value = "1" }, new { variable = "SOURCE_OTHER", value = "A friend" }, new { variable = "BEFORE", value = "1" } } }, Cancel);
        var body = await JsonAsync(sent);
        var responseId = body.GetProperty("id").GetString();
        var read = await key.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{id}/responses/{responseId}?language=en"), Cancel);
        var list = await key.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{id}/responses?since=0"), Cancel);
        var missing = await key.GetAsync(Url($"/api/v1/surveys/{id}/responses/{Guid.NewGuid()}"), Cancel);

        Assert.Equal(HttpStatusCode.Created, sent.StatusCode);
        Assert.EndsWith($"/responses/{responseId}", sent.Headers.Location?.ToString(), StringComparison.Ordinal);
        Assert.Equal(("complete", "en", JsonValueKind.Null), (read.GetProperty("status").GetString(), read.GetProperty("language").GetString(), read.GetProperty("participant").GetProperty("externalId").ValueKind));
        var answers = Answers(read);
        Assert.Contains(("SAT", "4"), answers);
        Assert.Contains(("SOURCE_2", "1"), answers);
        Assert.Contains(("SOURCE_OTHER", "A friend"), answers);
        Assert.Contains(("BEFORE", "1"), answers);
        Assert.Equal(1, list.GetProperty("items").GetArrayLength());
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        Assert.EndsWith("response-not-found", (await JsonAsync(missing)).GetProperty("type").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task WrongAnswers_AreNamedAtTheirVariables_AndNothingIsStored()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, owner, key) = await SetUpAsync(factory);
        using var _ = owner;
        using var __ = key;

        var wrong = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { complete = true, answers = new object[] { new { variable = "SAT", value = "9" }, new { variable = "NOPE", value = "1" }, new { variable = "EMAIL", value = "not an address" } } }, Cancel);
        var problem = await JsonAsync(wrong);
        var list = await key.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{id}/responses?since=0"), Cancel);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, wrong.StatusCode);
        Assert.EndsWith("answers-invalid", problem.GetProperty("type").GetString(), StringComparison.Ordinal);
        var errors = problem.GetProperty("errors").EnumerateArray().Select(error => (error.GetProperty("variable").GetString(), error.GetProperty("code").GetString())).ToList();
        Assert.Contains(errors, error => error.Item1 == "SAT");
        Assert.Contains(("NOPE", "variable-unknown"), errors);
        Assert.Contains(errors, error => error.Item1 == "EMAIL");
        Assert.Contains(("BEFORE", "required"), errors);
        Assert.Equal(0, list.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task APersonsPartialResponse_IsFilledIn_ThenTheyHaveAnswered()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, owner, key) = await SetUpAsync(factory);
        using var _ = owner;
        using var __ = key;
        (await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/participants"), new { send = false, participants = new object[] { new { externalId = "4711", name = "Erika Muster" } } }, Cancel)).EnsureSuccessStatusCode();
        var person = new { externalId = "4711" };

        var first = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { participant = person, answers = new object[] { new { variable = "SAT", value = "2" } } }, Cancel);
        var second = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { participant = person, complete = true, answers = new object[] { new { variable = "SAT", value = "5" }, new { variable = "BEFORE", value = "0" } } }, Cancel);
        var third = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { participant = person, complete = true, answers = new object[] { new { variable = "SAT", value = "1" }, new { variable = "BEFORE", value = "1" } } }, Cancel);
        var stranger = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { participant = new { externalId = "9999" }, answers = Array.Empty<object>() }, Cancel);
        var firstBody = await JsonAsync(first);
        var secondBody = await JsonAsync(second);

        Assert.Equal((HttpStatusCode.Created, "partial"), (first.StatusCode, firstBody.GetProperty("status").GetString()));
        Assert.Equal((HttpStatusCode.OK, "complete"), (second.StatusCode, secondBody.GetProperty("status").GetString()));
        Assert.Equal(firstBody.GetProperty("id").GetString(), secondBody.GetProperty("id").GetString());
        Assert.Equal("4711", secondBody.GetProperty("participant").GetProperty("externalId").GetString());
        Assert.Contains(("SAT", "5"), Answers(secondBody));
        Assert.Contains(("BEFORE", "0"), Answers(secondBody));
        Assert.Equal(HttpStatusCode.Conflict, third.StatusCode);
        Assert.EndsWith("already-answered", (await JsonAsync(third)).GetProperty("type").GetString(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound, stranger.StatusCode);
        Assert.EndsWith("participant-not-found", (await JsonAsync(stranger)).GetProperty("type").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task ARetryWithTheSameIdempotencyKey_GivesTheFirstResponse()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, owner, key) = await SetUpAsync(factory);
        using var _ = owner;
        using var __ = key;

        async Task<HttpResponseMessage> SendAsync()
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, Url($"/api/v1/surveys/{id}/responses")) { Content = JsonContent.Create(new { complete = true, answers = new object[] { new { variable = "SAT", value = "3" }, new { variable = "BEFORE", value = "1" } } }) };
            request.Headers.Add("Idempotency-Key", "crm-import-17");

            return await key.SendAsync(request, Cancel);
        }

        var first = await SendAsync();
        var again = await SendAsync();
        var list = await key.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{id}/responses?since=0"), Cancel);
        var audited = await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'response.submitted'");

        Assert.Equal((HttpStatusCode.Created, HttpStatusCode.OK), (first.StatusCode, again.StatusCode));
        Assert.Equal((await JsonAsync(first)).GetProperty("id").GetString(), (await JsonAsync(again)).GetProperty("id").GetString());
        Assert.Equal(1, list.GetProperty("items").GetArrayLength());
        Assert.Equal(1L, audited);
    }

    [Fact]
    public async Task SendingNeedsResponsesWrite_AndASurveyThatTakesAnswers()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, owner, reader) = await SetUpAsync(factory, ReadOnly);
        using var _ = owner;
        using var __ = reader;
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, Writer);
        using var key = factory.CreateClient();
        key.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        var draft = await SurveysApiTests.CreateSurveyAsync(owner);
        var body = new { answers = new object[] { new { variable = "SAT", value = "3" } } };

        var refused = await reader.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), body, Cancel);
        var unpublished = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{draft}/responses"), body, Cancel);
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/close"), null, Cancel)).EnsureSuccessStatusCode();
        var closed = await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), body, Cancel);

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, unpublished.StatusCode);
        Assert.EndsWith("not-published", (await JsonAsync(unpublished)).GetProperty("type").GetString(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Conflict, closed.StatusCode);
        Assert.EndsWith("closed", (await JsonAsync(closed)).GetProperty("type").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnotherOrganisation_NeitherReadsNorSendsResponses()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, owner, key) = await SetUpAsync(factory);
        using var _ = owner;
        using var __ = key;
        var sent = await JsonAsync(await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { answers = new object[] { new { variable = "SAT", value = "3" } } }, Cancel));
        var other = Guid.CreateVersion7();
        await SurveysApiTests.ScalarAsync(factory, $"""
            INSERT INTO tenant (id, name, slug, created_at) VALUES ('{other}', 'Acme Schweiz AG', 'acme-ch', now());
            INSERT INTO membership (id, tenant_id, user_id, role, created_at) SELECT gen_random_uuid(), '{other}', id, 'Owner', now() FROM app_user;
            """);
        (await owner.PutAsJsonAsync(Url("/api/app/session/tenant"), new { tenantId = other }, Cancel)).EnsureSuccessStatusCode();
        var (secret, ___) = await ApiKeysApiTests.CreateKeyAsync(owner, Writer);
        using var stranger = factory.CreateClient();
        stranger.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);

        var read = await stranger.GetAsync(Url($"/api/v1/surveys/{id}/responses/{sent.GetProperty("id").GetString()}"), Cancel);
        var send = await stranger.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/responses"), new { answers = new object[] { new { variable = "SAT", value = "3" } } }, Cancel);

        Assert.Equal((HttpStatusCode.NotFound, HttpStatusCode.NotFound), (read.StatusCode, send.StatusCode));
        Assert.EndsWith("survey-not-found", (await JsonAsync(send)).GetProperty("type").GetString(), StringComparison.Ordinal);
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM response WHERE survey_id = '{id}'"));
    }

    [Fact]
    public async Task WebhooksHear_APersonAdded_AResponseStarted_ItsPages_AndItsEnd()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, owner, key) = await SetUpAsync(factory);
        using var _ = owner;
        using var __ = key;
        var created = await key.PostAsJsonAsync(Url("/api/v1/webhooks"), new { url = "https://hr.acme.at/askwerk", events = NewEvents }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var webhookId = (await JsonAsync(created)).GetProperty("webhook").GetProperty("id").GetString();

        (await key.PostAsJsonAsync(Url($"/api/v1/surveys/{id}/participants"), new { send = false, participants = new object[] { new { externalId = "4711", name = "Erika Muster" } } }, Cancel)).EnsureSuccessStatusCode();
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en" }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1"), new { answers = new { q1 = new { number = 4 } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p2"), new { answers = new { q3 = new { option = "1" } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();
        await factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);
        var deliveries = await key.GetFromJsonAsync<JsonElement>(Url($"/api/v1/webhooks/{webhookId}/deliveries"), Cancel);
        var bodies = factory.Webhooks.Received.Select(received => JsonDocument.Parse(received.Body).RootElement).ToList();

        var events = deliveries.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("event").GetString()).ToList();
        Assert.Equal(1, events.Count(each => each == "participant.created"));
        Assert.Equal(1, events.Count(each => each == "response.started"));
        Assert.Equal(2, events.Count(each => each == "response.updated"));
        Assert.Equal(1, events.Count(each => each == "response.completed"));
        var person = bodies.Single(body => body.GetProperty("type").GetString() == "participant.created").GetProperty("data");
        Assert.Equal(("4711", id), (person.GetProperty("externalId").GetString(), person.GetProperty("surveyId").GetString()));
        var started = bodies.Single(body => body.GetProperty("type").GetString() == "response.started").GetProperty("data");
        Assert.False(started.TryGetProperty("answers", out var ___));
    }
}
