// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Askwerk.Api.App.Jobs;
using Askwerk.Tests.Integration;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// The two ways a lead system exchanges people and answers with Askwerk, end to end (AWK-124). Stream 1: the lead
/// system makes the tokens and hands over a list with its IDs and tokens, uploaded in the browser or fetched from SFTP.
/// Stream 2: it sends people by API, Askwerk makes the tokens and either emails the people or puts a list with the
/// tokens on the mail provider's SFTP. Every stream ends the same way: the person opens their link, answers, the lead
/// system gets a webhook and reads the answer with its own ID from the responses API.
/// </summary>
public sealed class LeadSystemStreamsApiTests(PostgresServer server)
{
    private static readonly string[] Scopes = ["surveys:read", "responses:read", "participants:write", "webhooks:manage"];
    private static readonly string[] Completed = ["response.completed"];

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static Task RunJobsAsync(AskwerkApiFactory factory) => factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);

    /// <summary>A published survey, the lead system's API key and its webhook for completed answers.</summary>
    private static async Task<(HttpClient Owner, HttpClient LeadSystem, string SurveyId, string Code)> ConnectedAsync(AskwerkApiFactory factory)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, Scopes);
        var leadSystem = factory.CreateClient();
        leadSystem.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        var webhook = await leadSystem.PostAsJsonAsync(Url("/api/v1/webhooks"), new { url = "https://crm.acme.at/askwerk", events = Completed }, Cancel);
        Assert.Equal(HttpStatusCode.Created, webhook.StatusCode);
        var code = (string)(await SurveysApiTests.ScalarAsync(factory, $"SELECT code FROM survey WHERE id = '{id}'"))!;

        return (owner, leadSystem, id, code);
    }

    private static async Task SmtpAsync(AskwerkApiFactory factory) =>
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");

    /// <summary>The token of a link …/s/{code}?t={token}, after checking it points to the survey.</summary>
    private static string TokenOf(string link, string code)
    {
        Assert.Contains($"/s/{code}?t=", link, StringComparison.Ordinal);

        return link[(link.IndexOf("?t=", StringComparison.Ordinal) + 3)..];
    }

    /// <summary>The person opens their link and answers, as the survey page does.</summary>
    private static async Task AnswerAsync(AskwerkApiFactory factory, string surveyId, string token, int satisfied)
    {
        using var respondent = await factory.CreateReadyClientAsync();
        var opened = await respondent.GetAsync(Url($"/api/app/run/{surveyId}?t={token}"), Cancel);
        Assert.Equal(HttpStatusCode.OK, opened.StatusCode);
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{surveyId}/response"), new { language = "en", token }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p1?t={token}"), new { answers = new { q1 = new { number = satisfied } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p2?t={token}"), new { answers = new { q3 = new { option = "1" } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{surveyId}/response/complete?t={token}"), null, Cancel)).EnsureSuccessStatusCode();
    }

    /// <summary>
    /// What the lead system sees afterwards: one webhook per completed answer, and each response in the responses API
    /// with the person's External ID, keyed by the webhook's response ID.
    /// </summary>
    private static async Task<Dictionary<string, JsonElement>> AnswersBackAsync(AskwerkApiFactory factory, HttpClient leadSystem, string surveyId, int expected)
    {
        await RunJobsAsync(factory);
        var events = factory.Webhooks.Received.Select(item => JsonDocument.Parse(item.Body).RootElement).ToList();
        Assert.Equal(expected, events.Count);
        Assert.All(events, item => Assert.Equal(("response.completed", surveyId), (item.GetProperty("type").GetString(), item.GetProperty("data").GetProperty("surveyId").GetString())));
        var page = await leadSystem.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/responses?since=0"), Cancel);
        var responses = page.GetProperty("items").EnumerateArray().ToDictionary(item => item.GetProperty("id").GetString()!);
        Assert.Equal(events.Select(item => item.GetProperty("data").GetProperty("responseId").GetString()!).Order(StringComparer.Ordinal), responses.Keys.Order(StringComparer.Ordinal));

        return responses.Values.ToDictionary(item => item.GetProperty("participant").GetProperty("externalId").GetString()!);
    }

    [Fact]
    public async Task Stream1_AListWithTheLeadSystemsTokens_UploadedInTheBrowser_OpensTheSurveyAndComesBackWithItsIds()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId, code) = await ConnectedAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;
        // The browser dialog needs an email column (W59); the token is the lead system's, from the list.
        var list = "Personennummer;Vorname;Nachname;E-Mail;Token\r\n100482;Anna;Berger;anna@acme.at;AX-2026-100482\r\n100517;Josef;Huber;josef@acme.at;AX-2026-100517\r\n";

        // Participants → Add people → a file: the page reads the table and guesses each column, maps the rows to people
        // by those guesses, checks them, then invites who is new, without sending emails.
        using var file = new MultipartFormDataContent { { new ByteArrayContent(Encoding.UTF8.GetBytes(list)), "file", "letters.csv" } };
        var table = await (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/participants/table"), file, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var guesses = table.GetProperty("guesses").EnumerateArray().Select(guess => guess.GetString()!).ToList();
        var mapped = table.GetProperty("rows").EnumerateArray().Select(row => guesses.Zip(row.EnumerateArray().Select(cell => cell.GetString()!)).ToDictionary(pair => pair.First, pair => pair.Second)).ToList();
        var check = await (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{surveyId}/participants/check-people"), new { people = mapped }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var invited = await owner.PostAsJsonAsync(Url($"/api/app/surveys/{surveyId}/invitations"), new { participants = check.GetProperty("participants"), send = false }, Cancel);
        var people = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/participants"), Cancel);
        var links = people.GetProperty("items").EnumerateArray().ToDictionary(person => person.GetProperty("externalId").GetString()!, person => person.GetProperty("link").GetString()!);

        // The letters the lead system printed carry …/s/{code}?t={its token}: Askwerk's links are the same.
        Assert.Equal(["externalId", "firstName", "lastName", "email", "token"], guesses);
        Assert.Equal(HttpStatusCode.Accepted, invited.StatusCode);
        Assert.Equal("AX-2026-100482", TokenOf(links["100482"], code));
        Assert.Equal("AX-2026-100517", TokenOf(links["100517"], code));
        await AnswerAsync(factory, surveyId, "AX-2026-100482", 5);
        await AnswerAsync(factory, surveyId, "AX-2026-100517", 2);

        var back = await AnswersBackAsync(factory, leadSystem, surveyId, expected: 2);
        Assert.Equal(["100482", "100517"], back.Keys.Order(StringComparer.Ordinal));
        Assert.Equal("anna@acme.at", back["100482"].GetProperty("participant").GetProperty("email").GetString());
    }

    [Fact]
    public async Task Stream1_AListWithTheLeadSystemsTokens_FetchedFromSftp_OpensTheSurveyAndComesBackWithItsIds()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId, code) = await ConnectedAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;
        factory.Sftp.Files["/outbox/letters.csv"] = Encoding.UTF8.GetBytes("Personennummer;Vorname;Nachname;Token\r\n100482;Anna;Berger;AX-2026-100482\r\n100517;Josef;Huber;AX-2026-100517\r\n");
        // A later list reuses a token and has one Askwerk cannot use: both are left out and named in the run.
        factory.Sftp.Files["/outbox/more.csv"] = Encoding.UTF8.GetBytes("Personennummer;Vorname;Nachname;Token\r\n100600;Eva;Moser;AX-2026-100482\r\n100601;Max;Bauer;no!\r\n");

        // Connections → File deliveries → People in: the list is fetched, its people invited without emails.
        var created = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "Letters from the CRM", kind = "people", surveyId, target = "sftp", sftpHost = "sftp.acme.at", sftpUser = "askwerk", sftpFolder = "/outbox", secret = "s3cret", schedule = "soon" }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var deliveryId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/run"), null, Cancel)).StatusCode);
        await RunJobsAsync(factory);
        var run = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/file-deliveries/{deliveryId}"), Cancel)).GetProperty("delivery");
        var people = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/participants"), Cancel);
        var links = people.GetProperty("items").EnumerateArray().ToDictionary(person => person.GetProperty("externalId").GetString()!, person => person.GetProperty("link").GetString()!);

        Assert.Equal("warning", run.GetProperty("lastStatus").GetString());
        Assert.Equal("2 people from 2 lists. 2 lines not read (1 token already used in this survey, 1 token not 8 to 100 letters, digits, - or _).", run.GetProperty("lastMessage").GetString());
        Assert.True(factory.Sftp.Files.ContainsKey("/outbox/done/letters.csv"));
        Assert.Equal(["100482", "100517"], links.Keys.Order(StringComparer.Ordinal));
        Assert.Equal("AX-2026-100482", TokenOf(links["100482"], code));
        Assert.Equal("AX-2026-100517", TokenOf(links["100517"], code));
        Assert.Empty(factory.Emails.Sent);
        await AnswerAsync(factory, surveyId, "AX-2026-100517", 3);

        var back = await AnswersBackAsync(factory, leadSystem, surveyId, expected: 1);
        Assert.Equal(["100517"], back.Keys);
    }

    [Fact]
    public async Task Stream2_PeopleByApi_AskwerkMakesTheTokens_AndSendsTheEmails()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId, code) = await ConnectedAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;
        await SmtpAsync(factory);

        var invited = await leadSystem.PostAsJsonAsync(Url($"/api/v1/surveys/{surveyId}/participants"), new
        {
            send = true,
            participants = new object[]
            {
                new { externalId = "100482", firstName = "Anna", lastName = "Berger", email = "anna@acme.at", language = "en" },
                new { externalId = "100517", firstName = "Josef", lastName = "Huber", email = "josef@acme.at", language = "de" },
            },
        }, Cancel);
        var body = await invited.Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var links = body.GetProperty("participants").EnumerateArray().ToDictionary(person => person.GetProperty("externalId").GetString()!, person => person.GetProperty("link").GetString()!);
        await RunJobsAsync(factory);

        // The reply gives each person's link at once; the email carries the same link.
        Assert.Equal(HttpStatusCode.Accepted, invited.StatusCode);
        Assert.Equal(2, body.GetProperty("invited").GetInt32());
        var anna = factory.Emails.Sent.Single(sent => sent.Message.To == "anna@acme.at").Message;
        var josef = factory.Emails.Sent.Single(sent => sent.Message.To == "josef@acme.at").Message;
        Assert.Contains(links["100482"], anna.Body, StringComparison.Ordinal);
        Assert.Contains(links["100517"], josef.Body, StringComparison.Ordinal);
        Assert.NotEqual(TokenOf(links["100482"], code), TokenOf(links["100517"], code));
        factory.Webhooks.Received.Clear();
        await AnswerAsync(factory, surveyId, TokenOf(links["100482"], code), 4);

        var back = await AnswersBackAsync(factory, leadSystem, surveyId, expected: 1);
        Assert.Equal("anna@acme.at", back["100482"].GetProperty("participant").GetProperty("email").GetString());
    }

    [Fact]
    public async Task Stream2_PeopleByApi_AskwerkMakesTheTokens_AndPutsAListWithThemOnTheMailProvidersSftp()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId, code) = await ConnectedAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;

        // The lead system sends people without having Askwerk email them.
        var invited = await leadSystem.PostAsJsonAsync(Url($"/api/v1/surveys/{surveyId}/participants"), new
        {
            send = false,
            participants = new object[]
            {
                new { externalId = "100482", firstName = "Anna", lastName = "Berger", email = "anna@acme.at", fields = new Dictionary<string, string> { ["salutation"] = "Frau" } },
                new { externalId = "100517", firstName = "Josef", lastName = "Huber", email = "josef@acme.at", fields = new Dictionary<string, string> { ["salutation"] = "Herr" } },
            },
        }, Cancel);
        var links = (await invited.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("participants").EnumerateArray().ToDictionary(person => person.GetProperty("externalId").GetString()!, person => person.GetProperty("link").GetString()!);

        // Connections → File deliveries → Personal links out, in the columns the mail provider expects.
        var columns = new object[]
        {
            new { source = "externalId", heading = "id" },
            new { source = "field:salutation", heading = "salutation" },
            new { source = "firstName", heading = "first_name" },
            new { source = "lastName", heading = "last_name" },
            new { source = "email", heading = "email" },
            new { source = "token", heading = "token" },
            new { source = "link", heading = "url" },
        };
        var created = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "Links to the mail provider", kind = "links", surveyId, linksFile = "csv", linkColumns = columns, target = "sftp", sftpHost = "sftp.mailer.example", sftpUser = "acme", sftpFolder = "/import", secret = "s3cret", schedule = "soon" }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var deliveryId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/run"), null, Cancel)).StatusCode);
        await RunJobsAsync(factory);

        Assert.Empty(factory.Emails.Sent);
        var csv = Assert.Single(factory.Sftp.Files, file => file.Key.StartsWith("/import/", StringComparison.Ordinal));
        Assert.EndsWith(".csv", csv.Key, StringComparison.Ordinal);
        var lines = Encoding.UTF8.GetString(csv.Value).TrimStart('﻿').Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("id;salutation;first_name;last_name;email;token;url", lines[0]);
        var rows = lines.Skip(1).Select(line => line.Split(';')).ToDictionary(row => row[0]);
        Assert.Equal(["Frau", "Anna", "Berger", "anna@acme.at"], rows["100482"][1..5]);
        // The token and the link in the file are the ones the API gave back; the link is built from the token.
        Assert.Equal((TokenOf(links["100482"], code), links["100482"]), (rows["100482"][5], rows["100482"][6]));
        Assert.Equal((TokenOf(links["100517"], code), links["100517"]), (rows["100517"][5], rows["100517"][6]));
        await AnswerAsync(factory, surveyId, rows["100517"][5], 1);

        var back = await AnswersBackAsync(factory, leadSystem, surveyId, expected: 1);
        Assert.Equal(["100517"], back.Keys);
    }
}
