// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Api.App.Diagnostics;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// This Askwerk → Diagnostics (W66, AWK-119): installation administrators see the parts, the last hour, background work
/// and recent errors of this instance; nothing personal shows.
/// </summary>
public sealed class DiagnosticsApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    [Fact]
    public async Task Diagnostics_CountsTheLastHour_WaitingWork_AndRecentErrors_ForInstallationAdministratorsOnly()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var (editor, _) = await MembersApiTests.JoinedAsync(factory, owner, "cleo@acme.at", "editor", "Cleo Novak");
        using var __ = editor;
        var id = await SurveysApiTests.CreateSurveyAsync(owner, "Pulse");
        var definition = new JsonObject
        {
            ["schemaVersion"] = 1,
            ["languages"] = new JsonArray("en"),
            ["defaultLanguage"] = "en",
            ["pages"] = new JsonArray(new JsonObject { ["id"] = "p1", ["questions"] = new JsonArray(new JsonObject { ["id"] = "q1", ["variable"] = "NOTE", ["type"] = "short-text", ["text"] = new JsonObject { ["en"] = "Note" }, ["required"] = false }) }),
        };
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();

        // A respondent answers; someone mistypes a password; the designer reports an error with an email in it.
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en" }, Cancel)).EnsureSuccessStatusCode();
        (await respondent.PostAsync(Url($"/api/app/run/{id}/response/complete"), null, Cancel)).EnsureSuccessStatusCode();
        using var stranger = await factory.CreateReadyClientAsync();
        await stranger.PostAsJsonAsync(Url("/api/app/session"), new { email = "anna@acme.at", password = "wrong one" }, Cancel);
        var batch = new { service = "designer", records = new[] { new { kind = "log", level = "error", name = "api.failed", message = "Could not save for lena@acme.at", route = "/surveys/abc?tab=x", traceId = "4bf92f3577b34da6a3ce929d0e0e4736" } } };
        (await stranger.PostAsJsonAsync(Url("/api/app/telemetry"), batch, Cancel)).EnsureSuccessStatusCode();

        // An invitation waits: the job runner is manual in tests.
        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = new[] { new { email = "lena@acme.at", name = "Lena Gruber", language = "en" } }, send = false }, Cancel)).EnsureSuccessStatusCode();
        await SurveysApiTests.ScalarAsync(factory, "INSERT INTO job (id, tenant_id, kind, payload, run_at, attempts, created_at) SELECT gen_random_uuid(), tenant_id, 'send-invitations', '{}', now() - interval '2 minutes', 0, now() FROM survey LIMIT 1");

        var forbidden = await editor.GetAsync(Url("/api/app/installation/diagnostics"), Cancel);
        var seen = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/diagnostics"), Cancel);
        var text = seen.GetRawText();

        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        Assert.False(string.IsNullOrEmpty(seen.GetProperty("version").GetString()));
        Assert.Equal("ok", seen.GetProperty("parts").GetProperty("database").GetProperty("state").GetString());
        Assert.Equal("off", seen.GetProperty("parts").GetProperty("monitoring").GetProperty("state").GetString());
        var hour = seen.GetProperty("lastHour");
        Assert.Equal(12, hour.GetProperty("requests").GetArrayLength());
        Assert.True(Sum(hour, "requests") >= 5);
        Assert.Equal((1, 1, 1, 1), (Sum(hour, "responsesStarted"), Sum(hour, "responsesFinished"), Sum(hour, "signInFailures"), Sum(hour, "designerErrors")));
        var invitations = seen.GetProperty("work").EnumerateArray().Single(row => row.GetProperty("key").GetString() == "invitations");
        Assert.True(invitations.GetProperty("waiting").GetInt32() >= 1);
        Assert.True(invitations.GetProperty("oldestSeconds").GetInt32() >= 100);
        var error = seen.GetProperty("errors").EnumerateArray().First();
        Assert.Equal("Designer · /surveys/abc", error.GetProperty("where").GetString());
        Assert.Equal("4bf92f3577b34da6a3ce929d0e0e4736", error.GetProperty("traceId").GetString());
        Assert.DoesNotContain("lena@acme.at", text, StringComparison.Ordinal);
        Assert.DoesNotContain("tab=x", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Metrics_KeepTheLastHourInSteps_BackgroundWorkForADay_AndScrubFailures()
    {
        var clock = new ManualClock(new DateTimeOffset(2026, 12, 9, 10, 0, 0, TimeSpan.Zero));
        using var metrics = new AskwerkMetrics(clock);

        metrics.Request(20, 200);
        metrics.Request(40, 500);
        clock.Advance(TimeSpan.FromMinutes(10));
        metrics.Request(400, 200);
        metrics.WorkDone("send-reminders", TimeSpan.FromSeconds(1));
        metrics.WorkFailed("send-invitations", "Mailbox unavailable: <lena@acme.at> 1234567");
        metrics.Webhook(false, 120, "https://crm.example.org/hook?key=secret", 503);
        metrics.Email(sent: false);

        Assert.Equal([0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1], metrics.LastHour("requests"));
        Assert.Equal(1, metrics.LastHour("server-errors").Sum());
        Assert.Equal((40d, 400d), metrics.RequestTimes());
        Assert.Equal((1, 1), (metrics.Day("invitations", failed: false), metrics.Day("invitations", failed: true)));
        Assert.Equal("Mailbox unavailable: <[email]> [number]", metrics.LastFailure("invitations")?.What);
        Assert.Equal("https://crm.example.org answered 503", metrics.LastFailure("webhooks")?.What);
        Assert.Equal(1, metrics.Day("email-failed", failed: false));

        clock.Advance(TimeSpan.FromHours(25));

        Assert.Equal(0, metrics.LastHour("requests").Sum());
        Assert.Null(metrics.RequestTimes());
        Assert.Equal(0, metrics.Day("invitations", failed: true));
        Assert.Null(metrics.LastFailure("invitations"));
    }

    private sealed class ManualClock(DateTimeOffset start) : TimeProvider
    {
        private DateTimeOffset now = start;

        public override DateTimeOffset GetUtcNow() => now;

        public void Advance(TimeSpan by) => now += by;
    }

    private static long Sum(JsonElement hour, string name) => hour.GetProperty(name).EnumerateArray().Sum(each => each.GetInt64());

    [Fact]
    public async Task RecentErrors_KeepRefusalsWithTheirCode_FoundByTheReference_ButNotSignedOutOrNotFound()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var (editor, _) = await MembersApiTests.JoinedAsync(factory, owner, "cleo@acme.at", "editor", "Cleo Novak");
        using var __ = editor;
        var id = await SurveysApiTests.CreateSurveyAsync(owner, "Customer survey 2027");

        // Adding people to a draft is refused; an empty list is invalid; a missing survey and a stranger are ordinary answers.
        var refused = await editor.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = new[] { new { email = "lena@acme.at", firstName = "Lena", lastName = "Gruber" } }, send = false }, Cancel);
        var traceId = (await refused.Content.ReadFromJsonAsync<JsonElement>(Cancel)).GetProperty("traceId").GetString()!;
        using var empty = new MultipartFormDataContent { { new ByteArrayContent([]), "file", "people.csv" } };
        var invalid = await editor.PostAsync(Url($"/api/app/surveys/{id}/participants/table"), empty, Cancel);
        await editor.GetAsync(Url($"/api/app/surveys/{Guid.NewGuid()}"), Cancel);
        using var stranger = await factory.CreateReadyClientAsync();
        await stranger.GetAsync(Url("/api/app/surveys"), Cancel);

        var forbidden = await editor.GetAsync(Url("/api/app/installation/diagnostics/errors"), Cancel);
        var reference = traceId[..8].ToUpperInvariant();
        var found = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/installation/diagnostics/errors?search={reference}"), Cancel);
        var all = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/diagnostics/errors"), Cancel);
        var byPerson = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/diagnostics/errors?search=cleo"), Cancel);

        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        var item = Assert.Single(found.GetProperty("items").EnumerateArray());
        Assert.Equal("not-published", item.GetProperty("code").GetString());
        Assert.Equal(409, item.GetProperty("status").GetInt32());
        Assert.Equal("Participants.Invite", item.GetProperty("action").GetString());
        Assert.Equal("Customer survey 2027", item.GetProperty("subject").GetString());
        Assert.Equal("user", item.GetProperty("actorKind").GetString());
        Assert.Equal("Cleo Novak", item.GetProperty("actor").GetString());
        Assert.Equal(traceId, item.GetProperty("traceId").GetString());

        // The editor's refusals, newest first: Diagnostics refused (403), the empty list, the draft; not the 404 or the 401.
        var codes = all.GetProperty("items").EnumerateArray().Select(row => $"{row.GetProperty("status").GetInt32()} {row.GetProperty("code").GetString()}").ToList();
        Assert.Equal(["403 ", "400 no-rows", "409 not-published"], codes, StringComparer.Ordinal);
        Assert.Equal(3, byPerson.GetProperty("items").GetArrayLength());
    }
}
