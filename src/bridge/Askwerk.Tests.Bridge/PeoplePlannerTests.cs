// SPDX-License-Identifier: Apache-2.0
using Askwerk.Bridge;
using Askwerk.Bridge.Recipes;

namespace Askwerk.Tests.Bridge;

/// <summary>Fetch people (W62, AWK-111): a people mapping is checked against the tables, and a row becomes a person.</summary>
public sealed class PeoplePlannerTests
{
    private static readonly TableInfo Contacts = new(
        "dbo.contacts",
        [
            new("person_no", "text", true, false),
            new("client_no", "number", false, false),
            new("campaign_no", "text", false, false),
            new("list_no", "number", false, false),
            new("contact_no", "number", false, false),
            new("first_name", "text", false, false),
            new("last_name", "text", false, false),
            new("email", "text", false, false),
        ]);

    private static readonly BridgeReach Reach = new([Contacts]);

    private static readonly PeopleIn Donors = new(
        "dbo.contacts",
        [new("client_no", ["3"]), new("list_no", ["4", "5"])],
        "person_no",
        FirstName: "first_name",
        LastName: "last_name",
        Fields: [new("client_no", "client_no"), new("contact_no", "contact")]);

    private static IReadOnlyList<string> Problems(PeopleIn? people) =>
        [.. RecipePlanner.Check(new MappingSettings(RecipeKinds.People, [], People: people), Reach).Select(problem => $"{problem.Field} {problem.Code}")];

    [Fact]
    public void APeopleMapping_NeedsNoSteps_ButATableItKnows_AndAnExternalId()
    {
        Assert.Empty(Problems(Donors));
        Assert.Equal(["people people-required"], Problems(null));
        Assert.Equal(["people.table table-unknown"], Problems(Donors with { Table = "dbo.nothing" }));
        Assert.Equal(["people.externalId column-required"], Problems(Donors with { ExternalId = " " }));
        Assert.Equal(["people.where.0 column-unknown"], Problems(Donors with { Where = [new("nothing", ["1"])] }));
        Assert.Equal(["people.where.0 values-required"], Problems(Donors with { Where = [new("client_no", [" "])] }));
        Assert.Equal(["people.lastName column-unknown"], Problems(Donors with { LastName = "surname" }));
        Assert.Equal(["people.fields.1 name-invalid"], Problems(Donors with { Fields = [new("client_no", "client"), new("contact_no", "client")] }));
        Assert.Equal(["people.fields.0 column-unknown"], Problems(Donors with { Fields = [new("street", "street")] }));
        Assert.Equal(["people.schedule schedule-invalid"], Problems(Donors with { Schedule = "weekly" }));
        Assert.Equal(["people.at time-required"], Problems(Donors with { Schedule = PeopleSchedules.Daily }));
        Assert.Empty(Problems(Donors with { Schedule = PeopleSchedules.Daily, At = "06:00" }));
        // Without conditions every row is read; the screen asks once to confirm.
        Assert.Empty(Problems(Donors with { Where = [] }));
    }

    [Fact]
    public void ARow_BecomesAPerson_WithTheChosenFields_OrIsRefusedWithItsNumber()
    {
        var row = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase)
        {
            ["person_no"] = " 100482 ",
            ["client_no"] = 3,
            ["contact_no"] = 880112L,
            ["first_name"] = "Anna",
            ["last_name"] = "Berger",
            ["email"] = "anna@example.org",
        };

        var person = PeoplePlanner.Person(Donors, 17, row);
        var nobody = PeoplePlanner.Person(Donors, 18, new Dictionary<string, object?>(row, StringComparer.OrdinalIgnoreCase) { ["person_no"] = null });

        Assert.Equal(["person_no", "first_name", "last_name", "client_no", "contact_no"], PeoplePlanner.Columns(Donors));
        Assert.Equal(17, person.Row);
        Assert.Equal(("100482", "Anna", "Berger", null), (person.ExternalId, person.FirstName, person.LastName, person.Email));
        Assert.Equal(new Dictionary<string, string> { ["client_no"] = "3", ["contact"] = "880112" }, person.Fields);
        Assert.Equal(18, nobody.Row);
        Assert.Null(nobody.ExternalId);
    }
}
