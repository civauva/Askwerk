// SPDX-License-Identifier: AGPL-3.0-only
using Askwerk.Domain.Identity;
using Askwerk.Domain.Integrations;

namespace Askwerk.Tests.Domain.Integrations;

/// <summary>File deliveries (W49, AWK-105): what is accepted, and when the next run is.</summary>
public sealed class FileDeliveryTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 27, 8, 30, 0, TimeSpan.Zero);
    private static readonly Guid Tenant = Guid.Parse("0193f2c1-0000-7000-8000-000000000001");
    private static readonly Guid Owner = Guid.Parse("0193f2c1-0000-7000-8000-000000000002");
    private static readonly TimeZoneInfo Vienna = TimeZoneInfo.FindSystemTimeZoneById("Europe/Vienna");

    private static FileDeliverySettings Settings(string kind = "answers", string target = "sftp", string schedule = "daily", string host = "sftp.acme.at") =>
        new("Answers", kind, Guid.NewGuid(), "excel", null, null, null, false, target, host, 22, "askwerk", "/inbox", "office@acme.at", schedule, new TimeOnly(6, 0));

    [Fact]
    public void Daily_RunsAtTheLocalTime_TodayOrTomorrow_AcrossDaylightSaving()
    {
        var delivery = FileDelivery.Create(Guid.NewGuid(), Tenant, Settings(), Owner, Now);

        // 08:30 UTC is 09:30 in Vienna (winter): 06:00 is tomorrow, 05:00 UTC.
        Assert.Equal(new DateTimeOffset(2026, 11, 28, 5, 0, 0, TimeSpan.Zero), delivery.NextRun(Now, Vienna));

        // In summer Vienna is UTC+2: 06:00 is 04:00 UTC.
        Assert.Equal(new DateTimeOffset(2026, 7, 2, 4, 0, 0, TimeSpan.Zero), delivery.NextRun(new DateTimeOffset(2026, 7, 1, 12, 0, 0, TimeSpan.Zero), Vienna));

        // Before 06:00 local it is the same day.
        Assert.Equal(new DateTimeOffset(2026, 11, 27, 5, 0, 0, TimeSpan.Zero), delivery.NextRun(new DateTimeOffset(2026, 11, 27, 3, 0, 0, TimeSpan.Zero), Vienna));
    }

    [Fact]
    public void Hourly_RunsOnTheNextFullHour_AndSoonInFiveMinutes()
    {
        var hourly = FileDelivery.Create(Guid.NewGuid(), Tenant, Settings(schedule: "hourly"), Owner, Now);
        var soon = FileDelivery.Create(Guid.NewGuid(), Tenant, Settings(schedule: "soon"), Owner, Now);

        Assert.Equal(new DateTimeOffset(2026, 11, 27, 9, 0, 0, TimeSpan.Zero), hourly.NextRun(Now, Vienna));
        Assert.Equal(Now.AddMinutes(5), soon.NextRun(Now, Vienna));
        Assert.Null(hourly.DailyAt);
    }

    [Fact]
    public void Changes_CountTheRevision_AndANewServerForgetsThePinnedKey()
    {
        var delivery = FileDelivery.Create(Guid.NewGuid(), Tenant, Settings(), Owner, Now);
        delivery.PinHostKey("key-1");
        delivery.PinHostKey("key-2");
        var pinned = delivery.SftpHostKey;
        var revision = delivery.Revision;

        delivery.Change(Settings(host: "SFTP.acme.at"));
        var sameServer = delivery.SftpHostKey;
        delivery.Change(Settings(host: "other.acme.at"));
        delivery.Pause(true, Now);

        Assert.Equal("key-1", pinned);
        Assert.Equal("key-1", sameServer);
        Assert.Null(delivery.SftpHostKey);
        Assert.Equal(revision + 3, delivery.Revision);
        Assert.NotNull(delivery.PausedAt);
    }

    [Fact]
    public void LinksAreAlwaysAZip_AndPeopleComeOnlyFromSftp_AndFoldersStayInside()
    {
        var links = FileDelivery.Create(Guid.NewGuid(), Tenant, Settings(kind: "links"), Owner, Now);

        Assert.Equal("csv", links.Format);
        Assert.Equal("target-invalid", Assert.Throws<DomainValidationException>(() => FileDelivery.Create(Guid.NewGuid(), Tenant, Settings(kind: "people", target: "email"), Owner, Now)).Code);
        Assert.Equal("time-required", Assert.Throws<DomainValidationException>(() => FileDelivery.Create(Guid.NewGuid(), Tenant, Settings() with { DailyAt = null }, Owner, Now)).Code);
        Assert.Equal("folder-invalid", Assert.Throws<DomainValidationException>(() => FileDelivery.Create(Guid.NewGuid(), Tenant, Settings() with { SftpFolder = "/inbox/../etc" }, Owner, Now)).Code);
        Assert.Equal("email-invalid", Assert.Throws<DomainValidationException>(() => FileDelivery.Create(Guid.NewGuid(), Tenant, Settings(target: "email") with { EmailTo = "nobody" }, Owner, Now)).Code);
    }
}
