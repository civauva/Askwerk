// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// Partners and their customers (W52, AWK-85): an installation administrator makes a partner; the partner creates
/// customers, its team works in them with the roles the partner gives, sees counts in one overview and offers its kits and
/// themes; customers stay their own organisations, see who comes from the partner and can end the partnership.
/// </summary>
public sealed class PartnerApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    private static Task<long> AuditCountAsync(AskwerkApiFactory factory, string action) =>
        SurveysApiTests.ScalarAsync(factory, $"SELECT count(*) FROM audit_log WHERE action = '{action}'").ContinueWith(task => (long)task.Result!, TaskScheduler.Default);

    private static async Task<string> OrganisationIdAsync(HttpClient client)
    {
        var me = await client.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel);

        return me.GetProperty("currentOrganisationId").GetString()!;
    }

    private static async Task<JsonElement?> OrganisationAsync(HttpClient client, string id)
    {
        var me = await client.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel);

        return me.GetProperty("organisations").EnumerateArray().Where(organisation => organisation.GetProperty("id").GetString() == id).Select(organisation => (JsonElement?)organisation).FirstOrDefault();
    }

    private static async Task SwitchAsync(HttpClient client, string tenantId) =>
        (await client.PutAsJsonAsync(Url("/api/app/session/tenant"), new { tenantId }, Cancel)).EnsureSuccessStatusCode();

    /// <summary>The setup owner's organisation, Acme GmbH, made a partner by its owner, who administers the installation.</summary>
    private static async Task<(HttpClient Owner, string PartnerId)> PartnerAsync(AskwerkApiFactory factory)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var partnerId = await OrganisationIdAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{partnerId}/partner"), new { isPartner = true }, Cancel)).EnsureSuccessStatusCode();

        return (owner, partnerId);
    }

    private static async Task<JsonElement> NewCustomerAsync(HttpClient partner, string name, string slug, string? inviteEmail = null, string inviteRole = "editor")
    {
        var created = await partner.PostAsJsonAsync(Url("/api/app/partner/customers"), new { name, slug, kits = true, themes = true, messages = false, inviteEmail, inviteRole }, Cancel);
        Assert.True(created.StatusCode == HttpStatusCode.Created, $"{created.StatusCode}: {await created.Content.ReadAsStringAsync(Cancel)}");

        return await JsonAsync(created);
    }

    /// <summary>The customer's own owner: joins with the invitation and turns two-factor on, as owners must.</summary>
    private static async Task<HttpClient> CustomerOwnerAsync(AskwerkApiFactory factory, string link)
    {
        var client = await factory.CreateReadyClientAsync();
        var token = link[(link.LastIndexOf('/') + 1)..];
        (await client.PostAsJsonAsync(Url($"/api/app/invitations/{token}/accept"), new { name = "Maria Huber", password = "a long enough password" }, Cancel)).EnsureSuccessStatusCode();
        var key = (await client.GetFromJsonAsync<JsonElement>(Url("/api/app/account/two-factor"), Cancel)).GetProperty("sharedKey").GetString()!;
        (await client.PostAsJsonAsync(Url("/api/app/account/two-factor"), new { code = Totp.Code(key, DateTimeOffset.UtcNow) }, Cancel)).EnsureSuccessStatusCode();

        return client;
    }

    [Fact]
    public async Task Installation_MarksAPartner_AndLinksACustomer_ForItsAdministratorsOnly()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var (ben, _) = await MembersApiTests.JoinedAsync(factory, owner, "ben@acme.at", "editor");
        using var _ = ben;
        var acme = await OrganisationIdAsync(owner);
        var hotel = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/installation/organisations"), new { name = "Hotel Alpenblick", slug = "alpenblick", ownerEmail = "anna@acme.at" }, Cancel))).GetProperty("id").GetString();

        var refused = await ben.PutAsJsonAsync(Url($"/api/app/installation/organisations/{acme}/partner"), new { isPartner = true }, Cancel);
        var marked = await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{acme}/partner"), new { isPartner = true }, Cancel);
        var linked = await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{hotel}/supported-by"), new { partnerId = acme }, Cancel);
        var customerAsPartner = await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{hotel}/partner"), new { isPartner = true }, Cancel);
        var unmarkWithCustomers = await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{acme}/partner"), new { isPartner = false }, Cancel);
        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/installation/organisations"), Cancel);
        var rows = list.GetProperty("items").EnumerateArray().ToDictionary(row => row.GetProperty("slug").GetString()!);

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NoContent), (marked.StatusCode, linked.StatusCode));
        Assert.Equal((HttpStatusCode.BadRequest, HttpStatusCode.Conflict), (customerAsPartner.StatusCode, unmarkWithCustomers.StatusCode));
        Assert.Equal((true, 1), (rows["acme"].GetProperty("isPartner").GetBoolean(), rows["acme"].GetProperty("customers").GetInt32()));
        Assert.Equal(("Acme GmbH", acme), (rows["alpenblick"].GetProperty("partnerName").GetString(), rows["alpenblick"].GetProperty("partnerId").GetString()));
        Assert.Equal(1L, await AuditCountAsync(factory, "organisation.partner-marked"));
    }

    [Fact]
    public async Task NewCustomer_IsItsOwnOrganisation_WithThePartnersTeamInside_AndInvitesItsPerson()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, partnerId) = await PartnerAsync(factory);
        using var _ = owner;
        var (ben, __) = await MembersApiTests.JoinedAsync(factory, owner, "ben@acme.at", "editor");
        using var ___ = ben;

        var refusedForEditors = await ben.PostAsJsonAsync(Url("/api/app/partner/customers"), new { name = "Nope", slug = "nope", kits = true, themes = true, messages = false }, Cancel);
        var created = await NewCustomerAsync(owner, "Hotel Alpenblick", "alpenblick", "m.huber@alpenblick.at", "editor");
        var hotel = created.GetProperty("id").GetString()!;
        var mine = await OrganisationAsync(owner, hotel);
        var bens = await OrganisationAsync(ben, hotel);
        var partner = await OrganisationAsync(owner, partnerId);
        await SwitchAsync(ben, hotel);
        var benInside = await ben.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel);

        Assert.Equal(HttpStatusCode.Forbidden, refusedForEditors.StatusCode);
        Assert.StartsWith("https://surveys.acme.at/join/", created.GetProperty("invitationLink").GetString(), StringComparison.Ordinal);
        Assert.Equal(("admin", "partner", "Acme GmbH", partnerId), (mine!.Value.GetProperty("role").GetString(), mine.Value.GetProperty("source").GetString(), mine.Value.GetProperty("partnerName").GetString(), mine.Value.GetProperty("partnerId").GetString()));
        Assert.Equal(("editor", "partner"), (bens!.Value.GetProperty("role").GetString(), bens.Value.GetProperty("source").GetString()));
        Assert.True(partner!.Value.GetProperty("isPartner").GetBoolean());
        Assert.Equal(hotel, benInside.GetProperty("currentOrganisationId").GetString());
        Assert.Equal(1L, await AuditCountAsync(factory, "partner.customer-created"));
        Assert.Equal(2L, await AuditCountAsync(factory, "member.partner-added"));
    }

    [Fact]
    public async Task NewCustomer_OutsideAPartner_IsRefused()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        var refused = await owner.PostAsJsonAsync(Url("/api/app/partner/customers"), new { name = "Hotel Alpenblick", slug = "alpenblick", kits = true, themes = true, messages = false }, Cancel);
        var overview = await owner.GetAsync(Url("/api/app/partner/customers"), Cancel);

        Assert.Equal((HttpStatusCode.Forbidden, HttpStatusCode.Forbidden), (refused.StatusCode, overview.StatusCode));
    }

    [Fact]
    public async Task TeamRoles_ForAllWithExceptions_OrOnlyChosen_DecideWhoGetsIn()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, _) = await PartnerAsync(factory);
        using var __ = owner;
        var (ben, benId) = await MembersApiTests.JoinedAsync(factory, owner, "ben@acme.at", "editor");
        using var ___ = ben;
        var hotel = (await NewCustomerAsync(owner, "Hotel Alpenblick", "alpenblick")).GetProperty("id").GetString()!;
        var bank = (await NewCustomerAsync(owner, "Nordmark Bank", "nordmark")).GetProperty("id").GetString()!;

        var allWithException = await owner.PutAsJsonAsync(Url($"/api/app/partner/team/{benId}"), new { mode = "all", role = "viewer", exceptions = new[] { new { customerId = bank, role = "none" } } }, Cancel);
        var team = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/partner/team"), Cancel);
        var benRow = team.GetProperty("members").EnumerateArray().Single(member => member.GetProperty("id").GetString() == benId);
        var hotelRole = (await OrganisationAsync(ben, hotel))?.GetProperty("role").GetString();
        var bankAfterException = await OrganisationAsync(ben, bank);
        var switchRefused = await ben.PutAsJsonAsync(Url("/api/app/session/tenant"), new { tenantId = bank }, Cancel);
        var onlyChosen = await owner.PutAsJsonAsync(Url($"/api/app/partner/team/{benId}"), new { mode = "chosen", role = (string?)null, exceptions = new[] { new { customerId = bank, role = "editor" } } }, Cancel);
        var hotelAfterChosen = await OrganisationAsync(ben, hotel);
        var bankRole = (await OrganisationAsync(ben, bank))?.GetProperty("role").GetString();
        var editorRefused = await ben.PutAsJsonAsync(Url($"/api/app/partner/team/{benId}"), new { mode = "all", role = "admin", exceptions = Array.Empty<object>() }, Cancel);

        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NoContent), (allWithException.StatusCode, onlyChosen.StatusCode));
        Assert.Equal(("all", "viewer"), (benRow.GetProperty("mode").GetString(), benRow.GetProperty("role").GetString()));
        Assert.Equal(("Nordmark Bank", "none"), (benRow.GetProperty("exceptions")[0].GetProperty("customerName").GetString(), benRow.GetProperty("exceptions")[0].GetProperty("role").GetString()));
        Assert.Equal(2, team.GetProperty("customers").GetArrayLength());
        Assert.Equal("viewer", hotelRole);
        Assert.Null(bankAfterException);
        Assert.Equal(HttpStatusCode.Forbidden, switchRefused.StatusCode);
        Assert.Null(hotelAfterChosen);
        Assert.Equal("editor", bankRole);
        Assert.Equal(HttpStatusCode.Forbidden, editorRefused.StatusCode);
    }

    [Fact]
    public async Task CustomerMembers_ShowThePartnersTeam_WhichOnlyThePartnerChanges_AndTheOwnerEndsThePartnership()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, partnerId) = await PartnerAsync(factory);
        using var _ = owner;
        var annaId = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel)).GetProperty("id").GetString();
        var created = await NewCustomerAsync(owner, "Hotel Alpenblick", "alpenblick", "m.huber@alpenblick.at", "owner");
        var hotel = created.GetProperty("id").GetString()!;
        using var maria = await CustomerOwnerAsync(factory, created.GetProperty("invitationLink").GetString()!);

        var members = await maria.GetFromJsonAsync<JsonElement>(Url("/api/app/members"), Cancel);
        var anna = members.GetProperty("members").EnumerateArray().Single(member => member.GetProperty("id").GetString() == annaId);
        var removal = await maria.DeleteAsync(Url($"/api/app/members/{annaId}"), Cancel);
        var change = await maria.PutAsJsonAsync(Url($"/api/app/members/{annaId}/role"), new { role = "viewer" }, Cancel);
        var mariaMe = await OrganisationAsync(maria, hotel);
        var ended = await maria.DeleteAsync(Url("/api/app/partnership"), Cancel);
        var annaAfter = await OrganisationAsync(owner, hotel);
        var membersAfter = await maria.GetFromJsonAsync<JsonElement>(Url("/api/app/members"), Cancel);

        Assert.Equal(("Acme GmbH", "admin"), (anna.GetProperty("fromPartner").GetString(), anna.GetProperty("role").GetString()));
        Assert.Equal(("Acme GmbH", true), (members.GetProperty("partner").GetProperty("name").GetString(), members.GetProperty("partner").GetProperty("canEnd").GetBoolean()));
        Assert.Equal((HttpStatusCode.Conflict, HttpStatusCode.Conflict), (removal.StatusCode, change.StatusCode));
        Assert.Equal("from-partner", (await JsonAsync(removal)).GetProperty("code").GetString());
        Assert.Equal(("own", "Acme GmbH"), (mariaMe!.Value.GetProperty("source").GetString(), mariaMe.Value.GetProperty("partnerName").GetString()));
        Assert.Equal(HttpStatusCode.NoContent, ended.StatusCode);
        Assert.Null(annaAfter);
        Assert.Equal(1, membersAfter.GetProperty("members").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, membersAfter.GetProperty("partner").ValueKind);
        Assert.Equal(2L, await AuditCountAsync(factory, "partnership.ended"));
        Assert.Equal(2L, await SurveysApiTests.ScalarAsync(factory, "SELECT count(DISTINCT tenant_id) FROM audit_log WHERE action = 'partnership.ended'"));
    }

    [Fact]
    public async Task Partner_EndsThePartnership_AndItsOwnersHearOfIt()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, _) = await PartnerAsync(factory);
        using var __ = owner;
        var hotel = (await NewCustomerAsync(owner, "Hotel Alpenblick", "alpenblick")).GetProperty("id").GetString()!;
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");

        var ended = await owner.DeleteAsync(Url($"/api/app/partner/customers/{hotel}"), Cancel);
        var after = await OrganisationAsync(owner, hotel);

        Assert.Equal(HttpStatusCode.NoContent, ended.StatusCode);
        Assert.Null(after);
        var mail = Assert.Single(factory.Emails.Sent).Message;
        Assert.Equal("anna@acme.at", mail.To);
        Assert.Contains("Hotel Alpenblick", mail.Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Overview_CountsEachCustomer_WithoutAnyAnswers()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, surveyId) = await ResultsApiTests.AnsweredAsync(factory);
        using var _ = owner;
        var acme = await OrganisationIdAsync(owner);
        var partner = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/installation/organisations"), new { name = "Northwind Partners GmbH", slug = "northwind", ownerEmail = "anna@acme.at" }, Cancel))).GetProperty("id").GetString()!;
        (await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{partner}/partner"), new { isPartner = true }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{acme}/supported-by"), new { partnerId = partner }, Cancel)).EnsureSuccessStatusCode();
        await SurveysApiTests.ScalarAsync(factory, $"UPDATE survey SET closes_at = now() + interval '3 days' WHERE id = '{surveyId}'");
        await SwitchAsync(owner, partner);

        var overview = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/partner/customers"), Cancel);
        var row = overview.GetProperty("customers")[0];

        Assert.Equal((1, 1, 1), (overview.GetProperty("totals").GetProperty("customers").GetInt32(), overview.GetProperty("totals").GetProperty("surveysOpen").GetInt32(), overview.GetProperty("totals").GetProperty("closeThisWeek").GetInt32()));
        Assert.Equal(("Acme GmbH", "acme", 1, 1), (row.GetProperty("name").GetString(), row.GetProperty("slug").GetString(), row.GetProperty("surveysOpen").GetInt32(), row.GetProperty("people").GetInt32()));
        Assert.True(row.GetProperty("responsesThisMonth").GetInt32() >= 1);
        Assert.Equal(JsonValueKind.String, row.GetProperty("nextClosing").ValueKind);
        Assert.Equal(JsonValueKind.String, row.GetProperty("lastActivity").ValueKind);
        Assert.Equal(["id", "lastActivity", "name", "nextClosing", "people", "responsesThisMonth", "slug", "surveysOpen"], row.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task OfferedTheme_IsUsedReadOnlyInTheCustomer_FollowsChanges_AndStaysWhenWithdrawn()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, _) = await PartnerAsync(factory);
        using var __ = owner;
        // The partner's default is another theme: a customer keeps following its default, so withdrawing that one keeps nothing.
        (await owner.PostAsJsonAsync(Url("/api/app/themes"), new { name = "Acme Standard", tokens = ThemesApiTests.Werkstatt() }, Cancel)).EnsureSuccessStatusCode();
        var theme = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/themes"), new { name = "Panorama", tokens = ThemesApiTests.Werkstatt() }, Cancel))).GetProperty("id").GetString();
        var offered = await owner.PostAsJsonAsync(Url($"/api/app/themes/{theme}/offer"), new { offered = true }, Cancel);
        var hotel = (await NewCustomerAsync(owner, "Hotel Alpenblick", "alpenblick")).GetProperty("id").GetString()!;
        await SwitchAsync(owner, hotel);

        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/themes"), Cancel);
        var shown = list.GetProperty("items").EnumerateArray().Single(item => item.GetProperty("id").GetString() == theme);
        var change = await owner.PutAsJsonAsync(Url($"/api/app/themes/{theme}"), new { name = "Mine now", tokens = ThemesApiTests.Werkstatt() }, Cancel);
        var copy = await owner.PostAsync(Url($"/api/app/themes/{theme}/copy"), null, Cancel);
        var survey = await SurveysApiTests.CreateSurveyAsync(owner);
        var chosen = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{survey}/theme"), new { themeId = theme }, Cancel);
        var changedTokens = ThemesApiTests.Werkstatt();
        changedTokens["colours"]!["accent"] = "#1f5f8b";
        await SwitchAsync(owner, await PartnerIdOfAsync(owner, hotel));
        (await owner.PutAsJsonAsync(Url($"/api/app/themes/{theme}"), new { name = "Panorama", tokens = changedTokens }, Cancel)).EnsureSuccessStatusCode();
        await SwitchAsync(owner, hotel);
        var followed = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{survey}/look"), Cancel);
        await SwitchAsync(owner, await PartnerIdOfAsync(owner, hotel));
        var withdrawn = await owner.PostAsJsonAsync(Url($"/api/app/themes/{theme}/offer"), new { offered = false }, Cancel);
        await SwitchAsync(owner, hotel);
        var kept = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{survey}/look"), Cancel);
        var listAfter = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/themes"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, offered.StatusCode);
        Assert.Equal(("Acme GmbH", false), (shown.GetProperty("from").GetString(), shown.GetProperty("isDefault").GetBoolean()));
        Assert.Equal((HttpStatusCode.NotFound, HttpStatusCode.Created), (change.StatusCode, copy.StatusCode));
        Assert.Equal(HttpStatusCode.NoContent, chosen.StatusCode);
        Assert.Equal("#1f5f8b", followed.GetProperty("tokens").GetProperty("colours").GetProperty("accent").GetString());
        Assert.Equal(HttpStatusCode.NoContent, withdrawn.StatusCode);
        Assert.Equal((true, "#1f5f8b"), (kept.GetProperty("own").GetBoolean(), kept.GetProperty("tokens").GetProperty("colours").GetProperty("accent").GetString()));
        Assert.Equal(["Panorama"], listAfter.GetProperty("items").EnumerateArray().Where(item => item.GetProperty("from").ValueKind == JsonValueKind.Null).Select(item => item.GetProperty("name").GetString()));
    }

    [Fact]
    public async Task OfferedKit_IsUsedReadOnlyInTheCustomer_CopiedThere_AndGoneWhenWithdrawn()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, partnerId) = await PartnerAsync(factory);
        using var _ = owner;
        var kit = (await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/templates/new"), new { name = "Customer satisfaction", language = "en" }, Cancel))).GetProperty("id").GetString();
        var offered = await owner.PostAsJsonAsync(Url($"/api/app/templates/{kit}/offer"), new { offered = true }, Cancel);
        var ownList = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/templates"), Cancel);
        var hotel = (await NewCustomerAsync(owner, "Hotel Alpenblick", "alpenblick")).GetProperty("id").GetString()!;
        await SwitchAsync(owner, hotel);

        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/templates"), Cancel);
        var shown = list.GetProperty("items").EnumerateArray().Single(item => item.GetProperty("id").GetString() == kit);
        var used = await owner.PostAsJsonAsync(Url("/api/app/surveys"), new { title = "Guests 2026", templateId = kit }, Cancel);
        var edit = await owner.PostAsync(Url($"/api/app/templates/{kit}/edit"), null, Cancel);
        var delete = await owner.DeleteAsync(Url($"/api/app/templates/{kit}"), Cancel);
        var copy = await owner.PostAsJsonAsync(Url($"/api/app/templates/{kit}/copy"), new { }, Cancel);
        await SwitchAsync(owner, partnerId);
        (await owner.PostAsJsonAsync(Url($"/api/app/templates/{kit}/offer"), new { offered = false }, Cancel)).EnsureSuccessStatusCode();
        await SwitchAsync(owner, hotel);
        var after = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/templates"), Cancel);

        Assert.Equal(HttpStatusCode.NoContent, offered.StatusCode);
        Assert.True(ownList.GetProperty("items").EnumerateArray().Single(item => item.GetProperty("id").GetString() == kit).GetProperty("offered").GetBoolean());
        Assert.Equal(("partner", "Acme GmbH", "Customer satisfaction"), (shown.GetProperty("scope").GetString(), shown.GetProperty("from").GetString(), shown.GetProperty("name").GetString()));
        Assert.Equal(HttpStatusCode.Created, used.StatusCode);
        Assert.Equal((HttpStatusCode.NotFound, HttpStatusCode.NotFound, HttpStatusCode.Created), (edit.StatusCode, delete.StatusCode, copy.StatusCode));
        Assert.DoesNotContain(after.GetProperty("items").EnumerateArray(), item => item.GetProperty("scope").GetString() == "partner");
        Assert.Single(after.GetProperty("items").EnumerateArray(), item => item.GetProperty("scope").GetString() == "organisation");
    }

    private static async Task<string> PartnerIdOfAsync(HttpClient client, string customerId) =>
        (await OrganisationAsync(client, customerId))!.Value.GetProperty("partnerId").GetString()!;
}
