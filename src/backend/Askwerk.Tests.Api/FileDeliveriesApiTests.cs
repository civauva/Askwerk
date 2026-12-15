// SPDX-License-Identifier: AGPL-3.0-only
using System.IO.Compression;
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
/// File deliveries (W49, AWK-105): Askwerk makes the answers or the personal links as files and puts them on an SFTP
/// server or sends them by email; it fetches lists of people from SFTP. The SFTP server is an in-memory folder.
/// </summary>
public sealed class FileDeliveriesApiTests(PostgresServer server)
{
    private static readonly string[] Letters = ["surveys:read", "responses:read", "participants:write"];

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static Task RunJobsAsync(AskwerkApiFactory factory) => factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);

    private static async Task<(HttpClient Owner, string SurveyId)> PublishedAsync(AskwerkApiFactory factory)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();

        return (owner, id);
    }

    private static async Task RespondAsync(AskwerkApiFactory factory, string id, int satisfied, string? token = null)
    {
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en", token }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1"), new { answers = new { q1 = new { number = satisfied } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p2"), new { answers = new { q3 = new { option = "1" } } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();
    }

    private static async Task<JsonElement> CreateAsync(HttpClient owner, object request)
    {
        var created = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), request, Cancel);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        return await created.Content.ReadFromJsonAsync<JsonElement>(Cancel);
    }

    private static async Task<JsonElement> DetailAsync(HttpClient owner, string id) =>
        await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/file-deliveries/{id}"), Cancel);

    private static async Task<JsonElement> RunNowAsync(AskwerkApiFactory factory, HttpClient owner, string id, bool test = false)
    {
        Assert.Equal(HttpStatusCode.Accepted, (await owner.PostAsync(Url($"/api/app/file-deliveries/{id}/{(test ? "test" : "run")}"), null, Cancel)).StatusCode);
        await RunJobsAsync(factory);

        return (await DetailAsync(owner, id)).GetProperty("delivery");
    }

    // Example files for the documentation: no ids, times, tokens or hosts that change from run to run.
    internal static string Steady(string text)
    {
        var steady = System.Text.RegularExpressions.Regex.Replace(text.TrimStart('﻿'), "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "0199f1c2-0000-7000-8000-0000000000aa");
        steady = System.Text.RegularExpressions.Regex.Replace(steady, @"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", "2026-11-27T08:14:25Z");
        // The duration after started and completed: seconds the test took, 0 or more when the machine is busy.
        steady = System.Text.RegularExpressions.Regex.Replace(steady, @"(2026-11-27T08:14:25Z,2026-11-27T08:14:25Z),\d+,", "$1,0,");
        steady = System.Text.RegularExpressions.Regex.Replace(steady, @"https?://[^/,]+/s/[a-z0-9]+\?t=[A-Za-z0-9_-]+", "https://surveys.example.org/s/kz26b7mq?t=Qm9vR2lYb2xs");

        return steady;
    }

    private static object Sftp(string kind, string surveyId, string folder, string format = "csv", string schedule = "daily") => new
    {
        name = "Answers to the fundraising office",
        kind,
        surveyId,
        format,
        target = "sftp",
        sftpHost = "sftp.acme.at",
        sftpUser = "askwerk",
        sftpFolder = folder,
        secret = "s3cret",
        schedule,
        dailyAt = "06:00",
    };

    [Fact]
    public void Steady_MakesTheDurationSteady_ItDependsOnHowFastTheTestRuns()
    {
        const string header = "response_id,status,version,language,started_at,completed_at,duration_seconds,SAT\n";

        Assert.Equal(
            header + "0199f1c2-0000-7000-8000-0000000000aa,complete,1,en,2026-11-27T08:14:25Z,2026-11-27T08:14:25Z,0,4\n",
            Steady(header + "0199f1c2-0000-7000-8000-0000000000aa,complete,1,en,2026-12-10T21:03:07Z,2026-12-10T21:03:09Z,2,4\n"));
    }

    [Fact]
    public async Task AnswersOut_BySftp_SendOnlyWhatIsNew_AndPinTheServersKey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;
        await RespondAsync(factory, surveyId, 4);
        var delivery = await CreateAsync(owner, Sftp("answers", surveyId, "/inbox"));
        var id = delivery.GetProperty("id").GetString()!;

        var first = await RunNowAsync(factory, owner, id);
        var again = await RunNowAsync(factory, owner, id);
        await RespondAsync(factory, surveyId, 2);

        // File names carry the second; a real run a second later has nothing new, the test makes one.
        await Task.Delay(TimeSpan.FromSeconds(1.1), Cancel);
        var third = await RunNowAsync(factory, owner, id);

        Assert.False(delivery.GetProperty("paused").GetBoolean());
        Assert.True(delivery.GetProperty("hasSecret").GetBoolean());
        Assert.Equal(JsonValueKind.Null, delivery.GetProperty("hostKey").ValueKind);
        Assert.Equal(("ok", "SHA256-first-key"), (first.GetProperty("lastStatus").GetString(), first.GetProperty("hostKey").GetString()));
        Assert.Equal(("nothing", "No new answers."), (again.GetProperty("lastStatus").GetString(), again.GetProperty("lastMessage").GetString()));
        Assert.Equal("ok", third.GetProperty("lastStatus").GetString());
        var files = factory.Sftp.Files.Where(file => file.Key.StartsWith("/inbox/", StringComparison.Ordinal)).OrderBy(file => file.Key, StringComparer.Ordinal).Select(file => Encoding.UTF8.GetString(file.Value)).ToList();
        Assert.Equal(2, files.Count);
        // Each file holds only the answers completed since the one before: a header and one response each.
        Assert.All(files, file => Assert.Equal(2, file.Split('\n', StringSplitOptions.RemoveEmptyEntries).Length));
        // The documentation's example is this file, with ids and times made steady.
        Snapshot.AssertTextMatches("docs/user/lead-systems/examples/answers.csv", Steady(files[0]));
        var runs = (await DetailAsync(owner, id)).GetProperty("runs");
        Assert.Equal(["ok", "nothing", "ok"], runs.EnumerateArray().Select(run => run.GetProperty("status").GetString()).Reverse());
    }

    [Fact]
    public async Task ATestSendsTheFileByEmail_AndMovesNothingOn()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");
        await RespondAsync(factory, surveyId, 5);
        var delivery = await CreateAsync(owner, new { name = "Answers by email", kind = "answers", surveyId, format = "excel", target = "email", emailTo = "office@acme.at", schedule = "hourly" });
        var id = delivery.GetProperty("id").GetString()!;

        var tested = await RunNowAsync(factory, owner, id, test: true);
        var run = await RunNowAsync(factory, owner, id);

        var mails = factory.Emails.Sent.Where(mail => mail.Message.To == "office@acme.at").ToList();
        Assert.Equal(2, mails.Count);
        var attachment = Assert.Single(mails[0].Message.Attachments!);
        Assert.EndsWith(".xlsx", attachment.FileName, StringComparison.Ordinal);
        Assert.StartsWith("Test: ", tested.GetProperty("lastMessage").GetString(), StringComparison.Ordinal);
        // The test moved nothing on: the run still sends the response.
        Assert.Equal("1 answers in " + Assert.Single(mails[1].Message.Attachments!).FileName + ".", run.GetProperty("lastMessage").GetString());
    }

    [Fact]
    public async Task LinksOut_AreAZipWithTheListAndAQrCodePerPerson_ForLetters()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, Letters);
        using var crm = factory.CreateClient();
        crm.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        (await crm.PostAsJsonAsync(Url($"/api/v1/surveys/{surveyId}/participants"), new { send = false, participants = new object[] { new { externalId = "100200", name = "Erika Muster" }, new { externalId = "100201", name = "Jonas Berger", email = "jonas@acme.at" } } }, Cancel)).EnsureSuccessStatusCode();
        var delivery = await CreateAsync(owner, Sftp("links", surveyId, "/print", format: "excel"));
        var id = delivery.GetProperty("id").GetString()!;

        var first = await RunNowAsync(factory, owner, id);
        var again = await RunNowAsync(factory, owner, id);

        Assert.Equal("csv", delivery.GetProperty("format").GetString());
        Assert.Equal(("ok", 2), (first.GetProperty("lastStatus").GetString(), (await DetailAsync(owner, id)).GetProperty("runs")[1].GetProperty("rows").GetInt32()));
        Assert.Equal("nothing", again.GetProperty("lastStatus").GetString());
        var zip = Assert.Single(factory.Sftp.Files, file => file.Key.StartsWith("/print/", StringComparison.Ordinal)).Value;
        using var archive = new ZipArchive(new MemoryStream(zip));
        using var reader = new StreamReader(archive.GetEntry("links.csv")!.Open(), Encoding.UTF8);
        var lines = (await reader.ReadToEndAsync(Cancel)).Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("external_id,name,email,link,qr_file", lines[0]);
        // People added together are listed by their External ID.
        var erika = Assert.Single(lines, line => line.StartsWith("100200,", StringComparison.Ordinal));
        Snapshot.AssertTextMatches("docs/user/lead-systems/examples/links.csv", Steady(string.Join("\n", lines.Take(1).Concat(lines.Skip(1).Order(StringComparer.Ordinal))) + "\n"));
        Assert.StartsWith("100200,Erika Muster,,http", erika, StringComparison.Ordinal);
        Assert.Contains("?t=", erika, StringComparison.Ordinal);
        var qr = erika[(erika.LastIndexOf(',') + 1)..];
        Assert.Equal("qr/0001-100200.png", qr);
        Assert.Equal(3, archive.Entries.Count);
        var png = new byte[8];
        await archive.GetEntry(qr)!.Open().ReadExactlyAsync(png, Cancel);
        Assert.Equal([0x89, 0x50, 0x4E, 0x47], png[..4]);
    }

    [Fact]
    public async Task LinksOut_AsACsv_HaveTheChosenColumns_InOrder_ByEmail()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, Letters);
        using var crm = factory.CreateClient();
        crm.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        (await crm.PostAsJsonAsync(Url($"/api/v1/surveys/{surveyId}/participants"), new
        {
            send = false,
            participants = new object[]
            {
                new { externalId = "100482", firstName = "Anna", lastName = "Berger", token = "AX-2026-100482", fields = new Dictionary<string, string> { ["client_no"] = "3", ["contact_no"] = "880112" } },
                new { externalId = "100517", firstName = "Josef", lastName = "Huber; jr.", fields = new Dictionary<string, string> { ["client_no"] = "3" } },
            },
        }, Cancel)).EnsureSuccessStatusCode();
        var columns = new object[]
        {
            new { source = "externalId", heading = "person_no" },
            new { source = "field:contact_no", heading = "contact_no" },
            new { source = "lastName", heading = "last" },
            new { source = "token", heading = "access_code" },
            new { source = "link", heading = "survey_url" },
        };
        var delivery = await CreateAsync(owner, new { name = "Links to the print shop", kind = "links", surveyId, linksFile = "csv", linkColumns = columns, target = "email", emailTo = "print@acme.at", schedule = "soon" });
        var id = delivery.GetProperty("id").GetString()!;

        var first = await RunNowAsync(factory, owner, id);
        var again = await RunNowAsync(factory, owner, id);

        Assert.Equal(("csv", ";", true), (delivery.GetProperty("linksFile").GetString(), delivery.GetProperty("separator").GetString(), delivery.GetProperty("headingRow").GetBoolean()));
        Assert.Equal(["externalId", "field:contact_no", "lastName", "token", "link"], delivery.GetProperty("linkColumns").EnumerateArray().Select(column => column.GetProperty("source").GetString()));
        Assert.Equal(("ok", "nothing"), (first.GetProperty("lastStatus").GetString(), again.GetProperty("lastStatus").GetString()));
        var mail = Assert.Single(factory.Emails.Sent, mail => mail.Message.To == "print@acme.at");
        var file = Assert.Single(mail.Message.Attachments!);
        Assert.Matches(@"-links-\d{8}-\d{6}\.csv$", file.FileName);
        Assert.Equal("text/csv", file.ContentType);
        Assert.Equal([0xEF, 0xBB, 0xBF], file.Content[..3]);
        var lines = Encoding.UTF8.GetString(file.Content[3..]).Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("person_no;contact_no;last;access_code;survey_url", lines[0]);
        Assert.Equal(3, lines.Length);
        Assert.StartsWith("100482;880112;Berger;AX-2026-100482;http", lines[1], StringComparison.Ordinal);
        Assert.EndsWith("?t=AX-2026-100482", lines[1], StringComparison.Ordinal);
        // A value with the separator in it is quoted; a missing field stays empty.
        Assert.StartsWith("100517;;\"Huber; jr.\";", lines[2], StringComparison.Ordinal);
        Assert.Contains("2 personal links in ", first.GetProperty("lastMessage").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task LinksOut_RefuseColumnsThatCannotBeRead()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;

        var refused = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "Links", kind = "links", surveyId, linksFile = "csv", linkColumns = new object[] { new { source = "password", heading = "pw" } }, target = "email", emailTo = "print@acme.at", schedule = "soon" }, Cancel);

        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains("column-invalid", await refused.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
    }

    [Fact]
    public async Task PeopleIn_InviteTheListsPeopleByExternalId_AndMoveEachFileToDoneOrFailed()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;
        factory.Sftp.Files["/outbox/spring.csv"] = Encoding.UTF8.GetBytes("Personennummer,Name,Email\n100200,Erika Muster,\n100201,Jonas Berger,jonas@acme.at\n,Nobody,\n");
        factory.Sftp.Files["/outbox/notes.csv"] = Encoding.UTF8.GetBytes("Remark\nCall back on Monday\n");
        factory.Sftp.Files["/outbox/readme.txt"] = Encoding.UTF8.GetBytes("not a list");
        var delivery = await CreateAsync(owner, Sftp("people", surveyId, "/outbox", schedule: "soon"));
        var id = delivery.GetProperty("id").GetString()!;

        var tested = await RunNowAsync(factory, owner, id, test: true);
        var run = await RunNowAsync(factory, owner, id);

        Assert.Equal("Test: The folder is reachable; 2 lists waiting: notes.csv, spring.csv.", tested.GetProperty("lastMessage").GetString());
        Assert.Equal("warning", run.GetProperty("lastStatus").GetString());
        Assert.Equal("2 people from 1 list. 1 line not read (no email or External ID). Not a list, moved to failed: notes.csv.", run.GetProperty("lastMessage").GetString());
        Assert.True(factory.Sftp.Files.ContainsKey("/outbox/done/spring.csv"));
        Assert.True(factory.Sftp.Files.ContainsKey("/outbox/failed/notes.csv"));
        Assert.True(factory.Sftp.Files.ContainsKey("/outbox/readme.txt"));
        var people = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{surveyId}/participants"), Cancel);
        Assert.Equal(["100200", "100201"], people.GetProperty("items").EnumerateArray().Select(person => person.GetProperty("externalId").GetString()).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task AChangedServerKey_StopsTheDelivery_UntilItIsTrusted()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;
        await RespondAsync(factory, surveyId, 4);
        var id = (await CreateAsync(owner, Sftp("answers", surveyId, "/inbox"))).GetProperty("id").GetString()!;
        await RunNowAsync(factory, owner, id, test: true);

        factory.Sftp.HostKey = "SHA256-someone-else";
        var refused = await RunNowAsync(factory, owner, id);
        var filesAfterRefusal = factory.Sftp.Files.Count(file => file.Key.StartsWith("/inbox/", StringComparison.Ordinal));
        var trusted = await owner.PostAsync(Url($"/api/app/file-deliveries/{id}/trust-new-key"), null, Cancel);
        var after = await RunNowAsync(factory, owner, id);

        Assert.Equal("failed", refused.GetProperty("lastStatus").GetString());
        Assert.StartsWith("The SFTP server's key changed", refused.GetProperty("lastMessage").GetString(), StringComparison.Ordinal);
        // Only the test's sample went out; the refused run sent nothing.
        Assert.Equal(1, filesAfterRefusal);
        Assert.Equal(HttpStatusCode.OK, trusted.StatusCode);
        Assert.Equal(("ok", "SHA256-someone-else"), (after.GetProperty("lastStatus").GetString(), after.GetProperty("hostKey").GetString()));
    }

    [Fact]
    public async Task APlannedRun_OfAChangedOrPausedDelivery_EndsItsChain_AndSettingsAreChecked()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await PublishedAsync(factory);
        using var _ = owner;
        var created = await CreateAsync(owner, Sftp("answers", surveyId, "/inbox", schedule: "soon"));
        var id = created.GetProperty("id").GetString()!;

        var paused = await owner.PutAsJsonAsync(Url($"/api/app/file-deliveries/{id}/paused"), new { paused = true }, Cancel);
        await SurveysApiTests.ScalarAsync(factory, "UPDATE job SET run_at = now() WHERE kind = 'file-delivery'");
        await RunJobsAsync(factory);
        var noSurvey = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "x", kind = "answers", surveyId = Guid.NewGuid(), target = "email", emailTo = "a@b.at", schedule = "hourly" }, Cancel);
        var noTime = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "x", kind = "answers", surveyId, target = "email", emailTo = "a@b.at", schedule = "daily" }, Cancel);
        var peopleByEmail = await owner.PostAsJsonAsync(Url("/api/app/file-deliveries"), new { name = "x", kind = "people", surveyId, target = "email", emailTo = "a@b.at", schedule = "hourly" }, Cancel);

        Assert.NotNull(created.GetProperty("nextRunAt").GetString());
        Assert.True((await paused.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("paused").GetBoolean());
        Assert.Equal(0, (await DetailAsync(owner, id)).GetProperty("runs").GetArrayLength());
        Assert.Equal(HttpStatusCode.BadRequest, noSurvey.StatusCode);
        Assert.Contains("time-required", await noTime.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
        Assert.Contains("target-invalid", await peopleByEmail.Content.ReadAsStringAsync(Cancel), StringComparison.Ordinal);
    }
}
