// SPDX-License-Identifier: AGPL-3.0-only
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Application.Storage;
using Askwerk.Tests.Integration;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// The file upload question on the server (AWK-102): a respondent attaches files to their own unfinished response,
/// checked by content, size and count; the files go with the response; members who read results download them, one by
/// one or as a ZIP, and every download is in the audit log.
/// </summary>
public sealed class FileUploadApiTests(PostgresServer server)
{
    private static readonly byte[] Pdf = Encoding.ASCII.GetBytes("%PDF-1.7\n1 0 obj << >> endobj\ntrailer\n%%EOF\n");
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    private static JsonObject Text(string de, string en) => new() { ["de"] = de, ["en"] = en };

    /// <summary>Page 1: a required receipt (pictures and PDF, up to 2 files); page 2: a note.</summary>
    private static JsonObject Definition() => new()
    {
        ["schemaVersion"] = 1,
        ["languages"] = new JsonArray("de", "en"),
        ["defaultLanguage"] = "de",
        ["pages"] = new JsonArray(
            new JsonObject
            {
                ["id"] = "p1",
                ["questions"] = new JsonArray(
                    new JsonObject
                    {
                        ["id"] = "q1",
                        ["variable"] = "RECEIPT",
                        ["type"] = "file",
                        ["text"] = Text("Bitte den Spendenbeleg anhängen", "Please attach your donation receipt"),
                        ["required"] = true,
                        ["upload"] = new JsonObject { ["kinds"] = new JsonArray("pictures", "pdf"), ["count"] = 2 },
                    }),
            },
            new JsonObject
            {
                ["id"] = "p2",
                ["questions"] = new JsonArray(
                    new JsonObject { ["id"] = "q2", ["variable"] = "NOTE", ["type"] = "short-text", ["text"] = Text("Anmerkung", "Note"), ["required"] = false }),
            }),
    };

    private static async Task<(HttpClient Owner, string Id)> PublishedAsync(AskwerkApiFactory factory)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner, "Donations 2026");
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();

        return (owner, id);
    }

    private static async Task<HttpClient> StartedAsync(AskwerkApiFactory factory, string id)
    {
        var respondent = await factory.CreateReadyClientAsync();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en" }, Cancel)).EnsureSuccessStatusCode();

        return respondent;
    }

    private static Task<HttpResponseMessage> UploadAsync(HttpClient client, string id, byte[] bytes, string name, string question = "q1", string claimed = "application/pdf")
    {
        var content = new MultipartFormDataContent();
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue(claimed);
        content.Add(file, "file", name);
        content.Add(new StringContent(question), "question");

        return client.PostAsync(Url($"/api/app/run/{id}/response/files"), content, Cancel);
    }

    private static async Task<string> UploadedAsync(HttpClient client, string id, byte[] bytes, string name)
    {
        var uploaded = await UploadAsync(client, id, bytes, name);
        Assert.Equal(HttpStatusCode.Created, uploaded.StatusCode);

        return (await JsonAsync(uploaded)).GetProperty("id").GetString()!;
    }

    private static Task<HttpResponseMessage> SaveAsync(HttpClient client, string id, params (string Id, string Name, long Size)[] files) =>
        client.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1"), new { answers = new { q1 = new { files = files.Select(file => new { id = file.Id, name = file.Name, size = file.Size }) } } }, Cancel);

    private static string Error(JsonElement problem, string field) => problem.GetProperty("errors").GetProperty(field)[0].GetString()!;

    private static async Task<long> CountAsync(AskwerkApiFactory factory, string sql) => (long)(await SurveysApiTests.ScalarAsync(factory, sql))!;

    private static bool Stored(AskwerkApiFactory factory, string key)
    {
        using var stream = factory.Services.GetRequiredService<IFileStorage>().OpenRead(key);

        return stream is not null;
    }

    /// <summary>A respondent who uploaded a PDF and a PNG and finished; the owner and the survey.</summary>
    private static async Task<(HttpClient Owner, string Id, string PdfId)> AnsweredAsync(AskwerkApiFactory factory)
    {
        var (owner, id) = await PublishedAsync(factory);
        using var respondent = await StartedAsync(factory, id);
        var pdfId = await UploadedAsync(respondent, id, Pdf, "Spende-Maerz.pdf");
        var pngId = await UploadedAsync(respondent, id, Png, "IMG_2041.png");
        (await SaveAsync(respondent, id, (pdfId, "Spende-Maerz.pdf", Pdf.Length), (pngId, "IMG_2041.png", Png.Length))).EnsureSuccessStatusCode();
        (await respondent.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p2"), new { answers = new { } }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();

        return (owner, id, pdfId);
    }

    [Fact]
    public async Task Upload_APdf_Is201_StoredUnderTheOrganisation()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);

        var uploaded = await UploadAsync(respondent, id, Pdf, "Spende-Maerz.pdf");
        var file = await JsonAsync(uploaded);
        var key = (string)(await SurveysApiTests.ScalarAsync(factory, "SELECT storage_key FROM response_file"))!;

        Assert.Equal(HttpStatusCode.Created, uploaded.StatusCode);
        Assert.Equal(("Spende-Maerz.pdf", Pdf.Length), (file.GetProperty("name").GetString(), file.GetProperty("size").GetInt32()));
        Assert.Equal("application/pdf", (string?)await SurveysApiTests.ScalarAsync(factory, "SELECT content_type FROM response_file"));
        Assert.True(Stored(factory, key));
    }

    [Fact]
    public async Task Upload_TextThatClaimsToBeAPdf_Is400()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);

        var refused = await UploadAsync(respondent, id, Encoding.UTF8.GetBytes("not a pdf"), "Kontoauszug.pdf");

        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Equal("file-type-not-allowed", Error(await JsonAsync(refused), "file"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response_file"));
    }

    [Fact]
    public async Task Upload_AnOfficeDocument_WhenOnlyPicturesAndPdf_Is400()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);
        using var buffer = new MemoryStream();

        using (var archive = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            archive.CreateEntry("[Content_Types].xml");
            archive.CreateEntry("xl/workbook.xml");
        }

        var refused = await UploadAsync(respondent, id, buffer.ToArray(), "Kontoauszug.xlsx");

        Assert.Equal("file-type-not-allowed", Error(await JsonAsync(refused), "file"));
    }

    [Fact]
    public async Task Upload_LargerThan10Megabytes_Is400()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);
        byte[] large = [.. Pdf, .. new byte[10 * 1024 * 1024]];

        var refused = await UploadAsync(respondent, id, large, "Video.pdf");

        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Equal("file-too-large", Error(await JsonAsync(refused), "file"));
    }

    [Fact]
    public async Task Upload_MoreThanTheQuestionTakes_Is400()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);
        await UploadedAsync(respondent, id, Pdf, "a.pdf");
        await UploadedAsync(respondent, id, Pdf, "b.pdf");

        var refused = await UploadAsync(respondent, id, Pdf, "c.pdf");

        Assert.Equal("files-too-many", Error(await JsonAsync(refused), "file"));
    }

    [Fact]
    public async Task Upload_WithoutAResponse_Is409_AndForAnotherQuestion_Is400()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var stranger = await factory.CreateReadyClientAsync();
        using var respondent = await StartedAsync(factory, id);

        var notStarted = await UploadAsync(stranger, id, Pdf, "a.pdf");
        var notAFileQuestion = await UploadAsync(respondent, id, Pdf, "a.pdf", question: "q2");

        Assert.Equal(HttpStatusCode.Conflict, notStarted.StatusCode);
        Assert.Equal("not-started", (await JsonAsync(notStarted)).GetProperty("code").GetString());
        Assert.Equal("answer-invalid", Error(await JsonAsync(notAFileQuestion), "question"));
    }

    [Fact]
    public async Task SavePage_WithTheUploadedFile_StoresIt_AndOpeningAgainGivesItBack()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);
        var fileId = await UploadedAsync(respondent, id, Pdf, "Spende-Maerz.pdf");

        var saved = await SaveAsync(respondent, id, (fileId, "renamed.pdf", 1));
        var opened = await respondent.GetFromJsonAsync<JsonElement>(Url($"/api/app/run/{id}"), Cancel);
        var file = opened.GetProperty("response").GetProperty("answers").GetProperty("q1").GetProperty("files")[0];

        Assert.Equal(HttpStatusCode.NoContent, saved.StatusCode);
        Assert.Equal((fileId, "Spende-Maerz.pdf", Pdf.Length), (file.GetProperty("id").GetString(), file.GetProperty("name").GetString(), file.GetProperty("size").GetInt32()));
    }

    [Fact]
    public async Task SavePage_WithAFileOfSomeoneElse_OrWithout_Is400()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var other = await StartedAsync(factory, id);
        var theirs = await UploadedAsync(other, id, Pdf, "theirs.pdf");
        using var respondent = await StartedAsync(factory, id);

        var foreign = await SaveAsync(respondent, id, (theirs, "theirs.pdf", Pdf.Length));
        var none = await SaveAsync(respondent, id);

        Assert.Equal("file-unknown", Error(await JsonAsync(foreign), "q1"));
        Assert.Equal("required", Error(await JsonAsync(none), "q1"));
    }

    [Fact]
    public async Task Remove_DeletesTheRowAndTheBytes_AndTakesItOutOfTheAnswer()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);
        var fileId = await UploadedAsync(respondent, id, Pdf, "a.pdf");
        (await SaveAsync(respondent, id, (fileId, "a.pdf", Pdf.Length))).EnsureSuccessStatusCode();
        var key = (string)(await SurveysApiTests.ScalarAsync(factory, "SELECT storage_key FROM response_file"))!;
        using var stranger = await factory.CreateReadyClientAsync();

        var notTheirs = await stranger.DeleteAsync(Url($"/api/app/run/{id}/response/files/{fileId}"), Cancel);
        var removed = await respondent.DeleteAsync(Url($"/api/app/run/{id}/response/files/{fileId}"), Cancel);

        Assert.Equal(HttpStatusCode.NotFound, notTheirs.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response_file"));
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM answer"));
        Assert.False(Stored(factory, key));
    }

    [Fact]
    public async Task Withdraw_DeletesTheFilesWithTheResponse()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        using var respondent = await StartedAsync(factory, id);
        await UploadedAsync(respondent, id, Pdf, "a.pdf");
        var key = (string)(await SurveysApiTests.ScalarAsync(factory, "SELECT storage_key FROM response_file"))!;

        var withdrawn = await respondent.DeleteAsync(Url($"/api/app/run/{id}/response"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, withdrawn.StatusCode);
        Assert.Equal(0L, await CountAsync(factory, "SELECT count(*) FROM response_file"));
        Assert.False(Stored(factory, key));
    }

    [Fact]
    public async Task Download_ForAMember_IsAnAttachment_NotSniffed_AndAudited()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id, pdfId) = await AnsweredAsync(factory);
        using var _ = owner;
        using var anonymous = await factory.CreateReadyClientAsync();

        var file = await owner.GetAsync(Url($"/api/app/surveys/{id}/files/{pdfId}"), Cancel);
        var withoutSignIn = await anonymous.GetAsync(Url($"/api/app/surveys/{id}/files/{pdfId}"), Cancel);

        Assert.Equal(HttpStatusCode.OK, file.StatusCode);
        Assert.Equal(Pdf, await file.Content.ReadAsByteArrayAsync(Cancel));
        Assert.Equal("application/pdf", file.Content.Headers.ContentType?.MediaType);
        Assert.Equal("attachment", file.Content.Headers.ContentDisposition?.DispositionType);
        Assert.Equal("Spende-Maerz.pdf", file.Content.Headers.ContentDisposition?.FileNameStar);
        Assert.Equal("nosniff", file.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal(HttpStatusCode.Unauthorized, withoutSignIn.StatusCode);
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'response-file.downloaded'"));
    }

    [Fact]
    public async Task Download_InAnotherOrganisation_IsNotFound()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id, pdfId) = await AnsweredAsync(factory);
        using var _ = owner;
        await SurveysApiTests.ScalarAsync(factory, "INSERT INTO tenant (id, name, slug, created_at, embed_origins) VALUES ('00000000-0000-0000-0000-0000000000b2', 'Partner Ltd', 'partner', now(), '{}')");
        await SurveysApiTests.ScalarAsync(factory, "INSERT INTO membership (id, user_id, tenant_id, role, created_at) SELECT gen_random_uuid(), id, '00000000-0000-0000-0000-0000000000b2', 0, now() FROM app_user WHERE email = 'anna@acme.at'");
        (await owner.PutAsJsonAsync(Url("/api/app/session/tenant"), new { tenantId = "00000000-0000-0000-0000-0000000000b2" }, Cancel)).EnsureSuccessStatusCode();

        var file = await owner.GetAsync(Url($"/api/app/surveys/{id}/files/{pdfId}"), Cancel);
        var zip = await owner.GetAsync(Url($"/api/app/surveys/{id}/questions/q1/files"), Cancel);

        Assert.Equal(HttpStatusCode.NotFound, file.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, zip.StatusCode);
    }

    [Fact]
    public async Task DownloadAll_IsAZipOfTheQuestionsFiles_AndAudited()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id, _) = await AnsweredAsync(factory);
        using var __ = owner;

        var zip = await owner.GetAsync(Url($"/api/app/surveys/{id}/questions/q1/files"), Cancel);
        using var archive = new ZipArchive(new MemoryStream(await zip.Content.ReadAsByteArrayAsync(Cancel)), ZipArchiveMode.Read);

        Assert.Equal(HttpStatusCode.OK, zip.StatusCode);
        Assert.Equal("application/zip", zip.Content.Headers.ContentType?.MediaType);
        Assert.Equal("RECEIPT-files.zip", zip.Content.Headers.ContentDisposition?.FileNameStar);
        Assert.Equal(["001-Spende-Maerz.pdf", "002-IMG_2041.png"], archive.Entries.Select(entry => entry.FullName).Order());
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'response-files.downloaded'"));
    }

    [Fact]
    public async Task Results_TheQuestionsCard_CountsFilesAndBytes_AndListsTheLatest()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id, pdfId) = await AnsweredAsync(factory);
        using var _ = owner;

        var results = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/results?language=en"), Cancel);
        var card = results.GetProperty("questions")[0];
        var files = card.GetProperty("files");

        Assert.Equal(("file", 1), (card.GetProperty("type").GetString(), card.GetProperty("answered").GetInt32()));
        Assert.Equal((2, (long)(Pdf.Length + Png.Length)), (files.GetProperty("count").GetInt32(), files.GetProperty("bytes").GetInt64()));
        Assert.Equal(["IMG_2041.png", "Spende-Maerz.pdf"], files.GetProperty("latest").EnumerateArray().Select(file => file.GetProperty("name").GetString()).Order());
        Assert.Contains(pdfId, files.GetProperty("latest").EnumerateArray().Select(file => file.GetProperty("id").GetString()));
        Assert.Equal(JsonValueKind.Null, files.GetProperty("latest")[0].GetProperty("person").ValueKind);
    }

    [Fact]
    public async Task OneResponse_ListsItsFiles()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id, pdfId) = await AnsweredAsync(factory);
        using var _ = owner;
        var responseId = (Guid)(await SurveysApiTests.ScalarAsync(factory, "SELECT id FROM response"))!;

        var detail = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses/{responseId}"), Cancel);
        var receipt = detail.GetProperty("answers")[0];

        Assert.Equal("Spende-Maerz.pdf, IMG_2041.png", receipt.GetProperty("value").GetString());
        Assert.Equal(pdfId, receipt.GetProperty("files")[0].GetProperty("id").GetString());
    }

    [Fact]
    public async Task Export_HoldsTheNames_AndAColumnWithLinks()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id, pdfId) = await AnsweredAsync(factory);
        using var _ = owner;

        var file = await ExportApiTests.ExportAsync(factory, owner, id, new { format = "csv", values = "codes" });
        var lines = Encoding.UTF8.GetString(await file.Content.ReadAsByteArrayAsync(Cancel)).TrimStart('﻿').Split("\r\n", StringSplitOptions.RemoveEmptyEntries);

        Assert.EndsWith(",RECEIPT,RECEIPT_links,NOTE", lines[0], StringComparison.Ordinal);
        Assert.Contains("Spende-Maerz.pdf; IMG_2041.png", lines[1], StringComparison.Ordinal);
        Assert.Contains($"/api/app/surveys/{id}/files/{pdfId}; ", lines[1], StringComparison.Ordinal);
    }

    [Fact]
    public async Task PublicApi_AKeyWithResponsesRead_DownloadsAFile()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id, pdfId) = await AnsweredAsync(factory);
        using var _ = owner;
        var (secret, _) = await ApiKeysApiTests.CreateKeyAsync(owner, ["responses:read"]);
        var (other, _) = await ApiKeysApiTests.CreateKeyAsync(owner, ["surveys:read"]);
        using var key = factory.CreateClient();
        key.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        using var without = factory.CreateClient();
        without.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", other);

        var responses = await key.GetFromJsonAsync<JsonElement>(Url($"/api/v1/surveys/{id}/responses"), Cancel);
        var links = responses.GetProperty("items")[0].GetProperty("answers").EnumerateArray().Single(answer => answer.GetProperty("variable").GetString() == "RECEIPT_links").GetProperty("value").GetString();
        var file = await key.GetAsync(Url($"/api/v1/surveys/{id}/files/{pdfId}"), Cancel);
        var refused = await without.GetAsync(Url($"/api/v1/surveys/{id}/files/{pdfId}"), Cancel);

        Assert.StartsWith($"/api/v1/surveys/{id}/files/{pdfId}; ", links, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, file.StatusCode);
        Assert.Equal(Pdf, await file.Content.ReadAsByteArrayAsync(Cancel));
        Assert.Equal("nosniff", file.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(1L, await CountAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'response-file.downloaded'"));
    }

    [Fact]
    public void MayAnswerInEmail_AFileUploadFirst_IsNever()
    {
        var definition = System.Text.Json.JsonSerializer.Deserialize<Askwerk.Domain.Surveys.SurveyDefinition>(Definition().ToJsonString(), Askwerk.Domain.Surveys.SurveyDefinitionJson.Options)!;

        var may = Askwerk.Api.App.Messages.MessageComposer.MayAnswerInEmail(definition, definition.Pages[0].Questions[0]);

        Assert.False(may);
    }
}
