// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Identity;

namespace Askwerk.Tests.Domain.Identity;

/// <summary>Partners and their customers (W52, AWK-85): who may be which, and which role the partner's team gets in a customer.</summary>
public sealed class PartnerTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 15, 9, 0, 0, TimeSpan.Zero);
    private static readonly Guid PartnerId = Guid.Parse("0199e000-0000-7000-8000-0000000000d1");
    private static readonly Guid AcmeId = Guid.Parse("0199e000-0000-7000-8000-0000000000a1");
    private static readonly Guid BergerId = Guid.Parse("0199e000-0000-7000-8000-0000000000b1");
    private static readonly Guid AnnaId = Guid.Parse("0199e000-0000-7000-8000-0000000000f1");

    private static Tenant Organisation(Guid id, string slug) => Tenant.Create(id, slug, slug, Now);

    private static PartnerAccess Rule(Guid? customerId, TenantRole? role) => new(Guid.NewGuid(), PartnerId, AnnaId, customerId, role);

    [Fact]
    public void LinkTo_APartner_MakesItTheCustomersPartner()
    {
        var acme = Organisation(AcmeId, "acme");

        acme.LinkTo(PartnerId);

        Assert.Equal(PartnerId, acme.PartnerId);
    }

    [Fact]
    public void LinkTo_ItselfOrWhileAPartner_IsRefused()
    {
        var partner = Organisation(PartnerId, "northwind");
        partner.MarkPartner(true);
        var acme = Organisation(AcmeId, "acme");

        var asPartner = Assert.Throws<DomainValidationException>(() => partner.LinkTo(AcmeId));
        var itself = Assert.Throws<DomainValidationException>(() => acme.LinkTo(AcmeId));

        Assert.Equal(("partnerId", "partner-cannot-be-customer"), (asPartner.Field, asPartner.Code));
        Assert.Equal(("partnerId", "partner-invalid"), (itself.Field, itself.Code));
    }

    [Fact]
    public void MarkPartner_ACustomer_IsRefused()
    {
        var acme = Organisation(AcmeId, "acme");
        acme.LinkTo(PartnerId);

        var refused = Assert.Throws<DomainValidationException>(() => acme.MarkPartner(true));

        Assert.Equal("customer-cannot-be-partner", refused.Code);
    }

    [Fact]
    public void Unlink_EndsThePartnership()
    {
        var acme = Organisation(AcmeId, "acme");
        acme.LinkTo(PartnerId, PartnerId);

        acme.Unlink();

        Assert.Equal((null, null), (acme.PartnerId, acme.PartnerDefaultThemeId));
    }

    [Theory]
    [InlineData(TenantRole.Owner, TenantRole.Admin)]
    [InlineData(TenantRole.Admin, TenantRole.Admin)]
    [InlineData(TenantRole.Editor, TenantRole.Editor)]
    [InlineData(TenantRole.Viewer, TenantRole.Viewer)]
    public void RoleIn_WithoutRules_IsTheRoleInThePartner_AtMostAdmin(TenantRole inPartner, TenantRole expected)
    {
        var role = PartnerAccess.RoleIn(AcmeId, inPartner, []);

        Assert.Equal(expected, role);
    }

    [Fact]
    public void RoleIn_ARoleForAll_AppliesToEveryCustomer()
    {
        var role = PartnerAccess.RoleIn(AcmeId, TenantRole.Admin, [Rule(null, TenantRole.Editor)]);

        Assert.Equal(TenantRole.Editor, role);
    }

    [Fact]
    public void RoleIn_AnException_WinsForItsCustomerOnly()
    {
        IReadOnlyList<PartnerAccess> rules = [Rule(null, TenantRole.Editor), Rule(BergerId, TenantRole.Viewer)];

        var acme = PartnerAccess.RoleIn(AcmeId, TenantRole.Admin, rules);
        var berger = PartnerAccess.RoleIn(BergerId, TenantRole.Admin, rules);

        Assert.Equal((TenantRole.Editor, TenantRole.Viewer), (acme, berger));
    }

    [Fact]
    public void RoleIn_OnlyChosen_GivesNoAccessElsewhere()
    {
        IReadOnlyList<PartnerAccess> rules = [Rule(null, null), Rule(BergerId, TenantRole.Editor)];

        var acme = PartnerAccess.RoleIn(AcmeId, TenantRole.Editor, rules);
        var berger = PartnerAccess.RoleIn(BergerId, TenantRole.Editor, rules);

        Assert.Equal(((TenantRole?)null, (TenantRole?)TenantRole.Editor), (acme, berger));
    }

    [Fact]
    public void RoleIn_AnOwnerRuleOrException_IsCappedAtAdmin()
    {
        var role = PartnerAccess.RoleIn(AcmeId, TenantRole.Owner, [Rule(AcmeId, TenantRole.Owner)]);

        Assert.Equal(TenantRole.Admin, role);
    }
}
