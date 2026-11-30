// SPDX-License-Identifier: AGPL-3.0-only
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Askwerk.Tests.Integration;

namespace Askwerk.Tests.Api;

/// <summary>
/// Contacts (AWK-102): a new group is kept while empty, an emptied one stays, an empty one can be deleted; the list is
/// by last name, then first name.
/// </summary>
public sealed class ContactGroupsApiTests(PostgresServer server)
{
    private static readonly string[] Sales = ["Sales"];

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<Dictionary<string, int>> GroupsAsync(HttpClient owner)
    {
        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/contacts"), Cancel);

        return list.GetProperty("groups").EnumerateArray().ToDictionary(group => group.GetProperty("name").GetString()!, group => group.GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task ANewGroup_IsKeptWhileEmpty_StaysWhenEmptied_AndAnEmptyOneCanBeDeleted()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        (await owner.PostAsJsonAsync(Url("/api/app/contacts/groups"), new { contactIds = Array.Empty<Guid>(), group = "Donors 2026" }, Cancel)).EnsureSuccessStatusCode();
        Assert.Equal(0, (await GroupsAsync(owner))["Donors 2026"]);

        var created = await (await owner.PostAsJsonAsync(Url("/api/app/contacts"), new { email = "lena@acme.at", name = "Lena Gruber" }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        var id = created.GetProperty("id").GetGuid();
        (await owner.PostAsJsonAsync(Url("/api/app/contacts/groups"), new { contactIds = new[] { id }, group = "Donors 2026" }, Cancel)).EnsureSuccessStatusCode();
        Assert.Equal(1, (await GroupsAsync(owner))["Donors 2026"]);

        (await owner.PostAsJsonAsync(Url("/api/app/contacts/groups"), new { contactIds = new[] { id }, group = "Donors 2026", leave = true }, Cancel)).EnsureSuccessStatusCode();
        Assert.Equal(0, (await GroupsAsync(owner))["Donors 2026"]);

        var deleted = await owner.PostAsJsonAsync(Url("/api/app/contacts/groups/delete"), new { group = "Donors 2026" }, Cancel);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.False((await GroupsAsync(owner)).ContainsKey("Donors 2026"));
    }

    [Fact]
    public async Task AGroupWithPeople_IsNotDeleted()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);
        var created = await (await owner.PostAsJsonAsync(Url("/api/app/contacts"), new { email = "lena@acme.at", name = "Lena Gruber", groups = Sales }, Cancel)).Content.ReadFromJsonAsync<JsonElement>(Cancel);
        Assert.Equal(JsonValueKind.Object, created.ValueKind);

        var refused = await owner.PostAsJsonAsync(Url("/api/app/contacts/groups/delete"), new { group = "Sales" }, Cancel);

        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal(1, (await GroupsAsync(owner))["Sales"]);
    }

    [Fact]
    public async Task Contacts_AreListedByLastName_ThenFirstName()
    {
        await using var factory = await AskwerkApiFactory.WithFreshDatabaseAsync(server);
        using var owner = await SurveysApiTests.SignedInOwnerAsync(factory);

        foreach (var (email, first, last) in new[] { ("a@acme.at", "Zoe", "Huber"), ("b@acme.at", "Anna", "huber"), ("c@acme.at", "Max", "Bauer"), ("d@acme.at", "Lena", "Wimmer") })
        {
            (await owner.PostAsJsonAsync(Url("/api/app/contacts"), new { email, firstName = first, lastName = last }, Cancel)).EnsureSuccessStatusCode();
        }

        var list = await owner.GetFromJsonAsync<JsonElement>(Url("/api/app/contacts"), Cancel);

        Assert.Equal(["c@acme.at", "b@acme.at", "a@acme.at", "d@acme.at"], list.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("email").GetString()));
    }
}
