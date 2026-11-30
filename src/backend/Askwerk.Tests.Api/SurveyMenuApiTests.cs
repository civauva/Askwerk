// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// The survey's menu and bar (AWK-29, W17): rename, duplicate, close for responses and reopen, archive, and the
/// summary the bar and the tabs show. Editors change; everyone in the organisation reads the summary.
/// </summary>
public sealed class SurveyMenuApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    private static Task<long> AuditCountAsync(AskwerkApiFactory factory, string action) =>
        SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM audit_log WHERE action = '{action}'").ContinueWith(task => (long)task.Result!, TaskScheduler.Default);

    [Fact]
    public async Task Summary_GivesTheBarItsStatusAndTheTabsTheirCounts()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;

        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);

        Assert.Equal(("Customer satisfaction 2026", "published", 1), (summary.GetProperty("title").GetString(), summary.GetProperty("status").GetString(), summary.GetProperty("publishedVersion").GetInt32()));
        Assert.Equal((3, 0), (summary.GetProperty("responses").GetInt32(), summary.GetProperty("participants").GetInt32()));
        Assert.False(summary.GetProperty("hasChanges").GetBoolean());
    }

    [Fact]
    public async Task Summary_SaysWhenTheVersionNowPublishedWasPublished_AndNothingForADraft()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        var draftId = await SurveysApiTests.CreateSurveyAsync(owner);

        var published = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);
        var draft = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{draftId}/summary"), Cancel);
        var stored = (DateTime)(await SurveysApiTests.ScalarAsync(factory, $"SELECT published_at FROM survey_version WHERE survey_id = '{id}' AND number = 1"))!;

        Assert.Equal(new DateTimeOffset(stored, TimeSpan.Zero), published.GetProperty("publishedAt").GetDateTimeOffset());
        Assert.Equal(JsonValueKind.Null, draft.GetProperty("publishedAt").ValueKind);
    }

    [Fact]
    public async Task Rename_ChangesTheTitle_AndRefusesAnEmptyOne()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);

        var renamed = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/title"), new { title = "  Employee pulse Q4 " }, Cancel);
        var empty = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/title"), new { title = " " }, Cancel);
        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, renamed.StatusCode);
        Assert.Equal("title-required", (await JsonAsync(empty)).GetProperty("errors").GetProperty("title")[0].GetString());
        Assert.Equal("Employee pulse Q4", summary.GetProperty("title").GetString());
        Assert.Equal(1L, await AuditCountAsync(factory, "survey.renamed"));
    }

    [Fact]
    public async Task Duplicate_CopiesTheDraftIntoANewDraft()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;

        var copied = await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/duplicate"), new { title = "Copy of Customer satisfaction 2026" }, Cancel);
        var copyId = (await JsonAsync(copied)).GetProperty("id").GetString();
        var draft = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{copyId}/draft"), Cancel);
        var original = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/draft"), Cancel);
        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{copyId}/summary"), Cancel);

        Assert.Equal(HttpStatusCode.Created, copied.StatusCode);
        Assert.Equal(original.GetProperty("definition").GetProperty("pages").GetRawText(), draft.GetProperty("definition").GetProperty("pages").GetRawText());
        Assert.Equal(("Copy of Customer satisfaction 2026", "draft", 0), (summary.GetProperty("title").GetString(), summary.GetProperty("status").GetString(), summary.GetProperty("responses").GetInt32()));
        Assert.Equal(1L, await AuditCountAsync(factory, "survey.duplicated"));
    }

    [Fact]
    public async Task Close_StopsResponses_AndReopenTakesThemAgain()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        using var respondent = await factory.CreateReadyClientAsync();

        var closed = await owner.PostAsync(Url($"/api/app/surveys/{id}/close"), null, Cancel);
        var whileClosed = await respondent.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{id}"), Cancel);
        var reopened = await owner.PostAsync(Url($"/api/app/surveys/{id}/reopen"), null, Cancel);
        var afterwards = await respondent.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{id}"), Cancel);

        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NoContent), (closed.StatusCode, reopened.StatusCode));
        Assert.Equal("closed", whileClosed.GetProperty("survey").GetProperty("state").GetString());
        Assert.Equal("open", afterwards.GetProperty("survey").GetProperty("state").GetString());
        Assert.Equal((1L, 1L), (await AuditCountAsync(factory, "survey.closed"), await AuditCountAsync(factory, "survey.reopened")));
    }

    [Fact]
    public async Task Summary_SaysWhoPublishedClosedAndArchived_FromTheAuditLog()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;

        var open = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/close"), null, Cancel)).EnsureSuccessStatusCode();
        var closed = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel)).EnsureSuccessStatusCode();
        var archived = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);

        var name = open.GetProperty("publishedBy").GetString();
        Assert.False(string.IsNullOrWhiteSpace(name));
        Assert.Equal(JsonValueKind.Null, open.GetProperty("closed").ValueKind);
        Assert.Equal(name, closed.GetProperty("closed").GetProperty("by").GetString());
        Assert.True(closed.GetProperty("closed").GetProperty("at").GetDateTimeOffset() > DateTimeOffset.UtcNow.AddMinutes(-5));
        Assert.Equal(name, archived.GetProperty("archived").GetProperty("by").GetString());
    }

    [Fact]
    public async Task Close_BeforePublishing_IsRefused()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);

        var closed = await owner.PostAsync(Url($"/api/app/surveys/{id}/close"), null, Cancel);

        Assert.Equal(HttpStatusCode.Conflict, closed.StatusCode);
        Assert.Equal("not-published", (await JsonAsync(closed)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Archive_TakesTheSurveyOutOfTheList()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);

        var archived = await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel);
        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, archived.StatusCode);
        Assert.Equal(0, list.GetProperty("items").GetArrayLength());
        Assert.Equal(1L, await AuditCountAsync(factory, "survey.archived"));
    }

    [Fact]
    public async Task Archived_IsListedAndFoundUnderArchived_AndCounted()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel)).EnsureSuccessStatusCode();

        var archived = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?status=archived&search=satisf"), Cancel);
        var missed = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys?status=archived&search=harbour"), Cancel);

        Assert.Equal(id.ToString(), Assert.Single(archived.GetProperty("items").EnumerateArray()).GetProperty("id").GetString());
        Assert.Equal((1, 0), (archived.GetProperty("counts").GetProperty("archived").GetInt32(), archived.GetProperty("counts").GetProperty("all").GetInt32()));
        Assert.Equal(0, missed.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task Restore_BringsAPublishedSurveyBackClosed_WithAnAuditEntry()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel)).EnsureSuccessStatusCode();

        var restored = await owner.PostAsync(Url($"/api/app/surveys/{id}/restore"), null, Cancel);
        var again = await owner.PostAsync(Url($"/api/app/surveys/{id}/restore"), null, Cancel);
        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);
        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/surveys"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, restored.StatusCode);
        Assert.Equal((HttpStatusCode.Conflict, "not-archived"), (again.StatusCode, (await JsonAsync(again)).GetProperty("code").GetString()));
        Assert.Equal("closed", summary.GetProperty("status").GetString());
        Assert.Equal(1, list.GetProperty("items").GetArrayLength());
        Assert.Equal(1L, await AuditCountAsync(factory, "survey.restored"));
    }

    [Fact]
    public async Task Restore_ADraft_BringsItBackAsDraft_AndViewersMayNot()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel)).EnsureSuccessStatusCode();
        await SurveysApiTests.ScalarAsync(factory, "UPDATE membership SET role = 'Viewer'");

        var refused = await owner.PostAsync(Url($"/api/app/surveys/{id}/restore"), null, Cancel);
        await SurveysApiTests.ScalarAsync(factory, "UPDATE membership SET role = 'Owner'");
        var restored = await owner.PostAsync(Url($"/api/app/surveys/{id}/restore"), null, Cancel);
        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);

        Assert.Equal((HttpStatusCode.Forbidden, HttpStatusCode.NoContent), (refused.StatusCode, restored.StatusCode));
        Assert.Equal("draft", summary.GetProperty("status").GetString());
    }

    [Fact]
    public async Task Archived_RefusesEveryChange_WithArchived()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel)).EnsureSuccessStatusCode();
        var someone = Guid.NewGuid();

        HttpResponseMessage[] changes =
        [
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/title"), new { title = "Harbour survey" }, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel),
            await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel),
            await owner.PostAsync(Url($"/api/app/surveys/{id}/close"), null, Cancel),
            await owner.PostAsync(Url($"/api/app/surveys/{id}/reopen"), null, Cancel),
            await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/closing-date"), new { closesAt = "2031-10-31T18:00" }, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/one-response"), new { on = false }, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/theme"), new { themeId = (Guid?)null }, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/look"), new { tokens = new { }, lookBase = "preset:konfetti" }, Cancel),
            await owner.DeleteAsync(Url($"/api/app/surveys/{id}/look"), Cancel),
            await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/approvals"), new { note = "Fine" }, Cancel),
            await owner.DeleteAsync(Url($"/api/app/surveys/{id}/approvals/{someone}"), Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/embed-origins"), new { origins = Array.Empty<string>() }, Cancel),
            await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = new[] { new { email = "mira@example.org" } }, send = false }, Cancel),
            await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/participants/remind"), new { participantIds = Array.Empty<Guid>() }, Cancel),
            await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/participants/remove"), new { participantIds = new[] { someone } }, Cancel),
            await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/participants/resend"), new { participantIds = new[] { someone } }, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/participants/{someone}"), new { email = "mira@example.org" }, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/participants/{someone}/reminders"), new { off = true }, Cancel),
            await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/reminders"), new { on = true, days = 3, max = 2 }, Cancel),
        ];

        foreach (var change in changes)
        {
            Assert.Equal((HttpStatusCode.Conflict, "archived"), (change.StatusCode, (await JsonAsync(change)).GetProperty("code").GetString()));
        }

        var summary = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/summary"), Cancel);
        Assert.Equal(("Customer satisfaction 2026", "archived"), (summary.GetProperty("title").GetString(), summary.GetProperty("status").GetString()));
        Assert.Equal(1L, await AuditCountAsync(factory, "survey.archived"));
    }

    [Fact]
    public async Task Archived_IsStillRead_AndDuplicated_IntoAnEditableDraft()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel)).EnsureSuccessStatusCode();

        var draft = await owner.GetAsync(Url($"/api/app/surveys/{id}/draft"), Cancel);
        var results = await owner.GetAsync(Url($"/api/app/surveys/{id}/results"), Cancel);
        var copied = await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/duplicate"), new { title = "Harbour survey" }, Cancel);
        var copyId = (await JsonAsync(copied)).GetProperty("id").GetString();
        var renamed = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{copyId}/title"), new { title = "Harbour survey 2031" }, Cancel);

        Assert.Equal((HttpStatusCode.OK, HttpStatusCode.OK), (draft.StatusCode, results.StatusCode));
        Assert.Equal((HttpStatusCode.Created, HttpStatusCode.NoContent), (copied.StatusCode, renamed.StatusCode));
    }

    [Fact]
    public async Task Viewers_ReadTheSummary_ButDoNotChangeTheSurvey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        await SurveysApiTests.ScalarAsync(factory, "UPDATE membership SET role = 'Viewer'");

        var summary = await owner.GetAsync(Url($"/api/app/surveys/{id}/summary"), Cancel);
        var renamed = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/title"), new { title = "Mine" }, Cancel);
        var copied = await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/duplicate"), new { title = "Mine" }, Cancel);
        var closed = await owner.PostAsync(Url($"/api/app/surveys/{id}/close"), null, Cancel);
        var archived = await owner.PostAsync(Url($"/api/app/surveys/{id}/archive"), null, Cancel);

        Assert.Equal(HttpStatusCode.OK, summary.StatusCode);
        Assert.Equal([HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden], [renamed.StatusCode, copied.StatusCode, closed.StatusCode, archived.StatusCode]);
    }
}
