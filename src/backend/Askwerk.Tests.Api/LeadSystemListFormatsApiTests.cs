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
/// A lead system's participant list in LimeSurvey's format (AWK-127): ";", Windows-1252, extra columns named
/// "attribute_N &lt;name&gt;", people numbered per customer. Fetched from SFTP with columns set by hand, or uploaded in
/// the browser; the answers come back with the External ID and the customer number.
/// </summary>
public sealed class LeadSystemListFormatsApiTests(PostgresServer server)
{
    // Two people share the External ID 4711 under different customer numbers; names and street with umlauts and ß.
    private const string List =
        "attribute_1 <briefanrede>;firstname;lastname;attribute_5 <gebdat>;email;attribute_2 <personnr>;attribute_3 <kdnr>;token;attribute_9 <Straße>;attribute_10 <PLZ>;attribute_11 <Ort>;attribute_12 <Telefon>\r\n" +
        "Sehr geehrte Frau Müller;Jördis;Müller;1980-04-01;joerdis@example.org;4711;1;A1B2C3D4E5F601;Hauptstraße 1;1010;Wien;01 234\r\n" +
        "Sehr geehrter Herr Größ;Ömer;Größ;1975-11-30;oemer@example.org;4711;2;A1B2C3D4E5F602;Gasse 2;8010;Graz;\r\n";

    private static readonly string[] Scopes = ["surveys:read", "responses:read", "participants:read", "participants:write"];

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static byte[] Windows1252(string text)
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);

        return Encoding.GetEncoding(1252).GetBytes(text);
    }

    private static async Task<(HttpClient Owner, HttpClient LeadSystem, string SurveyId)> SurveyAsync(AskwerkApiFactory factory)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, Scopes);
        var leadSystem = factory.CreateClient();
        leadSystem.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);

        return (owner, leadSystem, id);
    }

    private static async Task AnswerAsync(AskwerkApiFactory factory, string surveyId, string token)
    {
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.GetAsync(Url($"/api/app/run/{surveyId}?t={token}"), Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{surveyId}/response"), new { language = "en", token }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p1?t={token}"), new { answers = new { q1 = new { number = 4 } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{surveyId}/response/pages/p2?t={token}"), new { answers = new { q3 = new { option = "1" } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{surveyId}/response/complete?t={token}"), null, Cancel)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task FetchedFromSftp_WithColumnsSetByHand_KeepsUmlautsAndBothPeopleOfOneExternalId_AndAnswersComeBackWithTheCustomerNumber()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId) = await SurveyAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;
        factory.Sftp.Files["/outbox/people.csv"] = Windows1252(List);

        // The customer number's header is the lead system's own word, so it is set by hand; so is the field's name.
        var columns = new object[] { new { header = "kdnr", role = "customerId" }, new { header = "attribute_1 <briefanrede>", role = "field", field = "letter_salutation" }, new { header = "Telefon", role = "skip" } };
        var created = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "People from the CRM", kind = "people", surveyId, target = "sftp", sftpHost = "sftp.example.org", sftpUser = "askwerk", sftpFolder = "/outbox", secret = "s3cret", schedule = "soon", peopleColumns = columns }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var deliveryId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;
        var saved = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/file-deliveries/{deliveryId}"), Cancel)).GetProperty("delivery").GetProperty("peopleColumns");
        Assert.Equal(["kdnr", "attribute_1 <briefanrede>", "Telefon"], saved.EnumerateArray().Select(column => column.GetProperty("header").GetString()));

        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/run"), null, Cancel)).StatusCode);
        await factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);
        var run = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/file-deliveries/{deliveryId}"), Cancel)).GetProperty("delivery");
        Assert.Equal("2 people from 1 list.", run.GetProperty("lastMessage").GetString());

        var people = (await leadSystem.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/participants"), Cancel)).GetProperty("items").EnumerateArray()
            .ToDictionary(person => person.GetProperty("customerId").GetString()!);
        Assert.Equal(["1", "2"], people.Keys.Order(StringComparer.Ordinal));
        Assert.All(people.Values, person => Assert.Equal("4711", person.GetProperty("externalId").GetString()));
        Assert.Equal(("Jördis", "Müller", "Hauptstraße 1", "1980-04-01"), (people["1"].GetProperty("firstName").GetString(), people["1"].GetProperty("lastName").GetString(), people["1"].GetProperty("street").GetString(), people["1"].GetProperty("birthdate").GetString()));
        Assert.Equal(("Ömer", "Größ", "8010", "Graz"), (people["2"].GetProperty("firstName").GetString(), people["2"].GetProperty("lastName").GetString(), people["2"].GetProperty("zip").GetString(), people["2"].GetProperty("city").GetString()));
        var fields = people["1"].GetProperty("fields");
        Assert.Equal("Sehr geehrte Frau Müller", fields.GetProperty("letter_salutation").GetString());
        Assert.False(fields.TryGetProperty("Telefon", out var ___));
        Assert.Empty(factory.Emails.Sent);

        // The second person answers with the lead system's token; the answer says which customer's 4711 it was.
        await AnswerAsync(factory, surveyId, "A1B2C3D4E5F602");
        var answer = (await leadSystem.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/responses?since=0"), Cancel)).GetProperty("items")[0].GetProperty("participant");
        Assert.Equal(("4711", "2"), (answer.GetProperty("externalId").GetString(), answer.GetProperty("customerId").GetString()));
        Assert.Equal("Sehr geehrter Herr Größ", answer.GetProperty("fields").GetProperty("letter_salutation").GetString());

        // The same list again changes the two people, and adds nobody.
        factory.Sftp.Files["/outbox/again.csv"] = Windows1252(List);
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/run"), null, Cancel)).StatusCode);
        await factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);
        Assert.Equal(2, (await leadSystem.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/participants"), Cancel)).GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task UploadedInTheBrowser_ShowsTheNamesInTheBrackets_AndKeepsBothPeopleOfOneExternalId()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId) = await SurveyAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;

        using var file = new MultipartFormDataContent { { new ByteArrayContent(Windows1252(List)), "file", "people.csv" } };
        var table = await (await owner.PostAsync(Url($"/api/app/surveys/{surveyId}/participants/table"), file, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var columns = table.GetProperty("columns").EnumerateArray().Select(column => column.GetString()!).ToList();
        var guesses = table.GetProperty("guesses").EnumerateArray().Select(guess => guess.GetString()!).ToList();
        Assert.Equal(["briefanrede", "firstname", "lastname", "gebdat", "email", "personnr", "kdnr", "token", "Straße", "PLZ", "Ort", "Telefon"], columns);
        Assert.Equal(["field", "firstName", "lastName", "birthdate", "email", "externalId", "field", "token", "street", "zip", "city", "field"], guesses);

        // The person sets kdnr to the customer number in the dialog, as the page sends it.
        var rows = table.GetProperty("rows").EnumerateArray().Select(row => row.EnumerateArray().Select(cell => cell.GetString()!).ToList()).ToList();
        var people = rows.Select(row => new
        {
            email = row[4], firstName = row[1], lastName = row[2], birthdate = row[3], externalId = row[5], customerId = row[6], token = row[7], street = row[8], zip = row[9], city = row[10],
            fields = new Dictionary<string, string> { ["briefanrede"] = row[0] },
        }).ToList();
        var check = await (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{surveyId}/participants/check-people"), new { people }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        Assert.Equal(0, check.GetProperty("duplicates").GetInt32());
        Assert.Equal(2, check.GetProperty("participants").GetArrayLength());

        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{surveyId}/invitations"), new { participants = check.GetProperty("participants"), send = false }, Cancel)).EnsureSuccessStatusCode();
        var invited = (await leadSystem.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/participants"), Cancel)).GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(["Größ", "Müller"], invited.Select(person => person.GetProperty("lastName").GetString()).Order(StringComparer.Ordinal));
        Assert.Equal(["1", "2"], invited.Select(person => person.GetProperty("customerId").GetString()).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task UploadedToAnUploadOnlyDelivery_InTheBrowser_IsReadWithItsColumns_AndShowsInItsActivity()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId) = await SurveyAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;

        // No server: lists come only by upload, so nothing is planned and a run has nothing to look into.
        var columns = new object[] { new { header = "kdnr", role = "customerId" }, new { header = "briefanrede", role = "field", field = "letter_salutation" } };
        var created = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "Lists from the CRM", kind = "people", surveyId, target = "upload", schedule = "daily", dailyAt = "06:00", peopleColumns = columns }, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var deliveryId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;
        Assert.Equal(0L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM job WHERE kind = 'file-delivery'"));

        using var file = new MultipartFormDataContent { { new ByteArrayContent(Windows1252(List)), "file", "people.csv" } };
        var uploaded = await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/lists"), file, Cancel);
        Assert.Equal(HttpStatusCode.OK, uploaded.StatusCode);
        var result = await uploaded.Content.ReadFromJsonAsync<JsonElement>(Cancel);
        Assert.Equal(("ok", 2, "2 people from 1 list."), (result.GetProperty("status").GetString(), result.GetProperty("people").GetInt32(), result.GetProperty("message").GetString()));

        var opened = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/file-deliveries/{deliveryId}"), Cancel);
        Assert.Equal("Uploaded people.csv: 2 people from 1 list.", opened.GetProperty("delivery").GetProperty("lastMessage").GetString());
        Assert.Equal("people.csv", opened.GetProperty("runs")[0].GetProperty("fileName").GetString());
        var people = (await leadSystem.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/participants"), Cancel)).GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(["1", "2"], people.Select(person => person.GetProperty("customerId").GetString()).Order(StringComparer.Ordinal));
        Assert.All(people, person => Assert.StartsWith("Sehr geehrte", person.GetProperty("fields").GetProperty("letter_salutation").GetString(), StringComparison.Ordinal));

        using var notAList = new MultipartFormDataContent { { new ByteArrayContent(Encoding.UTF8.GetBytes("Notes\r\nhello\r\n")), "file", "notes.csv" } };
        var refused = await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/lists"), notAList, Cancel);
        Assert.Equal((HttpStatusCode.BadRequest, "not-a-list"), (refused.StatusCode, (await refused.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("code").GetString()));
        using var pdf = new MultipartFormDataContent { { new ByteArrayContent([1, 2, 3]), "file", "people.pdf" } };
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/lists"), pdf, Cancel)).StatusCode);

        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/run"), null, Cancel)).StatusCode);
        await factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);
        var ran = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/file-deliveries/{deliveryId}"), Cancel)).GetProperty("delivery");
        Assert.Equal(("nothing", "Lists come by upload; there is no folder to look into."), (ran.GetProperty("lastStatus").GetString(), ran.GetProperty("lastMessage").GetString()));

        // Paused, it takes no lists.
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync(Url($"/api/app/file-deliveries/{deliveryId}/paused"), new { paused = true }, Cancel)).StatusCode);
        using var whilePaused = new MultipartFormDataContent { { new ByteArrayContent(Windows1252(List)), "file", "people.csv" } };
        var paused = await owner.PostAsync(Url($"/api/app/file-deliveries/{deliveryId}/lists"), whilePaused, Cancel);
        Assert.Equal((HttpStatusCode.Conflict, "paused"), (paused.StatusCode, (await paused.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("code").GetString()));
    }

    [Fact]
    public async Task UploadedByApi_TheLeadSystemFindsTheDelivery_AndSendsItsList()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId) = await SurveyAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;
        var columns = new object[] { new { header = "kdnr", role = "customerId" } };
        var created = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "Lists from the CRM", kind = "people", surveyId, target = "upload", schedule = "daily", dailyAt = "06:00", peopleColumns = columns }, Cancel);
        var deliveryId = (await created.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("id").GetString()!;
        // Another kind of delivery is not offered.
        await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "Answers", kind = "answers", surveyId, format = "csv", target = "email", emailTo = "office@example.org", schedule = "daily", dailyAt = "06:00" }, Cancel);

        var found = await leadSystem.GetFromJsonAsync<JsonElement>(Url("/api/v1/file-deliveries"), Cancel);
        Assert.Equal([deliveryId], found.EnumerateArray().Select(item => item.GetProperty("id").GetString()));
        Assert.Equal(surveyId, found[0].GetProperty("surveyId").GetString());

        using var file = new MultipartFormDataContent { { new ByteArrayContent(Windows1252(List)), "file", "people-2027-01.csv" } };
        var uploaded = await leadSystem.PostAsync(Url($"/api/v1/file-deliveries/{deliveryId}/lists"), file, Cancel);
        Assert.Equal(HttpStatusCode.OK, uploaded.StatusCode);
        Assert.Equal(2, (await uploaded.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("people").GetInt32());
        var people = (await leadSystem.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{surveyId}/participants"), Cancel)).GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(["Größ", "Müller"], people.Select(person => person.GetProperty("lastName").GetString()).Order(StringComparer.Ordinal));
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'file-delivery.list-uploaded' AND actor_kind ILIKE 'api%key'"));

        using var again = new MultipartFormDataContent { { new ByteArrayContent(Windows1252(List)), "file", "people.csv" } };
        Assert.Equal(HttpStatusCode.NotFound, (await leadSystem.PostAsync(Url($"/api/v1/file-deliveries/{Guid.NewGuid()}/lists"), again, Cancel)).StatusCode);

        var (readOnly, _) = await ApiKeysApiTests.CreateKeyAsync(owner, ["participants:read"]);
        using var reader = factory.CreateClient();
        reader.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", readOnly);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.GetAsync(Url("/api/v1/file-deliveries"), Cancel)).StatusCode);
    }

    [Fact]
    public async Task ColumnsSetByHand_AreChecked()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, leadSystem, surveyId) = await SurveyAsync(factory);
        using var _ = owner;
        using var __ = leadSystem;

        async Task<string> RefusedAsync(object[] columns)
        {
            var response = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "People", kind = "people", surveyId, target = "sftp", sftpHost = "sftp.example.org", sftpUser = "askwerk", sftpFolder = "/outbox", secret = "s3cret", schedule = "soon", peopleColumns = columns }, Cancel);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

            return (await response.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("errors").GetProperty("peopleColumns")[0].GetString()!;
        }

        Assert.Equal("role-duplicate", await RefusedAsync([new { header = "a", role = "externalId" }, new { header = "b", role = "externalId" }]));
        Assert.Equal("header-duplicate", await RefusedAsync([new { header = "kdnr", role = "customerId" }, new { header = "KDNR", role = "skip" }]));
        Assert.Equal("column-invalid", await RefusedAsync([new { header = "kdnr", role = "mandate" }]));
    }
}
