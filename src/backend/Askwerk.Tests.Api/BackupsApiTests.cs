// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Application.Backups;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// Administration → This Askwerk → Backups (W61, AWK-108): back up now or on a schedule, on this server or by SFTP,
/// optionally encrypted; download and delete; keep the last N. pg_dump is replaced by <see cref="FakeDumpTool"/>.
/// </summary>
public sealed class BackupsApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    [Fact]
    public async Task Backups_AreForInstallationAdministratorsOnly()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var (colleague, _) = await MembersApiTests.JoinedAsync(factory, owner, "ben@acme.at", "admin");
        using var __ = colleague;

        var read = await colleague.GetAsync(Url("/api/app/installation/backups"), Cancel);
        var now = await colleague.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
        var schedule = await colleague.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("daily"), Cancel);

        Assert.Equal((HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden), (read.StatusCode, now.StatusCode, schedule.StatusCode));
    }

    [Fact]
    public async Task FirstVisit_SaysThereIsNoBackupAndNoSchedule()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var page = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/backups"), Cancel);

        Assert.Equal(("off", "server", 14, false), (page.GetProperty("schedule").GetProperty("frequency").GetString(), page.GetProperty("schedule").GetProperty("target").GetString(), page.GetProperty("schedule").GetProperty("keep").GetInt32(), page.GetProperty("schedule").GetProperty("hasPassword").GetBoolean()));
        Assert.Equal(JsonValueKind.Null, page.GetProperty("next").ValueKind);
        Assert.Empty(page.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task BackUpNow_OnThisServer_WritesAnArchiveWithTheDatabaseAndFiles_ListsAndAuditsIt()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        Directory.CreateDirectory(Path.Combine(factory.DataDirectory, "assets", "t1"));
        await File.WriteAllTextAsync(Path.Combine(factory.DataDirectory, "assets", "t1", "logo.webp"), "LOGO", Cancel);

        var started = await owner.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
        var item = await DoneAsync(owner);
        var download = await owner.GetAsync(Url($"/api/app/installation/backups/{item.GetProperty("id").GetString()}/download"), Cancel);
        var bytes = await download.Content.ReadAsByteArrayAsync(Cancel);
        var parts = new Dictionary<string, string>();
        var manifest = await BackupArchive.ReadAsync(new MemoryStream(bytes), null, path => new Capture(text => parts[path] = text), Cancel);

        Assert.Equal(HttpStatusCode.Accepted, started.StatusCode);
        Assert.Equal(("done", "server", "person", false), (item.GetProperty("status").GetString(), item.GetProperty("target").GetString(), item.GetProperty("by").GetString(), item.GetProperty("encrypted").GetBoolean()));
        Assert.Equal(bytes.Length, item.GetProperty("size").GetInt64());
        Assert.Equal("application/octet-stream", download.Content.Headers.ContentType?.MediaType);
        Assert.EndsWith(".askwerk-backup", download.Content.Headers.ContentDisposition?.FileNameStar ?? download.Content.Headers.ContentDisposition?.FileName?.Trim('"'), StringComparison.Ordinal);
        Assert.StartsWith(FakeDumpTool.Marker, parts[BackupArchive.DatabasePart], StringComparison.Ordinal);
        Assert.Equal("LOGO", parts["files/assets/t1/logo.webp"]);
        Assert.DoesNotContain(parts.Keys, path => path.StartsWith("files/backups/", StringComparison.Ordinal));
        Assert.Equal((1, 1), (manifest.Counts.Organisations, manifest.Counts.People));
        Assert.Equal(BackupArchive.Fingerprint(AskwerkApiFactory.DataKey), manifest.DataKeyFingerprint);
        Assert.False(string.IsNullOrEmpty(manifest.LastMigration));
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'backup.made' AND tenant_id IS NULL"));
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'backup.downloaded'"));
    }

    [Fact]
    public async Task Schedule_IsSavedWithoutShowingSecrets_AndCheckedField_ByField()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var saved = await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("daily", target: "sftp", password: "correct horse"), Cancel);
        var page = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/backups"), Cancel);
        var invalid = await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), new { frequency = "hourly", at = "25:00", keep = 0, target = "sftp", sftpHost = "", sftpPort = 22 }, Cancel);
        var errors = (await invalid.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("errors");
        var keptSecrets = await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("weekly", target: "sftp", secret: null, password: null), Cancel);
        var after = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/backups"), Cancel);
        var stored = (string)(await SurveysApiTests.ScalarAsync(factory, "SELECT password FROM backup_schedule"))!;

        Assert.Equal(HttpStatusCode.NoContent, saved.StatusCode);
        var schedule = page.GetProperty("schedule");
        Assert.Equal(("daily", "03:00", "sftp", "backup.example.org", true, true), (schedule.GetProperty("frequency").GetString(), schedule.GetProperty("at").GetString(), schedule.GetProperty("target").GetString(), schedule.GetProperty("sftpHost").GetString(), schedule.GetProperty("hasSftpSecret").GetBoolean(), schedule.GetProperty("hasPassword").GetBoolean()));
        Assert.False(schedule.TryGetProperty("password", out _));
        Assert.NotEqual(JsonValueKind.Null, page.GetProperty("next").ValueKind);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.True(errors.TryGetProperty("frequency", out _) && errors.TryGetProperty("at", out _) && errors.TryGetProperty("keep", out _) && errors.TryGetProperty("sftpHost", out _));
        Assert.Equal(HttpStatusCode.NoContent, keptSecrets.StatusCode);
        Assert.Equal(("weekly", true, true), (after.GetProperty("schedule").GetProperty("frequency").GetString(), after.GetProperty("schedule").GetProperty("hasSftpSecret").GetBoolean(), after.GetProperty("schedule").GetProperty("hasPassword").GetBoolean()));
        Assert.DoesNotContain("correct horse", stored, StringComparison.Ordinal);
        Assert.Equal(2L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'backup.schedule-changed' AND diff NOT LIKE '%correct horse%' AND diff NOT LIKE '%s3cret%'"));
    }

    [Fact]
    public async Task WithAPassword_TheArchiveIsEncrypted()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("off", password: "correct horse"), Cancel);

        await owner.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
        var item = await DoneAsync(owner);
        var bytes = await owner.GetByteArrayAsync(Url($"/api/app/installation/backups/{item.GetProperty("id").GetString()}/download"), Cancel);

        Assert.True(item.GetProperty("encrypted").GetBoolean());
        Assert.True(await BackupArchive.IsEncryptedAsync(new MemoryStream(bytes), Cancel));
        Assert.NotNull(await BackupArchive.ReadAsync(new MemoryStream(bytes), "correct horse", _ => null, Cancel));
    }

    [Fact]
    public async Task BySftp_TheArchiveGoesToTheServer_IsDownloadedFromIt_AndDeletedThere()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("off", target: "sftp"), Cancel);

        await owner.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
        var item = await DoneAsync(owner);
        var id = item.GetProperty("id").GetString();
        var remote = factory.Sftp.Files.Keys.Single();
        var download = await owner.GetByteArrayAsync(Url($"/api/app/installation/backups/{id}/download"), Cancel);
        var deleted = await owner.DeleteAsync(Url($"/api/app/installation/backups/{id}"), Cancel);
        var page = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/backups"), Cancel);

        Assert.StartsWith("/askwerk/askwerk-", remote, StringComparison.Ordinal);
        Assert.EndsWith(BackupArchive.Extension, remote, StringComparison.Ordinal);
        Assert.Equal(factory.Sftp.Files.GetValueOrDefault(remote) ?? download, download);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Empty(factory.Sftp.Files);
        Assert.Empty(page.GetProperty("items").EnumerateArray());
        Assert.Empty(Directory.EnumerateFiles(Path.Combine(factory.DataDirectory, "backups"), "*", SearchOption.AllDirectories));
    }

    [Fact]
    public async Task AFailedBackup_SaysWhy_AndTryAgainWorks()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("off", target: "sftp", secret: "wrong"), Cancel);

        await owner.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
        var failed = await FinishedAsync(owner);
        await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("off", target: "sftp"), Cancel);
        await owner.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
        var page = await WaitAsync(owner, items => items.Any(item => item.GetProperty("status").GetString() == "done"));

        Assert.Equal(("failed", "sign-in-failed"), (failed.GetProperty("status").GetString(), failed.GetProperty("error").GetString()));
        Assert.Equal(["done", "failed"], page.Select(item => item.GetProperty("status").GetString()));
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'backup.failed'"));
        Assert.Empty(Directory.EnumerateFiles(Path.Combine(factory.DataDirectory, "backups"), "*", SearchOption.AllDirectories));
    }

    [Fact]
    public async Task KeepTheLastTwo_DeletesOlderBackups()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), Schedule("off", keep: 2), Cancel);

        for (var round = 1; round <= 3; round++)
        {
            await owner.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
            await WaitAsync(owner, items => items.Count(item => item.GetProperty("status").GetString() == "done") == Math.Min(round, 2) && items.All(item => item.GetProperty("status").GetString() != "running"));
        }

        var page = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/backups"), Cancel);

        Assert.Equal(2, page.GetProperty("items").GetArrayLength());
        Assert.Equal(2, Directory.GetFiles(Path.Combine(factory.DataDirectory, "backups"), "*" + BackupArchive.Extension).Length);
    }

    [Fact]
    public async Task TestConnection_ChecksTheSftpServer()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var good = await owner.PostAsJsonAsync(Url("/api/app/installation/backups/test-sftp"), new { sftpHost = "backup.example.org", sftpPort = 22, sftpUser = "askwerk", sftpFolder = "/askwerk", sftpSecret = "s3cret" }, Cancel);
        var bad = await owner.PostAsJsonAsync(Url("/api/app/installation/backups/test-sftp"), new { sftpHost = "backup.example.org", sftpPort = 22, sftpUser = "askwerk", sftpFolder = "/askwerk", sftpSecret = "nope" }, Cancel);

        Assert.Equal(HttpStatusCode.NoContent, good.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal("sign-in-failed", (await bad.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("code").GetString());
    }

    internal static object Schedule(string frequency, string target = "server", string? secret = "s3cret", string? password = "", int keep = 14) => new
    {
        frequency,
        at = "03:00",
        weekday = 0,
        keep,
        target,
        sftpHost = target == "sftp" ? "backup.example.org" : null,
        sftpPort = 22,
        sftpUser = target == "sftp" ? "askwerk" : null,
        sftpFolder = target == "sftp" ? "/askwerk" : null,
        sftpSecret = target == "sftp" ? secret : null,
        password,
    };

    internal static async Task<JsonElement> DoneAsync(HttpClient client)
    {
        var item = await FinishedAsync(client);
        Assert.Equal("done", item.GetProperty("status").GetString());

        return item;
    }

    private static async Task<JsonElement> FinishedAsync(HttpClient client) =>
        (await WaitAsync(client, items => items.Count > 0 && items[0].GetProperty("status").GetString() != "running"))[0];

    private static async Task<List<JsonElement>> WaitAsync(HttpClient client, Func<List<JsonElement>, bool> condition)
    {
        for (var attempt = 0; attempt < 200; attempt++)
        {
            var page = await client.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/backups"), Cancel);
            var items = page.GetProperty("items").EnumerateArray().ToList();

            if (condition(items))
            {
                return items;
            }

            await Task.Delay(50, Cancel);
        }

        throw new TimeoutException("The backup did not finish.");
    }

    /// <summary>Collects a part as text.</summary>
    private sealed class Capture(Action<string> done) : MemoryStream
    {
        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                done(System.Text.Encoding.UTF8.GetString(ToArray()));
            }

            base.Dispose(disposing);
        }
    }
}
