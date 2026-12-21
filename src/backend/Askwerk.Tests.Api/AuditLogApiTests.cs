// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Askwerk.Api.App.Auditing;
using Askwerk.Tests.Integration;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// The Audit log screen (W64, AWK-112): the organisation's log for its owners and admins, the installation's log for
/// installation administrators; names and plain sentences, filters, CSV and JSON export, and the integrity check that
/// finds an entry changed in the database, records it once and emails the people responsible.
/// </summary>
public sealed partial class AuditLogApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    [Fact]
    public async Task TheOrganisationsLog_IsForOwnersAndAdmins_TheInstallationsForItsAdministrators()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var (admin, _) = await MembersApiTests.JoinedAsync(factory, owner, "ben@acme.at", "admin");
        using var __ = admin;
        await TwoFactorAsync(admin);
        var (editor, _) = await MembersApiTests.JoinedAsync(factory, owner, "cleo@acme.at", "editor", "Cleo Novak");
        using var ___ = editor;

        var codes = new[]
        {
            (await admin.GetAsync(Url("/api/app/audit"), Cancel)).StatusCode,
            (await editor.GetAsync(Url("/api/app/audit"), Cancel)).StatusCode,
            (await editor.GetAsync(Url("/api/app/audit/export?format=csv"), Cancel)).StatusCode,
            (await editor.PostAsync(Url("/api/app/audit/verify"), null, Cancel)).StatusCode,
            (await admin.GetAsync(Url("/api/app/installation/audit"), Cancel)).StatusCode,
            (await admin.PostAsync(Url("/api/app/installation/audit/verify"), null, Cancel)).StatusCode,
            (await owner.GetAsync(Url("/api/app/installation/audit"), Cancel)).StatusCode,
        };

        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.OK], codes);
    }

    [Fact]
    public async Task TheOrganisationsLog_ListsItsOwnEntries_NewestFirst_WithNamesAndSentences()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var survey = await SurveysApiTests.CreateSurveyAsync(owner, "Customer satisfaction 2027");

        var page = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/audit?lang=de"), Cancel);
        var items = page.GetProperty("items").EnumerateArray().ToList();
        var created = items.First(item => item.GetProperty("action").GetString() == "survey.created");

        Assert.Equal(items.Select(item => item.GetProperty("sequence").GetInt64()).OrderDescending(), items.Select(item => item.GetProperty("sequence").GetInt64()));
        Assert.Equal(("user", "Anna Berger", "anna@acme.at"), (created.GetProperty("actorKind").GetString(), created.GetProperty("actorName").GetString(), created.GetProperty("actorEmail").GetString()));
        Assert.Equal(("Hat eine Umfrage erstellt", "surveys", "Customer satisfaction 2027", survey), (created.GetProperty("what").GetString(), created.GetProperty("kind").GetString(), created.GetProperty("item").GetString(), created.GetProperty("entityId").GetString()));
        Assert.DoesNotContain(items, item => item.GetProperty("action").GetString() is "setup.completed" or "instance.initialized" or "user.signed-in");
        Assert.Equal(items.Count, page.GetProperty("total").GetInt32());
        Assert.Equal(JsonValueKind.Null, page.GetProperty("next").ValueKind);
        Assert.Equal(JsonValueKind.Null, page.GetProperty("check").ValueKind);
        Assert.Contains(page.GetProperty("actors").EnumerateArray(), actor => actor.GetProperty("name").GetString() == "Anna Berger" && actor.GetProperty("kind").GetString() == "user");
    }

    [Fact]
    public async Task Filters_ByKindPersonSearchAndTime_AndPagesGoBackwards()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await SurveysApiTests.CreateSurveyAsync(owner, "Customer satisfaction 2027");
        await SurveysApiTests.CreateSurveyAsync(owner, "Onboarding check");
        var (admin, _) = await MembersApiTests.JoinedAsync(factory, owner, "ben@acme.at", "admin");
        using var __ = admin;
        var all = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/audit"), Cancel);
        var ben = all.GetProperty("actors").EnumerateArray().Single(actor => actor.GetProperty("name").GetString() == "Ben Huber").GetProperty("key").GetString();

        var surveys = await Actions("/api/app/audit?kind=surveys");
        var people = await Actions("/api/app/audit?kind=people");
        var byBen = await Actions($"/api/app/audit?actor={Uri.EscapeDataString(ben!)}");
        var searched = await Actions("/api/app/audit?q=onboard");
        var future = await Actions($"/api/app/audit?from={Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(1).ToString("O"))}");
        var newest = all.GetProperty("items")[0].GetProperty("sequence").GetInt64();
        var older = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/audit?before={newest}"), Cancel);

        Assert.Equal(["survey.created", "survey.created"], surveys);
        Assert.All(people, action => Assert.Matches("^(member|membership|invitation)\\.", action));
        Assert.Contains("member.joined", byBen);
        Assert.All(byBen, action => Assert.Equal("member.joined", action));
        Assert.Equal(["survey.created"], searched);
        Assert.Empty(future);
        Assert.All(older.GetProperty("items").EnumerateArray(), item => Assert.True(item.GetProperty("sequence").GetInt64() < newest));
        Assert.Equal(all.GetProperty("total").GetInt32() - 1, older.GetProperty("items").GetArrayLength());

        async Task<List<string>> Actions(string path) =>
            [.. (await owner.GetFromJsonAsync<JsonElement>(Url(path), Cancel)).GetProperty("items").EnumerateArray().Select(item => item.GetProperty("action").GetString()!)];
    }

    [Fact]
    public async Task Export_AsCsvAndJson_OfTheFilteredList_IsItselfRecorded()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await SurveysApiTests.CreateSurveyAsync(owner, "=HYPERLINK(\"x\")");

        var csv = await owner.GetAsync(Url("/api/app/audit/export?format=csv&kind=surveys"), Cancel);
        var text = Encoding.UTF8.GetString(await csv.Content.ReadAsByteArrayAsync(Cancel)).TrimStart('﻿');
        var json = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/audit/export?format=json"), Cancel);
        var wrong = await owner.GetAsync(Url("/api/app/audit/export?format=xml"), Cancel);
        var lines = text.Split("\r\n", StringSplitOptions.RemoveEmptyEntries);

        Assert.Equal("text/csv", csv.Content.Headers.ContentType?.MediaType);
        Assert.StartsWith("audit-log-", csv.Content.Headers.ContentDisposition?.FileNameStar ?? csv.Content.Headers.ContentDisposition?.FileName?.Trim('"'), StringComparison.Ordinal);
        Assert.Equal("No.,When (UTC),Who,Email,What,Item,Changes,Action", lines[0]);
        Assert.Equal(2, lines.Length);
        Assert.Contains("Anna Berger,anna@acme.at,Created a survey,\"'=HYPERLINK(\"\"x\"\")\"", lines[1], StringComparison.Ordinal);
        Assert.All(json.EnumerateArray(), entry => Assert.Equal(64, entry.GetProperty("hash").GetString()!.Length));
        Assert.Equal("audit.exported", json[0].GetProperty("action").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        Assert.Equal(2L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'audit.exported' AND tenant_id IS NOT NULL"));
    }

    [Fact]
    public async Task VerifyNow_FindsAnEntryChangedInTheDatabase_RecordsItOnce_AndTellsOwnersAndAdministrators()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");
        await SurveysApiTests.CreateSurveyAsync(owner);
        await SurveysApiTests.CreateSurveyAsync(owner, "Second");

        var intact = await (await owner.PostAsync(Url("/api/app/audit/verify"), null, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var target = (long)(await SurveysApiTests.ScalarAsync(factory, "SELECT min(sequence) FROM audit_log WHERE action = 'survey.created'"))!;
        await SurveysApiTests.ScalarAsync(factory, $"UPDATE audit_log SET entity_id = 'someone-else' WHERE tenant_id IS NOT NULL AND sequence = {target}");
        factory.Emails.Sent.Clear();
        var broken = await (await owner.PostAsync(Url("/api/app/audit/verify"), null, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var again = await (await owner.PostAsync(Url("/api/app/audit/verify"), null, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var page = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/audit"), Cancel);

        Assert.True(intact.GetProperty("intact").GetBoolean());
        Assert.Equal((false, target), (broken.GetProperty("intact").GetBoolean(), broken.GetProperty("brokenAt").GetInt64()));
        Assert.Equal((false, target), (again.GetProperty("intact").GetBoolean(), again.GetProperty("brokenAt").GetInt64()));
        Assert.Equal(1L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_log WHERE action = 'audit.broken' AND actor_kind = 'Job' AND actor_id = 'audit-check'"));
        Assert.Equal((false, target), (page.GetProperty("check").GetProperty("intact").GetBoolean(), page.GetProperty("check").GetProperty("brokenAt").GetInt64()));
        var mail = Assert.Single(factory.Emails.Sent).Message;
        Assert.Equal("anna@acme.at", mail.To);
        Assert.Contains($" {target} ", mail.Body, StringComparison.Ordinal);
        Assert.Contains("/audit", mail.Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheInstallationsLog_ShowsSetupAndSignIns_AndTheNightlyCheckCoversEveryLog()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        await SurveysApiTests.CreateSurveyAsync(owner);

        var page = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/audit"), Cancel);
        var actions = page.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("action").GetString()).ToList();
        var first = page.GetProperty("items").EnumerateArray().Last();
        int checkedChains;

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            checkedChains = await scope.ServiceProvider.GetRequiredService<AuditChecker>().CheckDueAsync(Cancel);
        }

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            Assert.Equal(0, await scope.ServiceProvider.GetRequiredService<AuditChecker>().CheckDueAsync(Cancel));
        }

        var after = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/audit"), Cancel);

        Assert.Contains("setup.completed", actions);
        Assert.DoesNotContain("survey.created", actions);
        Assert.Equal(("instance.initialized", "system"), (first.GetProperty("action").GetString(), first.GetProperty("actorKind").GetString()));
        Assert.Equal(2, checkedChains);
        Assert.True(after.GetProperty("check").GetProperty("intact").GetBoolean());
        Assert.Equal(2L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(*) FROM audit_check"));
    }

    [Fact]
    public void EveryAuditActionInTheCode_HasASentence()
    {
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", ".."));
        var written = new SortedSet<string>(StringComparer.Ordinal);

        foreach (var project in new[] { "Askwerk.Api", "Askwerk.Application", "Askwerk.Infrastructure" })
        {
            foreach (var file in Directory.EnumerateFiles(Path.Combine(root, project), "*.cs", SearchOption.AllDirectories).Where(path => !path.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}", StringComparison.Ordinal) && !path.Contains("Migrations", StringComparison.Ordinal) && !path.EndsWith("AuditTexts.cs", StringComparison.Ordinal)))
            {
                foreach (Match match in Action().Matches(File.ReadAllText(file)))
                {
                    written.Add(match.Groups[1].Value);
                }
            }
        }

        string[] notAudit = ["askwerk.emails", "askwerk.frontend.value", "askwerk.jobs", "askwerk.responses", "askwerk.session", "database.dump", "participant.created", "response.completed", "response.started", "response.updated", "timestamp.body", "webhook.deliver"];
        var missing = written.Except(AuditTexts.Known).Except(notAudit).Where(name => !FileName().IsMatch(name)).ToList();

        Assert.Empty(missing);
    }

    /// <summary>Admins set up two-factor sign-in before anything else.</summary>
    internal static async Task TwoFactorAsync(HttpClient client)
    {
        var key = (await client.GetFromJsonAsync<JsonElement>(Url("/api/app/account/two-factor"), Cancel)).GetProperty("sharedKey").GetString()!;
        var enabled = await client.PostAsJsonAsync(Url("/api/app/account/two-factor"), new { code = Totp.Code(key, DateTimeOffset.UtcNow) }, Cancel);
        Assert.True(enabled.IsSuccessStatusCode);
    }

    [GeneratedRegex("\"([a-z][a-z-]*\\.[a-z][a-z-]*)\"")]
    private static partial Regex Action();

    [GeneratedRegex("\\.(csv|png|zip|html|json|xml)$")]
    private static partial Regex FileName();
}
