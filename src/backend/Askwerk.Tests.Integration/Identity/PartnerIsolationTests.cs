// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Identity;
using Askwerk.Domain.Surveys;
using Askwerk.Domain.Themes;
using Askwerk.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Askwerk.Tests.Integration.Identity;

/// <summary>
/// Partners and customers in the database itself (W52, AWK-85): a customer reads only its own partner's offered kits and
/// themes, the partner's rules stay in the partner, and the app can never write the memberships a partner gives.
/// </summary>
public sealed class PartnerIsolationTests(PostgresServer server)
{
    private static readonly DateTimeOffset Now = new(2026, 11, 15, 9, 0, 0, TimeSpan.Zero);
    private static readonly Guid PartnerId = Guid.Parse("0199e000-0000-7000-8000-0000000000d1");
    private static readonly Guid AcmeId = Guid.Parse("0199e000-0000-7000-8000-0000000000a1");
    private static readonly Guid OtherId = Guid.Parse("0199e000-0000-7000-8000-0000000000c1");
    private static readonly Guid AnnaId = Guid.Parse("0199e000-0000-7000-8000-0000000000f1");
    private static readonly Guid PaulId = Guid.Parse("0199e000-0000-7000-8000-0000000000f2");

    private static CancellationToken Cancel => TestContext.Current.CancellationToken;

    [Fact]
    public async Task PartnerThemes_InACustomer_AreItsPartnersOfferedOnes_AndNoneElsewhere()
    {
        var database = await SeededAsync();

        var inAcme = await ThemeNamesAsync(database, AcmeId);
        var inOther = await ThemeNamesAsync(database, OtherId);
        var inPartner = await ThemeNamesAsync(database, PartnerId);

        Assert.Equal(["Panorama"], inAcme);
        Assert.Empty(inOther);
        Assert.Empty(inPartner);
    }

    [Fact]
    public async Task PartnerKits_InACustomer_AreItsPartnersOfferedOnes_WithTheirPartnersName()
    {
        var database = await SeededAsync();
        await using var acme = database.CreateAppContext(new DbSessionContext { TenantId = AcmeId, UserId = AnnaId });
        await using var other = database.CreateAppContext(new DbSessionContext { TenantId = OtherId });

        var kits = await PartnerLibrary.KitsAsync(acme, Cancel);
        var none = await PartnerLibrary.KitsAsync(other, Cancel);

        Assert.Equal([("Customer satisfaction", "Northwind Partners GmbH")], kits.Select(kit => (kit.Name, kit.PartnerName)));
        Assert.Empty(none);
    }

    [Fact]
    public async Task PartnersOfMyOrganisations_NameThePartner_OnlyForTheUsersOwnOrganisations()
    {
        var database = await SeededAsync();
        await using var anna = database.CreateAppContext(new DbSessionContext { UserId = AnnaId });
        await using var paul = database.CreateAppContext(new DbSessionContext { UserId = PaulId });

        var annas = await PartnerLibrary.PartnersOfMyOrganisationsAsync(anna, Cancel);
        var pauls = await PartnerLibrary.PartnersOfMyOrganisationsAsync(paul, Cancel);

        Assert.Equal([(AcmeId, "Northwind Partners GmbH")], annas.Select(row => (row.TenantId, row.PartnerName)));
        Assert.Equal([(AcmeId, "Northwind Partners GmbH")], pauls.Select(row => (row.TenantId, row.PartnerName)));
    }

    [Fact]
    public async Task PartnerMemberships_CannotBeWrittenOrRemovedByTheApp()
    {
        var database = await SeededAsync();
        await using var acme = database.CreateAppContext(new DbSessionContext { TenantId = AcmeId, UserId = AnnaId });
        acme.Memberships.Add(new Membership(Guid.CreateVersion7(Now), AnnaId, AcmeId, Guid.CreateVersion7(Now), TenantRole.Viewer, Now, MembershipSource.Partner));

        var insert = await Assert.ThrowsAsync<DbUpdateException>(() => acme.SaveChangesAsync(Cancel));
        acme.ChangeTracker.Clear();
        var deleted = await acme.Memberships.Where(row => row.UserId == PaulId).ExecuteDeleteAsync(Cancel);
        var changed = await acme.Memberships.Where(row => row.UserId == PaulId).ExecuteUpdateAsync(set => set.SetProperty(row => row.Role, TenantRole.Viewer), Cancel);

        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, Assert.IsType<PostgresException>(insert.InnerException).SqlState);
        Assert.Equal((0, 0), (deleted, changed));
    }

    [Fact]
    public async Task PartnerAccess_IsSeenOnlyInThePartner()
    {
        var database = await SeededAsync();
        await using (var owner = AskwerkDbContext.Create(database.OwnerConnectionString))
        {
            owner.PartnerAccess.Add(new PartnerAccess(Guid.CreateVersion7(Now), PartnerId, PaulId, AcmeId, TenantRole.Viewer));
            await owner.SaveChangesAsync(Cancel);
        }

        await using var partner = database.CreateAppContext(new DbSessionContext { TenantId = PartnerId });
        await using var acme = database.CreateAppContext(new DbSessionContext { TenantId = AcmeId });

        Assert.Equal(1, await partner.PartnerAccess.CountAsync(Cancel));
        Assert.Equal(0, await acme.PartnerAccess.CountAsync(Cancel));
    }

    private static async Task<List<string>> ThemeNamesAsync(TestDatabase database, Guid tenantId)
    {
        await using var context = database.CreateAppContext(new DbSessionContext { TenantId = tenantId });

        return [.. (await PartnerLibrary.ThemesAsync(context, Cancel)).Select(theme => theme.Name)];
    }

    /// <summary>
    /// Northwind Partners (partner) with Paul, an offered theme and kit and one it keeps to itself; Acme (its customer) with Anna
    /// and Paul from the partner; Other, on its own. Seeded as the database owner, which RLS does not restrict.
    /// </summary>
    private async Task<TestDatabase> SeededAsync()
    {
        var database = await TestDatabase.CreateMigratedAsync(server, Cancel);
        await using var context = AskwerkDbContext.Create(database.OwnerConnectionString);
        var partner = Tenant.Create(PartnerId, "Northwind Partners GmbH", "northwind", Now);
        partner.MarkPartner(true);
        var acme = Tenant.Create(AcmeId, "Acme Insurance", "acme", Now);
        acme.LinkTo(PartnerId);
        context.Tenants.AddRange(partner, acme, Tenant.Create(OtherId, "Other AG", "other", Now));
        context.Users.AddRange(User.Create(AnnaId, "anna@acme.at", "Anna Berger", Now), User.Create(PaulId, "paul@northwind.example", "Paul Wagner", Now));
        context.Memberships.AddRange(
            new Membership(Guid.CreateVersion7(Now), AnnaId, AcmeId, null, TenantRole.Owner, Now),
            new Membership(Guid.CreateVersion7(Now), PaulId, PartnerId, null, TenantRole.Admin, Now),
            new Membership(Guid.CreateVersion7(Now), PaulId, AcmeId, null, TenantRole.Admin, Now, MembershipSource.Partner));
        var offered = Theme.Create(Guid.CreateVersion7(Now), PartnerId, "Panorama", "{}", isDefault: true, PaulId, Now);
        offered.Offer(true, Now);
        context.Themes.AddRange(offered, Theme.Create(Guid.CreateVersion7(Now), PartnerId, "Intern", "{}", isDefault: false, PaulId, Now));
        var kit = SurveyTemplate.Create(Guid.CreateVersion7(Now), PartnerId, "Customer satisfaction", "{}", PaulId, Now);
        kit.Offer(true);
        context.SurveyTemplates.AddRange(kit, SurveyTemplate.Create(Guid.CreateVersion7(Now), PartnerId, "Internal", "{}", PaulId, Now));
        await context.SaveChangesAsync(Cancel);

        return database;
    }
}
