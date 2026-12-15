// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Application.Backups;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// Restoring a backup in the setup wizard of a fresh Askwerk (W61 B–D, AWK-108): upload, check (password, complete,
/// not from a newer Askwerk, the same data key), restore the database and the files, then restart. pg_restore and the
/// restart are replaced by <see cref="FakeDumpTool"/> and <see cref="FakeRestarter"/>.
/// </summary>
public sealed class RestoreApiTests(PostgresServer server)
{
    private const string Password = "a long backup password";

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    [Fact]
    public async Task Restore_ChecksThePassword_ShowsWhatIsInIt_ThenBringsBackTheDatabaseAndFiles()
    {
        var backup = await MakeBackupAsync();
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var client = await factory.CreateReadyClientAsync();
        await File.WriteAllTextAsync(Path.Combine(factory.DataDirectory, "fresh.txt"), "from the empty install", Cancel);

        var token = await UploadAsync(client, backup);
        var wrong = await client.PostAsJsonAsync(Url("/api/app/setup/restore/check"), new { token, password = "not it" }, Cancel);
        var missing = await client.PostAsJsonAsync(Url("/api/app/setup/restore/check"), new { token, password = (string?)null }, Cancel);
        var right = await client.PostAsJsonAsync(Url("/api/app/setup/restore/check"), new { token, password = Password }, Cancel);
        var facts = await right.Content.ReadFromJsonAsync<JsonElement>(Cancel);

        Assert.Equal("password-wrong", await CodeAsync(wrong));
        Assert.Equal("password-required", await CodeAsync(missing));
        Assert.Equal(HttpStatusCode.OK, right.StatusCode);
        Assert.Equal(("0.0.0-test", "0.0.0-test", true), (facts.GetProperty("askwerkVersion").GetString(), facts.GetProperty("thisVersion").GetString(), facts.GetProperty("encrypted").GetBoolean()));
        Assert.Equal((1, 1), (facts.GetProperty("counts").GetProperty("organisations").GetInt32(), facts.GetProperty("counts").GetProperty("people").GetInt32()));

        var start = await client.PostAsJsonAsync(Url("/api/app/setup/restore/start"), new { token, password = Password }, Cancel);
        var progress = await FinishedAsync(client);

        Assert.Equal(HttpStatusCode.Accepted, start.StatusCode);
        Assert.Equal("done", progress.GetProperty("state").GetString());
        Assert.StartsWith(FakeDumpTool.Marker, Assert.Single(factory.DumpTool.Restored), StringComparison.Ordinal);
        Assert.Equal("LOGO", await File.ReadAllTextAsync(Path.Combine(factory.DataDirectory, "assets", "t1", "logo.webp"), Cancel));
        Assert.False(File.Exists(Path.Combine(factory.DataDirectory, "fresh.txt")));
        await RestartedAsync(factory);
        Assert.Empty(Directory.GetFiles(Path.Combine(factory.DataDirectory, "restore")));
    }

    [Fact]
    public async Task Restore_RefusesWhatIsNotABackup_IsDamaged_ComesFromANewerAskwerk_OrHasAnotherDataKey()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var client = await factory.CreateReadyClientAsync();
        var plain = await MakeBackupAsync(password: null);
        var cut = plain[..(plain.Length - 600)];

        Assert.Equal("not-a-backup", await CheckAsync(client, "just a text file"u8.ToArray()));
        Assert.Equal("damaged", await CheckAsync(client, cut));
        Assert.Equal("newer", await CheckAsync(client, await CraftAsync(lastMigration: "29991231000000_FromTheFuture", dataKey: AskwerkApiFactory.DataKey)));
        Assert.Equal("data-key-differs", await CheckAsync(client, await CraftAsync(lastMigration: null, dataKey: "another key altogether")));
        Assert.Empty(factory.DumpTool.Restored);
    }

    [Fact]
    public async Task Restore_IsOnlyForAFreshAskwerk()
    {
        var backup = await MakeBackupAsync(password: null);
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        using var content = new ByteArrayContent(backup);
        var upload = await owner.PutAsync(Url("/api/app/setup/restore/upload"), content, Cancel);
        var check = await owner.PostAsJsonAsync(Url("/api/app/setup/restore/check"), new { token = "x", password = (string?)null }, Cancel);

        Assert.Equal((HttpStatusCode.NotFound, HttpStatusCode.NotFound), (upload.StatusCode, check.StatusCode));
    }

    /// <summary>A backup made by another Askwerk with one organisation, its owner and one file.</summary>
    private async Task<byte[]> MakeBackupAsync(string? password = Password)
    {
        await using var source = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(source);
        Directory.CreateDirectory(Path.Combine(source.DataDirectory, "assets", "t1"));
        await File.WriteAllTextAsync(Path.Combine(source.DataDirectory, "assets", "t1", "logo.webp"), "LOGO", Cancel);
        var schedule = await owner.PutAsJsonAsync(Url("/api/app/installation/backups/schedule"), BackupsApiTests.Schedule("off", password: password ?? ""), Cancel);
        Assert.Equal(HttpStatusCode.NoContent, schedule.StatusCode);
        await owner.PostAsync(Url("/api/app/installation/backups/now"), null, Cancel);
        var item = await BackupsApiTests.DoneAsync(owner);

        return await owner.GetByteArrayAsync(Url($"/api/app/installation/backups/{item.GetProperty("id").GetString()}/download"), Cancel);
    }

    /// <summary>A valid backup with made-up facts.</summary>
    private static async Task<byte[]> CraftAsync(string? lastMigration, string dataKey)
    {
        var folder = Path.Combine(Path.GetTempPath(), "askwerk-craft-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);

        try
        {
            var dump = Path.Combine(folder, "dump");
            await File.WriteAllTextAsync(dump, FakeDumpTool.Marker + "crafted", Cancel);
            var facts = new BackupFacts("9.9.9", lastMigration ?? KnownMigration(), DateTimeOffset.UtcNow, "Crafted", new BackupCounts(1, 1, 0, 0, 0), BackupArchive.Fingerprint(dataKey));
            using var output = new MemoryStream();
            await BackupArchive.WriteAsync(output, facts, dump, folder, [], null, Cancel);

            return output.ToArray();
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    private static string KnownMigration()
    {
        using var context = Askwerk.Infrastructure.Persistence.AskwerkDbContext.Create("Host=localhost;Database=none");

        return Microsoft.EntityFrameworkCore.RelationalDatabaseFacadeExtensions.GetMigrations(context.Database).Last();
    }

    private static async Task<string> UploadAsync(HttpClient client, byte[] backup)
    {
        using var content = new ByteArrayContent(backup);
        content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        var upload = await client.PutAsync(Url("/api/app/setup/restore/upload"), content, Cancel);
        Assert.Equal(HttpStatusCode.OK, upload.StatusCode);

        return (await upload.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("token").GetString()!;
    }

    private static async Task<string?> CheckAsync(HttpClient client, byte[] backup)
    {
        var token = await UploadAsync(client, backup);
        var check = await client.PostAsJsonAsync(Url("/api/app/setup/restore/check"), new { token, password = (string?)null }, Cancel);

        return await CodeAsync(check);
    }

    private static async Task<string?> CodeAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

        return (await response.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("code").GetString();
    }

    private static async Task RestartedAsync(AskwerkApiFactory factory)
    {
        for (var attempt = 0; attempt < 200 && factory.Restarter.Restarts == 0; attempt++)
        {
            await Task.Delay(50, Cancel);
        }

        Assert.Equal(1, factory.Restarter.Restarts);
    }

    private static async Task<JsonElement> FinishedAsync(HttpClient client)
    {
        for (var attempt = 0; attempt < 200; attempt++)
        {
            var progress = await client.GetFromJsonAsync<JsonElement>(Url("/api/app/setup/restore/progress"), Cancel);

            if (progress.GetProperty("state").GetString() is "done" or "failed")
            {
                return progress;
            }

            await Task.Delay(50, Cancel);
        }

        throw new TimeoutException("The restore did not finish.");
    }
}
