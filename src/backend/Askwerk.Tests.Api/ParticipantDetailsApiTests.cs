// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Api.App.Jobs;
using Askwerk.Tests.Integration;
using Microsoft.Extensions.DependencyInjection;

namespace Askwerk.Tests.Api;

/// <summary>
/// Participant details (W59, AWK-96): first and last name are needed; birthdate, address and External Customer ID come
/// along; a link token may come with a person and opens the survey. Contacts can be off, and a partner decides for its
/// customers.
/// </summary>
public sealed class ParticipantDetailsApiTests(PostgresServer server)
{
    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<JsonElement> JsonAsync(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>(Cancel);

    private static async Task<(HttpClient Owner, string SurveyId)> PublishedAsync(AskwerkApiFactory factory)
    {
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var id = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{id}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        await SurveysApiTests.ScalarAsync(factory, "UPDATE instance_settings SET smtp_host = 'smtp.acme.at', smtp_port = 587, smtp_sender = 'Acme Surveys <surveys@acme.at>'");

        return (owner, id);
    }

    private static object Lena(string? token = null, string email = "lena@acme.at") => new
    {
        email,
        firstName = "Lena",
        lastName = "Hofer",
        birthdate = "14.03.1986",
        street = "Lindengasse 12/4",
        zip = "1070",
        city = "Wien",
        externalId = "P-200417",
        customerId = "K-88120",
        token,
        name = (string?)null,
        language = "de",
    };

    [Fact]
    public async Task People_ComeWithTheirDetails_AndAnOwnTokenOpensTheirLink()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;

        var check = await JsonAsync(await owner.PostAsJsonAsync(
            Url($"/api/app/surveys/{id}/participants/check-people"),
            new
            {
                people = new object[]
                {
                    Lena("AX-2026-00417-LH"),
                    new { email = "ben@acme.at", name = "Ben", language = (string?)null },
                    new { email = "jakob@acme.at", firstName = "Jakob", lastName = "Wimmer", token = "short", language = (string?)null, name = (string?)null },
                    new { email = "sarah@acme.at", firstName = "Sarah", lastName = "Koch", birthdate = "sometime", language = (string?)null, name = (string?)null },
                },
            },
            Cancel));
        // AWK-102: Ben, with a first name only, is invited too.
        Assert.Equal((3, 0, 1, 1), (check.GetProperty("participants").GetArrayLength(), check.GetProperty("missingNames").GetInt32(), check.GetProperty("tokensTaken").GetInt32(), check.GetProperty("badBirthdates").GetInt32()));

        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = check.GetProperty("participants"), send = false }, Cancel)).EnsureSuccessStatusCode();
        var again = await JsonAsync(await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/participants/check-people"), new { people = new[] { Lena("AX-2026-00417-LH", "lena.other@acme.at") } }, Cancel));
        var taken = await JsonAsync(await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/participants/check-people"), new { people = new[] { new { email = "mara@acme.at", firstName = "Mara", lastName = "Lenz", token = "AX-2026-00417-LH", language = (string?)null, name = (string?)null } } }, Cancel));
        var items = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants?sort=name"), Cancel)).GetProperty("items");
        var lena = items.EnumerateArray().Single(item => item.GetProperty("email").GetString() == "lena@acme.at");
        var sarah = items.EnumerateArray().Single(item => item.GetProperty("email").GetString() == "sarah@acme.at");
        var detail = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants/{lena.GetProperty("id").GetString()}"), Cancel);
        using var respondent = await factory.CreateReadyClientAsync();
        (await respondent.GetAsync(Url($"/api/app/run/{id}?t=AX-2026-00417-LH"), Cancel)).EnsureSuccessStatusCode();
        var opened = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants"), Cancel)).GetProperty("items").EnumerateArray().Single(item => item.GetProperty("email").GetString() == "lena@acme.at");

        // The same External ID is the same person: already invited, whatever token comes with it (AWK-100).
        Assert.Equal((1, 0), (again.GetProperty("alreadyInvited").GetInt32(), again.GetProperty("tokensTaken").GetInt32()));
        Assert.Equal(1, taken.GetProperty("tokensTaken").GetInt32());
        Assert.Equal(
            ("Lena Hofer", "Lena", "Hofer", "1986-03-14", "Lindengasse 12/4", "1070", "Wien", "P-200417", "K-88120"),
            (lena.GetProperty("name").GetString(), lena.GetProperty("firstName").GetString(), lena.GetProperty("lastName").GetString(), lena.GetProperty("birthdate").GetString(), lena.GetProperty("street").GetString(), lena.GetProperty("zip").GetString(), lena.GetProperty("city").GetString(), lena.GetProperty("externalId").GetString(), lena.GetProperty("customerId").GetString()));
        Assert.EndsWith("?t=AX-2026-00417-LH", detail.GetProperty("link").GetString(), StringComparison.Ordinal);
        Assert.True(detail.GetProperty("ownToken").GetBoolean());
        Assert.False(sarah.GetProperty("ownToken").GetBoolean());
        Assert.Equal(JsonValueKind.Null, sarah.GetProperty("birthdate").ValueKind);
        Assert.Equal("opened", opened.GetProperty("status").GetString());
    }

    [Fact]
    public async Task OnePerson_NeedsAReadableBirthdate_ButNoNames()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = new[] { Lena() }, send = false }, Cancel)).EnsureSuccessStatusCode();
        var lenaId = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants"), Cancel)).GetProperty("items")[0].GetProperty("id").GetString();

        var refused = await JsonAsync(await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/participants/{lenaId}"), new { email = "lena@acme.at", firstName = "Lena", lastName = "", birthdate = "31.02.1986", name = (string?)null, language = (string?)null }, Cancel));
        var changed = await owner.PutAsJsonAsync(Url($"/api/app/surveys/{id}/participants/{lenaId}"), new { email = "lena@acme.at", firstName = "Lena Maria", lastName = "Hofer-Gruber", birthdate = "1986-03-15", city = "Graz", name = (string?)null, language = (string?)null }, Cancel);
        var detail = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants/{lenaId}"), Cancel);

        // Names are optional (AWK-102): only the birthdate is refused.
        Assert.False(refused.GetProperty("errors").TryGetProperty("lastName", out var lastName));
        Assert.Equal(["birthdate-invalid"], refused.GetProperty("errors").GetProperty("birthdate").EnumerateArray().Select(error => error.GetString()));
        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        Assert.Equal(("Lena Maria Hofer-Gruber", "1986-03-15", "Graz"), (detail.GetProperty("name").GetString(), detail.GetProperty("birthdate").GetString(), detail.GetProperty("city").GetString()));
    }

    [Fact]
    public async Task Messages_FillTheNewPlaceholders()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        (await owner.PutAsJsonAsync(Url("/api/app/messages/invitation"), new { subject = new { de = "Für {first_name}", en = "For {first_name}" }, body = new { de = "{last_name}, {city} ({customer_id}): {link}", en = "{last_name}: {link}" } }, Cancel)).EnsureSuccessStatusCode();

        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = new[] { Lena("AX-2026-00417-LH") }, send = true }, Cancel)).EnsureSuccessStatusCode();
        await factory.Services.GetRequiredService<JobRunner>().RunDueAsync(Cancel);
        var message = factory.Emails.Sent.Single().Message;

        Assert.Equal("Für Lena", message.Subject);
        Assert.Contains("Hofer, Wien (K-88120): ", message.Body, StringComparison.Ordinal);
        Assert.Contains("?t=AX-2026-00417-LH", message.Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Contacts_CanBeOff_AndThePartnerDecidesForItsCustomers()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        using var _ = owner;
        var me = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel);
        var partnerId = me.GetProperty("currentOrganisationId").GetString()!;
        (await owner.PutAsJsonAsync(Url($"/api/app/installation/organisations/{partnerId}/partner"), new { isPartner = true }, Cancel)).EnsureSuccessStatusCode();
        var customer = await JsonAsync(await owner.PostAsJsonAsync(Url("/api/app/partner/customers"), new { name = "Hotel Alpenblick", slug = "alpenblick", kits = true, themes = true, messages = false }, Cancel));
        var customerId = customer.GetProperty("id").GetString()!;

        var onAtFirst = await owner.GetAsync(Url("/api/app/contacts"), Cancel);
        (await owner.PutAsJsonAsync(Url("/api/app/organisation/contacts"), new { on = false }, Cancel)).EnsureSuccessStatusCode();
        var off = await owner.GetAsync(Url("/api/app/contacts"), Cancel);
        var partnerSettings = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/organisation"), Cancel);
        var organisations = (await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/me"), Cancel)).GetProperty("organisations").EnumerateArray().ToDictionary(row => row.GetProperty("id").GetString()!, row => row.GetProperty("contactsOn").GetBoolean());
        (await owner.PutAsJsonAsync(Url("/api/app/session/tenant"), new { tenantId = customerId }, Cancel)).EnsureSuccessStatusCode();
        var inCustomer = await owner.GetAsync(Url("/api/app/contacts"), Cancel);
        var customerSettings = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/organisation"), Cancel);
        var customerRefused = await owner.PutAsJsonAsync(Url("/api/app/organisation/contacts"), new { on = true }, Cancel);

        Assert.Equal(HttpStatusCode.OK, onAtFirst.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, off.StatusCode);
        Assert.Equal("contacts-off", (await JsonAsync(off)).GetProperty("code").GetString());
        Assert.Equal((false, true, JsonValueKind.Null), (partnerSettings.GetProperty("contactsOn").GetBoolean(), partnerSettings.GetProperty("isPartner").GetBoolean(), partnerSettings.GetProperty("contactsSetBy").ValueKind));
        Assert.False(organisations[partnerId]);
        Assert.False(organisations[customerId]);
        Assert.Equal(HttpStatusCode.Conflict, inCustomer.StatusCode);
        Assert.Equal((false, "Acme GmbH"), (customerSettings.GetProperty("contactsOn").GetBoolean(), customerSettings.GetProperty("contactsSetBy").GetString()));
        Assert.Equal("set-by-partner", (await JsonAsync(customerRefused)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task APersonsDetail_PointsToTheirResponse_WhichNamesThem_AndTheResponsesNarrowToThem()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        var (owner, id) = await PublishedAsync(factory);
        using var _ = owner;
        var people = new[] { new { email = "ben@acme.at", firstName = "Ben", lastName = "Huber", token = "AX-2026-BEN" }, new { email = "eva@acme.at", firstName = "Eva", lastName = "Wolf", token = "AX-2026-EVA" } };
        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{id}/invitations"), new { participants = people, send = false }, Cancel)).EnsureSuccessStatusCode();
        foreach (var token in new[] { "AX-2026-BEN", "AX-2026-EVA" })
        {
            using var browser = await factory.CreateReadyClientAsync();
            (await browser.PostAsJsonAsync(Url($"/api/app/run/{id}/response"), new { language = "en", token }, Cancel)).EnsureSuccessStatusCode();
            (await browser.PutAsJsonAsync(Url($"/api/app/run/{id}/response/pages/p1"), new { answers = new { q1 = new { number = 4 } } }, Cancel)).EnsureSuccessStatusCode();
        }

        var list = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants"), Cancel);
        var benId = list.GetProperty("items").EnumerateArray().Single(row => row.GetProperty("email").GetString() == "ben@acme.at").GetProperty("id").GetString();
        var ben = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/participants/{benId}"), Cancel);
        var responseId = ben.GetProperty("responseId").GetString();
        var response = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses/{responseId}"), Cancel);
        var only = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{id}/responses?participant={benId}"), Cancel);

        Assert.False(ben.GetProperty("anonymous").GetBoolean());
        Assert.Equal(("partial", benId, "Ben Huber", "ben@acme.at"), (response.GetProperty("status").GetString(), response.GetProperty("person").GetProperty("participantId").GetString(), response.GetProperty("person").GetProperty("name").GetString(), response.GetProperty("person").GetProperty("email").GetString()));
        Assert.Equal([responseId], only.GetProperty("items").EnumerateArray().Select(row => row.GetProperty("id").GetString()).ToArray());
        Assert.Equal(1, only.GetProperty("total").GetInt32());

        // Anonymous: the detail says so and points to no response, though Eva answered.
        var anonymous = await SurveysApiTests.CreateSurveyAsync(owner);
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{anonymous}/draft"), new { definition = RunnerApiTests.Definition() }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsync(Url($"/api/app/surveys/{anonymous}/publish"), null, Cancel)).EnsureSuccessStatusCode();
        (await owner.PutAsJsonAsync(Url($"/api/app/surveys/{anonymous}/anonymous"), new { on = true }, Cancel)).EnsureSuccessStatusCode();
        (await owner.PostAsJsonAsync(Url($"/api/app/surveys/{anonymous}/invitations"), new { participants = people.Skip(1), send = false }, Cancel)).EnsureSuccessStatusCode();
        using (var browser = await factory.CreateReadyClientAsync())
        {
            (await browser.PostAsJsonAsync(Url($"/api/app/run/{anonymous}/response"), new { language = "en", token = "AX-2026-EVA" }, Cancel)).EnsureSuccessStatusCode();
        }

        var evaId = (await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{anonymous}/participants"), Cancel)).GetProperty("items")[0].GetProperty("id").GetString();
        var hidden = await owner.GetFromJsonAsync<JsonElement>(Url($"/api/app/surveys/{anonymous}/participants/{evaId}"), Cancel);
        Assert.True(hidden.GetProperty("anonymous").GetBoolean());
        Assert.Equal(JsonValueKind.Null, hidden.GetProperty("responseId").ValueKind);
    }
}
