// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// Versions and release notes (W51, AWK-84): the notes of every version, their screenshots, and the last version each
/// person has seen. The notes come from the fixture folder of Askwerk.Tests.Application.
/// </summary>
public sealed class ReleasesApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<AskwerkApiFactory> ReleaseFactoryAsync(PostgresServer server)
    {
        var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        factory.Configuration["ASKWERK_RELEASES_DIR"] = FixtureDirectory();
        factory.Configuration["ASKWERK_VERSION"] = "1.5.0";

        return factory;
    }

    [Fact]
    public async Task Releases_SignedIn_ListsEveryVersionNewestFirstInThePersonsLanguage()
    {
        await using var factory = await ReleaseFactoryAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var english = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/releases?language=en"), Cancel);
        var german = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/releases?language=de"), Cancel);

        Assert.Equal(("1.5.0", false), (english.GetProperty("current").GetProperty("version").GetString(), english.GetProperty("current").GetProperty("development").GetBoolean()));
        var versions = english.GetProperty("versions").EnumerateArray().ToList();
        Assert.Equal(["1.5.0", "1.4.0", "1.3.2"], versions.Select(version => version.GetProperty("version").GetString()));
        Assert.Equal(("2026-11-14", "Survey kits and Themes", false), (versions[0].GetProperty("date").GetString(), versions[0].GetProperty("title").GetString(), versions[0].GetProperty("fixesOnly").GetBoolean()));
        var first = versions[0].GetProperty("points")[0];
        Assert.Equal("Templates are now Survey kits.", first.GetProperty("lead").GetString());
        Assert.Equal(["/api/app/releases/1.5.0/images/kits.png", "/api/app/releases/1.5.0/images/themes.png"], first.GetProperty("images").EnumerateArray().Select(image => image.GetString()));
        Assert.True(versions[0].GetProperty("points")[2].GetProperty("fixed").GetBoolean());
        Assert.True(versions[2].GetProperty("fixesOnly").GetBoolean());
        Assert.Equal(["Umfrage-Kits und Themes", "Demo surveys", "Fixes"], german.GetProperty("versions").EnumerateArray().Select(version => version.GetProperty("title").GetString()));
    }

    [Fact]
    public async Task Releases_NotSignedIn_IsUnauthorized()
    {
        await using var factory = await ReleaseFactoryAsync(server);
        using var client = await factory.CreateReadyClientAsync();

        var list = await client.GetAsync(Url("/api/app/releases"), Cancel);
        var image = await client.GetAsync(Url("/api/app/releases/1.5.0/images/kits.png"), Cancel);

        Assert.Equal((HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized), (list.StatusCode, image.StatusCode));
    }

    [Fact]
    public async Task ReleaseImage_ServesThePicturesOfAVersion_AndNothingElse()
    {
        await using var factory = await ReleaseFactoryAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var picture = await owner.GetAsync(Url("/api/app/releases/1.5.0/images/kits.png"), Cancel);
        var text = await owner.GetAsync(Url("/api/app/releases/1.5.0/images/secret.txt"), Cancel);
        var missing = await owner.GetAsync(Url("/api/app/releases/1.5.0/images/missing.png"), Cancel);
        var climbing = await owner.GetAsync(Url("/api/app/releases/1.5.0/images/..%2F1.4.0%2Fdemo.png"), Cancel);
        var backslash = await owner.GetAsync(Url("/api/app/releases/1.5.0/images/..%5C1.4.0%5Cdemo.png"), Cancel);
        var notAVersion = await owner.GetAsync(Url("/api/app/releases/drafts/images/notes.en.md"), Cancel);

        Assert.Equal((HttpStatusCode.OK, "image/png"), (picture.StatusCode, picture.Content.Headers.ContentType?.MediaType));
        Assert.Equal([0x89, 0x50, 0x4e, 0x47], (await picture.Content.ReadAsByteArrayAsync(Cancel))[..4]);
        Assert.Equal(
            [HttpStatusCode.NotFound, HttpStatusCode.NotFound, HttpStatusCode.NotFound, HttpStatusCode.NotFound, HttpStatusCode.NotFound],
            new[] { text, missing, climbing, backslash, notAVersion }.Select(response => response.StatusCode));
    }

    [Fact]
    public async Task SeenVersion_IsStoredWithThePerson()
    {
        await using var factory = await ReleaseFactoryAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var before = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel);
        var saved = await owner.PutAsJsonAsync(Url("/api/app/account/seen-version"), new { version = "1.5.0" }, Cancel);
        var invalid = await owner.PutAsJsonAsync(Url("/api/app/account/seen-version"), new { version = "../1.5" }, Cancel);
        var after = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel);

        Assert.Equal(JsonValueKind.Null, before.GetProperty("seenVersion").ValueKind);
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.BadRequest), (saved.StatusCode, invalid.StatusCode));
        Assert.Equal("1.5.0", after.GetProperty("seenVersion").GetString());
    }

    [Fact]
    public async Task Releases_DevelopmentBuildWithoutNotes_IsFlaggedAndEmpty()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var releases = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/releases"), Cancel);

        Assert.Equal(("0.0.0-test", true), (releases.GetProperty("current").GetProperty("version").GetString(), releases.GetProperty("current").GetProperty("development").GetBoolean()));
        Assert.Equal(0, releases.GetProperty("versions").GetArrayLength());
    }

    /// <summary>The release notes fixture of Askwerk.Tests.Application, found from the test binaries.</summary>
    private static string FixtureDirectory()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);

        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "Askwerk.Tests.Application", "Askwerk.Tests.Application.csproj")))
        {
            directory = directory.Parent;
        }

        return Path.Combine(directory?.FullName ?? throw new InvalidOperationException("src/backend not found above the test binaries."), "Askwerk.Tests.Application", "Releases", "fixture");
    }
}
