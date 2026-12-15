// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Api.App.Jobs;
using Askwerk.Api.App.Privacy;
using Askwerk.Application.Storage;
using Askwerk.Tests.Integration;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// Privacy (W65, AWK-113): an organisation keeps responses for a set time and a nightly job deletes older ones with
/// their files; staff erase one person's data on request, and the audit log keeps only how much; an anonymous survey
/// stores no link between a response and a person, and its switch locks with the first response.
/// </summary>
public sealed class PrivacyApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static JsonObject Text(string de, string en) => new() { ["de"] = de, ["en"] = en };

    /// <summary>One page: a note and an optional file.</summary>
    private static JsonObject Definition() => new()
    {
        ["schemaVersion"] = 1,
        ["languages"] = new JsonArray("de", "en"),
        ["defaultLanguage"] = "en",
        ["pages"] = new JsonArray(
            new JsonObject
            {
                ["id"] = "p1",
                ["questions"] = new JsonArray(
                    new JsonObject { ["id"] = "q1", ["variable"] = "NOTE", ["type"] = "short-text", ["text"] = Text("Anmerkung", "Note"), ["required"] = false },
                    new JsonObject
                    {
                        ["id"] = "q2",
                        ["variable"] = "RECEIPT",
                        ["type"] = "file",
                        ["text"] = Text("Beleg", "Receipt"),
                        ["required"] = false,
                        ["upload"] = new JsonObject { ["kinds"] = new JsonArray("pdf"), ["count"] = 1 },
                    }),
            }),
    };

    private static async Task<(HttpClient Owner, string Id)> PublishedAsync(AskwerkApiFactory factory)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner, "Customer satisfaction 2027");
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");

        return (owner, id);
    }

    /// <summary>Answers the survey in a new browser, with a PDF when asked, and finishes.</summary>
    private static async Task AnswerAsync(AskwerkApiFactory factory, string id, string note, bool file = false, string? token = null)
    {
        using var respondent = await factory.CreateReadyClientAsync();
        var query = token is null ? "" : $"?t={token}";
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en", token }, Cancel)).EnsureSuccessStatusCode();
        object answers = new { q1 = new { text = note } };

        if (file)
        {
            var content = new MultipartFormDataContent();
            var bytes = new ByteArrayContent("%PDF-1.4\n%receipt\n"u8.ToArray());
            bytes.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
            content.Add(bytes, "file", "receipt.pdf");
            content.Add(new StringContent("q2"), "question");
            var uploaded = await (await respondent.PostAsync(Url($"/api/app/run/{id}/response/files{query}"), content, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
            answers = new { q1 = new { text = note }, q2 = new { files = new[] { new { id = uploaded.GetProperty("id").GetString(), name = "receipt.pdf", size = 18 } } } };
        }

        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1{query}"), new { answers }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete{query}"), null, Cancel)).EnsureSuccessStatusCode();
    }

    private static async Task<long> CountAsync(AskwerkApiFactory factory, string sql) => (long)(await SurveysApiTests.ScalarAsync(factory, sql))!;

    private static async Task<string> InviteAsync(AskwerkApiFactory factory, HttpClient owner, string id, string email, string externalId, string name = "Lena Gruber")
    {
        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = new[] { new { email, name, language = "en", externalId } } }, Cancel)).EnsureSuccessStatusCode();
        await factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);

        return factory.Emails.Sent.Last(sent => sent.Message.To == email).Message.Body.Split("?t=")[1][..32];
    }

    [Fact]
    public async Task KeepResponses_OwnersSetIt_SeeWhatGoes_AndTheNightDeletesOlderResponsesWithTheirFiles()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        var (admin, _) = await MembersApiTests.JoinedAsync(factory, owner, "ben@acme.at", "admin");
        using var __ = admin;
        await AuditLogApiTests.TwoFactorAsync(admin);
        await AnswerAsync(factory, id, "old", file: true);
        await AnswerAsync(factory, id, "new");
        await SurveysApiTests.ScalarAsync(factory, "UPDATE response SET completed_at = now() - interval '13 months', updated_at = now() - interval '13 months' WHERE id IN (SELECT response_id FROM response_file)");
        var key = (string)(await SurveysApiTests.ScalarAsync(factory, "SELECT storage_key FROM response_file"))!;

        var byAdmin = await admin.PutAsJsonAsync(Url("/api/app/organisation/privacy"), new { keepMonths = 12 }, Cancel);
        var odd = await owner.PutAsJsonAsync(Url("/api/app/organisation/privacy"), new { keepMonths = 5 }, Cancel);
        var preview = await (await owner.PostAsJsonAsync(Url("/api/app/organisation/privacy/preview"), new { keepMonths = 12 }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var set = await owner.PutAsJsonAsync(Url("/api/app/organisation/privacy"), new { keepMonths = 12 }, Cancel);
        var organisation = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/organisation"), Cancel);
        var retention = factory.Services.GetRequiredService<ResponseRetention>();
        var deleted = await retention.PurgeAsync(Cancel);
        var again = await retention.PurgeAsync(Cancel);

        Assert.Equal((HttpStatusCode.Forbidden, HttpStatusCode.BadRequest, HttpStatusCode.NoContent), (byAdmin.StatusCode, odd.StatusCode, set.StatusCode));
        Assert.Equal((1, 1, 1), (preview.GetProperty("responses").GetInt32(), preview.GetProperty("surveys").GetInt32(), preview.GetProperty("files").GetInt32()));
        Assert.Equal(12, organisation.GetProperty("keepResponsesMonths").GetInt32());
        Assert.Equal((1, 0), (deleted, again));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response_file"));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM answer"));
        Assert.Null(factory.Services.GetRequiredService<IFileStorage>().OpenRead(key));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'organisation.retention-changed'"));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'responses.purged' AND actor_kind = 'Job' AND actor_id = 'response-retention'"));
    }

    [Fact]
    public async Task ErasingAPerson_FindsEveryResponseByEmailOrExternalId_AndTheLogKeepsOnlyCounts()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        var (editor, _) = await MembersApiTests.JoinedAsync(factory, owner, "cleo@acme.at", "editor", "Cleo Novak");
        using var __ = editor;
        var token = await InviteAsync(factory, owner, id, "lena@acme.at", "CRM-10442");
        await InviteAsync(factory, owner, id, "sarah@acme.at", "CRM-11003", "Sarah Novak");
        await AnswerAsync(factory, id, "invited", file: true, token: token);
        await AnswerAsync(factory, id, "from her app");
        await AnswerAsync(factory, id, "someone else");
        await SurveysApiTests.ScalarAsync(factory, "UPDATE response SET respondent_external_id = 'CRM-10442', respondent_email = 'lena@acme.at' WHERE id = (SELECT response_id FROM answer WHERE text_value = 'from her app')");

        var forbidden = await editor.PostAsJsonAsync(Url("/api/app/privacy/erase/preview"), new { who = "lena@acme.at" }, Cancel);
        var found = await (await owner.PostAsJsonAsync(Url("/api/app/privacy/erase/preview"), new { who = " LENA@acme.at " }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var erased = await (await owner.PostAsJsonAsync(Url("/api/app/privacy/erase"), new { who = "CRM-10442", removePerson = true }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var after = await (await owner.PostAsJsonAsync(Url("/api/app/privacy/erase/preview"), new { who = "lena@acme.at" }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var log = (string)(await SurveysApiTests.ScalarAsync(factory, "SELECT diff FROM audit_log WHERE action = 'privacy.person-erased'"))!;

        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        Assert.Equal("Lena Gruber", found.GetProperty("person").GetProperty("name").GetString());
        var survey = Assert.Single(found.GetProperty("surveys").EnumerateArray());
        Assert.Equal(("Customer satisfaction 2027", 2, 1), (survey.GetProperty("title").GetString(), survey.GetProperty("responses").GetInt32(), survey.GetProperty("files").GetInt32()));
        Assert.Equal(1, found.GetProperty("invitations").GetInt32());
        Assert.Equal((2, 1, 1), (erased.GetProperty("responses").GetInt32(), erased.GetProperty("files").GetInt32(), erased.GetProperty("invitations").GetInt32()));
        Assert.Equal(JsonValueKind.Null, after.GetProperty("person").ValueKind);
        Assert.Empty(after.GetProperty("surveys").EnumerateArray());
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response_file"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM participant WHERE email = 'lena@acme.at'"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM contact WHERE email = 'lena@acme.at'"));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM participant WHERE email = 'sarah@acme.at'"));
        Assert.DoesNotContain("lena", log, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("10442", log, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnAnonymousSurvey_KeepsNoLinkToThePerson_StopsTheirReminders_AndLocksWithTheFirstResponse()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        var token = await InviteAsync(factory, owner, id, "lena@acme.at", "CRM-10442");

        var on = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/anonymous"), new { on = true }, Cancel);
        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);
        using var browser = await factory.CreateReadyClientAsync();
        var run = await browser.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{id}?t={token}"), Cancel);
        await AnswerAsync(factory, id, "honest feedback", token: token);
        using var again = await factory.CreateReadyClientAsync();
        var second = await again.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en", token }, Cancel);
        var off = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/anonymous"), new { on = false }, Cancel);
        var people = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, on.StatusCode);
        Assert.True(summary.GetProperty("anonymous").GetBoolean());
        Assert.True(run.GetProperty("survey").GetProperty("anonymous").GetBoolean());
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response WHERE participant_id IS NOT NULL OR respondent_external_id IS NOT NULL OR respondent_email IS NOT NULL"));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response WHERE status = 'complete'"));
        Assert.True((bool)(await SurveysApiTests.ScalarAsync(factory, "SELECT answered FROM participant WHERE email = 'lena@acme.at'"))!);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, off.StatusCode);
        Assert.Contains("anonymous-locked", await off.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
        Assert.Contains(people.GetProperty("items").EnumerateArray(), person => person.GetProperty("email").GetString() == "lena@acme.at" && person.GetProperty("status").GetString() == "answered");
    }
}
