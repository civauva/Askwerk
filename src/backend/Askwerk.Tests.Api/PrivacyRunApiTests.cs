// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Api.App.Jobs;
using Askwerk.Tests.Integration;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// The privacy notice on the server (AWK-101): in "Must agree" nothing is stored before the agreement, in "May agree to
/// contact" the contact questions' answers are stored only with it, "Information only" stores nothing, and a respondent
/// can withdraw their own response.
/// </summary>
public sealed class PrivacyRunApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    private static JsonObject Text(string de, string en) => new() { ["de"] = de, ["en"] = en };

    private static readonly object Agreed = new { option = "agreed" };

    /// <summary>The runner's two-page survey with a privacy notice first on page 1; in contact mode the email (q4) is required.</summary>
    internal static JsonObject Definition(string mode)
    {
        var definition = RunnerApiTests.Definition();
        var notice = new JsonObject
        {
            ["id"] = "n",
            ["variable"] = "PRIVACY",
            ["type"] = "privacy",
            ["text"] = Text("Informationen zum Datenschutz", "Information on data protection"),
            ["notice"] = Text("Wir speichern Ihre Antworten.", "We store your answers."),
            ["required"] = mode == "required",
            ["privacy"] = new JsonObject { ["mode"] = mode, ["agree"] = Text("Ich stimme zu", "I agree") },
        };
        definition["pages"]![0]!["questions"]!.AsArray().Insert(0, notice);

        if (mode == "contact")
        {
            definition["pages"]![1]!["questions"]![1]!["required"] = true;
        }

        return definition;
    }

    private static async Task<string> PublishAsync(HttpClient owner, JsonObject definition)
    {
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();

        return id;
    }

    private static async Task<(string Id, HttpClient Respondent)> PublishedAsync(AskwerkApiFactory factory, string mode)
    {
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await PublishAsync(owner, Definition(mode));

        return (id, await factory.CreateReadyClientAsync());
    }

    private static Task<HttpResponseMessage> StartAsync(HttpClient client, string id, object? answers = null, string? token = null) =>
        client.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en", token, answers }, Cancel);

    private static Task<HttpResponseMessage> SavePageAsync(HttpClient client, string id, string page, object answers) =>
        client.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/{page}"), new { answers }, Cancel);

    /// <summary>Invites anna@acme.at to the survey and gives her personal link's token.</summary>
    private static async Task<string> InvitedAsync(AskwerkApiFactory factory, HttpClient owner, string id)
    {
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");
        factory.Emails.Sent.Clear();
        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = new[] { new { email = "anna@acme.at", name = "Anna Berger" } }, send = true }, Cancel)).EnsureSuccessStatusCode();
        await factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);

        return factory.Emails.Sent.Single().Message.Body.Split("?t=")[1][..32];
    }

    private static async Task<long> CountAsync(AskwerkApiFactory factory, string sql) => (long)(await SurveysApiTests.ScalarAsync(factory, sql))!;

    /// <summary>The question ids of the answers stored, sorted.</summary>
    private static async Task<string> StoredAsync(AskwerkApiFactory factory) =>
        (string?)await SurveysApiTests.ScalarAsync(factory, "SELECT string_agg(q.question_key, ',' ORDER BY q.question_key) FROM answer a JOIN survey_question q ON q.id = a.question_id") ?? "";

    [Fact]
    public async Task Start_MustAgree_WithoutAgreement_Is400AndStoresNothing()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "required");
        using var _ = respondent;

        var without = await StartAsync(respondent, id);
        var declined = await StartAsync(respondent, id, new { n = new { option = "no" } });

        Assert.Equal(HttpStatusCode.BadRequest, without.StatusCode);
        Assert.Equal("privacy-required", (await JsonAsync(without)).GetProperty("errors").GetProperty("n")[0].GetString());
        Assert.Equal(HttpStatusCode.BadRequest, declined.StatusCode);
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM answer"));
        Assert.False(without.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task Start_MustAgree_WithAgreement_CreatesResponseWithAgreed()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "required");
        using var _ = respondent;

        var started = await StartAsync(respondent, id, new { n = Agreed });
        var opened = await respondent.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{id}"), Cancel);

        Assert.Equal(HttpStatusCode.Created, started.StatusCode);
        Assert.Equal("agreed", (await JsonAsync(started)).GetProperty("answers").GetProperty("n").GetProperty("option").GetString());
        Assert.Equal("agreed", opened.GetProperty("response").GetProperty("answers").GetProperty("n").GetProperty("option").GetString());
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response"));
        Assert.Equal("n", await StoredAsync(factory));
    }

    [Fact]
    public async Task Start_MustAgree_ResumedResponse_KeepsAgreement()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await PublishAsync(owner, Definition("required"));
        var token = await InvitedAsync(factory, owner, id);
        using var phone = await factory.CreateReadyClientAsync();
        using var laptop = await factory.CreateReadyClientAsync();

        (await StartAsync(phone, id, new { n = Agreed }, token)).EnsureSuccessStatusCode();
        (await phone.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1?t={token}"), new { answers = new { n = Agreed, q1 = new { number = 4 } } }, Cancel)).EnsureSuccessStatusCode();
        var opened = await laptop.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{id}?t={token}"), Cancel);
        var resumed = await StartAsync(laptop, id, token: token);

        Assert.Equal("agreed", opened.GetProperty("response").GetProperty("answers").GetProperty("n").GetProperty("option").GetString());
        Assert.Equal(HttpStatusCode.OK, resumed.StatusCode);
        var body = await JsonAsync(resumed);
        Assert.Equal(("p2", "agreed"), (body.GetProperty("pageId").GetString(), body.GetProperty("answers").GetProperty("n").GetProperty("option").GetString()));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response"));
    }

    [Fact]
    public async Task Start_MustAgree_WithEmailAnswer_Is400()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "required");
        using var _ = respondent;

        var started = await StartAsync(respondent, id, new { n = Agreed, q1 = new { number = 3 } });

        Assert.Equal(HttpStatusCode.BadRequest, started.StatusCode);
        Assert.Equal("answer-in-email-privacy", (await JsonAsync(started)).GetProperty("errors").GetProperty("q1")[0].GetString());
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response"));
    }

    [Fact]
    public async Task Start_InformNotice_RefusesAnAnswerToIt()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "inform");
        using var _ = respondent;

        var withAnswer = await StartAsync(respondent, id, new { n = Agreed });
        var plain = await StartAsync(respondent, id);

        Assert.Equal(HttpStatusCode.BadRequest, withAnswer.StatusCode);
        Assert.Equal(HttpStatusCode.Created, plain.StatusCode);
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM answer"));
    }

    [Fact]
    public async Task SavePage_InformNotice_StoresNoAnswer()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "inform");
        using var _ = respondent;
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();

        var saved = await SavePageAsync(respondent, id, "p1", new { n = Agreed, q1 = new { number = 4 } });

        Assert.Equal(HttpStatusCode.NoContent, saved.StatusCode);
        Assert.Equal("q1", await StoredAsync(factory));
    }

    [Fact]
    public async Task SavePage_ContactNotAgreed_StoresNoContactAnswers()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "contact");
        using var _ = respondent;
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();

        var first = await SavePageAsync(respondent, id, "p1", new { q1 = new { number = 4 } });
        var second = await SavePageAsync(respondent, id, "p2", new { q3 = new { option = "1" }, q4 = new { text = "anna@acme.at" } });

        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NoContent), (first.StatusCode, second.StatusCode));
        Assert.Equal("q1,q3", await StoredAsync(factory));
    }

    [Fact]
    public async Task SavePage_ContactAgreed_StoresTheAgreementAndTheContactAnswers()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "contact");
        using var _ = respondent;
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();

        (await SavePageAsync(respondent, id, "p1", new { n = Agreed, q1 = new { number = 4 } })).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p2", new { q3 = new { option = "1" }, q4 = new { text = "anna@acme.at" } })).EnsureSuccessStatusCode();

        Assert.Equal("n,q1,q3,q4", await StoredAsync(factory));
    }

    [Fact]
    public async Task SavePage_ContactAgreedThenWithdrawn_RemovesContactAnswersOnLaterPages()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "contact");
        using var _ = respondent;
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p1", new { n = Agreed, q1 = new { number = 4 } })).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p2", new { q3 = new { option = "1" }, q4 = new { text = "anna@acme.at" } })).EnsureSuccessStatusCode();

        var withdrawn = await SavePageAsync(respondent, id, "p1", new { q1 = new { number = 4 } });

        Assert.Equal(HttpStatusCode.NoContent, withdrawn.StatusCode);
        Assert.Equal("q1,q3", await StoredAsync(factory));
    }

    [Fact]
    public async Task Complete_ContactModeWithoutAgreement_IgnoresRequiredContactQuestion()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "contact");
        using var _ = respondent;
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p1", new { q1 = new { number = 4 } })).EnsureSuccessStatusCode();

        var second = await SavePageAsync(respondent, id, "p2", new { q3 = new { option = "1" } });
        var completed = await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel);

        Assert.Equal(HttpStatusCode.NoContent, second.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, completed.StatusCode);
    }

    [Theory]
    [InlineData("inform")]
    [InlineData("contact")]
    public async Task Complete_NoticeMarkedRequired_CompletesWithoutAgreement(string mode)
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        // An older or hand-written definition may carry "required": true on the notice; only the mode decides about agreement.
        var definition = Definition(mode);
        definition["pages"]![0]!["questions"]![0]!["required"] = true;
        var id = await PublishAsync(owner, definition);
        using var respondent = await factory.CreateReadyClientAsync();
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p1", new { q1 = new { number = 4 } })).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p2", new { q3 = new { option = "1" } })).EnsureSuccessStatusCode();

        var completed = await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel);

        Assert.Equal(HttpStatusCode.NoContent, completed.StatusCode);
    }

    [Fact]
    public async Task SavePage_AgreementWithOtherFields_Is400AndStoresNothing()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "contact");
        using var _ = respondent;
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();

        var saved = await SavePageAsync(respondent, id, "p1", new { n = new { option = "agreed", text = "anything", number = 3 }, q1 = new { number = 4 } });

        Assert.Equal(HttpStatusCode.BadRequest, saved.StatusCode);
        Assert.Equal("answer-invalid", (await JsonAsync(saved)).GetProperty("errors").GetProperty("n")[0].GetString());
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM answer"));
    }

    [Fact]
    public async Task Withdraw_DeletesOwnResponse_204()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "required");
        using var _ = respondent;
        (await StartAsync(respondent, id, new { n = Agreed })).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p1", new { n = Agreed, q1 = new { number = 4 } })).EnsureSuccessStatusCode();

        var withdrawn = await respondent.DeleteAsync(Url($"/api/app/run/{id}/response"), Cancel);
        var again = await respondent.DeleteAsync(Url($"/api/app/run/{id}/response"), Cancel);
        var opened = await respondent.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{id}"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, withdrawn.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
        Assert.Equal(JsonValueKind.Null, opened.GetProperty("response").ValueKind);
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM answer"));
        var logged = Assert.Single(factory.Logs.Records, record => record.Message.Contains("run.response-withdrawn", StringComparison.Ordinal));
        Assert.Equal(id, logged.State["SurveyId"]?.ToString());
        Assert.Equal(["SurveyId", "{OriginalFormat}"], logged.State.Keys.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task Withdraw_OtherSurveysResponse_404()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var answered = await PublishAsync(owner, Definition("required"));
        var other = await PublishAsync(owner, Definition("required"));
        using var respondent = await factory.CreateReadyClientAsync();
        (await StartAsync(respondent, answered, new { n = Agreed })).EnsureSuccessStatusCode();

        var withdrawn = await respondent.DeleteAsync(Url($"/api/app/run/{other}/response"), Cancel);

        Assert.Equal(HttpStatusCode.NotFound, withdrawn.StatusCode);
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response"));
    }

    [Fact]
    public async Task SavePage_ContactNotAgreed_APageOffTheWay_StoresNoContactAnswer()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        // The survey ends after p1 when q1 is 5, so p2 (with the email q4) is off the way; a crafted PUT goes there anyway.
        var definition = Definition("contact");
        definition["pages"]![0]!["after"] = new JsonObject { ["when"] = new JsonObject { ["match"] = "all", ["conditions"] = new JsonArray(new JsonObject { ["question"] = "q1", ["op"] = "is", ["number"] = 5 }) }, ["end"] = true };
        var id = await PublishAsync(owner, definition);
        using var respondent = await factory.CreateReadyClientAsync();
        (await StartAsync(respondent, id)).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p1", new { q1 = new { number = 5 } })).EnsureSuccessStatusCode();

        var offTheWay = await SavePageAsync(respondent, id, "p2", new { q3 = new { option = "1" }, q4 = new { text = "anna@acme.at" } });

        Assert.Equal(HttpStatusCode.NoContent, offTheWay.StatusCode);
        Assert.Equal("q1,q3", await StoredAsync(factory));
    }

    [Fact]
    public async Task Withdraw_AnotherSurveysParticipantToken_404_AndNothingDeleted()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var answered = await PublishAsync(owner, Definition("required"));
        var other = await PublishAsync(owner, Definition("required"));
        var token = await InvitedAsync(factory, owner, answered);
        using var phone = await factory.CreateReadyClientAsync();
        using var laptop = await factory.CreateReadyClientAsync();
        (await StartAsync(phone, answered, new { n = Agreed }, token)).EnsureSuccessStatusCode();

        var withdrawn = await laptop.DeleteAsync(Url($"/api/app/run/{other}/response?t={token}"), Cancel);

        Assert.Equal(HttpStatusCode.NotFound, withdrawn.StatusCode);
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response"));
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM answer"));
    }

    [Fact]
    public async Task Withdraw_PersonalLinkOnASecondDevice_DeletesTheResponse_204()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await PublishAsync(owner, Definition("required"));
        var token = await InvitedAsync(factory, owner, id);
        using var phone = await factory.CreateReadyClientAsync();
        using var laptop = await factory.CreateReadyClientAsync();
        (await StartAsync(phone, id, new { n = Agreed }, token)).EnsureSuccessStatusCode();
        (await phone.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1?t={token}"), new { answers = new { n = Agreed, q1 = new { number = 4 } } }, Cancel)).EnsureSuccessStatusCode();

        var withdrawn = await laptop.DeleteAsync(Url($"/api/app/run/{id}/response?t={token}"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, withdrawn.StatusCode);
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM answer"));
    }

    [Fact]
    public async Task Withdraw_ACompletedResponse_IsRefused()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (id, respondent) = await PublishedAsync(factory, "required");
        using var _ = respondent;
        (await StartAsync(respondent, id, new { n = Agreed })).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p1", new { n = Agreed, q1 = new { number = 4 } })).EnsureSuccessStatusCode();
        (await SavePageAsync(respondent, id, "p2", new { q3 = new { option = "1" } })).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();

        var withdrawn = await respondent.DeleteAsync(Url($"/api/app/run/{id}/response"), Cancel);

        Assert.Equal(HttpStatusCode.Conflict, withdrawn.StatusCode);
        Assert.Equal("already-completed", (await JsonAsync(withdrawn)).GetProperty("code").GetString());
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM response"));
    }
}
